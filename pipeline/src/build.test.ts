import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ARCHETYPES, answersFor, archetypeById, axisSpec, loadStateFile, parsePEResponse, evaluateCurve, stateCoverage, type CurvePoint } from "@hotgap/core";
import { NO_PROGRAMS, point } from "../../core/src/testing.js";
import { deriveTwins } from "./twin.js";
import { buildEvaluatedCurves, buildSummary, buildStateFile, validateResults, type ResultsByStateArchetype, roundPoint } from "./build.js";
import { stateMetrics } from "./metrics.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../fixtures/pe-ca-single-1kid-101.json", import.meta.url), "utf8"),
);
const fixturePoints = parsePEResponse(fixture, 101);

const AXIS_COUNT = axisSpec(answersFor("CA", ARCHETYPES[0])).count;
const countFor = (state: string, archetypeId: string) => axisSpec(answersFor(state, archetypeById(archetypeId))).count;

function linearCurve(netIncomeStart = 10000, length = AXIS_COUNT): CurvePoint[] {
  return Array.from({ length }, (_, i) => point(i * 1000, netIncomeStart + i * 100));
}

function fullResultsFor(state: string): ResultsByStateArchetype {
  const forState: Record<string, CurvePoint[]> = {};
  for (const a of ARCHETYPES) forState[a.id] = linearCurve(10000, countFor(state, a.id));
  return { [state]: forState };
}

describe("validateResults", () => {
  it("passes when every requested state has every archetype with a full-axis finite curve", () => {
    const results = fullResultsFor("CA");
    expect(validateResults(["CA"], results)).toEqual({ ok: true, gaps: [] });
  });

  it("reports a gap when an archetype is entirely missing for a state", () => {
    const results = fullResultsFor("CA");
    delete results.CA["married-3"];
    const v = validateResults(["CA"], results);
    expect(v.ok).toBe(false);
    expect(v.gaps).toContainEqual(expect.objectContaining({ state: "CA", archetypeId: "married-3", reason: "missing" }));
  });

  it("reports a gap when a state is missing entirely", () => {
    const results = fullResultsFor("CA");
    const v = validateResults(["CA", "TX"], results);
    expect(v.ok).toBe(false);
    expect(v.gaps.every((g) => g.state === "TX")).toBe(true);
    expect(v.gaps).toHaveLength(ARCHETYPES.length);
  });

  it("reports a gap when a curve doesn't have exactly the axis's point count", () => {
    const results = fullResultsFor("CA");
    results.CA["single-0"] = linearCurve().slice(0, 50);
    const v = validateResults(["CA"], results);
    expect(v.ok).toBe(false);
    expect(v.gaps).toContainEqual(
      expect.objectContaining({ state: "CA", archetypeId: "single-0", reason: expect.stringContaining("50") }),
    );
  });

  it("reports a gap when curve data contains non-finite values", () => {
    const results = fullResultsFor("CA");
    results.CA["single-1"] = linearCurve();
    results.CA["single-1"][10] = { ...results.CA["single-1"][10], netIncome: NaN };
    const v = validateResults(["CA"], results);
    expect(v.ok).toBe(false);
    expect(v.gaps).toContainEqual(
      expect.objectContaining({ state: "CA", archetypeId: "single-1", reason: expect.stringContaining("finite") }),
    );
  });
});

describe("buildSummary", () => {
  it("uses the same coverage-gap correction as an offline household evaluation", () => {
    const results = fullResultsFor("TX");
    const points = results.TX["single-2"];
    for (const p of points) {
      if (p.earnings >= 6000 && p.earnings < 27000) {
        p.medicalOOP = 7000;
        p.netIncome -= 7000;
      }
    }
    const a = answersFor("TX", archetypeById("single-2"));
    const evaluation = evaluateCurve(a, { year: "2026", currentEarnings: 0, points }, "archetype");
    expect(evaluation.curve.points[6].coverageGap).toBe(true);
    const summary = buildSummary("g", ["TX"], results);
    expect(summary.states.TX["single-2"]).toEqual(stateMetrics(evaluation));
    // A gap flags the point without changing cash or medical costs.
    expect(evaluation.curve.points[6].medicalOOP).toBe(7000);
    expect(points[6].medicalOOP).toBe(7000);
  });

  it("corrects Massachusetts rankings from retained raw points and reports the approximation", () => {
    const raw = JSON.parse(readFileSync(new URL("../../fixtures/pe-ma-married-3kids-11.json", import.meta.url), "utf8"));
    const points = parsePEResponse(raw, 11).map(roundPoint);
    const results = fullResultsFor("MA");
    results.MA["married-3"] = points;
    const a = answersFor("MA", archetypeById("married-3"));
    const evaluation = evaluateCurve(a, { year: "2026", currentEarnings: 0, points }, "archetype");
    expect(buildSummary("g", ["MA"], results).states.MA["married-3"]).toEqual({
      ...stateMetrics(evaluation), maTafdc: evaluation.maTafdc,
    });
    expect(evaluation.maTafdc?.status).toBe("applied");
    expect(points[2].programs.tanf).toBe(9880);
    expect(buildStateFile("g", "MA", results).archetypes["married-3"].points[2].maTafdc).toEqual(points[2].maTafdc);
  });

  it("produces the schema: generated, year, archetype defs, and per-state per-archetype metrics", () => {
    const results = fullResultsFor("CA");
    const summary = buildSummary("2026-07-11T00:00:00.000Z", ["CA"], results);
    expect(summary.generated).toBe("2026-07-11T00:00:00.000Z");
    expect(summary.year).toBe("2026");
    expect(summary.archetypes).toEqual(ARCHETYPES.map((a) => ({ id: a.id, married: a.married, childAges: a.childAges })));
    const single2 = archetypeById("single-2");
    expect(summary.states.CA["single-2"]).toEqual(stateMetrics(evaluateCurve(answersFor("CA", single2), { year: "2026", currentEarnings: 0, points: linearCurve(10000, countFor("CA", "single-2")) }, "archetype")));
    expect(Object.keys(summary.states.CA)).toEqual(ARCHETYPES.map((a) => a.id));
  });

  it("carries a coverage block per swept state, built from the same curves and the sweep's own model and gaps", () => {
    const results = { ...fullResultsFor("NJ"), ...fullResultsFor("TX") };
    results.NJ["single-0"] = results.NJ["single-0"].map((p) => ({ ...p, otherBenefits: 450 }));
    const model = { endpoint: "127.0.0.1:8099", version: "2.5.0" };
    const summary = buildSummary("g", ["NJ", "TX"], results, { NJ: model, TX: model });
    expect(summary.model).toEqual(model);
    expect(Object.keys(summary.coverage!).sort()).toEqual(["NJ", "TX"]);
    expect(summary.coverage!.NJ).toEqual(stateCoverage("NJ", results.NJ, { model, childcareSubsidyUnmodeled: summary.childcareSubsidyUnmodeled }));
    expect(summary.coverage!.NJ.otherBenefits).toEqual([{ variable: "nj_property_tax_relief", label: expect.any(String), message: { code: "coverage.otherBenefits.nj_property_tax_relief" }, maxAnnualInSweep: 450 }]);
    expect(summary.coverage!.NJ.vintages.model).toEqual(model);
    // A partial re-sweep leaves states on different models: each block keeps its own, the summary names none.
    const newer = { endpoint: "127.0.0.1:8099", version: "2.7.0", countsChildcareSubsidy: true };
    const mixed = buildSummary("g", ["NJ", "TX"], results, { NJ: model, TX: newer });
    expect(mixed.model).toBeUndefined();
    expect(mixed.coverage!.NJ.vintages.model).toEqual(model);
    expect(mixed.coverage!.TX.vintages.model).toEqual(newer);
    expect(mixed.coverage!.TX.corrections.childcareSubsidy.source).toBe("in net income");
    expect(mixed.coverage!.NJ.corrections.childcareSubsidy.source).toBe("in net income");
    expect(buildSummary("g", ["NJ"], results).model).toBeUndefined();
    // A linear curve pays no subsidy, so both states are flagged, and each block says so.
    expect(summary.childcareSubsidyUnmodeled).toEqual(["NJ", "TX"]);
    expect(summary.coverage!.TX.unmodeled.map((u) => u.program)).toEqual(["Child-care subsidy (CCDF)"]);
    expect(summary.coverage!.TX.corrections.coverageGap.applies).toBe(true);
    // LIHEAP's boundary rides on every block (Plan 7), from the table, not the curves.
    expect(summary.coverage!.TX.liheap).toMatchObject({ limitKind: "150% of the poverty guideline", servedShare: 0.03 });
    expect(summary.coverage!.TX.corrections.liheap?.source).toBe("boundary");
  });

  // Fixture-driven: feed the real CA fixture's points under an archetype id
  // (the fixture household isn't one of the archetypes — it only pins the
  // math, per the established metrics.test.ts pattern).
  it("carries safeExit and leap through from escapeAnalysis, per the verified CA fixture pins", () => {
    const results = fullResultsFor("CA");
    results.CA["single-1"] = fixturePoints;
    const summary = buildSummary("g", ["CA"], results);
    // This archived response lacks assigned state premium assistance.
    // Head Start is deferred and still contributes to the $29k–$74k trough.
    expect(summary.states.CA["single-1"]).toEqual({
      biggestLoss: 22103,
      biggestLossAt: 30000,
      biggestLossPrograms: ["headstart"],
      dangerWidth: 57000,
      cliffCount: 4,
      deferredCliffCount: 1,
      safeExit: 91000,
      leap: 45000,
      leapIsLowerBound: false,
      axisTop: 100000,
      // The road out of poverty for a single parent of one: $21,150 for two in
      // 2025, so $21,000 → the step out of $43,000, which the span carries to
      // $44,000 (road.ts, grid resolution). The Head Start step is on it,
      // which is why the road loses 70 cents of every extra dollar — and a
      // third of families like this earn less than the $30,000 it happens at.
      keepRate: -0.6963,
      // …and 75 cents measured to exactly twice poverty ($43,000), without the
      // road's one-step allowance: this curve has no exit on the line.
      keepRateToLine: -0.7499,
      // The level beside that slope: net income at $21,000 and at $44,000.
      netAtRoadLo: 55568,
      netAtRoadHi: 39552,
      roadLo: 21000,
      roadHi: 44000,
      roadCliffCount: 3,
      roadWorst: { drop: 22103, at: 30000, programs: ["headstart"] },
      biggestLossPosition: 33.1,
      // R3: the same slope on to 220% of the guideline — $46,530, so the
      // point at $47,000, four steps past the road's last — still loses 56¢;
      // the family's lowest point on the road is $21,402 under its start;
      // nothing bigger sits within $5,000 past the top; and no child-care
      // subsidy is inside the level (this fixture claims none).
      keepRateWide: -0.5605,
      roadWideHi: 47000,
      deepestFall: 21985,
      pastRoadWorst: null,
      childcareAtRoadLo: 0,
    });
  });

  it("reports no road at all when the axis ends below twice the poverty line", () => {
    // A $20,000 axis: $21,000 is past its end, so there is no road to measure
    // and the keep rate is null rather than a figure over some other stretch.
    const results: ResultsByStateArchetype = { CA: {} };
    for (const a of ARCHETYPES) results.CA[a.id] = linearCurve(10000, 21);
    const m = buildSummary("g", ["CA"], results).states.CA["single-1"];
    expect(m).toMatchObject({ keepRate: null, roadLo: null, roadHi: null, roadCliffCount: 0, roadWorst: null });
    expect(m.axisTop).toBe(20000);
  });
});

describe("buildStateFile", () => {
  it("produces the schema: generated, year, state, and archetype→points map", () => {
    const results = fullResultsFor("CA");
    const file = buildStateFile("2026-07-11T00:00:00.000Z", "CA", results);
    expect(file.generated).toBe("2026-07-11T00:00:00.000Z");
    expect(file.year).toBe("2026");
    expect(file.state).toBe("CA");
    expect(file.archetypes["single-2"].points).toHaveLength(AXIS_COUNT);
  });

  it("roundPoint rounds netIncome, medicalOOP, and program values to whole dollars", () => {
    const p = roundPoint(point(0, 10000.4, { medicalOOP: 12.5, programs: { snap: 123.6 }, childPrograms: { medicaid: 3210.7 }, otherBenefits: 99.5 }));
    expect(p).toEqual({ earnings: 0, netIncome: 10000, medicalOOP: 13, programs: { ...NO_PROGRAMS, snap: 124 }, childPrograms: { medicaid: 3211 }, otherBenefits: 100, stateCredits: 0, totalCtc: 0 });
    // The state's modeled premium assistance survives rounding when served, and is absent, not 0, otherwise.
    expect(roundPoint({ ...p, statePremiumAssistance: 907.4 }).statePremiumAssistance).toBe(907);
    expect("statePremiumAssistance" in roundPoint(p)).toBe(false);
    // The child-care bill charged in netIncome is kept, rounded, as the mark that it was (R1)…
    expect(roundPoint({ ...p, childcareBill: 30935.6 }).childcareBill).toBe(30936);
    // …and a point never charged stays unmarked, so evaluate.ts charges it on read.
    expect("childcareBill" in roundPoint(p)).toBe(false);
  });

  it("the committed sweep is charged: every stored point carries the archetype's hours-scaled bill", () => {
    for (const state of ["CA", "WI", "WY"]) {
      const file = loadStateFile(state)!;
      for (const [id, { points }] of Object.entries(file.archetypes)) {
        const arch = archetypeById(id);
        expect(points.every((pt) => pt.childcareBill === Math.round(12 * (answersFor(state, arch, pt.earnings).monthlyChildcare ?? 0)))).toBe(true);
      }
    }
  });
});

describe("buildEvaluatedCurves", () => {
  it.each(["CO", "MA", "AK", "HI"])("agrees with every evaluated %s point including the extended axes", (state) => {
    const file = loadStateFile(state)!;
    const stored = Object.fromEntries(Object.entries(file.archetypes).map(([id, a]) => [id, a.points]));
    const points = deriveTwins([state], { [state]: stored }).results[state];
    const rows = buildEvaluatedCurves(state, points).archetypes;
    let corrections = 0;
    for (const a of ARCHETYPES) {
      const source = points[a.id];
      const expected = evaluateCurve(answersFor(state, a), { year: "2026", currentEarnings: 0, points: source }, "archetype");
      const row = rows[a.id];
      expect(row.netIncome, a.id).toEqual(expected.curve.points.map((p) => p.netIncome));
      expect(row.axisTop).toBe(source.at(-1)!.earnings);
      expect(row.step * (row.netIncome.length - 1)).toBe(row.axisTop);
      corrections += source.filter((p, i) => p.netIncome !== row.netIncome[i]).length;
    }
    if (state === "CO" || state === "MA") expect(corrections).toBeGreaterThan(0);
    if (state === "AK" || state === "HI") expect(rows["married-3"].axisTop).toBeGreaterThan(150000);
  });

  it("retains tax precision and alignment without inventing taxes for old points", () => {
    const taxes = {
      federalIncomeTax: 100.25, employeePayrollTax: 76.5, selfEmploymentTax: 0, stateIncomeTax: 0,
      localAndOtherTax: 0, totalTaxBeforeCredits: 176.75, federalRefundableCredits: 30,
      stateRefundableCredits: 2, localRefundableCredits: 0, repaidAdvancePtc: 0, akPfd: 1000,
    };
    const row = [point(0, 3000), roundPoint({ ...point(1000, 3800), taxes, marketIncome: 2000 })];
    const output = buildEvaluatedCurves("AK", { "single-0": row }).archetypes["single-0"];
    expect(output.taxes).toEqual([null, taxes]);
    expect(row[1].marketIncome).toBe(2000);
  });
});
