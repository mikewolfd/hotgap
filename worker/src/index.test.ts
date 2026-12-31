import { afterEach, describe, expect, it } from "vitest";
import { applyEmployerCoverageToEvaluation, axisSpec, configurePolicyEngine, loadStateFile, validateAnswers, type ApiErrorBody, type CurveCache, type CurveResponse, type HouseholdEvaluation } from "@hotgap/core";
import { CA_SINGLE_ONE_KID as raw, peBody, respond } from "../../core/src/testing.js";
import { analyticsRecorderFor, curveCache, handleRequest, localRateLimiter, rateLimiterFor, type Deps } from "./index.js";

const v = validateAnswers(raw);
if (!v.ok) throw new Error(v.detail);
const body = peBody(axisSpec(v.value));

const ok = respond(() => new Response(body, { status: 200 }));
const down = respond(() => new Response("boom", { status: 500 }));
const slow = respond(() => { throw new DOMException("timeout", "TimeoutError"); });

function memoryCache(): CurveCache & { store: Map<string, CurveResponse> } {
  const store = new Map<string, CurveResponse>();
  return { store, get: (k) => store.get(k), set: (k, c) => void store.set(k, c) };
}

const deps = (over: Partial<Deps> = {}): Deps => ({
  fetchImpl: ok,
  cache: memoryCache(),
  loadStateFile: async (state) => loadStateFile(state),
  allow: async () => true,
  ...over,
});

const post = (json: unknown, headers: Record<string, string> = {}) =>
  new Request("https://hotgap.example/api/evaluate", {
    method: "POST",
    body: typeof json === "string" ? json : JSON.stringify(json),
    headers: { "Content-Type": "application/json", ...headers },
  });

const errorOf = async (res: Response) => (await res.json()) as ApiErrorBody;

// Probes are memoized per endpoint and process; a distinct endpoint per suite
// keeps one test's fetch counts from depending on another's.
configurePolicyEngine({ url: "https://worker-test.example/us/calculate" });
afterEach(() => configurePolicyEngine({ url: "https://worker-test.example/us/calculate" }));

describe("POST /api/evaluate", () => {
  it("forwards each earner's hours, rejects bad spouse hours, and refreshes starting pay on a cache hit", async () => {
    const input = { ...raw, married: true, spouseAge: 32, hoursPerWeek: 37, spouseHoursPerWeek: 16, spouseAnnualEarnings: 14560 };
    const valid = validateAnswers(input);
    if (!valid.ok) throw Error(valid.detail);
    const posted: unknown[] = [];
    const d = deps({ fetchImpl: async (_, init) => {
      if (!init?.body) return Response.json({ version: "2.294.0" });
      posted.push(JSON.parse(String(init.body)).household.people);
      return new Response(peBody(axisSpec(valid.value)));
    } });
    for (const annualEarnings of [30000, 40500]) {
      const res = await handleRequest(post({ ...input, annualEarnings }), d);
      expect(await res.json()).toMatchObject({ source: "live", answers: { spouseHoursPerWeek: 16 },
        curve: { currentEarnings: annualEarnings }, analysis: { currentEarnings: annualEarnings } });
    }
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ you: { weekly_hours_worked_before_lsr: { "2026": 37 } },
      spouse: { weekly_hours_worked_before_lsr: { "2026": 16 }, employment_income: { "2026": 14560 } } });
    const bad = await handleRequest(post({ ...input, spouseHoursPerWeek: 81 }), d);
    expect(bad.status).toBe(400);
    expect(await errorOf(bad)).toMatchObject({ detail: "spouseHoursPerWeek" });
  });

  it("returns the HouseholdEvaluation for valid answers, live, and never caches the response itself", async () => {
    const res = await handleRequest(post(raw), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const ev = (await res.json()) as HouseholdEvaluation;
    expect(ev.source).toBe("live");
    expect(ev.answers.state).toBe("CA");
    expect(ev.curve.points).toHaveLength(axisSpec(v.value).count);
    expect(ev.analysis.verdict).toBeDefined();
    expect(ev.analysis).not.toHaveProperty("points");
  });

  it("shares one raw Marketplace curve and can undo a job plan from the first JSON response", async () => {
    const cache = memoryCache();
    let posts = 0;
    const upstream = JSON.parse(body);
    upstream.result.households.h.state_name = { "2026": "CA" };
    upstream.result.spm_units.s.spm_unit_medical_out_of_pocket_expenses["2026"].fill(4500);
    upstream.result.tax_units.t.premium_tax_credit["2026"].fill(8000);
    upstream.result.tax_units.t.assigned_ca_premium_subsidy = { "2026": 300 };
    const d = deps({ cache, fetchImpl: async (_, init) => {
      if (!init?.body) return Response.json({ version: "2.299.4" });
      posts++;
      expect(String(init.body)).not.toMatch(/has_esi|offered_aca_disqualifying_esi|employer_sponsored_insurance_premiums/);
      return Response.json(upstream);
    } });
    const evaluate = async (hasEmployerCoverage: boolean, employerPlanMonthly: number | null) => {
      const res = await handleRequest(post({ ...raw, annualEarnings: 59228, hasEmployerCoverage, employerPlanMonthly }), d);
      expect(res.status).toBe(200);
      return await res.json() as HouseholdEvaluation;
    };
    const first = await evaluate(true, 150);
    expect(first.curve.points[59]).toMatchObject({ medicalOOP: 1800, programs: { aca: 0 },
      esiReplaced: { medicalOOP: 4200, aca: 8000, statePremiumAssistance: 300 } });
    const high = applyEmployerCoverageToEvaluation(first, true, 601);
    const off = applyEmployerCoverageToEvaluation(high, false, null);
    expect(high.esi?.usedMarketplaceBecauseUnaffordable).toBe(true);
    expect(off.curve.points.every(p => !p.esiReplaced)).toBe(true);
    expect(JSON.parse(JSON.stringify(high))).toEqual(await evaluate(true, 601));
    expect(JSON.parse(JSON.stringify(off))).toEqual(await evaluate(false, null));
    expect(cache.store.size).toBe(1);
    expect(posts).toBe(1);
    expect((await handleRequest(post({ ...raw, employerPlanMonthly: 5001 }), d)).status).toBe(400);
  });

  it("accepts explicit continuing enrollment and rejects non-boolean values", async () => {
    const input = { ...raw, getsChildcareSubsidy: true, monthlyChildcare: 1000, ccdfEnrolled: true };
    expect(((await (await handleRequest(post(input), deps())).json()) as HouseholdEvaluation).answers.ccdfEnrolled).toBe(true);
    expect((await handleRequest(post({ ...input, ccdfEnrolled: "false" }), deps())).status).toBe(400);
  });

  it("resolves a ZIP in the body to the state and county", async () => {
    const { state: _s, ...noState } = raw;
    const res = await handleRequest(post({ ...noState, zip: "94110" }), deps());
    expect(res.status).toBe(200);
    const ev = (await res.json()) as HouseholdEvaluation;
    expect([ev.answers.state, ev.answers.countyFips]).toEqual(["CA", "06075"]);
  });

  it("rejects bad input with core's own detail and its code, and non-JSON with its own", async () => {
    expect(await errorOf(await handleRequest(post({ ...raw, state: "ZZ" }), deps()))).toEqual({ error: "bad_input", detail: "state", message: { code: "validate.field", params: { field: "state" } } });
    expect(await errorOf(await handleRequest(post({ ...raw, state: undefined, zip: "00000" }), deps()))).toEqual({ error: "bad_input", detail: "no state for ZIP 00000", message: { code: "place.noState", params: { zip: "00000" } } });
    const res = await handleRequest(post("{not json"), deps());
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toEqual({ error: "bad_input", detail: "invalid JSON", message: { code: "api.invalidJson" } });
  });

  it("refuses a body no household could need", async () => {
    const res = await handleRequest(post({ ...raw, note: "x".repeat(20_000) }), deps());
    expect(res.status).toBe(413);
    expect((await errorOf(res)).error).toBe("payload_too_large");
  });

  it("serves the second identical household from the curve cache without asking PolicyEngine again", async () => {
    let calls = 0;
    const counting = respond(() => { calls++; return new Response(body, { status: 200 }); });
    const d = deps({ fetchImpl: counting });
    expect((await handleRequest(post(raw), d)).status).toBe(200);
    const after = calls;
    expect(after).toBeGreaterThan(0);
    expect((await handleRequest(post(raw), d)).status).toBe(200);
    expect(calls).toBe(after);
    expect((d.cache as ReturnType<typeof memoryCache>).store.size).toBe(1);
  });

  it("falls back to the archetype curve when PolicyEngine fails, fetching the state file through the loader", async () => {
    const asked: string[] = [];
    const d = deps({ fetchImpl: down, loadStateFile: async (s) => { asked.push(s); return loadStateFile(s); } });
    const res = await handleRequest(post(raw), d);
    expect(res.status).toBe(200);
    expect(((await res.json()) as HouseholdEvaluation).source).toBe("archetype");
    expect(asked).toEqual(["CA"]);
    // Nothing is cached for a fallback: the next request tries live again.
    expect((d.cache as ReturnType<typeof memoryCache>).store.size).toBe(0);
  });

  it("maps an upstream timeout to 504 and an upstream error to 502 when there is no archetype either", async () => {
    const none = { loadStateFile: async () => null };
    const timeout = await handleRequest(post(raw), deps({ fetchImpl: slow, ...none }));
    expect(timeout.status).toBe(504);
    expect((await errorOf(timeout)).error).toBe("upstream_timeout");
    const failed = await handleRequest(post(raw), deps({ fetchImpl: down, ...none }));
    expect(failed.status).toBe(502);
    expect(await errorOf(failed)).toMatchObject({ error: "upstream_error", detail: expect.stringContaining("500") });
  });

  it("rate-limits by the client key it is handed, with a Retry-After", async () => {
    const seen: string[] = [];
    const d = deps({ allow: async (key) => { seen.push(key); return false; } });
    const res = await handleRequest(post(raw, { "cf-connecting-ip": "203.0.113.9" }), d);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(await errorOf(res)).toEqual({ error: "rate_limited" });
    expect(seen).toEqual(["203.0.113.9"]);
  });

  it("caps live evaluations in flight and tells the rest to retry", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const blocked = respond(async () => { await gate; return new Response(body, { status: 200 }); });
    const d = deps({ fetchImpl: blocked });
    const pending = Array.from({ length: 4 }, () => handleRequest(post(raw), d));
    // Let the four reach their upstream call before the fifth arrives.
    await new Promise((r) => setTimeout(r, 0));
    const fifth = await handleRequest(post(raw), d);
    expect(fifth.status).toBe(503);
    expect(fifth.headers.get("retry-after")).toBe("5");
    release();
    expect((await Promise.all(pending)).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    // Slots are freed again.
    expect((await handleRequest(post(raw), d)).status).toBe(200);
  });
});

describe("routing", () => {
  it("answers health checks on GET only", async () => {
    const res = await handleRequest(new Request("https://hotgap.example/api/health"), deps());
    expect(await res.json()).toEqual({ ok: true });
    expect((await handleRequest(new Request("https://hotgap.example/api/health", { method: "POST" }), deps())).status).toBe(405);
  });
  it("is 405 for GET /api/evaluate and 404 elsewhere under /api", async () => {
    expect((await handleRequest(new Request("https://hotgap.example/api/evaluate"), deps())).status).toBe(405);
    expect((await handleRequest(new Request("https://hotgap.example/api/curve", { method: "POST" }), deps())).status).toBe(404);
  });
});

describe("localRateLimiter", () => {
  it("allows the budget per key per window, then refuses until the window passes", async () => {
    let t = 0;
    const allow = localRateLimiter({ limit: 2, periodMs: 1000 }, () => t);
    expect([await allow("a"), await allow("a"), await allow("a")]).toEqual([true, true, false]);
    expect(await allow("b")).toBe(true);
    t = 1000;
    expect(await allow("a")).toBe(true);
  });
});

describe("rateLimiterFor", () => {
  const refusing = { limit: async () => ({ success: false }) };
  it("uses the binding when the plan provides it, and the in-isolate counter otherwise", async () => {
    expect(await rateLimiterFor({ RATE_LIMIT: refusing })("a")).toBe(false);
    const fallback = async () => true;
    expect(rateLimiterFor({}, fallback)).toBe(fallback);
  });
  it("honours HOTGAP_RATE_LIMIT_OFF=1 — the proofs' dev-only escape — over the binding", async () => {
    expect(await rateLimiterFor({ RATE_LIMIT: refusing, HOTGAP_RATE_LIMIT_OFF: "1" })("a")).toBe(true);
  });
  it("ignores the var when it is absent or anything but \"1\"", async () => {
    expect(await rateLimiterFor({ RATE_LIMIT: refusing })("a")).toBe(false);
    expect(await rateLimiterFor({ RATE_LIMIT: refusing, HOTGAP_RATE_LIMIT_OFF: "true" })("a")).toBe(false);
    expect(await rateLimiterFor({ RATE_LIMIT: refusing, HOTGAP_RATE_LIMIT_OFF: "" })("a")).toBe(false);
  });
});

describe("curveCache over the Cache API", () => {
  it("stores a curve as a JSON response with the TTL under core's versioned key, and reads it back", async () => {
    const store = new Map<string, Response>();
    const fake = {
      match: async (url: string) => store.get(url)?.clone(),
      put: async (url: string, res: Response) => { store.set(url, res); },
    } as unknown as Cache;
    const waited: Promise<unknown>[] = [];
    const cache = curveCache(fake, (p) => waited.push(p));
    const curve: CurveResponse = { year: "2026", currentEarnings: 1, points: [] };
    expect(await cache.get("k")).toBeUndefined();
    await cache.set("k", curve);
    await Promise.all(waited);
    expect(store.get("https://cache.hotgap.invalid/curve/k")?.headers.get("cache-control")).toBe("public, max-age=604800");
    expect(await cache.get("k")).toEqual(curve);
    expect(await cache.get("other-key")).toBeUndefined();
  });
});

describe("Workers Analytics Engine metrics", () => {
  it("records privacy-safe metrics across hits, partial hits, misses, fallbacks, errors, and never leaks inputs or breaks on sink failure", async () => {
    const points: AnalyticsEngineDataPoint[] = [];
    let clock = 1000;
    const cache = memoryCache();
    const record = (point: AnalyticsEngineDataPoint) => points.push(point);
    const timedFetch: typeof fetch = async (_, init) => {
      if (!init?.body) return Response.json({ version: "2.299.4" });
      clock += 250;
      return new Response(body, { status: 200 });
    };
    const baseDeps = (over: Partial<Deps> = {}) => deps({
      cache,
      record,
      now: () => clock,
      fetchImpl: timedFetch,
      ...over,
    });

    // 1. Live miss from /caseworker with ZIP in JSON body (resolves to CA, never leaks ZIP/county/IP/query) and cf.colo.
    const { state: _s, ...noState } = raw;
    const req1 = post({ ...noState, zip: "94110" }, { referer: "https://hotgap.example/caseworker?state=CA&zip=94110&pay=18.27", "cf-connecting-ip": "203.0.113.42" });
    Object.defineProperty(req1, "cf", { value: { colo: "IAD" } });
    expect((await handleRequest(req1, baseDeps())).status).toBe(200);
    expect(points[0]).toEqual({
      indexes: ["CA"],
      blobs: ["live", "CA", "miss", "IAD", "helper"],
      doubles: [200, 250, expect.any(Number), 1],
    });
    expect(points[0].doubles![2]).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(points[0])).not.toMatch(/94110|06075|18\.27|203\.0\.113\.42/);

    // 2. Cache hit from / (0 upstream fetches once version probe is warm, same ZIP body).
    const req2 = post({ ...noState, zip: "94110" }, { referer: "https://hotgap.example/?state=CA&pay=18.27" });
    expect((await handleRequest(req2, baseDeps())).status).toBe(200);
    expect(points[1]).toEqual({
      indexes: ["CA"],
      blobs: ["live", "CA", "hit", "", "citizen"],
      doubles: [200, 0, 0, 1],
    });

    // 3. Partial cache hit (unclaimed second curve misses while base curve hits, using raw with getsSnap: false -> 2 cache gets).
    const partialCache = memoryCache();
    expect((await handleRequest(post({ ...raw, getsSnap: false }), baseDeps({ cache: partialCache }))).status).toBe(200);
    expect(partialCache.store.size).toBe(2);
    const [firstKey] = [...partialCache.store.keys()];
    partialCache.store.delete(firstKey);
    expect((await handleRequest(post({ ...raw, getsSnap: false }), baseDeps({ cache: partialCache }))).status).toBe(200);
    expect(points.at(-1)).toEqual({
      indexes: ["CA"],
      blobs: ["live", "CA", "partial", "", ""],
      doubles: [200, 250, 1, 1],
    });

    // 4. Referer edge cases (trailing slash, .html paths, non-calculator path, cross-origin, malformed) & non-string cf.colo.
    for (const [referer, expectedSurface] of [
      ["https://hotgap.example/caseworker/", "helper"],
      ["https://hotgap.example/caseworker.html", "helper"],
      ["https://hotgap.example/index.html", "citizen"],
      ["https://hotgap.example/places", ""],
      ["https://evil.example/caseworker", ""],
      [":::not-a-valid-url", ""],
    ] as const) {
      const r = post({ ...noState, zip: "94110" }, { referer });
      Object.defineProperty(r, "cf", { value: { colo: 123 } });
      expect((await handleRequest(r, baseDeps())).status).toBe(200);
      expect(points.at(-1)?.blobs).toEqual(["live", "CA", "hit", "", expectedSurface]);
    }

    // 5. Archetype fallback records outcome="archetype".
    expect((await handleRequest(post(raw), baseDeps({ cache: memoryCache(), fetchImpl: down }))).status).toBe(200);
    expect(points.at(-1)).toEqual({
      indexes: ["CA"],
      blobs: ["archetype", "CA", "miss", "", ""],
      doubles: [200, 0, expect.any(Number), 1],
    });

    // 6. Error paths: 413 (header fast-path + body size), 400 (bad JSON + bad state never logged), 429, 503 busy, 504, 502, 500 internal.
    expect((await handleRequest(post(raw, { "content-length": "20000" }), baseDeps())).status).toBe(413);
    expect(points.at(-1)).toEqual({ indexes: ["unknown"], blobs: ["payload_too_large", "", "none", "", ""], doubles: [413, 0, 0, 0] });

    expect((await handleRequest(post({ ...raw, note: "x".repeat(20_000) }), baseDeps())).status).toBe(413);
    expect(points.at(-1)).toEqual({ indexes: ["unknown"], blobs: ["payload_too_large", "", "none", "", ""], doubles: [413, 0, 0, 0] });

    expect((await handleRequest(post("{bad"), baseDeps())).status).toBe(400);
    expect(points.at(-1)).toEqual({ indexes: ["unknown"], blobs: ["bad_input", "", "none", "", ""], doubles: [400, 0, 0, 0] });

    expect((await handleRequest(post({ ...raw, state: "ZZ_SECRET_PII" }), baseDeps())).status).toBe(400);
    expect(points.at(-1)).toEqual({ indexes: ["unknown"], blobs: ["bad_input", "", "none", "", ""], doubles: [400, 0, 0, 0] });
    expect(JSON.stringify(points.at(-1))).not.toContain("ZZ_SECRET_PII");

    expect((await handleRequest(post(raw), baseDeps({ allow: async () => false }))).status).toBe(429);
    expect(points.at(-1)).toEqual({ indexes: ["CA"], blobs: ["rate_limited", "CA", "none", "", ""], doubles: [429, 0, 0, 0] });

    // 503 busy: saturate all 4 in-flight slots and verify the 5th emits busy with active=4.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const blocked = respond(async () => { await gate; return new Response(body, { status: 200 }); });
    const blockedDeps = baseDeps({ cache: memoryCache(), fetchImpl: blocked });
    const pending = Array.from({ length: 4 }, () => handleRequest(post(raw), blockedDeps));
    await new Promise((r) => setTimeout(r, 0));
    expect((await handleRequest(post(raw), blockedDeps)).status).toBe(503);
    expect(points.at(-1)).toEqual({ indexes: ["CA"], blobs: ["busy", "CA", "none", "", ""], doubles: [503, 0, 0, 4] });
    release();
    await Promise.all(pending);

    expect((await handleRequest(post(raw), baseDeps({ cache: memoryCache(), fetchImpl: slow, loadStateFile: async () => null }))).status).toBe(504);
    expect(points.at(-1)).toMatchObject({ indexes: ["CA"], blobs: ["upstream_timeout", "CA", "miss", "", ""], doubles: [504, 0, expect.any(Number), 1] });

    expect((await handleRequest(post(raw), baseDeps({ cache: memoryCache(), fetchImpl: down, loadStateFile: async () => null }))).status).toBe(502);
    expect(points.at(-1)).toMatchObject({ indexes: ["CA"], blobs: ["upstream_error", "CA", "miss", "", ""], doubles: [502, 0, expect.any(Number), 1] });

    const brokenCache: CurveCache = { get: async () => { throw new Error("cache boom"); }, set: async () => {} };
    expect((await handleRequest(post(raw), baseDeps({ cache: brokenCache }))).status).toBe(500);
    expect(points.at(-1)).toEqual({ indexes: ["CA"], blobs: ["internal", "CA", "none", "", ""], doubles: [500, 0, 0, 1] });

    // 7. Throwing sinks (both via analyticsRecorderFor and directly on deps.record) never fail the HTTP response.
    const brokenBinding = analyticsRecorderFor({ ANALYTICS: { writeDataPoint() { throw new Error("ae down"); } } });
    expect(brokenBinding).toBeTypeOf("function");
    expect(analyticsRecorderFor({})).toBeUndefined();
    expect((await handleRequest(post(raw), baseDeps({ record: brokenBinding }))).status).toBe(200);
    expect((await handleRequest(post(raw), baseDeps({ record: () => { throw new Error("direct throw"); } }))).status).toBe(200);
  });
});
