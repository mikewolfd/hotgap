import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { analyzeCurve } from "./analyze.js";
import { PolicyEngineError } from "./client.js";
import { loadStateFile as loadStateFile_ } from "./data.js";
import { applyEmployerCoverageToEvaluation, evaluateCurve, evaluateHousehold, evaluateOffline, modeledAnswers, reapplyEmployerCoverage } from "./evaluate.js";
import { parsePEResponse } from "./parse.js";
import { axisSpec } from "./translate.js";
import { ESI_EMPLOYEE_CONTRIBUTION, fpl2025, MEDICARE_PART_B_ANNUAL } from "./policyYear.js";
import { reachForArchetype } from "./reachLookup.js";
import { stateDefaults } from "./stateDefaults.js";
import { answersWith, peBody, point as pt, respond, type PointOver } from "./testing.js";
import type { CurvePoint, CurveResponse, HouseholdAnswers } from "./types.js";

const fixture = readFileSync(new URL("../../fixtures/pe-ca-single-1kid-101.json", import.meta.url), "utf8");
const fixturePoints = parsePEResponse(JSON.parse(fixture), 101);

const answers = answersWith();

describe("evaluateCurve", () => {
  const curve: CurveResponse = { year: "2026", currentEarnings: 30000, points: fixturePoints };
  const ev = evaluateCurve(answers, curve, "live");

  it("keeps every cliff, labels the Head Start one deferred, and reads the verdict from the real curve", () => {
    const at31k = evaluateCurve(answers, { year: "2026", currentEarnings: 31000, points: fixturePoints }, "live");
    const direct = analyzeCurve(at31k.curve.points, 31000, { hasChildren: true });
    // The Head Start loss is deferred, but it still deepens the zone
    // that began one step earlier on this unadjusted premium series.
    expect(at31k.analysis.cliffs.map((c) => [c.startEarnings, Math.round(c.drop)])).toEqual(direct.cliffs.map((c) => [c.startEarnings, Math.round(c.drop)]));
    expect(at31k.deferred.map((c) => [c.startEarnings, c.deferral?.reason])).toEqual([[30000, "head_start_program_year"]]);
    expect(at31k.analysis.dangerZones).toEqual(direct.dangerZones);
    expect(at31k.analysis.dangerZones.find((z) => z.startEarnings === 29000)!.endEarnings).toBe(74000);
    expect(at31k.analysis.worstCliff).toBe(at31k.deferred[0]);
    expect(at31k.analysis.verdict).toBe("in_danger_zone");
  });

  it("places current earnings in the state's reach distribution", () => {
    expect(ev.reach.current).toBeTypeOf("number");
    expect(ev.reach.current!).toBeGreaterThanOrEqual(0);
    expect(ev.reach.current!).toBeLessThanOrEqual(100);
  });

  it("gives one minimum-wage framing per cliff, each a positive whole number of hours or null", () => {
    expect(ev.minWage!.cliffs).toHaveLength(ev.analysis.cliffs.length);
    expect(ev.minWage!.cliffs.map((c) => c.startEarnings)).toEqual(ev.analysis.cliffs.map((c) => c.startEarnings));
    for (const { hoursPerWeek } of ev.minWage!.cliffs) {
      if (hoursPerWeek === null) continue;
      expect(Number.isInteger(hoursPerWeek)).toBe(true);
      expect(hoursPerWeek).toBeGreaterThan(0);
    }
  });

  it("reports no safe-exit reach when the curve never has a danger zone", () => {
    // A curve that only ever goes up has safeExitEarnings 0 — "already safe",
    // not an income to locate in a distribution.
    const points = [pt(0, 10000), pt(10000, 15000), pt(20000, 21000)];
    const safe = evaluateCurve(answers, { year: "2026", currentEarnings: 10000, points }, "live");
    expect(safe.escape.safeExitEarnings).toBe(0);
    expect(safe.reach.safeExit).toBeNull();
    expect(safe.reach.current).toBeTypeOf("number");
  });
});

describe("the household a curve models (modeledAnswers)", () => {
  it("is the caller's own answers on the live path and the swept archetype's on the fallback", () => {
    const live = answersWith({ monthlyRent: 999, getsHousing: true });
    expect(modeledAnswers({ answers: live, source: "live" })).toBe(live);
    const swept = modeledAnswers({ answers: live, source: "archetype" });
    // The archetype's shape (single-1: one child, aged 3) at the state's typical rent, with every take-up toggle off.
    expect(swept.state).toBe(live.state);
    expect(swept.childAges).toHaveLength(live.childAges.length);
    expect(swept.monthlyRent).toBe(stateDefaults(live.state).monthlyRent);
    expect(swept.getsHousing).toBe(false);
  });
});

describe("evaluateOffline", () => {
  it("uses the committed archetype curve, clamped to its last sampled point", () => {
    const ev = evaluateOffline(answersWith({ annualEarnings: 999_999 }))!;
    const last = ev.curve.points[ev.curve.points.length - 1].earnings;
    expect(ev.source).toBe("archetype");
    expect(last).toBeGreaterThanOrEqual(150_000);
    expect(ev.curve.currentEarnings).toBe(last);
    expect(ev.analysis.currentEarnings).toBe(last);
  });

  it("returns null when no state file exists", () => {
    // Bypasses validateAnswers on purpose: "ZZ" is exactly what it rejects, and
    // evaluateOffline must still refuse rather than throw.
    expect(evaluateOffline({ ...answers, state: "ZZ" })).toBeNull();
  });
});

describe("state premium assistance from the model", () => {
  it("nets the served amount out of the premium, floors at the premium, and leaves an unserved premium alone", () => {
    const ca = answersWith({ childAges: [], childDisabled: [], annualEarnings: 23000 });
    // The fixture predates the assigned premium amounts.
    const unserved = evaluateCurve(ca, { year: "2026", currentEarnings: 23000, points: fixturePoints }, "live");
    expect(unserved.statePremiumAssistance).toBeNull();
    // The same curve with the amount served: $500 everywhere, more than the premium at some points.
    const served = fixturePoints.map((p) => ({ ...p, statePremiumAssistance: 500 }));
    const modeled = evaluateCurve(ca, { year: "2026", currentEarnings: 23000, points: served }, "live");
    expect(modeled.statePremiumAssistance).toMatchObject({ state: "CA", variables: ["assigned_ca_premium_subsidy"], maxAnnual: 500 });
    for (let i = 0; i < served.length; i++) {
      const before = unserved.curve.points[i]; const after = modeled.curve.points[i];
      // Where the coverage gap zeroed the premium nothing is netted; elsewhere min($500, premium) moves from premium to net income.
      const rawMoop = served[i].coverageGap ? 0 : served[i].medicalOOP;
      const expected = Math.min(500, Math.max(0, rawMoop));
      expect(after.medicalOOP + after.netIncome).toBeCloseTo(before.medicalOOP + before.netIncome, 2);
      if (!before.coverageGap && before.medicalOOP === served[i].medicalOOP) expect(after.medicalOOP).toBeCloseTo(served[i].medicalOOP - expected, 2);
    }
  });
});

describe("unclaimed entitlements", () => {
  it("starts both requests before either finishes and keeps the baseline when replies arrive out of order", async () => {
    const a = answersWith({ state: "DC", getsSnap: false });
    const releases: ((r: Response) => void)[] = [];
    const pending = evaluateHousehold(a, {
      fetchImpl: respond(() => new Promise<Response>(resolve => releases.push(resolve))), fallback: false,
    });
    expect(releases).toHaveLength(2);
    releases[1](new Response(peBody(axisSpec(a), 500)));
    releases[0](new Response(peBody(axisSpec(a))));
    const result = await pending;
    expect(result.curve.points[0].netIncome).toBe(20000);
    expect(result.unclaimed).toEqual([]);
  });

  it("uses the same fallback policy if only the all-claimed request fails", async () => {
    const a = answersWith({ state: "DC", getsSnap: false });
    const fetchImpl: typeof fetch = async (_, init) => String(init?.body).includes("takes_up_snap_if_eligible")
      ? new Response(peBody(axisSpec(a))) : new Response("offline", { status: 503 });
    expect((await evaluateHousehold(a, { fetchImpl })).source).toBe("archetype");
    await expect(evaluateHousehold(a, { fetchImpl, fallback: false })).rejects.toMatchObject({ status: 503 });
  });

  it("asks for a second curve only when something is off, and reports what the off programs would pay at today's pay", async () => {
    let requests = 0;
    const axis = axisSpec(answers);
    // The 101-point fixture stretched to the household's axis by repeating its last point.
    const stretch = (v: unknown): unknown =>
      Array.isArray(v) && v.length === 101 ? Array.from({ length: axis.count }, (_, i) => v[Math.min(i, 100)]) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).map(([a, b]) => [a, stretch(b)])) : v;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const payload = JSON.parse(init!.body as string);
      // California's premium-assistance probe: answer as the hosted API does.
      if (!payload.household.axes) return new Response(JSON.stringify({ status: "error", message: "Unrecognized household variable" }), { status: 400 });
      requests++;
      // The all-take-up request carries no switch; the household's own request does.
      const off = payload.household.spm_units.spm_unit.takes_up_snap_if_eligible?.["2026"] === false;
      const body = stretch(JSON.parse(fixture)) as any;
      body.result.axes = [[{ name: "employment_income", min: 0, max: axis.max, count: axis.count, period: "2026" }]];
      if (off) for (const k of Object.keys(body.result.spm_units)) body.result.spm_units[k].snap["2026"] = body.result.spm_units[k].snap["2026"].map(() => 0);
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const on = await evaluateHousehold(answers, { fetchImpl, fallback: false });
    expect(requests).toBe(1);
    expect(on.unclaimed).toEqual([]);
    const off = await evaluateHousehold(answersWith({ annualEarnings: 15000, getsSnap: false, getsWic: false }), { fetchImpl, fallback: false });
    expect(requests).toBe(3);
    // SNAP is off and the fixture pays it at $15k, so it is listed; WIC is off but pays nothing for a 5-year-old.
    const snapAt15k = Math.round(fixturePoints.find((p) => p.earnings === 15000)!.programs.snap ?? 0);
    expect(snapAt15k).toBeGreaterThan(1000);
    expect(off.unclaimed).toEqual([{ program: "snap", annual: snapAt15k }]);
    expect(off.unclaimedCurve).toHaveLength(axis.count);
    expect(off.unclaimedCurve?.find(p => p.earnings === 15000)).toEqual({
      earnings: 15000, snap: fixturePoints.find(p => p.earnings === 15000)!.programs.snap, wic: 0,
    });
    expect(on.unclaimedCurve).toBeUndefined();
    const coverage = await evaluateHousehold(answersWith({ getsMedicaid: false }), { fetchImpl, fallback: false });
    expect(requests).toBe(5);
    expect(coverage.unclaimedCurve).toEqual(on.curve.points.map(p => ({
      earnings: p.earnings, adultMedicaid: p.programs.medicaid - (p.childPrograms?.medicaid ?? 0),
      childMedicaid: p.childPrograms?.medicaid ?? 0, chip: p.programs.chip,
    })));
    expect(coverage.unclaimedCurve?.some(p => p.childMedicaid && !p.adultMedicaid)).toBe(true);
    expect(off.curve.points.every((p) => (p.programs.snap ?? 0) === 0)).toBe(true);
    expect(evaluateOffline(answersWith({ getsSnap: false }))?.unclaimed).toBeNull();
  });
});

describe("evaluateHousehold", () => {
  it("falls back to the archetype curve when PolicyEngine fails", async () => {
    const ev = await evaluateHousehold(answers, { fetchImpl: respond(() => new Response("boom", { status: 500 })) });
    expect(ev.source).toBe("archetype");
    expect(ev.curve.currentEarnings).toBe(30000);
  });

  it("rethrows the live failure when the fallback is off", async () => {
    await expect(
      evaluateHousehold(answers, { fallback: false, fetchImpl: respond(() => new Response("boom", { status: 500 })) }),
    ).rejects.toBeInstanceOf(PolicyEngineError);
  });

  it("takes the fallback's sweep file from the caller's loader, and only asks for it on the fallback path", async () => {
    const fail = respond(() => new Response("boom", { status: 500 }));
    const asked: string[] = [];
    const loadStateFile = async (state: string) => { asked.push(state); return loadStateFile_(state); };
    const ev = await evaluateHousehold(answers, { fetchImpl: fail, loadStateFile });
    expect(ev.source).toBe("archetype");
    expect(asked).toEqual(["CA"]);
    // A loader with nothing to give is "no archetype": the live failure surfaces.
    await expect(evaluateHousehold(answers, { fetchImpl: fail, loadStateFile: async () => null })).rejects.toBeInstanceOf(PolicyEngineError);
    // The live path never asks.
    const cached: CurveResponse = { year: "2026", currentEarnings: 30000, points: fixturePoints };
    asked.length = 0;
    await evaluateHousehold(answers, { cache: { get: () => cached, set: () => {} }, fetchImpl: fail, loadStateFile });
    expect(asked).toEqual([]);
  });

  it("uses the live curve, untouched by archetype data, when the call succeeds", async () => {
    // Served from the cache rather than a fetch stub: the recorded fixture is
    // pinned to the retired 101-point axis, and a cache hit is the live path
    // just the same — fetchCurve returns it without calling PolicyEngine.
    const cached: CurveResponse = { year: "2026", currentEarnings: 30000, points: fixturePoints };
    const cache = { get: () => cached, set: () => {} };
    const ev = await evaluateHousehold(answers, { cache, fetchImpl: respond(() => { throw new Error("must not fetch"); }) });
    expect(ev.source).toBe("live");
    expect(ev.curve.points).toHaveLength(101);
    // Corrections may move netIncome and medicalOOP (the CA premium wrap does
    // here); the program series they never touch must be the fixture's own.
    expect(ev.curve.points.map((p) => [p.earnings, p.programs.snap, p.programs.eitc])).toEqual(fixturePoints.map((p) => [p.earnings, p.programs.snap, p.programs.eitc]));
    // The CA single-1 archetype is a different household (a typical renter in
    // Los Angeles County with a 3-year-old), so a live result must not
    // coincide with it point for point.
    expect(ev.curve.points).not.toEqual(evaluateOffline(answers)!.curve.points);
  });
});

const evaluateOn = (a: HouseholdAnswers, points: CurvePoint[], currentEarnings = points[0].earnings) =>
  evaluateCurve(a, { year: "2026", currentEarnings, points }, "live");

describe("coverage gap (finding 2)", () => {
  // Texas, one parent and one child: the parent is over the state's ~14%-FPL
  // parent limit and under the 100%-FPL subsidy floor, so nothing covers them.
  // 100% FPL for a household of two on the 2025 guidelines is $21,150.
  const txAnswers = answersWith({ state: "TX", annualEarnings: 10000 });
  const gapPoint = (earnings: number, over: PointOver = {}) =>
    pt(earnings, 20000, { medicalOOP: 7000, programs: { medicaid: 5000 }, childPrograms: { medicaid: 5000 }, ...over });

  it("flags the band without changing the premium or net income", () => {
    const points = [gapPoint(10000), gapPoint(25000)];
    const ev = evaluateOn(txAnswers, points);
    expect(fpl2025("TX", 2)).toBe(21_150);
    expect(ev.curve.points[0]).toMatchObject({ coverageGap: true, medicalOOP: 7000, netIncome: 20000 });
    // $25,000 is over the poverty line, so a subsidy exists there: not a gap.
    expect(ev.curve.points[1]).toMatchObject({ coverageGap: false, medicalOOP: 7000, netIncome: 20000 });
    expect(ev.coverageGap).toEqual({ fromEarnings: 10000, toEarnings: 10000 });
  });

  it("does not trigger when the adult has Medicaid, has a subsidy, has employer coverage, or opted out of Medicaid", () => {
    const cases: [string, HouseholdAnswers, CurvePoint][] = [
      ["adult on Medicaid", txAnswers, gapPoint(10000, { programs: { medicaid: 16000 }, childPrograms: { medicaid: 5000 } })],
      ["has a premium subsidy", txAnswers, gapPoint(10000, { programs: { medicaid: 5000, aca: 4000 } })],
      ["employer coverage", answersWith({ state: "TX", hasEmployerCoverage: true }), gapPoint(10000)],
      ["Medicaid off", answersWith({ state: "CA", getsMedicaid: false }), gapPoint(10000, { medicalOOP: 0 })],
      ["Medicaid off in TX", { ...txAnswers, getsMedicaid: false }, gapPoint(10000)],
      ["expansion", answersWith({ state: "CA" }), gapPoint(10000)],
      ["small premium credit", txAnswers, gapPoint(10000, { programs: { aca: 1 } })],
    ];
    for (const [why, a, point] of cases) {
      const ev = evaluateOn(a, [point, gapPoint(25000)]);
      expect(ev.coverageGap, why).toBeNull();
    }
  });

  it("flags a zero-premium gap in Texas and a recent permanent resident in an expansion state", () => {
    const points = [gapPoint(10000, { medicalOOP: 0 }), gapPoint(25000)];
    for (const a of [txAnswers, answersWith({ state: "CA", youStatus: "lpr", youYearsInUs: 2 })]) {
      expect(evaluateOn(a, points).curve.points[0]).toMatchObject({ coverageGap: true, medicalOOP: 0, netIncome: 20000 });
    }
  });

  it("counts spouse pay and MAGI income (unemployment, SSDI) against the poverty line", () => {
    // Same $10k of the householder's earnings, but $15k of unemployment puts
    // the household over the line for two — no gap.
    const withUi = answersWith({ state: "TX", annualEarnings: 10000, unemploymentMonthly: 1250 });
    expect(evaluateOn(withUi, [gapPoint(10000), gapPoint(25000)]).coverageGap).toBeNull();
  });

  it("does not count child support: it is not in MAGI, so it cannot move the subsidy floor", () => {
    // IRC §36B(d)(2)(B). Counting it ended the gap band $4,800 early and put
    // the phantom premium back between the two lines.
    const withSupport = answersWith({ state: "TX", annualEarnings: 10000, childSupportMonthly: 1250 });
    expect(evaluateOn(withSupport, [gapPoint(10000), gapPoint(25000)]).coverageGap).toEqual({ fromEarnings: 10000, toEarnings: 10000 });
  });

  it("withholds both the gap verdict and the per-age split on a curve swept before childPrograms existed", () => {
    // Committed archetype curves predate the field. Treating a missing split
    // as "no child programs" would hand the child's Medicaid to the parent —
    // the exact conflation finding 4 is about — so nothing is asserted until
    // the next sweep records it.
    const legacy = [gapPoint(10000), gapPoint(25000), gapPoint(40000, { programs: {} })].map((p) => {
      const { childPrograms, ...rest } = p;
      return rest as unknown as CurvePoint;
    });
    const ev = evaluateCurve(txAnswers, { year: "2026", currentEarnings: 10000, points: legacy }, "archetype");
    expect(ev.coverageGap).toBeNull();
    expect(ev.escape.programEndsByAge).toEqual({ adults: {}, children: {} });
    expect(ev.escape.childCoverageEndEarnings).toBeNull();
    // Everything that does not need the split still works: the household-total
    // threshold, and the premium left exactly as PolicyEngine reported it.
    expect(ev.escape.programEnds.medicaid).toBe(25000);
    expect(ev.curve.points[0].medicalOOP).toBe(7000);
    const live = evaluateOn(txAnswers, legacy, 10000);
    const on = applyEmployerCoverageToEvaluation(live, true, 150);
    expect(on.escape.programEndsByAge).toEqual({ adults: {}, children: {} });
    expect(applyEmployerCoverageToEvaluation(on, false, null)).toStrictEqual(live);
  });

  it("applies to the archetype curve too, where the other corrections do not", () => {
    const ev = evaluateCurve(txAnswers, { year: "2026", currentEarnings: 10000, points: [gapPoint(10000), gapPoint(25000)] }, "archetype");
    expect(ev.coverageGap).toEqual({ fromEarnings: 10000, toEarnings: 10000 });
  });
});

describe("steady non-means-tested income is not \"other benefits\"", () => {
  it("removes child support and unemployment from otherBenefits so benefits-end can still fire", () => {
    const a = answersWith({ childSupportMonthly: 300, unemploymentMonthly: 100 });
    const ev = evaluateOn(a, [pt(0, 20000, { otherBenefits: 4800 }), pt(50000, 40000, { otherBenefits: 4800 })]);
    expect(ev.curve.points.map((p) => p.otherBenefits)).toEqual([0, 0]);
    expect(ev.escape.benefitsEndEarnings).toBeNull(); // nothing means-tested was ever paid
  });
});

describe("employer coverage (finding 5)", () => {
  const esiAnswers = answersWith({ hasEmployerCoverage: true, annualEarnings: 30000 });

  it("replaces PolicyEngine's marketplace premium with the MEPS-IC employee contribution", () => {
    const ev = evaluateOn(esiAnswers, [pt(0, 20000), pt(30000, 40000, { medicalOOP: 5000 })]);
    // One parent, one uncovered child: a two-person plan, not a family one.
    expect(ev.curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.plusOne);
    // The phantom premium comes back into the money line, the real one goes out.
    expect(ev.curve.points[1].netIncome).toBe(40000 + 5000 - ESI_EMPLOYEE_CONTRIBUTION.plusOne);
  });

  it("uses the single rate for a childless unmarried household", () => {
    const single = answersWith({ hasEmployerCoverage: true, childAges: [], childDisabled: [] });
    const ev = evaluateOn(single, [pt(0, 20000), pt(30000, 40000, { medicalOOP: 5000 })]);
    expect(ev.curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.single);
  });

  it("charges the affordable tier even when the baseline premium is zero", () => {
    const adultOnMedicaid = pt(30000, 40000, { medicalOOP: 0, programs: { medicaid: 5000 } });
    const kidsOnMedicaid = pt(30000, 40000, { medicalOOP: 0, programs: { medicaid: 5000 }, childPrograms: { medicaid: 5000 } });
    const nobodyCovered = pt(50000, 40000, { medicalOOP: 0 });
    const ev = evaluateOn(esiAnswers, [pt(0, 20000, { medicalOOP: 0 }), adultOnMedicaid, kidsOnMedicaid, nobodyCovered]);
    expect(ev.curve.points.map((p) => p.medicalOOP)).toEqual([
      0,                                  // no job, no payroll deduction
      0,                                  // the adult is on Medicaid, not buying the plan
      ESI_EMPLOYEE_CONTRIBUTION.single,   // unmarried parent, child on Medicaid: covers herself
      ESI_EMPLOYEE_CONTRIBUTION.plusOne,  // nobody else covers the child: a two-person plan
    ]);
    expect(ev.curve.points[3].netIncome).toBe(40000 - ESI_EMPLOYEE_CONTRIBUTION.plusOne);
  });

  it("puts a married couple whose child is on Medicaid on the employee-plus-one tier", () => {
    // The old rule charged them the family tier because a spouse still needed
    // covering; MEPS-IC publishes a two-person price, and this is it.
    const married = answersWith({ hasEmployerCoverage: true, married: true, spouseAge: 30 });
    const ev = evaluateOn(married, [pt(0, 20000, { medicalOOP: 0 }), pt(80000, 40000, { medicalOOP: 0, programs: { medicaid: 5000 }, childPrograms: { medicaid: 5000 } })]);
    expect(ev.curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.plusOne);
  });

  it("reaches the family tier once the plan has to cover three people", () => {
    const married = answersWith({ hasEmployerCoverage: true, married: true, spouseAge: 30, childAges: [5, 9], childDisabled: [false, false] });
    const ev = evaluateOn(married, [pt(0, 20000, { medicalOOP: 0 }), pt(80000, 40000, { medicalOOP: 0 })]);
    expect(ev.curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.family);
  });

  it("charges the householder whose disabled spouse — not the householder — holds the Medicaid", () => {
    // The old guard read "any adult on Medicaid" as "nobody pays". A married
    // pair shares one MAGI, so they gain and lose Medicaid together EXCEPT
    // through the SSI-linked disability pathway, which covers one and not the
    // other; the working householder is still buying the plan.
    const spouseDisabled = answersWith({ hasEmployerCoverage: true, married: true, spouseAge: 30, spouseDisabled: true, childAges: [], childDisabled: [] });
    const youDisabled = answersWith({ hasEmployerCoverage: true, married: true, spouseAge: 30, youDisabled: true, childAges: [], childDisabled: [] });
    const onMedicaid = pt(30000, 40000, { medicalOOP: 0, programs: { medicaid: 9000 } });
    expect(evaluateOn(spouseDisabled, [pt(0, 20000), onMedicaid]).curve.points[1].medicalOOP)
      .toBe(ESI_EMPLOYEE_CONTRIBUTION.single);
    // The householder is the covered one: nobody pays for a plan they hold.
    expect(evaluateOn(youDisabled, [pt(0, 20000), onMedicaid]).curve.points[1].medicalOOP).toBe(0);
  });

  it("charges nothing below 30 hours a week, and charges when the hours were never asked", () => {
    // 26 U.S.C. 4980H(c)(4)(A) — below full time there is usually no plan to
    // be enrolled in. "Not asked" must not be read as "part-time".
    const points = [pt(0, 20000), pt(30000, 40000, { medicalOOP: 5000 })];
    const partTime = answersWith({ hasEmployerCoverage: true, hoursPerWeek: 20 });
    expect(evaluateOn(partTime, points).curve.points[1]).toMatchObject({ medicalOOP: 5000, netIncome: 40000 });
    expect(evaluateOn(partTime, points).esi).toMatchObject({ tier: null, annualContribution: 0, affordable: false, usedMarketplaceBecauseUnaffordable: false });
    const fullTime = answersWith({ hasEmployerCoverage: true, hoursPerWeek: 30 });
    expect(evaluateOn(fullTime, points).curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.plusOne);
    const unasked = answersWith({ hasEmployerCoverage: true, hoursPerWeek: null });
    expect(evaluateOn(unasked, points).curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.plusOne);
  });

  it("reports the tier and charge at this household's own pay", () => {
    const ev = evaluateOn(esiAnswers, [pt(0, 20000), pt(30000, 40000, { medicalOOP: 5000 })], 30000);
    expect(ev.esi).toEqual({
      tier: "plusOne", annualContribution: ESI_EMPLOYEE_CONTRIBUTION.plusOne,
      affordable: false, isUserQuote: false, affordabilityRate: 0.0996, affordabilityThresholdAnnual: Math.ceil(392 * 12 / 0.0996),
      pctOfIncome: 392 * 12 / 30000, usedMarketplaceBecauseUnaffordable: false,
    });
    expect(evaluateOn(answersWith(), [pt(0, 20000), pt(30000, 40000)]).esi).toBeNull();
  });

  it("uses the exact quote at $59,228 and changes coverage at $72,410 for $601/month", () => {
    const a = answersWith({ hasEmployerCoverage: true, childAges: [3, 7], childDisabled: [false, false], annualEarnings: 59228 });
    const points = [59000, 72409, 72410, 80000].map(pay => pt(pay, pay - 4616, {
      programs: { aca: 3500 }, medicalOOP: 4616, statePremiumAssistance: 500,
    }));
    const quoted = (employerPlanMonthly: number | null) => evaluateOn({ ...a, employerPlanMonthly }, points, 59228);
    expect(quoted(150).esi).toMatchObject({ tier: "family", affordable: true, isUserQuote: true,
      annualContribution: 1800, pctOfIncome: 1800 / 59228, usedMarketplaceBecauseUnaffordable: false });
    expect(quoted(150).curve.points[0]).toMatchObject({
      netIncome: 59000 - 1800, medicalOOP: 1800, programs: { aca: 0 }, statePremiumAssistance: 0,
    });
    expect(quoted(150).statePremiumAssistance).toBeNull();
    const high = quoted(601);
    expect(high.esi).toEqual({
      tier: "family", annualContribution: 7212, isUserQuote: true, affordable: false, affordabilityRate: 0.0996,
      affordabilityThresholdAnnual: 72410, pctOfIncome: 7212 / 59228, usedMarketplaceBecauseUnaffordable: true,
    });
    expect(high.curve.points.map(p => p.medicalOOP)).toEqual([4116, 4116, 7212, 7212]);
    expect(high.curve.points.map(p => p.programs.aca)).toEqual([3500, 3500, 0, 0]);
    expect(high.curve.points.map(p => p.statePremiumAssistance)).toEqual([500, 500, 0, 0]);
    expect(high.statePremiumAssistance?.maxAnnual).toBe(500);
    expect(high.curve.points[0]).not.toHaveProperty("esiReplaced");
    expect(quoted(null).esi).toMatchObject({ isUserQuote: false, annualContribution: 7216, affordabilityThresholdAnnual: 72410 });
    expect(quoted(null).curve.points.map(p => p.medicalOOP)).toEqual([4116, 4116, 7216, 7216]);
    expect(quoted(601.13).esi).toMatchObject({ annualContribution: 7213.56,
      affordabilityThresholdAnnual: Math.ceil(601.13 * 12 / 0.0996) });
    expect(quoted(0).curve.points[0]).toMatchObject({ medicalOOP: 0, netIncome: 59000, programs: { aca: 0 } });
  });

  it("keeps a quote with cents affordable at the exact whole-dollar boundary", () => {
    const a = answersWith({ hasEmployerCoverage: true, employerPlanMonthly: 250.66 });
    const points = [30199, 30200].map(pay => pt(pay, pay, { medicalOOP: 0, programs: { aca: 3000 } }));
    const ev = evaluateOn(a, points, 30200);
    expect(ev.esi).toMatchObject({ affordable: true, affordabilityThresholdAnnual: 30200 });
    expect(ev.curve.points.map(p => p.medicalOOP)).toEqual([0, 3007.92]);
  });

  it("includes spouse pay, SSDI and unemployment in household income, excludes child support and accepts equality", () => {
    const a = answersWith({ hasEmployerCoverage: true, employerPlanMonthly: 415, married: true, spouseAge: 35,
      spouseAnnualEarnings: 14000, ssdiMonthly: 250, unemploymentMonthly: 250, childSupportMonthly: 800, excludeMedicareSsi: true });
    const points = [29999, 30000].map(pay => pt(pay, 30000, { medicalOOP: 0, programs: { aca: 3000 } }));
    const ev = evaluateOn(a, points, 30000);
    expect(ev.curve.points.map(p => p.medicalOOP)).toEqual([0, 4980]);
    expect(ev.esi).toMatchObject({ pctOfIncome: 0.0996, affordable: true, affordabilityThresholdAnnual: 50000 });
    expect(evaluateOn(esiAnswers, [pt(0, 0), pt(1000, 0)]).esi?.pctOfIncome).toBeNull();
  });

  it("keeps free Basic Health coverage and ties, but chooses the cheaper job plan even above the cap", () => {
    const a = answersWith({ state: "MN", hasEmployerCoverage: true, employerPlanMonthly: 600 });
    const ev = evaluateOn(a, [pt(30000, 25000), pt(40000, 30000, { medicalOOP: 7200 }),
      pt(50000, 36000, { medicalOOP: 8000, programs: { aca: 1100 } })], 50000);
    expect(ev.curve.points.map(p => !!p.esiReplaced)).toEqual([false, false, true]);
    expect(ev.curve.points[2]).toMatchObject({ medicalOOP: 7200, netIncome: 36800, programs: { aca: 0 } });
    expect(ev.esi).toMatchObject({ affordable: false, usedMarketplaceBecauseUnaffordable: false });
  });

  it("round-trips a serialized evaluation through estimates, two quotes and off without losing cents or related results", () => {
    const a = answersWith({ annualEarnings: 59228, getsHeadStart: true, getsSnap: false, unemploymentMonthly: 50 });
    const points = [0, 30000, 59000, 73000, 110000].map((pay, i) => pt(pay, 2123.29 + pay, {
      programs: { aca: 4532.44, headstart: i < 2 ? 15000 : 0 }, medicalOOP: 4116.13,
      statePremiumAssistance: 500.23, childcareBill: 11000, balanceBillingSaved: 3200,
    }));
    const base = { ...evaluateOn(a, points, 59228), unclaimed: [{ program: "snap" as const, annual: 1200 }],
      unclaimedCurve: [{ earnings: 59000, snap: 1200 }] };
    const snapshot = structuredClone(base);
    const on = reapplyEmployerCoverage(base, { ...a, hasEmployerCoverage: true });
    const low = applyEmployerCoverageToEvaluation(JSON.parse(JSON.stringify(on)), true, 150);
    const high = applyEmployerCoverageToEvaluation(low, true, 800);
    const off = applyEmployerCoverageToEvaluation(high, false, null);
    for (const [ev, quote] of [[on, null], [low, 150], [high, 800]] as const) {
      const fresh = evaluateOn({ ...a, hasEmployerCoverage: true, employerPlanMonthly: quote }, points, 59228);
      expect(ev.curve).toEqual(fresh.curve);
      expect(ev.analysis).toEqual(fresh.analysis);
      expect(ev.esi).toEqual(fresh.esi);
    }
    expect(off).toStrictEqual(snapshot);
    expect(base).toStrictEqual(snapshot);
    expect(() => applyEmployerCoverageToEvaluation(on, true, -1)).toThrow(RangeError);
  });

  it("restores the coverage gap and Medicare baseline when an offer is removed", () => {
    for (const a of [answersWith({ state: "TX" }), answersWith({ ssdiMonthly: 1000, childAges: [], childDisabled: [] })]) {
      const points = [pt(10000, 12234.56, { medicalOOP: 7000 }), pt(30000, 23123.47, { medicalOOP: 6000 })];
      const base = evaluateOn(a, points);
      const on = applyEmployerCoverageToEvaluation(base, true, 100);
      expect(on.coverageGap).toBeNull();
      expect(on.curve.points[0].medicalOOP).toBe(1200);
      expect(applyEmployerCoverageToEvaluation(on, false, null)).toStrictEqual(base);
    }
  });

  it("closes a zero-premium Texas coverage gap with an unaffordable job plan and restores it when removed", () => {
    for (const getsMedicaid of [true, false]) {
      const a = answersWith({ state: "TX", getsMedicaid, annualEarnings: 10000 });
      const points = [
        pt(10000, 20000, { medicalOOP: 0, programs: { medicaid: 5000 }, childPrograms: { medicaid: 5000 } }),
        pt(25000, 30000, { medicalOOP: 1200, programs: { medicaid: 5000, aca: 4000 }, childPrograms: { medicaid: 5000 } }),
      ];
      const base = evaluateOn(a, points, 10000);
      expect(base.coverageGap).toEqual(getsMedicaid ? { fromEarnings: 10000, toEarnings: 10000 } : null);
      // $250/mo ($3,000/yr) exceeds 9.96% at both $10k and $25k (threshold $30,121).
      // At $10k there is no Marketplace alternative, so the job plan closes the gap;
      // at $25k subsidized Marketplace ($1,200) is cheaper and remains active.
      const on = applyEmployerCoverageToEvaluation(base, true, 250);
      expect(on.coverageGap).toBeNull();
      expect(on.esi).toMatchObject({ tier: "single", affordable: false, usedMarketplaceBecauseUnaffordable: false });
      expect(on.curve.points[0]).toMatchObject({ coverageGap: false, medicalOOP: 3000, netIncome: 17000 });
      expect(on.curve.points[1]).toMatchObject({ medicalOOP: 1200, programs: { aca: 4000 } });
      expect(applyEmployerCoverageToEvaluation(on, false, null)).toStrictEqual(base);
    }
  });

  it("leaves a household without employer coverage alone", () => {
    const ev = evaluateOn(answersWith(), [pt(0, 20000), pt(30000, 40000, { medicalOOP: 5000 })]);
    expect(ev.curve.points[1]).toMatchObject({ medicalOOP: 5000, netIncome: 40000 });
  });
});

describe("Head Start (finding 9)", () => {
  const points = () => [pt(0, 40000, { programs: { headstart: 22285 }, childPrograms: { headstart: 22285 } }), pt(30000, 45000)];
  const caPreschool = stateDefaults("CA").monthlyChildcarePreschool;

  it("values the slot at what it would cost to replace in this state", () => {
    // A family reporting $600 a month still gets a full-day place; what the
    // slot replaces is the market price of that place, not their current bill.
    const a = answersWith({ getsHeadStart: true, monthlyChildcare: 600 });
    const ev = evaluateOn(a, points());
    expect(caPreschool).toBeGreaterThan(600);
    expect(ev.curve.points[0].programs.headstart).toBe(12 * caPreschool);
    expect(ev.curve.points[0].childPrograms.headstart).toBe(12 * caPreschool);
    // …and the family's own $600 a month of care is charged, as on every
    // curve (R1): the slot's value is help, the bill is still the bill.
    expect(ev.curve.points[0].netIncome).toBe(40000 - (22285 - 12 * caPreschool) - 12 * 600);
    expect(ev.headStart).toEqual({
      stickerValue: 22285, replacementValue: 12 * caPreschool,
      monthlyReplacementCost: caPreschool, usesStateMarketPrice: true, deferred: true,
    });
  });

  it("is still worth a full-day place to a family that reports paying nothing", () => {
    // The old cap handed $0 to exactly the family the slot helps most — a
    // family pays $0 BECAUSE the Head Start place is full-day and free.
    const ev = evaluateOn(answersWith({ getsHeadStart: true, monthlyChildcare: null }), points());
    expect(ev.curve.points[0].programs.headstart).toBe(12 * caPreschool);
    expect(ev.headStart).toMatchObject({ replacementValue: 12 * caPreschool, usesStateMarketPrice: true });
  });

  it("uses the family's own bill when it is above the state's market price", () => {
    const a = answersWith({ getsHeadStart: true, monthlyChildcare: 1500 });
    const ev = evaluateOn(a, points());
    expect(1500).toBeGreaterThan(caPreschool);
    expect(ev.headStart).toMatchObject({
      replacementValue: 18000, monthlyReplacementCost: 1500, usesStateMarketPrice: false,
    });
  });

  it("never revalues upward past the sticker", () => {
    const ev = evaluateOn(answersWith({ getsHeadStart: true, monthlyChildcare: 8000 }), points());
    expect(ev.curve.points[0].programs.headstart).toBe(22285);
    expect(ev.curve.points[0].netIncome).toBe(40000 - 12 * 8000); // the sticker kept whole; the bill charged
    expect(ev.headStart).toMatchObject({ replacementValue: 22285 });
  });

  it("reports nothing for a family that does not get Head Start", () => {
    expect(evaluateOn(answersWith(), points()).headStart).toBeNull();
    expect(evaluateOn(answersWith({ getsHeadStart: true }), [pt(0, 40000), pt(30000, 45000)]).headStart).toBeNull();
  });
});

describe("deferred losses count, and carry their label", () => {
  // The same shape three times: a $18,000 fall at $20,000 that the curve only
  // climbs back out of at $50,000. Since 2026-09-17 that is a hole the
  // household has to leap whether or not the loss arrives with the raise: the
  // family will lose the money, and the deferral is the label that says when.
  // (From 2026-09-15 to 2026-09-17 the deferred reading lifted the drop out and
  // these households read always_up with a leap of $0.)
  const withCliff = (over: PointOver, after: PointOver = {}) => [
    pt(0, 40000, over), pt(10000, 45000, over), pt(20000, 27000, after),
    pt(30000, 33000, after), pt(40000, 39000, after), pt(50000, 46000, after),
  ];
  // The same fall with nothing to defer it: SNAP ending.
  const snapCliff = withCliff({ programs: { snap: 4000 } });

  it("gives a Head Start household the leap the same fall gives a SNAP household", () => {
    // No care bill of its own, so the two curves differ only in which program
    // falls (a bill would lower every level of one of them, R1); Head Start is
    // still valued at the state's preschool price, which clears its $12,000.
    const a = answersWith({ getsHeadStart: true, monthlyChildcare: null, annualEarnings: 10000 });
    const hs = { programs: { headstart: 12000 }, childPrograms: { headstart: 12000 } };
    const ev = evaluateOn(a, withCliff(hs), 10000);
    const control = evaluateOn(answersWith({ annualEarnings: 10000 }), snapCliff, 10000);
    expect(control.deferred).toEqual([]);
    expect(ev.escape.leap).toBe(control.escape.leap);
    expect(ev.escape.leap).toBe(40000);
    expect(ev.escape.safeExitEarnings).toBe(50000);
    expect(ev.analysis.dangerZones).toEqual(control.analysis.dangerZones);
    expect(ev.analysis.verdict).toBe(control.analysis.verdict);
    expect(ev.analysis.verdict).toBe("cliff_ahead");
    // The cliff is the worst one, and it is the same object `deferred` lists, with what carries them past it.
    expect(ev.analysis.worstCliff).toMatchObject({ startEarnings: 10000, endEarnings: 20000, drop: 18000 });
    expect(ev.deferred).toEqual([ev.analysis.worstCliff]);
    expect(ev.analysis.nextCliff).toBe(ev.analysis.worstCliff);
    expect(ev.deferred[0].deferral).toEqual({
      reason: "head_start_program_year",
      until: expect.stringContaining("45 CFR 1302.12(j)(1)"),
      complete: true,
    });
  });

  it("labels a child's CHIP end by the 12-month continuous-eligibility rule, and counts it", () => {
    const covered = { programs: { chip: 4000 }, childPrograms: { chip: 4000 } };
    const ev = evaluateOn(answersWith({ annualEarnings: 30000 }), withCliff(covered, { medicalOOP: 5000 }), 30000);
    expect(ev.deferred.map((c) => c.deferral!.reason)).toEqual(["child_continuous_eligibility"]);
    expect(ev.escape.leap).toBe(40000);
    expect(ev.analysis.verdict).toBe("in_danger_zone");
    expect(ev.personal).toMatchObject({ escapeEarnings: 50000, raiseToClear: 20000, raiseIsLowerBound: false });
  });

  it("labels a parent's Medicaid end in a non-expansion state by transitional Medical Assistance", () => {
    // Texas, one parent one child: the parent is cut off far below the child.
    const tx = answersWith({ state: "TX", annualEarnings: 30000 });
    const covered = { programs: { medicaid: 15000, chip: 3000 }, childPrograms: { medicaid: 6000, chip: 3000 } };
    const after = { programs: { medicaid: 6000, chip: 3000 }, childPrograms: { medicaid: 6000, chip: 3000 }, medicalOOP: 5000 };
    const ev = evaluateOn(tx, withCliff(covered, after), 30000);
    expect(ev.deferred.map((c) => c.deferral!.reason)).toEqual(["transitional_medical_assistance"]);
    expect(ev.deferred[0].deferral!.until).toContain("42 U.S.C. 1396r-6");
    // A childless adult in the same state gets no §1925 continuation: the same
    // fall, unlabelled — and the same leap, because the label changes nothing else.
    const childless = answersWith({ state: "TX", childAges: [], childDisabled: [], annualEarnings: 30000 });
    const soloCovered = { programs: { medicaid: 9000 } };
    const soloAfter = { programs: {}, medicalOOP: 5000 };
    const solo = evaluateOn(childless, withCliff(soloCovered, soloAfter), 30000);
    expect(solo.deferred).toEqual([]);
    expect(solo.escape.leap).toBe(40000);
    expect(ev.escape.leap).toBe(40000);
  });

  it("reads a deferred cliff below an immediate one as one trough, and the worst as the bigger of the two", () => {
    const hs = { programs: { headstart: 12000 }, childPrograms: { headstart: 12000 } };
    const points = [
      pt(0, 40000, hs), pt(10000, 45000, hs),
      pt(20000, 27000, {}),                       // deferred: Head Start ended here
      pt(30000, 33000, { programs: { snap: 4000 } }),
      pt(40000, 28000, {}),                       // immediate: SNAP ends
      pt(50000, 60000, {}),
    ];
    const a = answersWith({ getsHeadStart: true, monthlyChildcare: null, annualEarnings: 35000 });
    const ev = evaluateOn(a, points, 35000);
    expect(ev.analysis.cliffs.map((c) => c.startEarnings)).toEqual([10000, 30000]);
    expect(ev.deferred.map((c) => c.startEarnings)).toEqual([10000]);
    expect(ev.analysis.worstCliff).toMatchObject({ startEarnings: 10000, drop: 18000, programsLost: ["headstart"] });
    // The curve never climbs back past its $45,000 peak until $50,000: one zone, one leap.
    expect(ev.analysis.dangerZones).toEqual([{ startEarnings: 10000, endEarnings: 50000, peakNet: 45000 }]);
    expect(ev.escape.leap).toBe(40000);
    expect(ev.analysis.currentNet).toBe(30500);
  });

  it("will not label a parent's Medicaid end on a curve that cannot say who held it", () => {
    // Committed curves swept before childPrograms existed. Treating the split
    // as empty would hand every child's Medicaid to the parent and then label
    // the cliff under §1925 — the same conflation the coverage-gap guard
    // refuses to make. The label is a claim about the rule, so it is withheld.
    const covered = { programs: { medicaid: 15000 } };
    const after = { programs: {}, medicalOOP: 5000 };
    const legacy = withCliff(covered, after).map((p) => {
      const { childPrograms: _, ...rest } = p;
      return rest as unknown as CurvePoint;
    });
    const ev = evaluateCurve(answersWith({ annualEarnings: 30000 }), { year: "2026", currentEarnings: 30000, points: legacy }, "archetype");
    expect(ev.deferred).toEqual([]);
    expect(ev.analysis.cliffs).toHaveLength(1);
  });

  it("leaves a curve with nothing deferred exactly as it was", () => {
    const points = [pt(0, 40000, { programs: { snap: 4000 } }), pt(10000, 45000, { programs: { snap: 4000 } }), pt(20000, 27000), pt(30000, 46000)];
    const ev = evaluateOn(answersWith({ annualEarnings: 10000 }), points, 10000);
    expect(ev.deferred).toEqual([]);
    expect(ev.analysis.cliffs).toHaveLength(1);
    expect(ev.escape.leap).toBe(20000);
  });
});

describe("SSDI and Medicare", () => {
  const ssdi = (over: Partial<Record<string, unknown>> = {}) =>
    answersWith({ ssdiMonthly: 1500, youDisabled: true, annualEarnings: 30000, ...over });
  const uncoveredKid = { medicalOOP: 6000, programs: { chip: 0 } };
  const coveredKid = { medicalOOP: 6000, programs: { chip: 4000 }, childPrograms: { chip: 4000 } };

  it("takes the marketplace premium off a lone beneficiary and charges Part B instead", () => {
    // Medicare entitlement starts 24 months in and runs at least 93 months
    // past a trial work period (42 U.S.C. 426(b)): no coverage cliff at SGA.
    const ev = evaluateOn(ssdi({ childAges: [], childDisabled: [] }), [
      pt(0, 20000, { medicalOOP: 0 }),
      pt(30000, 40000, { medicalOOP: 6000, programs: { aca: 4000 } }),
    ], 30000);
    expect(ev.curve.points[1].medicalOOP).toBe(MEDICARE_PART_B_ANNUAL);
    expect(ev.curve.points[1].netIncome).toBe(40000 + 6000 - MEDICARE_PART_B_ANNUAL);
    // The credit is not inside net income, so zeroing it moves no money — it
    // stops the reports claiming a Medicare household's subsidy ended.
    expect(ev.curve.points[1].programs.aca).toBe(0);
    expect(ev.escape.programEnds.aca).toBeUndefined();
  });

  it("charges no Part B where the adult is on Medicaid, HotGap's stand-in for a Medicare Savings Program", () => {
    const ev = evaluateOn(ssdi({ childAges: [], childDisabled: [] }), [
      pt(0, 20000, { medicalOOP: 0, programs: { medicaid: 9000 } }),
      pt(30000, 40000, { medicalOOP: 6000 }),
    ], 30000);
    expect(ev.curve.points[0].medicalOOP).toBe(0);
    expect(ev.curve.points[1].medicalOOP).toBe(MEDICARE_PART_B_ANNUAL);
  });

  it("only takes the household premium when the beneficiary is the only one who needs a plan", () => {
    // One parent, one child on CHIP: the premium is the parent's, so it goes.
    const covered = evaluateOn(ssdi(), [pt(0, 20000, { medicalOOP: 0 }), pt(30000, 40000, coveredKid)], 30000);
    expect(covered.curve.points[1].medicalOOP).toBe(MEDICARE_PART_B_ANNUAL);
    // The same household once the child is off CHIP: the premium covers the
    // child too and HotGap cannot split it, so it stands and Part B is added.
    const shared = evaluateOn(ssdi(), [pt(0, 20000, { medicalOOP: 0 }), pt(30000, 40000, uncoveredKid)], 30000);
    expect(shared.curve.points[1].medicalOOP).toBe(6000 + MEDICARE_PART_B_ANNUAL);
    expect(shared.curve.points[1].netIncome).toBe(40000 - MEDICARE_PART_B_ANNUAL);
    // …and so does a married household, whose spouse still needs the plan.
    const married = evaluateOn(ssdi({ married: true, spouseAge: 30, childAges: [], childDisabled: [] }), [
      pt(0, 20000, { medicalOOP: 0 }), pt(30000, 40000, { medicalOOP: 6000, programs: { aca: 4000 } }),
    ], 30000);
    expect(married.curve.points[1].medicalOOP).toBe(6000 + MEDICARE_PART_B_ANNUAL);
    expect(married.curve.points[1].programs.aca).toBe(4000);
  });

  it("never puts a Medicare household in the marketplace coverage gap", () => {
    // A lone Texas beneficiary below the poverty line has Medicare, so the
    // gap rule must not fire and hand them back the Part B premium as cash.
    const tx = ssdi({ state: "TX", childAges: [], childDisabled: [], annualEarnings: 10000 });
    const ev = evaluateOn(tx, [pt(10000, 20000, { medicalOOP: 6000 }), pt(25000, 30000, { medicalOOP: 6000 })], 10000);
    expect(ev.coverageGap).toBeNull();
    expect(ev.curve.points[0].medicalOOP).toBe(MEDICARE_PART_B_ANNUAL);
  });

  it("leaves a household with employer coverage alone, and one without SSDI alone", () => {
    const esi = evaluateOn(ssdi({ hasEmployerCoverage: true, childAges: [], childDisabled: [] }), [
      pt(0, 20000, { medicalOOP: 0 }), pt(30000, 40000, { medicalOOP: 6000 }),
    ], 30000);
    expect(esi.curve.points[1].medicalOOP).toBe(ESI_EMPLOYEE_CONTRIBUTION.single);
    const noSsdi = evaluateOn(answersWith(), [pt(0, 20000), pt(30000, 40000, { medicalOOP: 6000 })], 30000);
    expect(noSsdi.curve.points[1].medicalOOP).toBe(6000);
  });
});

describe("personal escape (finding 8)", () => {
  // One zone from $10k to $40k, then clear.
  const zoned = [pt(0, 20000), pt(10000, 30000), pt(20000, 22000), pt(30000, 28000), pt(40000, 34000)];

  it("reports the zone containing this household's pay and the raise out of it", () => {
    const ev = evaluateOn(answersWith({ annualEarnings: 25000 }), zoned, 25000);
    expect(ev.personal.zone).toMatchObject({ startEarnings: 10000, endEarnings: 40000 });
    expect(ev.personal.escapeEarnings).toBe(40000);
    expect(ev.personal.raiseToClear).toBe(15000);
    expect(ev.personal.raiseIsLowerBound).toBe(false);
  });

  it("reports nothing when the household is already clear of every zone", () => {
    const ev = evaluateOn(answersWith({ annualEarnings: 5000 }), zoned, 5000);
    // …except what the next stretch pays: $10,000 more earnings, $10,000 more
    // money, so every dollar of it is kept. A household clear of every zone
    // still has a keep rate (Plan 9).
    expect(ev.personal).toEqual({ zone: null, escapeEarnings: null, raiseToClear: null, raiseIsLowerBound: false, keepNext: { over: 10000, kept: 1 } });
  });

  it("measures the keep rate over the next stretch: flat on a plateau, negative across a cliff", () => {
    const plateau = [pt(0, 20000), pt(10000, 30000), pt(20000, 30000), pt(30000, 30000), pt(40000, 34000)];
    expect(evaluateOn(answersWith({ annualEarnings: 10000 }), plateau, 10000).personal.keepNext).toEqual({ over: 10000, kept: 0 });
    // The $10k → $20k step of `zoned` loses $8,000 while earning $10,000.
    expect(evaluateOn(answersWith({ annualEarnings: 10000 }), zoned, 10000).personal.keepNext).toEqual({ over: 10000, kept: -0.8 });
    // Nothing left of the axis to look ahead over.
    expect(evaluateOn(answersWith({ annualEarnings: 40000 }), zoned, 40000).personal.keepNext).toBeNull();
  });

  it("gives a lower bound when the zone never recovers inside the axis", () => {
    const open = [pt(0, 20000), pt(10000, 30000), pt(20000, 22000), pt(30000, 25000), pt(40000, 26000)];
    const ev = evaluateOn(answersWith({ annualEarnings: 25000 }), open, 25000);
    expect(ev.personal.escapeEarnings).toBeNull();
    expect(ev.personal.raiseIsLowerBound).toBe(true);
    expect(ev.personal.raiseToClear).toBe(15000); // to the top of the sweep, at least
  });
});

describe("the road out of poverty, and where each cliff stands (Plan 9)", () => {
  const ev = evaluateCurve(answers, { year: "2026", currentEarnings: 30000, points: fixturePoints }, "live");

  it("gives every cliff its position on the reach ladder, rising with earnings", () => {
    const positions = ev.analysis.cliffs.map((c) => c.position);
    expect(positions.some((p) => p === null)).toBe(false);
    // Monotone because the ladder is: a cliff further up the axis has more
    // families below it, whatever its size. This is the fact the whole-axis
    // headline could not see — the tallest wall is usually the emptiest.
    expect(positions).toEqual([...(positions as number[])].sort((a, b) => a - b));
    expect(positions.at(-1)!).toBeGreaterThan(positions[0]!);
    for (const c of ev.analysis.cliffs) {
      expect(c.position).toBe(reachForArchetype("CA", "single-1", c.startEarnings));
    }
    // worstCliff, nextCliff and deferred are entries of cliffs, not copies,
    // so they carry the position without a second pass.
    expect(ev.analysis.worstCliff!.position).toBe(ev.analysis.cliffs.find((c) => c === ev.analysis.worstCliff)!.position);
    expect(ev.analysis.worstCliff!.position).toBeTypeOf("number");
    expect(ev.deferred.every((c) => typeof c.position === "number")).toBe(true);
  });

  it("carries this household's road, the keep rate over it, and the cliffs on it", () => {
    // A single parent of one: $21,640 for two in 2026, so the road starts at
    // $22,000 and its last step is the one out of $44,000 — the first sampled
    // point at or above twice the guideline, where a limit sitting on that
    // line can only be placed (road.ts, grid resolution).
    expect(ev.road).toMatchObject({ lo: 22000, hiStart: 44000, hi: 45000 });
    const netAt = (e: number) => ev.curve.points.find((p) => p.earnings === e)!.netIncome;
    expect(ev.road!.keepRate).toBeCloseTo((netAt(45000) - netAt(22000)) / 23000, 10);
    expect(ev.road!.cliffs).toEqual(ev.analysis.cliffs.filter((c) => c.startEarnings >= 22000 && c.startEarnings <= 44000));
    expect(ev.road!.worst).toBe(ev.road!.cliffs.reduce((w, c) => (c.drop > w.drop ? c : w)));
    expect(ev.road!.familiesBelowHi).toBe(reachForArchetype("CA", "single-1", 45000));
  });

  it("is null when the road runs off the end of the axis", () => {
    expect(evaluateOn(answers, [pt(0, 20000), pt(10000, 25000)]).road).toBeNull();
  });

  it("reads the archetype path's road off the household the curve models, not the caller's", () => {
    // Five children fall back to the three-child curve, so the road is the
    // swept family's: $33,000 for four in 2026, not $44,360 for six.
    const big = answersWith({ childAges: [1, 2, 3, 4, 5], childDisabled: [false, false, false, false, false] });
    const offline = evaluateOffline(big)!;
    expect(offline.road).toMatchObject({ lo: 33000, hiStart: 66000, hi: 67000 });
    expect(offline.analysis.cliffs.every((c) => c.position === reachForArchetype("CA", "single-3", c.startEarnings))).toBe(true);
  });
});

describe("reach guard looks at the household, not the householder alone", () => {
  it("still places a household living on the spouse's wages", () => {
    const a = answersWith({ married: true, spouseAge: 30, spouseAnnualEarnings: 50000, annualEarnings: 0 });
    const ev = evaluateOn(a, [pt(0, 30000), pt(50000, 60000)]);
    expect(ev.reach.current).toBeTypeOf("number");
  });
});

describe("reach uses householder-plus-spouse earnings", () => {
  const couple = (spouseAnnualEarnings: number) =>
    answersWith({ married: true, spouseAge: 30, annualEarnings: 30000, spouseAnnualEarnings });
  const points = [pt(0, 20000), pt(30000, 40000)];

  it("places a two-earner household by the pair's combined pay", () => {
    // Both are two-earner couples, so both are measured against the same
    // ladder and the only thing that moves is the money. Comparing a one-earner
    // couple with a two-earner one would change the yardstick as well as the
    // income, and would be a test of the archetype split, not of the sum.
    const low = evaluateOn(couple(5000), points, 30000);
    const high = evaluateOn(couple(45000), points, 30000);
    expect(high.reach.current!).toBeGreaterThan(low.reach.current!);
    expect(high.reach.current).toBe(reachForArchetype("CA", "married-dual-1", 75000));
  });

  it("measures a one-earner couple against one-earner couples, not against every couple", () => {
    // The two curves model different households — one pay with a parent at
    // home, or two pays and a childcare bill — so they are read off different
    // ladders. A couple living on one wage compared against every couple, most
    // of them two-earner, reads as poorer than it is against its own kind.
    expect(evaluateOn(couple(0), points, 30000).reach.current)
      .toBe(reachForArchetype("CA", "married-1", 30000));
  });
});

describe("Head Start and a childcare subsidy together", () => {
  it("values Head Start only for the part of the bill the subsidy does not already pay", () => {
    const p = (earnings: number, subsidy: number) => pt(earnings, 40000, { programs: { headstart: 20000, childcare: subsidy }, childPrograms: { headstart: 20000 } });
    const a = answersWith({ getsHeadStart: true, getsChildcareSubsidy: true, monthlyChildcare: 800, childAges: [3], childDisabled: [false] });
    const alone = evaluateCurve(a, { year: "2026", currentEarnings: 20000, points: [p(20000, 0), p(30000, 0)] }, "live");
    const both = evaluateCurve(a, { year: "2026", currentEarnings: 20000, points: [p(20000, 9000), p(30000, 9000)] }, "live");
    // Net change vs the $20k sticker, with the $800 a month bill — charged on
    // both curves alike (R1) — set aside.
    const valued = (ev: ReturnType<typeof evaluateCurve>) => ev.curve.points[0].netIncome + 12 * 800 - 40000 + 20000;
    expect(valued(both)).toBe(Math.max(0, valued(alone) - 9000));
  });
});

describe("transitional medical assistance is a §1931 rule", () => {
  // A parent with one child whose own Medicaid ends between `at` and the next point.
  const parentLosesAt = (at: number, state: string) => {
    const p = (earnings: number, net: number, adultMedicaid: number) =>
      pt(earnings, net, { medicalOOP: adultMedicaid > 0 ? 0 : 3000, programs: { medicaid: adultMedicaid + 5000, aca: adultMedicaid > 0 ? 0 : 2000 }, childPrograms: { medicaid: 5000 } });
    const points = [p(at - 1000, 30000, 6000), p(at, 30800, 6000), p(at + 1000, 28600, 0), p(at + 2000, 29400, 0)];
    return evaluateCurve(answersWith({ state, annualEarnings: at }), { year: "2026", currentEarnings: at, points }, "live");
  };
  it("defers a parent's loss in a non-expansion state (Texas, at the state's own low limit)", () => {
    expect(parentLosesAt(6000, "TX").deferred.map((c) => c.deferral?.reason)).toEqual(["transitional_medical_assistance"]);
  });
  it("does not defer a loss at the ACA adult group's 138% line in an expansion state (Arizona)", () => {
    // Two people, 2026 guideline $21,640: 138% is $29,863; the last point with Medicaid is $29,000.
    expect(parentLosesAt(29000, "AZ").deferred).toEqual([]);
  });
  it("defers a §1931 loss well above the adult-group line (DC parents at ~185% FPL)", () => {
    // DC covers parents to 216% FPL under §1931; a loss at $40,000 (185% for
    // two) is not the adult group's line, so TMA follows it. (Connecticut
    // would do the same but its premium wrap removes this synthetic cliff.)
    expect(parentLosesAt(40000, "DC").deferred.map((c) => c.deferral?.reason)).toEqual(["transitional_medical_assistance"]);
  });
});

describe("the state child-care subsidy (policyengine-us #9405)", () => {
  // The live Connecticut probe of 2026-09-15 (single parent, 3-year-old,
  // $9,600 bill): $8,850 of subsidy at $25,000. Whether the model counted it
  // in net income is parse.ts's business (its test); the points arrive here
  // with it counted once, and evaluate must neither add nor remove it.
  const subsidised = (state: string, subsidy: number) =>
    evaluateOn(answersWith({ state, childAges: [3], childDisabled: [false], monthlyChildcare: 800, getsChildcareSubsidy: true, annualEarnings: 25000 }),
      [pt(25000, 34121 + subsidy, { programs: { childcare: subsidy } }), pt(45000, 42953, { programs: { childcare: 0 } })], 25000);

  it("leaves the subsidy as parsed and charges the bill it pays once, in a state of either kind", () => {
    // The synthetic points carry no `childcareBill`, as a curve cached before
    // R1 does not: evaluate charges the household's own $800 a month — the
    // same $9,600 at both points, so the step between them is untouched.
    expect(subsidised("CT", 8850).curve.points.map((p) => p.netIncome)).toEqual([34121 + 8850 - 9600, 42953 - 9600]);
    expect(subsidised("CO", 8913).curve.points.map((p) => p.netIncome)).toEqual([34121 + 8913 - 9600, 42953 - 9600]);
    expect(subsidised("CT", 8850).curve.points.map((p) => p.childcareBill)).toEqual([9600, 9600]);
  });

  it("never charges a point twice: one already charged by parse.ts is left as it is", () => {
    const a = answersWith({ state: "CT", childAges: [3], childDisabled: [false], monthlyChildcare: 800, getsChildcareSubsidy: true, annualEarnings: 25000 });
    const charged = evaluateOn(a, [pt(25000, 33371, { childcareBill: 9600, programs: { childcare: 8850 } }), pt(45000, 33353, { childcareBill: 9600 })], 25000);
    expect(charged.curve.points.map((p) => p.netIncome)).toEqual([33371, 33353]);
  });

  it("names the subsidy on the cliff its end causes, and reports where it ends", () => {
    const ct = subsidised("CT", 8850);
    // $42,971 → $42,953: the subsidy's whole $8,850 leaves over one step.
    expect(ct.analysis.cliffs).toHaveLength(0); // the $20,000 step out-earns it
    const steep = evaluateOn(answersWith({ state: "CT", childAges: [3], childDisabled: [false], monthlyChildcare: 800, getsChildcareSubsidy: true, annualEarnings: 25000 }),
      [pt(25000, 34121 + 8850, { programs: { childcare: 8850 } }), pt(26000, 34500, { programs: { childcare: 0 } })], 25000);
    expect(steep.analysis.cliffs[0].programsLost).toContain("childcare");
    expect(steep.analysis.cliffs[0].breakdown.benefits).toBeCloseTo(8850, 6);
    expect(steep.escape.programEnds.childcare).toBe(25000);
  });
});

describe("LIHEAP boundary (Plan 7)", () => {
  // Texas, one parent, children 3 and 7: 150% of the 2025 guideline for three is $39,975.
  const tx = answersWith({ state: "TX", childAges: [3, 7], childDisabled: [false, false], annualEarnings: 30000 });
  const flat = (top: number) => Array.from({ length: top / 1000 + 1 }, (_, i) => pt(i * 1000, 20000 + i * 800));

  it("is on the evaluation as a boundary — not a cliff, not a program end, not a zone — with the same figures on both paths", () => {
    const live = evaluateOn(tx, flat(150_000), 30000);
    expect(live.liheap).toMatchObject({ component: "heating", earningsLimit: 39975, topBand: { min: 1200, max: 1200 }, servedShare: 0.03 });
    expect(live.analysis.cliffs).toEqual([]);
    expect(live.escape.programEnds).toEqual({});
    expect(live.analysis.dangerZones).toEqual([]);
    // The archetype path reads the swept household — the same shape, so the same limit.
    const offline = evaluateOffline(tx)!;
    expect(offline.liheap?.earningsLimit).toBe(live.liheap?.earningsLimit);
    expect(offline.liheap?.householdIncomeLimit).toBe(39975);
  });

  it("is null when the curve ends below the limit", () => {
    expect(evaluateOn(tx, flat(30_000), 10000).liheap).toBeNull();
  });
});

describe("the energy-assistance toggle (Plan 7, Phase 3)", () => {
  const tx = answersWith({ state: "TX", childAges: [3, 7], childDisabled: [false, false], annualEarnings: 30000 });
  const on = { ...tx, getsEnergyAssistance: true };
  // A curve rising $800 a step: the $1,200 the table pays below $39,975 makes the $39k → $40k step a $400 fall.
  const rising = (top: number, over: (earnings: number) => PointOver = () => ({})) =>
    Array.from({ length: top / 1000 + 1 }, (_, i) => pt(i * 1000, 20000 + i * 800, over(i * 1000)));
  const stepAt = (ev: ReturnType<typeof evaluateOn>, start: number) => ev.analysis.cliffs.find((c) => c.startEarnings === start);
  const benefitsDelta = (ev: ReturnType<typeof evaluateOn>, start: number) => {
    const [a, b] = [ev.curve.points.find((p) => p.earnings === start)!, ev.curve.points.find((p) => p.earnings === start + 1000)!];
    return (a.programs.snap ?? 0) + (a.programs.liheap ?? 0) - (b.programs.snap ?? 0) - (b.programs.liheap ?? 0);
  };

  it("puts Texas's $1,200 into the curve to $39,975 and takes it out at $40,000, where the ordinary cliff math counts it", () => {
    const off = evaluateOn(tx, rising(150_000), 30000);
    const with_ = evaluateOn(on, rising(150_000), 30000);
    const at = (ev: typeof off, e: number) => ev.curve.points.find((p) => p.earnings === e)!;
    expect(at(with_, 39000).programs.liheap).toBe(1200);
    expect(at(with_, 40000).programs.liheap).toBe(0);
    // The staircase below the top band: $1,800 to 50% FPG ($13,325), $1,500 to 75% ($19,988).
    expect(at(with_, 13000).programs.liheap).toBe(1800);
    expect(at(with_, 19000).programs.liheap).toBe(1500);
    expect(at(with_, 20000).programs.liheap).toBe(1200);
    const cliff = stepAt(with_, 39000)!;
    expect(cliff.programsLost).toEqual(["liheap"]);
    expect(cliff.drop).toBe(1200 - 800);
    expect(cliff.breakdown.benefits - (stepAt(off, 39000)?.breakdown.benefits ?? benefitsDelta(off, 39000))).toBe(1200);
    expect(with_.escape.programEnds.liheap).toBe(39000);
    expect(with_.liheap?.counted).toBe(true);
    expect(off.liheap?.counted).toBe(false);
  });

  it("shows one cliff carrying SNAP and energy assistance when the limit lands in the step SNAP ends", () => {
    // $2,000 of SNAP to $39,000, in the money line as PolicyEngine would have it.
    const snapTo39k = (e: number): PointOver => (e <= 39000 ? { programs: { snap: 2000 }, netIncome: 20000 + (e / 1000) * 800 + 2000 } : { programs: { snap: 0 } });
    const off = evaluateOn(tx, rising(150_000, snapTo39k), 30000);
    const with_ = evaluateOn(on, rising(150_000, snapTo39k), 30000);
    expect(stepAt(off, 39000)!.programsLost).toEqual(["snap"]);
    const both = stepAt(with_, 39000)!;
    expect(both.programsLost).toEqual(["snap", "liheap"]);
    expect(both.drop).toBe(2000 + 1200 - 800);
    expect(both.breakdown.benefits).toBe(stepAt(off, 39000)!.breakdown.benefits + 1200);
    expect(with_.analysis.cliffs).toHaveLength(1);
  });

  it("leaves the endpoint's own schedule alone where it served one, and applies the table where it served $0", () => {
    const ma = answersWith({ ...tx, state: "MA", getsEnergyAssistance: true });
    const served = rising(150_000, (e) => ({ programs: { liheap: e <= 83000 ? 814 : 0 } }));
    const ev = evaluateOn(ma, served, 30000);
    expect(ev.curve.points.find((p) => p.earnings === 30000)!.programs.liheap).toBe(814);
    // What the droplet returns on HotGap's payload: the variable, at $0 everywhere.
    const zero = rising(150_000, () => ({ programs: { liheap: 0 } }));
    const table = evaluateOn(ma, zero, 30000);
    expect(table.curve.points.find((p) => p.earnings === 30000)!.programs.liheap).toBe(460);   // 125% FPG band
    expect(table.curve.points.find((p) => p.earnings === 83000)!.programs.liheap).toBe(355);   // the top band, to $83,641
    expect(table.curve.points.find((p) => p.earnings === 84000)!.programs.liheap).toBe(0);
    // Michigan's heating money is already in the curve as the credit: the toggle adds nothing.
    const mi = evaluateOn(answersWith({ ...tx, state: "MI", getsEnergyAssistance: true }), rising(150_000), 30000);
    expect(mi.curve.points.every((p) => (p.programs.liheap ?? 0) === 0)).toBe(true);
    expect(mi.liheap?.counted).toBe(false);
  });

  it("changes nothing with the toggle off: the points, the cliffs and the ends are today's", () => {
    const points = rising(150_000);
    const off = evaluateOn(tx, points, 30000);
    // Marked as charged, with the $0 bill this household reports (R1).
    expect(off.curve.points).toEqual(points.map((p) => ({ ...p, childcareBill: 0, coverageGap: p.earnings < fpl2025("TX", 3) })));
    expect(off.analysis.cliffs).toEqual(analyzeCurve(points, 30000, { hasChildren: true, isAdultGroupLoss: () => false }).cliffs);
    expect(off.escape.programEnds.liheap).toBeUndefined();
  });
});
