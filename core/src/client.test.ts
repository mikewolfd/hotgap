import { readFileSync } from "node:fs";
import { afterEach, describe, it, expect } from "vitest";
import { canonical, childcareSubsidyProbePayload, configurePolicyEngine, curveCacheKey, endpointHasTaxUnitVariable, fetchCurve, PROBE_SENTINEL, liheapProbePayload, maTafdcProbePayload, modelRecord, PE_URL, peHeaders, peUrl, PolicyEngineError, probeChildcareSubsidyCounted, probeLiheapCounted, probeMaTafdcDoubleCount, requestPE, resampleMaTafdc, type CurveCache } from "./client.js";
import { correctMaTafdc, maTafdcGrant, maTafdcResampleIndices } from "./maTafdc.js";
import { parsePEResponse } from "./parse.js";
import { SGA_ANNUAL } from "./policyYear.js";
import { answersWith, peBody, respond } from "./testing.js";
import { axisSpec, buildPEPayload } from "./translate.js";
import type { CurveResponse } from "./types.js";

const noopSleep = async () => {};

const answers = answersWith();

const axis = axisSpec(answers);
const body = peBody(axis);

async function kindOf(p: Promise<unknown>): Promise<string> {
  try { await p; return "ok"; } catch (e) { return e instanceof PolicyEngineError ? e.kind : "other"; }
}

describe("fetchCurve", () => {
  it("returns a CurveResponse for valid answers, one point per axis step", async () => {
    const curve = await fetchCurve(answers, { fetchImpl: respond(() => new Response(body, { status: 200 })) });
    expect(curve.points).toHaveLength(axis.count);
    expect(curve.points[curve.points.length - 1].earnings).toBe(axis.max);
    expect(curve.year).toBe("2026");
    expect(curve.currentEarnings).toBe(30000);
  });

  it("classifies failures: upstream status, PE error JSON, timeout, network", async () => {
    expect(await kindOf(fetchCurve(answers, { fetchImpl: respond(() => new Response("boom", { status: 500 })) }))).toBe("upstream");
    expect(await kindOf(fetchCurve(answers, { fetchImpl: respond(() => new Response(JSON.stringify({ status: "error", message: "bad variable" }), { status: 200 })) }))).toBe("parse");
    expect(await kindOf(fetchCurve(answers, { fetchImpl: respond(() => { throw new DOMException("timeout", "TimeoutError"); }) }))).toBe("timeout");
    expect(await kindOf(fetchCurve(answers, { fetchImpl: respond(() => { throw new TypeError("fetch failed"); }) }))).toBe("network");
  });

  it("serves the second identical request from the cache without refetching", async () => {
    let calls = 0;
    const store = new Map<string, CurveResponse>();
    const cache: CurveCache = { get: (k) => store.get(k), set: (k, c) => void store.set(k, c) };
    const fetchImpl = respond(() => { calls++; return new Response(body, { status: 200 }); });
    await fetchCurve(answers, { fetchImpl, cache });
    const again = await fetchCurve(answers, { fetchImpl, cache });
    expect(calls).toBe(1);
    expect(again.points).toHaveLength(axis.count);
  });

  it("splices two SSDI requests at substantial gainful activity", async () => {
    // PolicyEngine pays a disability benefit at every earnings level; SSA stops
    // it above SGA. fetchCurve therefore asks twice — once with
    // social_security_disability set, once without — and takes points at or
    // below SGA_ANNUAL from the first and the rest from the second.
    const withSSDI = answersWith({ ssdiMonthly: 1500 });
    const payloads: string[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      payloads.push(init.body);
      const sendsSSDI = init.body.includes("social_security_disability");
      return new Response(peBody(axis, sendsSSDI ? 18000 : 0), { status: 200 });
    }) as unknown as typeof fetch;

    const curve = await fetchCurve(withSSDI, { fetchImpl });
    expect(payloads).toHaveLength(2);
    expect(payloads.filter((p) => p.includes("social_security_disability"))).toHaveLength(1);

    const below = curve.points.filter((p) => p.earnings <= SGA_ANNUAL);
    const above = curve.points.filter((p) => p.earnings > SGA_ANNUAL);
    expect(below.every((p) => p.otherBenefits === 18000)).toBe(true);
    expect(above.every((p) => p.otherBenefits === 0)).toBe(true);
    // The whole check stops in one step: a real cash cliff, not a taper.
    expect(below[below.length - 1].netIncome - above[0].netIncome).toBe(18000);
    expect(SGA_ANNUAL).toBe(20280);
  });

  it("keeps the person disabled but off the SSI pathway in the above-SGA request", async () => {
    // Work at substantial gainful activity bars a new disability finding, so a
    // person who kept `is_ssi_disabled` above SGA was granted SSI and
    // SSI-linked Medicaid they could never get — OH at $22–24k showed SSI
    // $1,438 and Medicaid $11,078 ending at $24k as a cliff that is not real.
    const disabled = answersWith({ youDisabled: true, ssdiMonthly: 1500 });
    const payloads: string[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      payloads.push(init.body);
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    await fetchCurve(disabled, { fetchImpl });

    const [receiving, stopped] = ["", "!"].map((want) =>
      JSON.parse(payloads.find((p) => (p.includes("social_security_disability") ? "" : "!") === want)!));
    expect(receiving.household.people.you.is_ssi_disabled["2026"]).toBe(true);
    expect(stopped.household.people.you.is_disabled["2026"]).toBe(true);
    expect(stopped.household.people.you.is_ssi_disabled).toBeUndefined();
    // …and nothing else moved between the two requests.
    delete receiving.household.people.you.is_ssi_disabled;
    delete receiving.household.people.you.social_security_disability;
    expect(stopped).toEqual(receiving);
  });

  it("makes one request when there is no SSDI", async () => {
    let calls = 0;
    const fetchImpl = respond(() => { calls++; return new Response(body, { status: 200 }); });
    await fetchCurve(answers, { fetchImpl });
    expect(calls).toBe(1);
  });
});

describe("curveCacheKey", () => {
  it("ignores key order and changes with any answer", async () => {
    const reordered = Object.fromEntries(Object.entries(answers).reverse()) as typeof answers;
    expect(await curveCacheKey(reordered)).toBe(await curveCacheKey(answers));
    expect(await curveCacheKey({ ...answers, annualEarnings: 30001 })).not.toBe(await curveCacheKey(answers));
  });
  it("is a SHA-256 hex digest, the same one node:crypto would give", async () => {
    const { createHash } = await import("node:crypto");
    const text = canonical({ answers, payload: buildPEPayload(answers), policy: {} });
    expect(await curveCacheKey(answers, {})).toBe(createHash("sha256").update(text).digest("hex"));
  });
});

describe("configurePolicyEngine", () => {
  afterEach(() => configurePolicyEngine({}));
  it("wins over the environment, and an empty value defers to it", () => {
    process.env.HOTGAP_PE_URL = "https://env.example/us/calculate";
    process.env.HOTGAP_PE_TOKEN = "from-env";
    try {
      configurePolicyEngine({ url: "https://set.example/us/calculate", token: "from-config" });
      expect(peUrl()).toBe("https://set.example/us/calculate");
      expect(peHeaders().Authorization).toBe("Bearer from-config");
      configurePolicyEngine({ url: "", token: " " });
      expect(peUrl()).toBe("https://env.example/us/calculate");
      expect(peHeaders().Authorization).toBe("Bearer from-env");
    } finally {
      delete process.env.HOTGAP_PE_URL;
      delete process.env.HOTGAP_PE_TOKEN;
    }
    expect(peUrl()).toBe(PE_URL);
    expect(peHeaders()).toEqual({ "Content-Type": "application/json" });
  });
});

describe("requestPE retries", () => {
  it("retries with the given delays, succeeding on the last try", async () => {
    let calls = 0;
    const fetchImpl = respond(() => {
      calls++;
      return calls < 3 ? new Response("", { status: 500 }) : new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const sleeps: number[] = [];
    const body = await requestPE({ household: {} }, { fetchImpl, retryDelaysMs: [2000, 8000], sleep: async (ms) => { sleeps.push(ms); } });
    expect(calls).toBe(3);
    expect(sleeps).toEqual([2000, 8000]);
    expect(body).toEqual({ ok: true });
  });

  it("does not retry a 4xx, and keeps PolicyEngine's message", async () => {
    let calls = 0;
    const fetchImpl = respond(() => { calls++; return new Response(JSON.stringify({ status: "error", message: "Household variable `rent` belongs on `people`" }), { status: 400 }); });
    const err = (await requestPE({}, { fetchImpl, retryDelaysMs: [1, 1], sleep: noopSleep }).catch((e) => e)) as PolicyEngineError;
    expect(err).toBeInstanceOf(PolicyEngineError);
    expect(err.status).toBe(400);
    expect(err.message).toContain("belongs on `people`");
    expect(calls).toBe(1);
  });

  it("throws the last error after exhausting all attempts, and does not retry by default", async () => {
    let calls = 0;
    const fetchImpl = respond(() => { calls++; return new Response("", { status: 500 }); });
    await expect(requestPE({}, { fetchImpl, retryDelaysMs: [1, 1], sleep: noopSleep })).rejects.toBeInstanceOf(PolicyEngineError);
    expect(calls).toBe(3);
    calls = 0;
    await expect(requestPE({}, { fetchImpl })).rejects.toBeInstanceOf(PolicyEngineError);
    expect(calls).toBe(1);
  });
});

describe("Massachusetts TAFDC feedback loop", () => {
  // A real 11-point response ($24k–$34k) for a one-earner couple with children
  // aged 1, 4 and 9, carrying every ma_tafdc_* input: policyengine-us 2.5.0
  // from the self-hosted engine, and the same household from the public API's
  // 1.764.6, which still double-counted TAFDC (fixtures/README.md).
  const loadMa = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8"));
  const maFixture = loadMa("pe-ma-married-3kids-11.json");
  const maDoubled = loadMa("pe-ma-married-3kids-11.public-1.764.6.json");
  const maAnswers = answersWith({ state: "MA", married: true, spouseAge: 30, childAges: [1, 4, 9], childDisabled: [false, false, false], annualEarnings: 26000 });
  const maPoints = parsePEResponse(maFixture, 11);
  const YEAR = "2026";
  /** The 11-point fixture stretched to `count` points by repeating its last point. */
  const stretchTo = (v: unknown, count: number): unknown =>
    Array.isArray(v) && v.length === 11 ? Array.from({ length: count }, (_, i) => v[Math.min(i, 10)]) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).map(([a, b]) => [a, stretchTo(b, count)])) : v;

  // A fake PolicyEngine: for a forced-grant point request, answer with the
  // fixture's point at that earnings, the grant as forced, and SNAP raised by
  // $1,000 so the test can see the engine's answer land in the curve.
  function pointBody(payload: any): string {
    const axis = payload.household.axes[0][0];
    const forced = payload.household.spm_units.spm_unit.ma_tafdc[YEAR] as number;
    const k = Math.round((axis.min - 24000) / 1000);
    const pick = (v: unknown): unknown =>
      Array.isArray(v) && v.length === 11 ? [v[k], v[k]] : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).map(([a, b]) => [a, pick(b)])) : v;
    const body = pick(maFixture) as any;
    body.result.axes = payload.household.axes;
    const spm = Object.values(body.result.spm_units)[0] as any;
    spm.ma_tafdc[YEAR] = [forced, forced];
    spm.tanf[YEAR] = [forced, forced];
    spm.snap[YEAR] = spm.snap[YEAR].map((x: number) => x + 1000);
    (Object.values(body.result.households)[0] as any).household_state_benefits[YEAR] = [forced, forced];
    return JSON.stringify(body);
  }

  it("re-requests only the points whose corrected grant differs, forcing that grant, and splices the engine's answer back", async () => {
    const requests: any[] = [];
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const payload = JSON.parse(init!.body as string);
      requests.push(payload);
      return new Response(pointBody(payload), { status: 200 });
    }) as unknown as typeof fetch;

    const expected = maTafdcResampleIndices(maAnswers, maPoints);
    expect(expected.length).toBeGreaterThan(0);
    const out = await resampleMaTafdc(maAnswers, maPoints, { fetchImpl });

    expect(requests.map((r) => r.household.axes[0][0].min).sort((a, b) => a - b)).toEqual(expected.map((i) => maPoints[i].earnings));
    for (const r of requests) {
      const earnings = r.household.axes[0][0].min;
      const i = maPoints.findIndex((p) => p.earnings === earnings);
      expect(r.household.axes[0][0].count).toBe(2);
      expect(r.household.people.you.employment_income).toBeUndefined(); // the axis carries earnings
      expect(r.household.spm_units.spm_unit.ma_tafdc[YEAR]).toBe(maTafdcGrant(earnings, 0, maPoints[i].maTafdc!));
    }
    for (const i of expected) {
      expect(out[i].earnings).toBe(maPoints[i].earnings);
      expect(out[i].programs.snap).toBe(maPoints[i].programs.snap + 1000);
      expect(out[i].programs.tanf).toBe(maTafdcGrant(maPoints[i].earnings, 0, maPoints[i].maTafdc!));
      expect(out[i].maTafdc?.engineUsedCorrectedGrant).toBe(true);
    }
    for (let i = 0; i < maPoints.length; i++) if (!expected.includes(i)) expect(out[i]).toBe(maPoints[i]);

    // Fed-back points need no second pass, and the correction now says so.
    expect(maTafdcResampleIndices(maAnswers, out)).toEqual([]);
    expect(correctMaTafdc(maAnswers, maPoints).correction?.linkedBenefitsRecomputed).toBe(false);
    expect(correctMaTafdc(maAnswers, out).correction).toMatchObject({ status: "applied", linkedBenefitsRecomputed: true, message: expect.stringContaining("recomputed") });
  });

  it("does not feed back a point whose grant differs by $100 or less", () => {
    const small = maPoints.map((p) => ({ ...p, programs: { ...p.programs, tanf: maTafdcGrant(p.earnings, 0, p.maTafdc!) + 100 } }));
    expect(maTafdcResampleIndices(maAnswers, small)).toEqual([]);
    const big = maPoints.map((p) => ({ ...p, programs: { ...p.programs, tanf: maTafdcGrant(p.earnings, 0, p.maTafdc!) + 101 } }));
    expect(maTafdcResampleIndices(maAnswers, big)).toHaveLength(maPoints.length);
  });

  it("fetchCurve runs the loop for a Massachusetts household with children and stores the flag", async () => {
    const axis = axisSpec(maAnswers);
    const stretch = (v: unknown) => stretchTo(v, axis.count);
    let pointRequests = 0;
    let probes = 0;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const payload = JSON.parse(init!.body as string);
      // The ConnectorCare variable probe (statePremiumAssistance.ts): a bare
      // household asking for `ma_connector_care`; "unrecognized" stands the
      // request down, and this test is about the TAFDC loop.
      if (payload.household.tax_units.tax_unit?.ma_connector_care) return new Response(JSON.stringify({ status: "error", message: "Unrecognized household variable `ma_connector_care`" }), { status: 400 });
      if (!payload.household.axes) { probes++; return new Response(probeBody(PROBE_SENTINEL), { status: 200 }); }
      if (payload.household.axes[0][0].count === 2) { pointRequests++; return new Response(pointBody({ household: { ...payload.household, axes: [[{ ...payload.household.axes[0][0], min: 24000 + (payload.household.axes[0][0].min % 11000) }]] } }).replace(/"min":24000/, `"min":${payload.household.axes[0][0].min}`), { status: 200 }); }
      const body = stretch(maFixture) as any;
      body.result.axes = [[{ name: "employment_income", min: 0, max: axis.max, count: axis.count, period: YEAR }]];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;

    const curve = await fetchCurve(maAnswers, { fetchImpl });
    const swept = parsePEResponse(JSON.parse(JSON.stringify(stretch(maFixture))).result ? (() => { const b = stretch(maFixture) as any; b.result.axes = [[{ name: "employment_income", min: 0, max: axis.max, count: axis.count, period: YEAR }]]; return b; })() : null, axis.count);
    const expected = maTafdcResampleIndices(maAnswers, swept);
    expect(pointRequests).toBe(expected.length);
    expect(probes).toBe(1);
    expect(curve.points).toHaveLength(axis.count);
    for (const i of expected) expect(curve.points[i].maTafdc?.engineUsedCorrectedGrant).toBe(true);
    expect(curve.points.filter((p) => p.maTafdc?.engineUsedCorrectedGrant).length).toBe(expected.length);
  });

  /** What an endpoint returns for the probe when household_state_benefits holds `stateBenefits`. */
  function probeBody(stateBenefits: number, benefits = PROBE_SENTINEL + stateBenefits): string {
    return JSON.stringify({ status: "ok", message: null, result: { households: { household: { household_state_benefits: { [YEAR]: stateBenefits }, household_benefits: { [YEAR]: benefits } } } } });
  }
  /** A fetch that answers the probe with `stateBenefits` under a distinct endpoint, so the per-endpoint cache starts empty. */
  function probeFetch(stateBenefits: number, endpoint: string) {
    process.env.HOTGAP_PE_URL = endpoint;
    let calls = 0;
    const fetchImpl = (async () => { calls++; return new Response(probeBody(stateBenefits), { status: 200 }); }) as unknown as typeof fetch;
    return { fetchImpl, calls: () => calls };
  }

  it("probe: the sentinel is forced on a bare Massachusetts household and read back from household_state_benefits", async () => {
    const payload = maTafdcProbePayload() as any;
    expect(payload.household.households.household.state_code[YEAR]).toBe("MA");
    expect(payload.household.spm_units.spm_unit.ma_tafdc[YEAR]).toBe(PROBE_SENTINEL);
    expect(payload.household.axes).toBeUndefined();
    const doubled = probeFetch(PROBE_SENTINEL - 0.06, "https://double.example/us/calculate");
    const fixed = probeFetch(3_120, "https://fixed.example/us/calculate");
    try {
      process.env.HOTGAP_PE_URL = "https://double.example/us/calculate";
      expect(await probeMaTafdcDoubleCount({ fetchImpl: doubled.fetchImpl })).toBe(true);
      expect(await probeMaTafdcDoubleCount({ fetchImpl: doubled.fetchImpl })).toBe(true);
      expect(doubled.calls()).toBe(1); // cached per endpoint
      process.env.HOTGAP_PE_URL = "https://fixed.example/us/calculate";
      expect(await probeMaTafdcDoubleCount({ fetchImpl: fixed.fetchImpl })).toBe(false);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("sends a bearer token from HOTGAP_PE_TOKEN, and explains a 401 without one", async () => {
    let headers: Record<string, string> | undefined;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => { headers = init!.headers as Record<string, string>; return new Response(JSON.stringify({ status: "ok", result: {} }), { status: 200 }); }) as unknown as typeof fetch;
    try {
      process.env.HOTGAP_PE_TOKEN = "s3cret";
      await requestPE({ household: {} }, { fetchImpl });
      expect(headers).toEqual({ "Content-Type": "application/json", Authorization: "Bearer s3cret" });
      delete process.env.HOTGAP_PE_TOKEN;
      await requestPE({ household: {} }, { fetchImpl });
      expect(headers).toEqual({ "Content-Type": "application/json" });
      const denied = (async () => new Response(JSON.stringify({ status: "error", message: "Missing or invalid bearer token." }), { status: 401 })) as unknown as typeof fetch;
      await expect(requestPE({ household: {} }, { fetchImpl: denied })).rejects.toThrow(/401.*HOTGAP_PE_TOKEN/);
      const forbidden = (async () => new Response("Forbidden", { status: 403 })) as unknown as typeof fetch;
      await expect(requestPE({ household: {} }, { fetchImpl: forbidden })).rejects.toThrow(/403.*HOTGAP_PE_URL/);
    } finally {
      delete process.env.HOTGAP_PE_TOKEN;
    }
  });

  it("variable probe: 200 means the endpoint has it, a 400 'unrecognized' means it does not, anything else is an error and not cached", async () => {
    let calls = 0;
    const answers = [
      new Response(JSON.stringify({ status: "ok", result: {} }), { status: 200 }),
      new Response(JSON.stringify({ status: "error", message: "Unrecognized calculate input(s): Unrecognized household variable `x`" }), { status: 400 }),
      new Response("", { status: 503 }),
      new Response(JSON.stringify({ status: "ok", result: {} }), { status: 200 }),
    ];
    const fetchImpl = (async () => answers[calls++]) as unknown as typeof fetch;
    try {
      process.env.HOTGAP_PE_URL = "https://has.example/us/calculate";
      expect(await endpointHasTaxUnitVariable("assigned_ca_premium_subsidy", { fetchImpl })).toBe(true);
      expect(await endpointHasTaxUnitVariable("assigned_ca_premium_subsidy", { fetchImpl })).toBe(true); // cached
      process.env.HOTGAP_PE_URL = "https://lacks.example/us/calculate";
      expect(await endpointHasTaxUnitVariable("assigned_ca_premium_subsidy", { fetchImpl })).toBe(false);
      process.env.HOTGAP_PE_URL = "https://down.example/us/calculate";
      await expect(endpointHasTaxUnitVariable("assigned_ca_premium_subsidy", { fetchImpl })).rejects.toBeInstanceOf(PolicyEngineError);
      expect(await endpointHasTaxUnitVariable("assigned_ca_premium_subsidy", { fetchImpl })).toBe(true); // retried, not cached
      expect(calls).toBe(4);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("probe: a failed or ignored probe is an error, not an answer, and is not cached", async () => {
    process.env.HOTGAP_PE_URL = "https://flaky.example/us/calculate";
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls === 1) return new Response("{}", { status: 502 });
      if (calls === 2) return new Response("{}", { status: 200 });
      return new Response(probeBody(0, 0), { status: 200 }); // sentinel never reached household_benefits
    }) as unknown as typeof fetch;
    try {
      await expect(probeMaTafdcDoubleCount({ fetchImpl })).rejects.toBeInstanceOf(PolicyEngineError);
      await expect(probeMaTafdcDoubleCount({ fetchImpl })).rejects.toThrow(/no household benefit aggregates/);
      await expect(probeMaTafdcDoubleCount({ fetchImpl })).rejects.toThrow(/did not reach household_benefits/);
      expect(calls).toBe(3);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("a fixed model leaves no duplicate to remove, and an explicit option skips the probe", async () => {
    // The double-counting body parsed both ways: the probe's answer decides
    // whether the overlap is taken out.
    const withDuplicate = parsePEResponse(maDoubled, 11, { maTafdcDoubleCounted: true });
    const without = parsePEResponse(maDoubled, 11, { maTafdcDoubleCounted: false });
    expect(withDuplicate.some((p) => p.maTafdc!.duplicatedTanf > 0)).toBe(true);
    expect(without.every((p) => p.maTafdc!.duplicatedTanf === 0)).toBe(true);
    // The correction then leaves net income + otherBenefits higher by exactly the duplicate it no longer removes.
    const a = correctMaTafdc(maAnswers, withDuplicate).points;
    const b = correctMaTafdc(maAnswers, without).points;
    for (let i = 0; i < 11; i++) {
      expect(b[i].netIncome - a[i].netIncome).toBeCloseTo(withDuplicate[i].maTafdc!.duplicatedTanf, 6);
      expect(b[i].programs.tanf).toBe(a[i].programs.tanf);
    }
    // On the fixed model nothing fills household_state_benefits for this
    // household, so even a wrong "true" would find no overlap to take.
    expect(parsePEResponse(maFixture, 11, { maTafdcDoubleCounted: true }).every((p) => p.maTafdc!.duplicatedTanf === 0)).toBe(true);
    // With the option set, fetchCurve asks no probe; the sweep and its feedback points parse with duplicatedTanf 0.
    let probes = 0;
    const axis = axisSpec(maAnswers);
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const payload = JSON.parse(init!.body as string);
      if (!payload.household.axes) probes++;
      if (payload.household.axes?.[0][0].count === 2) return new Response(pointBody({ household: { ...payload.household, axes: [[{ ...payload.household.axes[0][0], min: 24000 + (payload.household.axes[0][0].min % 11000) }]] } }), { status: 200 });
      const body = stretchTo(maFixture, axis.count) as any;
      body.result.axes = [[{ name: "employment_income", min: 0, max: axis.max, count: axis.count, period: YEAR }]];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const curve = await fetchCurve(maAnswers, { fetchImpl, maTafdcDoubleCounted: false });
    expect(probes).toBe(0);
    expect(curve.points.every((p) => p.maTafdc!.duplicatedTanf === 0)).toBe(true);
  });
});

describe("the child-care subsidy probe (policyengine-us #9503)", () => {
  const YEAR = "2026";
  /** What an endpoint returns for the probe when household_state_benefits holds `stateBenefits` and the forced aggregate reads back as `aggregate`. */
  const probeBody = (stateBenefits: number, aggregate = PROBE_SENTINEL) => JSON.stringify({
    status: "ok", message: null,
    result: {
      households: { household: { household_state_benefits: { [YEAR]: stateBenefits } } },
      spm_units: { spm_unit: { child_care_subsidies: { [YEAR]: aggregate } } },
    },
  });
  function probeFetch(stateBenefits: number, endpoint: string, aggregate?: number) {
    process.env.HOTGAP_PE_URL = endpoint;
    let calls = 0;
    const fetchImpl = (async () => { calls++; return new Response(probeBody(stateBenefits, aggregate), { status: 200 }); }) as unknown as typeof fetch;
    return { fetchImpl, calls: () => calls };
  }

  it("forces the aggregate on a bare Connecticut household — a state no pre-#9503 list names — and reads household_state_benefits back", async () => {
    const payload = childcareSubsidyProbePayload() as any;
    expect(payload.household.households.household.state_code[YEAR]).toBe("CT");
    expect(payload.household.spm_units.spm_unit.child_care_subsidies[YEAR]).toBe(PROBE_SENTINEL);
    expect(payload.household.axes).toBeUndefined();
    const fixed = probeFetch(PROBE_SENTINEL, "https://fixed-cc.example/us/calculate");
    const old = probeFetch(0, "https://old-cc.example/us/calculate");
    try {
      process.env.HOTGAP_PE_URL = "https://fixed-cc.example/us/calculate";
      expect(await probeChildcareSubsidyCounted({ fetchImpl: fixed.fetchImpl })).toBe(true);
      expect(await probeChildcareSubsidyCounted({ fetchImpl: fixed.fetchImpl })).toBe(true);
      expect(fixed.calls()).toBe(1); // cached per endpoint
      process.env.HOTGAP_PE_URL = "https://old-cc.example/us/calculate";
      expect(await probeChildcareSubsidyCounted({ fetchImpl: old.fetchImpl })).toBe(false);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("an ignored input is an error, not an old model, and a failed probe is not cached", async () => {
    process.env.HOTGAP_PE_URL = "https://flaky-cc.example/us/calculate";
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls === 1) return new Response("{}", { status: 200 });
      return new Response(probeBody(0, 0), { status: 200 }); // the sentinel never came back
    }) as unknown as typeof fetch;
    try {
      await expect(probeChildcareSubsidyCounted({ fetchImpl })).rejects.toThrow(/no child-care subsidy aggregates/);
      await expect(probeChildcareSubsidyCounted({ fetchImpl })).rejects.toThrow(/was not read back/);
      expect(calls).toBe(2);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("fetchCurve probes once for a household with a child-care bill, never for one without, and parses with the answer", async () => {
    process.env.HOTGAP_PE_URL = "https://old-cc2.example/us/calculate";
    const withCare = answersWith({ state: "CT", childAges: [3], monthlyChildcare: 800 });
    const spec = axisSpec(withCare);
    const all = (v: number) => ({ [YEAR]: new Array(spec.count).fill(v) });
    // A CT body carrying an $8,850 subsidy the old model dropped from net income.
    const curveBody = JSON.parse(peBody(spec));
    curveBody.result.households.h.state_name = { [YEAR]: "CT" };
    curveBody.result.spm_units.s.child_care_subsidies = all(8850);
    let probes = 0, curves = 0;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      if (!init?.body) return new Response("{}", { status: 200 }); // a /healthz read, if the state's overrides ask for one
      const payload = JSON.parse(init.body as string);
      if (payload.household.spm_units.spm_unit?.child_care_subsidies?.[YEAR] === PROBE_SENTINEL) { probes++; return new Response(probeBody(0), { status: 200 }); }
      // The Covered Connecticut variable probe: this old model lacks it.
      if (payload.household.tax_units.tax_unit?.ct_covered_connecticut) return new Response(JSON.stringify({ status: "error", message: "Unrecognized household variable `ct_covered_connecticut`" }), { status: 400 });
      curves++;
      return new Response(JSON.stringify(curveBody), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const curve = await fetchCurve(withCare, { fetchImpl });
      await fetchCurve(withCare, { fetchImpl });
      expect(probes).toBe(1);
      expect(curves).toBe(2);
      expect(curve.points[0].netIncome).toBe(20000 + 8850);
      // Told the answer, it asks nothing.
      const told = await fetchCurve(withCare, { fetchImpl, childcareSubsidyCounted: true });
      expect(probes).toBe(1);
      expect(told.points[0].netIncome).toBe(20000);
      // No bill, no subsidy to place, no probe.
      await fetchCurve(answers, { fetchImpl: respond(() => new Response(body, { status: 200 })) });
      expect(probes).toBe(1);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });

  it("modelRecord names the release and what the probe found", async () => {
    process.env.HOTGAP_PE_URL = "https://fixed-cc3.example/us/calculate";
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      if (!init?.body) return new Response(JSON.stringify({ status: "ok", model: "policyengine-us", version: "2.7.0" }), { status: 200 });
      return new Response(probeBody(PROBE_SENTINEL), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      expect(await modelRecord({ fetchImpl })).toEqual({ endpoint: "fixed-cc3.example", version: "2.7.0", countsChildcareSubsidy: true });
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });
});

describe("the LIHEAP probe (Plan 7)", () => {
  const YEAR = "2026";
  const probeBody = (stateBenefits: number, served = PROBE_SENTINEL) => JSON.stringify({
    status: "ok", message: null,
    result: {
      households: { household: { household_state_benefits: { [YEAR]: stateBenefits } } },
      spm_units: { spm_unit: { ma_liheap: { [YEAR]: served } } },
    },
  });
  const probeFetch = (stateBenefits: number, served?: number) => (async () => new Response(probeBody(stateBenefits, served), { status: 200 })) as unknown as typeof fetch;

  it("forces ma_liheap on a bare Massachusetts household and reads household_state_benefits back — false on today's droplet, true once upstream lists it", async () => {
    const payload = liheapProbePayload() as any;
    expect(payload.household.households.household.state_code[YEAR]).toBe("MA");
    expect(payload.household.spm_units.spm_unit.ma_liheap[YEAR]).toBe(PROBE_SENTINEL);
    try {
      process.env.HOTGAP_PE_URL = "https://unlisted-liheap.example/us/calculate";
      expect(await probeLiheapCounted({ fetchImpl: probeFetch(0) })).toBe(false);
      process.env.HOTGAP_PE_URL = "https://listed-liheap.example/us/calculate";
      expect(await probeLiheapCounted({ fetchImpl: probeFetch(PROBE_SENTINEL) })).toBe(true);
      // An ignored input would look exactly like an unlisted variable: it is an error instead.
      process.env.HOTGAP_PE_URL = "https://ignores-liheap.example/us/calculate";
      await expect(probeLiheapCounted({ fetchImpl: probeFetch(0, 0) })).rejects.toThrow(/was not read back/);
    } finally {
      delete process.env.HOTGAP_PE_URL;
    }
  });
});

describe("deriveHours splicing", () => {
  it("fetches part-time points as one multi-point batch, splices them below full-time minimum wage, and separates cache keys", async () => {
    const tx = answersWith({ state: "TX", monthlyChildcare: 1000, getsChildcareSubsidy: true });
    const txAxis = axisSpec(tx);
    let multiReq: any = null;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const req = JSON.parse(init!.body as string).household;
      if ("p0_household" in (req.households ?? {})) {
        multiReq = req;
        const count = Object.keys(req.households).length;
        const households: Record<string, unknown> = {}, spm_units: Record<string, unknown> = {}, tax_units: Record<string, unknown> = {}, people: Record<string, unknown> = {};
        for (let i = 0; i < count; i++) {
          const bill = req.spm_units[`p${i}_spm_unit`].spm_unit_pre_subsidy_childcare_expenses["2026"] as number;
          const members = [`p${i}_you`, `p${i}_child1`];
          households[`p${i}_household`] = { members, state_name: { "2026": "TX" }, household_net_income: { "2026": 15000 + i * 1000 }, household_benefits: { "2026": 0 } };
          spm_units[`p${i}_spm_unit`] = {
            members, snap: { "2026": 0 }, tanf: { "2026": 0 }, spm_unit_capped_housing_subsidy: { "2026": 0 },
            free_school_meals: { "2026": 0 }, reduced_price_school_meals: { "2026": 0 }, spm_unit_medical_out_of_pocket_expenses: { "2026": 0 },
            spm_unit_pre_subsidy_childcare_expenses: { "2026": bill }, childcare_expenses: { "2026": bill }, child_care_subsidies: { "2026": 0 },
          };
          tax_units[`p${i}_tax_unit`] = { members, eitc: { "2026": 0 }, refundable_ctc: { "2026": 0 }, premium_tax_credit: { "2026": 0 } };
          people[`p${i}_you`] = { age: { "2026": 30 }, medicaid: { "2026": 0 }, chip: { "2026": 0 }, wic: { "2026": 0 }, ssi: { "2026": 0 } };
          people[`p${i}_child1`] = { age: { "2026": 5 }, medicaid: { "2026": 0 }, chip: { "2026": 0 }, wic: { "2026": 0 }, ssi: { "2026": 0 } };
        }
        return new Response(JSON.stringify({ status: "ok", result: { households, spm_units, tax_units, people } }), { status: 200 });
      }
      return new Response(peBody(txAxis), { status: 200 });
    }) as unknown as typeof fetch;

    const curve = await fetchCurve(tx, { fetchImpl, deriveHours: true, childcareSubsidyCounted: true });
    expect(multiReq).not.toBeNull();
    expect(Object.keys(multiReq.households)).toHaveLength(16); // TX: $0..$15,000 (< $15,080)
    expect(curve.points).toHaveLength(txAxis.count);
    // $0 point came from the part-time batch with $0 bill -> net 15000, childcareBill 0.
    expect(curve.points[0].childcareBill).toBe(0);
    expect(curve.points[0].netIncome).toBe(15000);
    // $16,000 point came from the full-time axis sweep -> net 20000.
    expect(curve.points[16].earnings).toBe(16000);
    expect(curve.points[16].netIncome).toBe(20000);
    // Cache keys differ between fixed-hours and derived-hours curves.
    expect(await curveCacheKey(tx, {}, true)).not.toBe(await curveCacheKey(tx, {}, false));
  });

  it("forwards derived hours and care fraction during Massachusetts TAFDC resampling", async () => {
    const ma = answersWith({ state: "MA", childAges: [3, 7], childDisabled: [false, false], monthlyChildcare: 2000, getsChildcareSubsidy: true });
    const maFixture = JSON.parse(readFileSync(new URL("../../fixtures/pe-ma-married-3kids-11.json", import.meta.url), "utf8"));
    const pts = parsePEResponse(maFixture, 11);
    const seen: any[] = [];
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string);
      seen.push(body);
      const axis = body.household.axes[0][0];
      const two = JSON.parse(JSON.stringify(maFixture));
      two.result.axes[0][0] = { ...axis, count: 2 };
      const slice2 = (v: unknown): unknown => Array.isArray(v) ? v.slice(0, 2) : (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, val]) => [k, slice2(val)])) : v);
      two.result = slice2(two.result);
      two.result.axes = [[{ ...axis, count: 2 }]];
      return new Response(JSON.stringify(two), { status: 200 });
    }) as unknown as typeof fetch;

    await resampleMaTafdc(ma, pts, { fetchImpl, deriveHours: true, maTafdcDoubleCounted: false, childcareSubsidyCounted: true });
    expect(seen.length).toBeGreaterThan(0);
    // MA full-time min wage is $15 × 2,080 = $31,200; the fixture starts at $24,000.
    const at24k = seen.find((b) => b.household.axes[0][0].min === 24000);
    expect(at24k).toBeDefined();
    expect(at24k.household.people.you.weekly_hours_worked_before_lsr["2026"]).toBeCloseTo(24000 / 15 / 52, 4);
    expect(at24k.household.spm_units.spm_unit.spm_unit_pre_subsidy_childcare_expenses["2026"]).toBe(Math.round(24000 * (24000 / 31200)));
    expect(at24k.household.spm_units.spm_unit.meets_ccdf_activity_test).toBeUndefined();
  });
});
