// The one place HotGap talks to PolicyEngine. Wraps the keyless
// POST /us/calculate — the public API, or whatever `HOTGAP_PE_URL` names —
// with a timeout, optional retries, error classification, and an optional
// result cache keyed on the household, request and overrides.
//
// Nothing here imports a Node builtin: the hash is Web Crypto and the
// endpoint comes from configurePolicyEngine or, on Node, the environment, so
// the same module runs in a Worker and could run in a page.
import { DEFAULT_HOURS } from "./income.js";
import { liheapUpstreamVariable } from "./liheap.js";
import { maTafdcGrant, maTafdcResampleIndices } from "./maTafdc.js";
import { derivedHoursPerWeek } from "./minWage.js";
import { parseMultiPointResponse, parsePEResponse, PEParseError } from "./parse.js";
import { SGA_ANNUAL } from "./policyYear.js";
import { statePremiumAssistanceFor } from "./statePremiumAssistance.js";
import { policyOverridesFor, type PolicyOverrides } from "./policyOverrides.js";
import { axisSpec, buildMultiPointPayload, buildPEPayload, partTimePointsFor, type AxisSpec, type CalculateOptions, type PayloadOptions, type PointOverride } from "./translate.js";
import type { ModelRecord } from "./data.js";
import { YEAR, type CurvePoint, type CurveResponse, type HouseholdAnswers } from "./types.js";

export const PE_URL = "https://api.policyengine.org/us/calculate";

export interface PolicyEngineConfig {
  /** The POST /us/calculate endpoint; empty means "not set". */
  url?: string;
  /** The bearer token a hosted engine may require; empty means none. */
  token?: string;
}

let configured: PolicyEngineConfig = {};

/**
 * Point every request at an engine from code rather than the environment —
 * a Worker reads its bindings and calls this once. A set value wins over
 * `HOTGAP_PE_URL` / `HOTGAP_PE_TOKEN`; an empty one defers to them.
 */
export function configurePolicyEngine(config: PolicyEngineConfig): void {
  configured = { ...config };
}

/** An environment variable on Node (or a runtime that populates process.env); undefined anywhere else. */
const envVar = (name: string): string | undefined =>
  typeof process !== "undefined" ? process.env?.[name]?.trim() || undefined : undefined;

/**
 * The endpoint every request goes to: the configured one, else `HOTGAP_PE_URL`
 * when it is set to a non-empty value, else the public API — so nothing
 * changes for anyone who sets neither, and the CLI, the pipeline, the Worker
 * and the contract suite all follow one switch because all four call through
 * here.
 *
 * `engine/` is a self-hosted stand-in for this endpoint; it runs a newer
 * policyengine-us than the hosted service, which is the point of setting the
 * variable (13 states' child-care subsidy variables exist only in the newer
 * model). Read on every call rather than captured at import, so a process can
 * set it before the first request.
 */
export function peUrl(): string {
  return configured.url?.trim() || envVar("HOTGAP_PE_URL") || PE_URL;
}

/** Headers every request carries: JSON, plus the bearer token a hosted engine may require (HOTGAP_PE_TOKEN). */
export function peHeaders(): Record<string, string> {
  const token = configured.token?.trim() || envVar("HOTGAP_PE_TOKEN");
  return token ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` } : { "Content-Type": "application/json" };
}

const DEFAULT_TIMEOUT_MS = 25_000;
// The service builds a reform for per-request parameters. Live probes took
// 34–39 s end to end; use the batch budget for these requests too.
const POLICY_TIMEOUT_MS = 90_000;

export type PolicyEngineErrorKind = "timeout" | "network" | "upstream" | "parse";

export class PolicyEngineError extends Error {
  constructor(readonly kind: PolicyEngineErrorKind, message: string, readonly status?: number) {
    super(message);
    this.name = "PolicyEngineError";
  }
}

export interface RequestOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Waits between attempts; one retry per entry. Default: no retries. */
  retryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

export interface CurveCache {
  get(key: string): Promise<CurveResponse | undefined> | CurveResponse | undefined;
  set(key: string, value: CurveResponse): Promise<void> | void;
}

export interface FetchCurveOptions extends RequestOptions {
  cache?: CurveCache;
  /** Explicit engine settings, identical for every piece of a spliced curve. */
  options?: CalculateOptions;
  /** Defaults to the assigned tax-unit amounts available in 2.294.0. */
  statePremiumAssistance?: boolean;
  /**
   * Whether to ask the endpoint for the state's modeled LIHEAP schedule
   * (liheap.ts). Left unset, a household that says it gets energy assistance
   * in one of those states triggers one cached probe for the variable.
   */
  liheap?: boolean;
  /**
   * Whether the endpoint counts its LIHEAP variables in
   * household_state_benefits. Left unset, the same household triggers one
   * cached probe (probeLiheapCounted); tests and fixtures set it explicitly.
   */
  liheapCounted?: boolean;
  /**
   * In-flight limit for the Massachusetts feedback loop's point requests.
   * Measured 2026-09-15 on fresh households (64 points): 49 s at 3, 27 s at
   * 6, 21 s at 10, 45 s at 15 as the API saturates. Default 8; a batch that
   * already runs several households at once should pass less.
   */
  resampleConcurrency?: number;
  /**
   * Derive weekly work hours from each earnings point at the state's minimum
   * wage (capped at 40) and scale the child-care bill and attendance by the
   * same hours fraction for every point below full-time minimum-wage pay.
   * Used by the archetype sweep (pipeline/src/run.ts); defaults to false so
   * live household evaluations keep the caller's own hours and care bill.
   */
  deriveHours?: boolean;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Run `worker` over `tasks` with at most `concurrency` in flight; order of completion is not preserved. */
export async function runQueue<T>(tasks: T[], concurrency: number, worker: (task: T) => Promise<void>): Promise<void> {
  let next = 0;
  async function pull(): Promise<void> {
    while (next < tasks.length) {
      const task = tasks[next++];
      await worker(task);
    }
  }
  const workers = Math.max(1, Math.min(concurrency, tasks.length));
  await Promise.all(Array.from({ length: workers }, pull));
}

async function requestOnce(fetchImpl: typeof fetch, payload: unknown, timeoutMs: number): Promise<{ body: unknown; modelVersion: string | null }> {
  let res: Response;
  try {
    res = await fetchImpl(peUrl(), {
      method: "POST",
      headers: peHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const { name, message } = e as Error;
    throw new PolicyEngineError(name === "AbortError" || name === "TimeoutError" ? "timeout" : "network", message);
  }
  if (res.status !== 200) {
    // A rejected payload comes back as { status: "error", message } — keep the message.
    const detail = await res.json().then((b) => (b as { message?: string })?.message, () => undefined);
    const hint = res.status === 401
      ? " (this engine wants a bearer token: set HOTGAP_PE_TOKEN)"
      : res.status === 403
        ? " (this endpoint refused the request: set HOTGAP_PE_URL to a self-hosted engine, or HOTGAP_PE_TOKEN if it requires one)"
        : "";
    throw new PolicyEngineError("upstream", `PolicyEngine responded ${res.status}${detail ? `: ${detail}` : ""}${hint}`, res.status);
  }
  const headerVersion = res.headers?.get("X-PolicyEngine-Version")?.trim() || null;
  try {
    return { body: await res.json(), modelVersion: headerVersion };
  } catch (e) {
    // The timeout signal also aborts the body stream, so a slow body lands here.
    const { name, message } = e as Error;
    if (name === "AbortError" || name === "TimeoutError") throw new PolicyEngineError("timeout", message);
    throw new PolicyEngineError("upstream", "PolicyEngine returned non-JSON", res.status);
  }
}

async function requestPEWithMeta(payload: unknown, opts: RequestOptions = {}): Promise<{ body: unknown; modelVersion: string | null }> {
  const { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, retryDelaysMs = [], sleep: wait = sleep } = opts;
  let lastError: PolicyEngineError | undefined;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      return await requestOnce(fetchImpl, payload, timeoutMs);
    } catch (e) {
      lastError = e as PolicyEngineError;
      // A 4xx means our payload is wrong; retrying cannot fix it.
      const ourFault = lastError.status !== undefined && lastError.status >= 400 && lastError.status < 500;
      if (ourFault || attempt >= retryDelaysMs.length) break;
      await wait(retryDelaysMs[attempt]);
    }
  }
  throw lastError;
}

/** POST a raw PolicyEngine payload and return the parsed JSON body. */
export async function requestPE(payload: unknown, opts: RequestOptions = {}): Promise<unknown> {
  return (await requestPEWithMeta(payload, opts)).body;
}

/** JSON with object keys sorted at every depth, so equal values serialize equally. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 of a string as lower-case hex, through Web Crypto — the same digest on Node, in a Worker and in a page. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stable key including the exact request, year, axis and effective overrides. */
export function curveCacheKey(
  answers: HouseholdAnswers,
  policy: PolicyOverrides = policyOverridesFor(answers),
  deriveHours = false,
  options: CalculateOptions = {},
  version: string | null = null,
  payload = buildPEPayload(answers),
): Promise<string> {
  // The payload includes the entire earnings axis. Starting pay only selects a point on it.
  // Offers and employee premiums are evaluated locally against this same curve.
  const { annualEarnings: _start, hasEmployerCoverage: _offer, employerPlanMonthly: _quote, ...household } = answers;
  return sha256Hex(canonical({ host: new URL(peUrl()).host, modelVersion: version, answers: household, payload, policy, deriveHours, options }));
}

/** Household request with HotGap's sourced parameter corrections. */
export function buildCurvePayload(answers: HouseholdAnswers, opts: PayloadOptions = {}) {
  const policy = policyOverridesFor(answers);
  return { ...buildPEPayload(answers, opts), ...(Object.keys(policy).length ? { policy } : {}) };
}

/** Multi-point non-axis household request with HotGap's sourced parameter corrections. */
export function buildMultiPointCurvePayload(answers: HouseholdAnswers, points: readonly PointOverride[], opts: PayloadOptions = {}) {
  const policy = policyOverridesFor(answers);
  return { ...buildMultiPointPayload(answers, points, opts), ...(Object.keys(policy).length ? { policy } : {}) };
}

function parseOrThrow(body: unknown, count: number, opts: FetchCurveOptions): CurvePoint[] {
  try {
    return parsePEResponse(body, count, opts);
  } catch (e) {
    if (e instanceof PEParseError) throw new PolicyEngineError("parse", e.message);
    throw e;
  }
}

function parseMultiPointOrThrow(body: unknown, earnings: readonly number[], opts: FetchCurveOptions): CurvePoint[] {
  try {
    return parseMultiPointResponse(body, earnings, opts);
  } catch (e) {
    if (e instanceof PEParseError) throw new PolicyEngineError("parse", e.message);
    throw e;
  }
}

/** Above substantial gainful activity: still disabled, no SSI pathway. */
const ABOVE_SGA: PayloadOptions = { ssiPathway: false };

/** Apply the same model inputs to axis, batch and resampled requests. */
const payloadOptionsOf = (opts: FetchCurveOptions): PayloadOptions =>
  ({ statePremiumAssistance: opts.statePremiumAssistance === true, options: opts.options, liheap: opts.liheap === true });

/**
 * The SSDI curve, spliced at substantial gainful activity.
 *
 * PolicyEngine has no SGA rule: given `social_security_disability`, it pays
 * the same benefit at every point on the earnings axis, so a single request
 * draws a household that keeps its disability check while earning $90,000.
 * Two requests — one with the benefit, one without — spliced at SGA_ANNUAL put
 * the real cash cliff on the curve: the whole check stops, in one step.
 *
 * This is the steady-state rule only. SSA's nine-month trial work period and
 * the 36-month extended period of eligibility mean a worker does not lose the
 * check the month they first cross SGA, and none of that timing is modeled
 * here — the curve answers "at this pay, eventually", not "next month".
 *
 * The "stopped" request drops `is_ssi_disabled` as well (ssiPathway: false).
 * The person is still disabled, but work at SGA bars a new disability finding,
 * so leaving the SSI flag on handed them SSI and SSI-linked Medicaid above
 * SGA that no such worker can get — an OH household at $22–24k was shown SSI
 * $1,438 and Medicaid $11,078 ending at $24k as a cliff that does not exist.
 */
// Above SGA the person is no longer receiving a disability benefit, and SNAP
// defines "disabled" by benefit receipt (7 CFR 271.2), so dropping the SSI
// pathway in the stopped request also removes the elderly-or-disabled
// household's uncapped excess shelter deduction and a state supplement like
// California's SSP. Verified live 2026-09-15 (CA family, $21k, rent $2,903):
// SNAP $13,214 → $8,972, other benefits $4,102 → $0. That is the rule, not a
// side effect, and it deepens the SGA cliff for a high-rent family.
async function fetchSplicedForSSDI(answers: HouseholdAnswers, axis: AxisSpec, opts: FetchCurveOptions): Promise<{ points: CurvePoint[]; modelVersion: string | null }> {
  const payloadOpts = payloadOptionsOf(opts);
  const [receiving, stopped] = await Promise.all([
    requestPEWithMeta(buildCurvePayload(answers, payloadOpts), opts),
    requestPEWithMeta(buildCurvePayload({ ...answers, ssdiMonthly: 0 }, { ...payloadOpts, ...ABOVE_SGA }), opts),
  ]);
  const withSSDI = parseOrThrow(receiving.body, axis.count, opts);
  const withoutSSDI = parseOrThrow(stopped.body, axis.count, opts);
  return {
    points: withSSDI.map((p, i) => (p.earnings <= SGA_ANNUAL ? p : withoutSSDI[i])),
    modelVersion: receiving.modelVersion ?? stopped.modelVersion,
  };
}

/** In-flight limit for batched Massachusetts TAFDC resampling when the caller sets none (FetchCurveOptions.resampleConcurrency). */
const RESAMPLE_CONCURRENCY = 8;
/** Maximum households packed into one multi-point MA TAFDC resample request (keeps each call ~10–15 s). */
const MA_RESAMPLE_BATCH_SIZE = 50;

/**
 * The policyengine-us release `peUrl()` serves, from the engine's /healthz
 * (engine/app.py), or null when the endpoint does not say: the public API
 * has no cheap version route (its metadata document is ~70 MB).
 */
export function modelVersion(opts: RequestOptions = {}): Promise<string | null> {
  // Once per endpoint per process — the hosted API's null included, since
  // neither answer changes within one.
  const endpoint = peUrl();
  let pending = modelVersionCache.get(endpoint);
  if (!pending) {
    pending = readModelVersion(opts);
    modelVersionCache.set(endpoint, pending);
  }
  return pending;
}

const modelVersionCache = new Map<string, Promise<string | null>>();

async function readModelVersion(opts: RequestOptions): Promise<string | null> {
  const { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = opts;
  const health = new URL(peUrl());
  health.pathname = "/healthz";
  health.search = "";
  try {
    const res = await fetchImpl(health, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { model?: string; version?: string };
    return body.model === "policyengine-us" && typeof body.version === "string" ? body.version : null;
  } catch {
    return null;
  }
}

const probeCache = new Map<string, Promise<boolean>>();

/**
 * One answer per endpoint and `question` per process. A failed probe is not
 * an answer: its rejection leaves the cache, so the next caller asks again.
 */
function probeOnce(question: string, ask: () => Promise<boolean>): Promise<boolean> {
  const key = `${question} ${peUrl()}`;
  let pending = probeCache.get(key);
  if (!pending) {
    pending = ask();
    pending.catch(() => probeCache.delete(key));
    probeCache.set(key, pending);
  }
  return pending;
}

type ProbeVars = Record<string, Record<string, unknown>>;

/** A one-person household in `state` with $0 of pay: the skeleton every endpoint probe forces one input onto. */
function bareHousehold(state: string, vars: { households?: ProbeVars; tax_units?: ProbeVars; spm_units?: ProbeVars } = {}): unknown {
  return {
    household: {
      people: { person: { age: { [YEAR]: 30 }, employment_income: { [YEAR]: 0 } } },
      households: { household: { members: ["person"], state_code: { [YEAR]: state }, ...vars.households } },
      tax_units: { tax_unit: { members: ["person"], ...vars.tax_units } },
      spm_units: { spm_unit: { members: ["person"], ...vars.spm_units } },
      families: { family: { members: ["person"] } },
      marital_units: { marital_unit: { members: ["person"] } },
    },
  };
}

/** What the endpoint reported for `variable` on the bare household's one `entity` instance. */
function readBack(body: unknown, entity: "households" | "spm_units", variable: string): unknown {
  const instance = entity === "households" ? "household" : "spm_unit";
  return (body as { result?: Record<string, Record<string, Record<string, Record<string, unknown>>>> }).result?.[entity]?.[instance]?.[variable]?.[YEAR];
}

/**
 * Whether `peUrl()` knows a variable on `entity`: a bare household asking for
 * it comes back 200, or 400 "Unrecognized household variable" from a model
 * that predates it (the hosted API lacks every state premium-assistance
 * variable; the engine has them all). One request per endpoint and
 * variable per process; a failed probe is retried next time.
 */
export function endpointHasVariable(entity: "tax_units" | "spm_units", variable: string, opts: RequestOptions = {}): Promise<boolean> {
  return probeOnce(variable, () =>
    requestPE(bareHousehold("CA", { [entity]: { [variable]: { [YEAR]: null } } }), opts).then(
      () => true,
      (e) => {
        if (e instanceof PolicyEngineError && e.status === 400 && /unrecognized/i.test(e.message)) return false;
        throw e;
      },
    ));
}

export const endpointHasTaxUnitVariable = (variable: string, opts: RequestOptions = {}): Promise<boolean> => endpointHasVariable("tax_units", variable, opts);

/** A forced input large enough that no real benefit can be mistaken for it when it is read back. */
export const PROBE_SENTINEL = 1_000_000;

/**
 * WORKAROUND — goes with parse.ts's `liheapCounted`. Does this endpoint count
 * its LIHEAP variables in `household_state_benefits`? None is on
 * gov.household.household_state_benefits today (docs/upstream/2026-09-16-
 * liheap-net-income-issue.md), so the answer is false everywhere, and this
 * reads it from the model rather than assuming it: force `ma_liheap` to the
 * sentinel on a bare Massachusetts household and see whether
 * household_state_benefits absorbs it. Verified on the droplet (2.6.2)
 * 2026-09-16: the sentinel comes back as itself and state benefits stay $0.
 * A model that lists the variable returns the sentinel there; parse.ts then
 * stops adding the amount, so the workaround retires itself per endpoint.
 */
export function probeLiheapCounted(opts: RequestOptions = {}): Promise<boolean> {
  return probeOnce("liheap counted", async () => {
    const body = await requestPE(liheapProbePayload(), opts);
    const stateBenefits = readBack(body, "households", "household_state_benefits");
    const served = readBack(body, "spm_units", "ma_liheap");
    if (typeof stateBenefits !== "number" || typeof served !== "number") {
      throw new PolicyEngineError("parse", "probe returned no LIHEAP aggregates");
    }
    // An ignored input would look exactly like an unlisted variable, so the
    // forced amount has to come back as itself before its absence means anything.
    if (served < PROBE_SENTINEL / 2) throw new PolicyEngineError("parse", "probe: forced ma_liheap was not read back");
    return stateBenefits > PROBE_SENTINEL / 2;
  });
}

export function liheapProbePayload(): unknown {
  return bareHousehold("MA", {
    households: { household_state_benefits: { [YEAR]: null } },
    spm_units: { ma_liheap: { [YEAR]: PROBE_SENTINEL } },
  });
}

/**
 * The model behind `peUrl()` as a sweep records it (data.ts ModelRecord):
 * its release from /healthz and the inclusion rule for this engine.
 */
export async function modelRecord(opts: RequestOptions = {}): Promise<ModelRecord> {
  return {
    endpoint: new URL(peUrl()).host,
    version: await modelVersion(opts),
    countsChildcareSubsidy: true,
  };
}

/**
 * WORKAROUND — remove when policyengine-us #9477 merges (then the corrected
 * grant equals the engine's own and this pass makes zero requests; delete
 * it, maTafdcResampleIndices, and MaTafdcInputs.engineUsedCorrectedGrant).
 *
 * Feed the corrected Massachusetts grant back to PolicyEngine so SNAP,
 * EAEDC, categorical eligibility and net income follow from it — no local
 * benefit math. Only the points whose grant differs from upstream's are
 * re-requested, packed into vectorized multi-point household batches
 * (`buildMultiPointCurvePayload`) so 30–50 points finish in one request
 * instead of timing out sequentially. A no-op once upstream's formula
 * matches the state's rules or when TANF take-up is off.
 */
async function fetchPartTimePoints(
  answers: HouseholdAnswers,
  partTime: readonly PointOverride[],
  opts: FetchCurveOptions,
): Promise<CurvePoint[]> {
  if (partTime.length === 0) return [];
  const payloadOpts = payloadOptionsOf(opts);
  const runBatch = async (batchAnswers: HouseholdAnswers, batchPoints: readonly PointOverride[], extraOpts: PayloadOptions = {}) => {
    if (batchPoints.length === 0) return [];
    const body = await requestPE(buildMultiPointCurvePayload(batchAnswers, batchPoints, { ...payloadOpts, ...extraOpts }), opts);
    return parseMultiPointOrThrow(body, batchPoints.map((p) => p.earnings), opts);
  };
  if (answers.ssdiMonthly <= 0) return runBatch(answers, partTime);
  const below = partTime.filter((p) => p.earnings <= SGA_ANNUAL);
  const above = partTime.filter((p) => p.earnings > SGA_ANNUAL);
  const [belowPts, abovePts] = await Promise.all([
    runBatch(answers, below),
    runBatch({ ...answers, ssdiMonthly: 0 }, above, ABOVE_SGA),
  ]);
  return [...belowPts, ...abovePts];
}

export async function resampleMaTafdc(answers: HouseholdAnswers, points: CurvePoint[], opts: FetchCurveOptions): Promise<CurvePoint[]> {
  const indices = maTafdcResampleIndices(answers, points);
  if (indices.length === 0) return points;
  const out = points.slice();
  const payloadOpts = payloadOptionsOf(opts);
  const toOverride = (i: number): PointOverride => {
    const p = points[i];
    const grant = maTafdcGrant(p.earnings, answers.spouseAnnualEarnings, p.maTafdc!);
    const hours = opts.deriveHours ? derivedHoursPerWeek(answers.state, p.earnings) : null;
    return {
      earnings: p.earnings,
      forcedSpmVars: { ma_tafdc: grant },
      ...(hours !== null && hours < DEFAULT_HOURS
        ? { youHoursPerWeek: hours, childcareFraction: hours / DEFAULT_HOURS }
        : {}),
    };
  };
  const batches: { indices: number[]; answers: HouseholdAnswers; extraOpts: PayloadOptions }[] = [];
  const pushChunks = (list: number[], batchAnswers: HouseholdAnswers, extraOpts: PayloadOptions = {}) => {
    for (let start = 0; start < list.length; start += MA_RESAMPLE_BATCH_SIZE) {
      batches.push({ indices: list.slice(start, start + MA_RESAMPLE_BATCH_SIZE), answers: batchAnswers, extraOpts });
    }
  };
  // Above SGA the spliced curve came from the no-SSDI request; match it,
  // SSI pathway and all, or the fed-back points contradict their neighbours.
  if (answers.ssdiMonthly <= 0) {
    pushChunks(indices, answers);
  } else {
    pushChunks(indices.filter((i) => points[i].earnings <= SGA_ANNUAL), answers);
    pushChunks(indices.filter((i) => points[i].earnings > SGA_ANNUAL), { ...answers, ssdiMonthly: 0 }, ABOVE_SGA);
  }
  await runQueue(batches, opts.resampleConcurrency ?? RESAMPLE_CONCURRENCY, async ({ indices: batchIndices, answers: batchAnswers, extraOpts }) => {
    const overrides = batchIndices.map(toOverride);
    const body = await requestPE(buildMultiPointCurvePayload(batchAnswers, overrides, { ...payloadOpts, ...extraOpts }), opts);
    const parsed = parseMultiPointOrThrow(body, overrides.map((o) => o.earnings), opts);
    batchIndices.forEach((idx, k) => {
      const point = parsed[k];
      out[idx] = { ...point, earnings: points[idx].earnings, maTafdc: { ...point.maTafdc!, engineUsedCorrectedGrant: true } };
    });
  });
  return out;
}

/** Full earnings sweep for one household, from PolicyEngine (or the cache). */
export async function fetchCurve(answers: HouseholdAnswers, opts: FetchCurveOptions = {}): Promise<CurveResponse> {
  const policy = policyOverridesFor(answers);
  const axis = axisSpec(answers);
  const requestOpts: FetchCurveOptions = {
    ...opts,
    timeoutMs: opts.timeoutMs ?? (Object.keys(policy).length ? POLICY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS),
  };
  requestOpts.statePremiumAssistance ??= statePremiumAssistanceFor(answers.state) !== null;
  // Only a household that says it gets energy assistance, in a state whose
  // schedule upstream models, has a LIHEAP variable to ask for — and only
  // then does it matter whether the model counts it.
  const liheap = answers.getsEnergyAssistance ? liheapUpstreamVariable(answers.state) : null;
  if (liheap && requestOpts.liheap === undefined) requestOpts.liheap = await endpointHasVariable("spm_units", liheap, requestOpts);
  if (liheap && requestOpts.liheap && requestOpts.liheapCounted === undefined) requestOpts.liheapCounted = await probeLiheapCounted(requestOpts);
  const payload = buildCurvePayload(answers, payloadOptionsOf(requestOpts));
  const probedVersion = opts.cache ? await modelVersion(requestOpts) : null;
  const key = opts.cache && await curveCacheKey(
    answers, policy, !!opts.deriveHours, opts.options, probedVersion, payload,
  );
  if (key && opts.cache) {
    const hit = await opts.cache.get(key);
    if (hit) return { ...hit, currentEarnings: answers.annualEarnings };
  }
  const partTime = requestOpts.deriveHours ? partTimePointsFor(answers, axis) : [];
  const fetchFullTime = (): Promise<{ points: CurvePoint[]; modelVersion: string | null }> => answers.ssdiMonthly > 0
    ? fetchSplicedForSSDI(answers, axis, requestOpts)
    : requestPEWithMeta(payload, requestOpts).then(({ body, modelVersion: headerVersion }) => ({
      points: parseOrThrow(body, axis.count, requestOpts),
      modelVersion: headerVersion,
    }));
  const [full, partTimePoints] = await Promise.all([
    fetchFullTime(),
    fetchPartTimePoints(answers, partTime, requestOpts),
  ]);
  const swept = partTimePoints.length > 0
    ? [...partTimePoints, ...full.points.slice(partTimePoints.length)]
    : full.points;
  const points = await resampleMaTafdc(answers, swept, requestOpts);
  const resolvedVersion = full.modelVersion ?? probedVersion;

  const curve: CurveResponse = {
    year: YEAR,
    currentEarnings: answers.annualEarnings,
    points,
    ...(resolvedVersion ? { modelVersion: resolvedVersion } : {}),
    evaluatedAt: new Date().toISOString().slice(0, 10),
  };
  if (key) await opts.cache?.set(key, curve);
  return curve;
}
