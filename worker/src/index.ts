// The HotGap Worker: /api/* in front of the static site. It evaluates a
// household with @hotgap/core against the hosted PolicyEngine so the page
// never carries the bearer token, the endpoint probes, the data tables or the
// calculation library — the page renders what this returns.
//
// Per request the Worker does O(household) validation, one canonical
// serialization for the cache key, and, on a cache miss, one PolicyEngine
// round trip per curve (two for an SSDI household, one more per point the
// Massachusetts feedback loop re-asks, and a second curve when an entitlement
// is turned off). The analysis itself is O(points × programs) and measured
// under 2 ms on a 151-point curve, well inside the free plan's 10 ms of CPU.
import {
  coded,
  configurePolicyEngine,
  evaluateHousehold,
  PolicyEngineError,
  provideData,
  validateAnswers,
  type ApiErrorBody,
  type ApiErrorCode,
  type Coded,
  type CurveCache,
  type CurveResponse,
  type HouseholdEvaluation,
  type StateFileJson,
} from "@hotgap/core";
import reach from "@hotgap/core/data/reach.json";
import smi from "@hotgap/core/data/smi.json";
import stateDefaults from "@hotgap/core/data/state-defaults.json";
import zip3State from "@hotgap/core/data/zip3-state.json";
import zip5County from "@hotgap/core/data/zip5-county.json";

// The five small tables core reads synchronously, bundled (about 940 KB raw
// against a 64 MiB limit) and provided once per isolate; smi.json (6 KB) is
// the LIHEAP boundary's state-median-income table (liheap.ts). The 51 state
// files (29 MB) are not bundled: the fallback fetches the one it needs from
// the static assets (loadStateFile below), and only when PolicyEngine has failed.
provideData({ "reach.json": reach, "smi.json": smi, "state-defaults.json": stateDefaults, "zip3-state.json": zip3State, "zip5-county.json": zip5County });

/** A live curve is a function of the answers and the model, not of the sweep, so a week is safe. */
const CACHE_TTL_S = 7 * 24 * 3600;
/** Per PolicyEngine request. The engine answers a plain curve in seconds; a policy-override curve took 34–39 s on the public API. */
const UPSTREAM_TIMEOUT_MS = 60_000;
/** Live evaluations one isolate will run at once; the rest are told to retry. The engine has two workers. */
const MAX_IN_FLIGHT = 4;
/** The Massachusetts feedback loop's point requests in flight (core's default is 8, sized for the public API). */
const RESAMPLE_CONCURRENCY = 2;
/** A household is a few hundred bytes of JSON; anything near this is not one. */
const MAX_BODY_BYTES = 16 * 1024;

/** Coarse operational outcome recorded to Workers Analytics Engine (never user inputs or PII). */
export type EvaluateOutcome =
  | "live"
  | "archetype"
  | "bad_input"
  | "payload_too_large"
  | "rate_limited"
  | "busy"
  | "upstream_timeout"
  | "upstream_error"
  | "internal";

export type CacheStatus = "hit" | "partial" | "miss" | "none";
export type EvaluateSurface = "" | "citizen" | "helper";

/** What the handler needs from its environment, so a test can hand it fakes. */
export interface Deps {
  fetchImpl: typeof fetch;
  /** The curve cache core consults inside fetchCurve; only live curves are ever stored. */
  cache: CurveCache;
  /** The committed sweep file for a state, for the fallback path only. */
  loadStateFile: (state: string) => Promise<StateFileJson | null>;
  /** Whether this client may evaluate now (the rate-limit binding; true when there is none). */
  allow: (clientKey: string) => Promise<boolean>;
  /** Privacy-safe operational metric sink (Workers Analytics Engine in production; omitted when unbound). */
  record?: (point: AnalyticsEngineDataPoint) => void;
  /** Clock for latency measurement (defaults to Date.now). */
  now?: () => number;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });

const error = (status: number, code: ApiErrorCode, detail?: string, headers?: Record<string, string>, message?: Coded): Response =>
  json(status, { error: code, ...(detail === undefined ? {} : { detail }), ...(message === undefined ? {} : { message }) } satisfies ApiErrorBody, headers);

// Live evaluations this isolate is running. A per-isolate bound, not a
// global one — Cloudflare runs many isolates — so it caps what one isolate
// can throw at the engine; the rate-limit binding is the per-client brake.
let inFlight = 0;

/** Derive coarse page surface from a same-origin Referer path only (never stores query strings or URLs). */
function surfaceFromReferer(req: Request): EvaluateSurface {
  const ref = req.headers.get("referer");
  if (!ref) return "";
  try {
    const refUrl = new URL(ref);
    const reqUrl = new URL(req.url);
    if (refUrl.origin !== reqUrl.origin) return "";
    const pathname = refUrl.pathname.replace(/\/+$/, "") || "/";
    if (pathname === "/" || pathname === "/index.html") return "citizen";
    if (pathname === "/caseworker" || pathname === "/caseworker.html") return "helper";
  } catch { /* ignore malformed referer */ }
  return "";
}

async function evaluate(req: Request, deps: Deps): Promise<Response> {
  const now = deps.now ?? Date.now;
  const started = now();
  const surface = surfaceFromReferer(req);
  const cfColo = (req as Request & { cf?: { colo?: unknown } }).cf?.colo;
  const colo = typeof cfColo === "string" ? cfColo : "";
  let cacheHits = 0;
  let cacheMisses = 0;
  let upstreamFetches = 0;
  let active: number | undefined;

  const cacheStatus = (): CacheStatus =>
    cacheHits > 0 && cacheMisses === 0 ? "hit"
    : cacheHits > 0 && cacheMisses > 0 ? "partial"
    : cacheMisses > 0 ? "miss"
    : "none";

  // Fixed positional schema for dataset `hotgap_evaluate`:
  //   index1  = validated 2-letter USPS state code (or "unknown")
  //   blob1   = outcome ("live" | "archetype" | ApiErrorCode)
  //   blob2   = validated 2-letter USPS state code (or "")
  //   blob3   = cacheStatus ("hit" | "partial" | "miss" | "none")
  //   blob4   = Cloudflare PoP IATA code (request.cf.colo, or "")
  //   blob5   = surface ("citizen" | "helper" | "")
  //   double1 = HTTP status code
  //   double2 = end-to-end duration in ms
  //   double3 = PolicyEngine upstream HTTP fetch count
  //   double4 = isolate in-flight evaluation count
  const emit = (status: number, outcome: EvaluateOutcome, state = "") => {
    if (!deps.record) return;
    try {
      deps.record({
        indexes: [state || "unknown"],
        blobs: [outcome, state, cacheStatus(), colo, surface],
        doubles: [status, Math.max(0, now() - started), upstreamFetches, active ?? inFlight],
      });
    } catch {
      // Analytics must never break an evaluation response.
    }
  };

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    emit(413, "payload_too_large");
    return error(413, "payload_too_large");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    emit(413, "payload_too_large");
    return error(413, "payload_too_large");
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    const { message: m, text } = coded("api.invalidJson");
    emit(400, "bad_input");
    return error(400, "bad_input", text, undefined, m);
  }
  const v = validateAnswers(input);
  if (!v.ok) {
    emit(400, "bad_input");
    return error(400, "bad_input", v.detail, undefined, v.message);
  }

  const state = v.value.state;
  const client = req.headers.get("cf-connecting-ip") ?? "anonymous";
  if (!(await deps.allow(client))) {
    emit(429, "rate_limited", state);
    return error(429, "rate_limited", undefined, { "Retry-After": "60" });
  }
  if (inFlight >= MAX_IN_FLIGHT) {
    emit(503, "busy", state);
    return error(503, "busy", undefined, { "Retry-After": "5" });
  }

  inFlight++;
  active = inFlight;
  const countedCache: CurveCache = {
    async get(key) {
      const hit = await deps.cache.get(key);
      if (hit) cacheHits++;
      else cacheMisses++;
      return hit;
    },
    set: (key, curve) => deps.cache.set(key, curve),
  };
  const countedFetch: typeof fetch = (...args) => {
    upstreamFetches++;
    return deps.fetchImpl(...args);
  };
  try {
    const evaluation: HouseholdEvaluation = await evaluateHousehold(v.value, {
      fetchImpl: countedFetch,
      cache: countedCache,
      loadStateFile: deps.loadStateFile,
      timeoutMs: UPSTREAM_TIMEOUT_MS,
      resampleConcurrency: RESAMPLE_CONCURRENCY,
    });
    const res = json(200, evaluation);
    emit(200, evaluation.source, state);
    return res;
  } catch (e) {
    // Only reached when the archetype fallback could not answer either (no
    // swept curve for this household's shape, or no state file). The answers
    // are never logged.
    if (e instanceof PolicyEngineError) {
      console.error(JSON.stringify({ event: "upstream_failed", kind: e.kind, status: e.status ?? null, message: e.message }));
      const timeout = e.kind === "timeout";
      emit(timeout ? 504 : 502, timeout ? "upstream_timeout" : "upstream_error", state);
      return timeout ? error(504, "upstream_timeout", e.message) : error(502, "upstream_error", e.message);
    }
    console.error(JSON.stringify({ event: "evaluate_failed", message: e instanceof Error ? e.message : String(e) }));
    emit(500, "internal", state);
    return error(500, "internal");
  } finally {
    inFlight--;
  }
}

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  const { pathname } = new URL(req.url);
  if (pathname === "/api/health") {
    return req.method === "GET" ? json(200, { ok: true }) : error(405, "method_not_allowed", undefined, { Allow: "GET" });
  }
  if (pathname === "/api/evaluate") {
    return req.method === "POST" ? evaluate(req, deps) : error(405, "method_not_allowed", undefined, { Allow: "POST" });
  }
  return error(404, "not_found");
}

// Core includes the endpoint host, release and engine options in the digest.
const cacheUrl = (key: string) => `https://cache.hotgap.invalid/curve/${key}`;

/** Core's CurveCache over the Cache API: a stored curve is a JSON response with the TTL as its max-age. */
export function curveCache(cache: Cache, waitUntil: (p: Promise<unknown>) => void): CurveCache {
  return {
    async get(key) {
      const hit = await cache.match(cacheUrl(key));
      return hit ? ((await hit.json()) as CurveResponse) : undefined;
    },
    async set(key, curve) {
      const stored = new Response(JSON.stringify(curve), {
        headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CACHE_TTL_S}` },
      });
      waitUntil(cache.put(cacheUrl(key), stored));
    },
  };
}

/** The per-client budget the rate-limit binding enforces (wrangler.toml), and the stand-in's. */
const RATE_LIMIT = { limit: 20, periodMs: 60_000 };

/**
 * A per-isolate, per-client counter for a deployment whose plan has no
 * rate-limit binding: a fixed window per key, expired windows swept on
 * every call, so the map holds at most one entry per client seen in the
 * last minute in this isolate. Weaker than the binding — an isolate is not
 * a location — but the same brake on a loop.
 */
export function localRateLimiter({ limit, periodMs } = RATE_LIMIT, now: () => number = Date.now): (key: string) => Promise<boolean> {
  const windows = new Map<string, { since: number; count: number }>();
  return async (key) => {
    const t = now();
    for (const [k, w] of windows) if (t - w.since >= periodMs) windows.delete(k);
    const w = windows.get(key) ?? { since: t, count: 0 };
    windows.set(key, w);
    return ++w.count <= limit;
  };
}
const fallbackLimiter = localRateLimiter();

/** The two secrets (`wrangler secret put`, or worker/.dev.vars locally). Not in wrangler.toml, so not in the generated Env. */
type Secrets = { HOTGAP_PE_URL?: string; HOTGAP_PE_TOKEN?: string };

/**
 * Which brake this deployment has: the rate-limit binding when the plan
 * provides it, the in-isolate counter otherwise — or none, when
 * HOTGAP_RATE_LIMIT_OFF is "1". That var exists for the proofs only: three
 * Playwright specs back to back trip the 20-a-minute budget against
 * `wrangler dev`, so app/playwright.config.ts passes it on the command line
 * (`--var HOTGAP_RATE_LIMIT_OFF:1`). It is never in wrangler.toml and never
 * a deployed var; a deploy that carried it would run with no brake at all.
 */
export function rateLimiterFor(env: { RATE_LIMIT?: Pick<RateLimit, "limit">; HOTGAP_RATE_LIMIT_OFF?: string }, fallback = fallbackLimiter): (key: string) => Promise<boolean> {
  if (env.HOTGAP_RATE_LIMIT_OFF === "1") return async () => true;
  const binding = env.RATE_LIMIT;
  return binding ? async (key) => (await binding.limit({ key })).success : fallback;
}

/** Non-blocking Analytics Engine sink that swallows binding errors so metrics never fail a request. */
export function analyticsRecorderFor(env: { ANALYTICS?: Pick<AnalyticsEngineDataset, "writeDataPoint"> }): ((point: AnalyticsEngineDataPoint) => void) | undefined {
  const binding = env.ANALYTICS;
  if (!binding) return undefined;
  return (point) => {
    try {
      binding.writeDataPoint(point);
    } catch {
      // Analytics must never break an evaluation response.
    }
  };
}

export default {
  async fetch(req: Request, env: Env & Secrets & { HOTGAP_RATE_LIMIT_OFF?: string }, ctx: ExecutionContext): Promise<Response> {
    // Secrets are bindings, not config; an unset pair leaves core on the public API.
    configurePolicyEngine({ url: env.HOTGAP_PE_URL, token: env.HOTGAP_PE_TOKEN });
    // Bound, because workerd's fetch checks its receiver and a bare reference
    // invoked later throws "Illegal invocation".
    const fetchImpl = fetch.bind(globalThis);
    return handleRequest(req, {
      fetchImpl,
      cache: curveCache(caches.default, (p) => ctx.waitUntil(p)),
      loadStateFile: async (state) => {
        const res = await env.ASSETS.fetch(new URL(`/data/states/${state}.json`, req.url));
        return res.ok ? ((await res.json()) as StateFileJson) : null;
      },
      allow: rateLimiterFor(env),
      record: analyticsRecorderFor(env),
    });
  },
} satisfies ExportedHandler<Env>;
