import { describe, expect, it } from "vitest";
import { answersFor, archetypeById } from "./archetypes.js";
import { analyzeCurve } from "./analyze.js";
import { evaluateOffline } from "./evaluate.js";
import { reachForArchetype } from "./reachLookup.js";
import { cliffsBetween, keepNext, keepRate, povertyRoad, roadSummary, type RoadSummary } from "./road.js";
import { STATE_CODES } from "./states.js";
import { answersWith, point } from "./testing.js";
import type { CurvePoint } from "./types.js";

/** A $150,000 axis at the sweep's $1,000 step, net income rising `slope` dollars per dollar from $10,000. */
const sloped = (slope: number, top = 150_000): CurvePoint[] =>
  Array.from({ length: top / 1000 + 1 }, (_, i) => point(i * 1000, 10_000 + slope * i * 1000));

const SINGLE_2 = archetypeById("single-2");
const roadFor = (state: string): { road: RoadSummary | null; answers: ReturnType<typeof answersFor> } => {
  const answers = answersFor(state, SINGLE_2);
  const ev = evaluateOffline(answers);
  if (!ev) throw new Error(`no committed curve for ${state}`);
  return { road: roadSummary(ev.analysis, answers, ev.curve.points), answers };
};

describe("povertyRoad", () => {
  it("runs from the poverty guideline to the step that clears twice it", () => {
    // A single parent of one: $21,640 for two in 2026, so the road starts at
    // $22,000 and its last step is the one out of $44,000, the first point at
    // or above $43,280 — a limit on that line can only be placed there.
    expect(povertyRoad(answersWith(), sloped(0.5))).toEqual({ lo: 22_000, hiStart: 44_000, hi: 45_000 });
    // …and of two: $27,320 for three, so $27,000 → the step out of $55,000.
    expect(povertyRoad(answersWith({ childAges: [3, 7], childDisabled: [false, false] }), sloped(0.5)))
      .toEqual({ lo: 27_000, hiStart: 55_000, hi: 56_000 });
  });

  it("puts Alaska and Hawaii on their own guideline ladders, not the contiguous one", () => {
    // Two people: AK $27,050 (2× = $54,100 → the step out of $55,000), HI
    // $24,890 (2× = $49,780 → out of $50,000), where the 48 contiguous states
    // are $21,640 (2× = $43,280 → out of $44,000).
    expect(povertyRoad(answersWith({ state: "AK" }), sloped(0.5))).toEqual({ lo: 27_000, hiStart: 55_000, hi: 56_000 });
    expect(povertyRoad(answersWith({ state: "HI" }), sloped(0.5))).toEqual({ lo: 25_000, hiStart: 50_000, hi: 51_000 });
  });

  it("is set on FAMILY earnings: a two-earner household's road starts at the guideline less the spouse's pay", () => {
    // Married, two children, the spouse at the federal minimum full time
    // ($15,080, the married-dual-* rows). Four people: $33,000 in 2026, so the family
    // reaches the line when the householder earns $17,920 — the road starts at
    // $18,000 on the householder's axis — and twice it ($66,000) is
    // $50,920 of the householder's pay, so the last step is the one out of
    // $51,000.
    const dual = answersFor("CA", archetypeById("married-dual-2"));
    expect(dual.spouseAnnualEarnings).toBe(15_080);
    expect(povertyRoad(dual, sloped(0.5))).toEqual({ lo: 18_000, hiStart: 51_000, hi: 52_000 });
    // The same couple with the spouse at home is on the whole guideline.
    expect(povertyRoad(answersFor("CA", archetypeById("married-2")), sloped(0.5))).toEqual({ lo: 33_000, hiStart: 66_000, hi: 67_000 });
    // A spouse's pay alone past the line starts the road at the axis's first point.
    const rich = { ...dual, spouseAnnualEarnings: 40_000 };
    expect(povertyRoad(rich, sloped(0.5))).toEqual({ lo: 0, hiStart: 26_000, hi: 27_000 });
    // …and a single parent's reported "spouse" pay (none can be entered, but a
    // stray field must not move the road) is ignored.
    expect(povertyRoad({ ...answersWith(), spouseAnnualEarnings: 15_080 }, sloped(0.5))).toEqual({ lo: 22_000, hiStart: 44_000, hi: 45_000 });
  });

  it("reads the two-earner rows' committed road off the family's line, and keeps its reach on family earnings", () => {
    const dual = answersFor("CA", archetypeById("married-dual-2"));
    const ev = evaluateOffline(dual)!;
    const road = roadSummary(ev.analysis, dual, ev.curve.points)!;
    expect([road.lo, road.hi]).toEqual([18_000, 52_000]);
    // Where the reach ladder is read at the top, the spouse's pay is added back (reachLookup.ts).
    expect(road.familiesBelowHi).toBe(reachForArchetype("CA", "married-dual-2", 52_000 + 15_080));
  });

  it("is null when the road runs off the end of a short axis", () => {
    expect(povertyRoad(answersWith(), sloped(0.5, 30_000))).toBeNull();
    // The last step has to be ON the axis, not merely start on it.
    expect(povertyRoad(answersWith(), sloped(0.5, 44_000))).toBeNull();
    expect(povertyRoad(answersWith(), sloped(0.5, 45_000))).toEqual({ lo: 22_000, hiStart: 44_000, hi: 45_000 });
  });
});

describe("keepRate", () => {
  it("is the slope of the money line: dollars kept per extra dollar earned", () => {
    expect(keepRate(sloped(0.5), 21_000, 42_000)).toBeCloseTo(0.5, 10);
    expect(keepRate(sloped(0), 21_000, 42_000)).toBe(0);
    expect(keepRate(sloped(-0.25), 21_000, 42_000)).toBeCloseTo(-0.25, 10);
  });

  it("is null for a degenerate range or an end the axis never sampled", () => {
    expect(keepRate(sloped(0.5), 42_000, 42_000)).toBeNull();
    expect(keepRate(sloped(0.5), 21_500, 42_000)).toBeNull();
    expect(keepRate(sloped(0.5), 21_000, 200_000)).toBeNull();
  });
});

describe("cliffsBetween", () => {
  it("takes every cliff whose step starts at or after lo and before hi, in earnings order", () => {
    const points = sloped(0.5, 60_000);
    points[30].netIncome -= 5000; // a step down out of $30,000
    points[50].netIncome -= 3000; // …and out of $50,000
    const { cliffs } = analyzeCurve(points, 0);
    expect(cliffs.map((c) => c.startEarnings)).toEqual([29_000, 49_000]);
    expect(cliffsBetween(cliffs, 21_000, 42_000).map((c) => c.startEarnings)).toEqual([29_000]);
    expect(cliffsBetween(cliffs, 29_000, 49_000).map((c) => c.startEarnings)).toEqual([29_000]);
    expect(cliffsBetween(cliffs, 21_000, 29_000)).toEqual([]);
  });

  it("counts exactly the steps the keep rate measures, the last one included", () => {
    // The property the road's top allowance rests on: a cliff in the step out
    // of hiStart is inside [lo, hi) because hi is one step past hiStart, and
    // its drop is inside the keep rate for the same reason.
    const points = sloped(0.5, 60_000);
    for (let i = 56; i < points.length; i++) points[i].netIncome -= 9000;
    const { cliffs } = analyzeCurve(points, 0);
    expect(cliffs.map((c) => c.startEarnings)).toEqual([55_000]);
    const road = povertyRoad(answersWith({ childAges: [3, 7], childDisabled: [false, false] }), points)!;
    expect(road).toEqual({ lo: 27_000, hiStart: 55_000, hi: 56_000 });
    expect(cliffsBetween(cliffs, road.lo, road.hi)).toHaveLength(1);
    // $14,500 earned, $9,000 of it lost at the last step.
    expect(keepRate(points, road.lo, road.hi)).toBeCloseTo((14_500 - 9000) / 29_000, 10);
  });

  it("measures keepRateToLine to hiStart, so an exit sitting on the line falls outside it", () => {
    const points = sloped(0.5, 60_000);
    for (let i = 56; i < points.length; i++) points[i].netIncome -= 9000;
    const answers = answersWith({ childAges: [3, 7], childDisabled: [false, false] });
    const road = roadSummary(analyzeCurve(points, 0), answers, points)!;
    expect(road.keepRate).toBeCloseTo((14_500 - 9000) / 29_000, 10);
    // $14,000 earned over the 28 steps to the line, and nothing lost before it.
    expect(road.keepRateToLine).toBeCloseTo(0.5, 10);
  });

  it("reads the level at both ends of the road off the points, as keepRate reads its slope", () => {
    const points = sloped(0.5, 60_000);
    for (let i = 56; i < points.length; i++) points[i].netIncome -= 9000;
    const road = roadSummary(analyzeCurve(points, 0), answersWith({ childAges: [3, 7], childDisabled: [false, false] }), points)!;
    expect(road.netAtLo).toBe(10_000 + 0.5 * 27_000);
    expect(road.netAtHi).toBe(10_000 + 0.5 * 56_000 - 9000);
    expect(road.keepRate).toBeCloseTo((road.netAtHi! - road.netAtLo!) / (road.hi - road.lo), 10);
  });
});

describe("keepNext", () => {
  it("measures the next $10,000 from the last sampled point at or below where the household stands", () => {
    expect(keepNext(sloped(0.5), 30_000)).toEqual({ over: 10_000, kept: 0.5 });
    expect(keepNext(sloped(0.5), 30_400)).toEqual({ over: 10_000, kept: 0.5 });
  });

  it("is about zero on a plateau and negative across a cliff step", () => {
    const flat = sloped(0.5);
    for (let i = 30; i <= 40; i++) flat[i].netIncome = flat[30].netIncome;
    expect(keepNext(flat, 30_000)!.kept).toBeCloseTo(0, 10);
    const cliff = sloped(0.5);
    for (let i = 35; i < cliff.length; i++) cliff[i].netIncome -= 20_000;
    expect(keepNext(cliff, 30_000)!.kept).toBeCloseTo(0.5 - 2, 10); // $5,000 gained, $20,000 lost
  });

  it("shrinks to the axis end, and is null with less than a step left", () => {
    expect(keepNext(sloped(0.5), 146_000)).toEqual({ over: 4000, kept: 0.5 });
    expect(keepNext(sloped(0.5), 150_000)).toBeNull();
    expect(keepNext(sloped(0.5), 200_000)).toBeNull();
  });
});

// Structural invariants across the committed sweep, independent of PolicyEngine
// release updates (new-applicant vs continuing CCDF or parameter refreshes).
describe("the road on the committed sweep, single parent of two", () => {
  it("Missouri: road spans 2026 poverty to twice poverty and has a real cliff and reach figure", () => {
    const { road } = roadFor("MO");
    expect(road).toMatchObject({ lo: 27_000, hiStart: 55_000, hi: 56_000 });
    expect(road!.keepRate).toBeCloseTo((road!.netAtHi! - road!.netAtLo!) / (road!.hi - road!.lo), 10);
    expect(road!.worst).not.toBeNull();
    expect(road!.worst!.drop).toBeGreaterThan(0);
    expect(road!.familiesBelowHi).toBeGreaterThan(50);
    expect(road!.familiesBelowHi).toBeLessThan(80);
  });

  it("New Mexico: positive keep rate with no cliff on the road", () => {
    const { road } = roadFor("NM");
    expect(road!.keepRate!).toBeGreaterThan(0);
    expect(road!.cliffs).toEqual([]);
    expect(road!.worst).toBeNull();
  });

  it("a keep rate is a slope, not a level: netAtLo and netAtHi reconcile with keepRate across states", () => {
    for (const state of ["MI", "WI", "NM"]) {
      const r = roadFor(state).road!;
      expect(r.netAtLo).toBeGreaterThan(0);
      expect(r.netAtHi).toBeGreaterThan(0);
      expect(r.keepRate).toBeCloseTo((r.netAtHi! - r.netAtLo!) / (r.hi - r.lo), 10);
    }
  });

  it("every state's road sits inside its committed axis with a finite keep rate", () => {
    const rates = STATE_CODES.map((state) => roadFor(state).road?.keepRate ?? null);
    expect(rates.filter((r) => r === null)).toEqual([]);
    expect(rates.every((r) => Number.isFinite(r!))).toBe(true);
    const mean = rates.reduce<number>((sum, r) => sum + r!, 0) / rates.length;
    expect(mean).toBeGreaterThan(-1);
    expect(mean).toBeLessThan(1);
  });
});
