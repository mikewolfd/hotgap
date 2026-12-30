import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { answersFor, archetypeById, evaluateCurve, loadStateFile, parsePEResponse, type CurvePoint } from "@hotgap/core";
import { point as flat } from "../../core/src/testing.js";
import { deepestFall, stateMetrics, wideTop } from "./metrics.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../fixtures/pe-ca-single-1kid-101.json", import.meta.url), "utf8"),
);
const fixturePoints = parsePEResponse(fixture, 101);
const single1 = archetypeById("single-1");
const evaluated = (points: CurvePoint[], state = "CA") =>
  evaluateCurve(answersFor(state, single1), { year: "2026", currentEarnings: 0, points }, "archetype");
/** California's single-1 care bill: one 3-year-old at the county's preschool price, a year. */
const SINGLE_1_BILL = 12 * (answersFor("CA", single1).monthlyChildcare ?? 0);

describe("stateMetrics on the committed CA fixture", () => {
  // The recorded curve has no assigned state premium assistance. Its
  // deferred Head Start drop falls in the $29k–$74k danger zone.
  it("computes biggestLoss, cliffCount, dangerWidth, safeExit, and leap", () => {
    const m = stateMetrics(evaluated(fixturePoints));
    expect(m.biggestLoss).toBe(22103);
    expect(m.cliffCount).toBe(4);
    expect(m.deferredCliffCount).toBe(1);
    expect(m.dangerWidth).toBe(57000);
    expect(m.safeExit).toBe(91000);
    expect(m.leap).toBe(45000);
    // The worst step carries its own facts (places review B3): the Head Start
    // end at $30k, deferred and counted.
    expect(m.biggestLossAt).toBe(30000);
    expect(m.biggestLossPrograms).toEqual(["headstart"]);
    // The axis the cell was swept to, so "past the axis" can be said in dollars (places rerun S6, N9).
    expect(m.axisTop).toBe(100000);
  });
});

describe("stateMetrics on the committed Ohio file", () => {
  it("reads the worst step's earnings and programs off the single-parent curve", () => {
    const file = loadStateFile("OH")!;
    const single2 = archetypeById("single-2");
    const ev = evaluateCurve(answersFor("OH", single2), { year: file.year, currentEarnings: 0, points: file.archetypes["single-2"].points }, "archetype");
    const m = stateMetrics(ev);
    expect(m.biggestLoss).toBe(Math.round(ev.analysis.worstCliff!.drop));
    expect(m.biggestLossAt).toBe(ev.analysis.worstCliff!.startEarnings);
    expect(m.biggestLossPrograms).toEqual(ev.analysis.worstCliff!.programsLost);
    expect(m.axisTop).toBe(file.archetypes["single-2"].points.at(-1)!.earnings);
  });
});

describe("stateMetrics on the road out of poverty (Plan 9)", () => {
  const single2 = archetypeById("single-2");
  const forState = (state: string) => {
    const file = loadStateFile(state)!;
    return stateMetrics(evaluateCurve(answersFor(state, single2), { year: file.year, currentEarnings: 0, points: file.archetypes["single-2"].points }, "archetype"));
  };

  it("Missouri's road spans 2026 poverty to twice poverty and reconciles slope, levels and cliffs", () => {
    const m = forState("MO");
    expect(m.roadLo).toBe(27000);   // $27,320 for three in 2026, snapped to the sweep's $1,000
    expect(m.roadHi).toBe(56000);   // the step out of $55,000 — the first point at or above $54,640 — carried to its end
    expect(m.keepRate).toBeCloseTo((m.netAtRoadHi! - m.netAtRoadLo!) / (m.roadHi! - m.roadLo!), 3);
    expect(m.roadCliffCount).toBeGreaterThan(0);
    expect(m.roadWorst).not.toBeNull();
    expect(m.biggestLossPosition).toBeGreaterThan(0);
  });

  it("New Mexico keeps a positive share on the road with no cliff", () => {
    const m = forState("NM");
    expect(m.keepRate!).toBeGreaterThan(0);
    expect(m.roadCliffCount).toBe(0);
    expect(m.roadWorst).toBeNull();
  });

  it("carries the level and child-care composition beside the slope across states", () => {
    for (const state of ["MI", "WI", "NM"]) {
      const m = forState(state);
      expect(m.netAtRoadLo).toBeGreaterThan(0);
      expect(m.netAtRoadHi).toBeGreaterThan(0);
      expect(m.childcareAtRoadLo).toBeGreaterThan(0);
    }
  });

  it("de-knife-edges the road with wide top (220% FPL), deepest fall, and pastRoadWorst", () => {
    const mn = forState("MN"), nj = forState("NJ");
    expect(mn.roadWideHi).toBe(61000);   // 220% of $27,320 is $60,104 → 6 steps past $55,000
    expect(mn.keepRateWide).not.toBeNull();
    expect(nj.keepRateWide).not.toBeNull();
    expect(mn.deepestFall).toBeGreaterThanOrEqual(0);
    expect(nj.deepestFall).toBeGreaterThanOrEqual(0);
  });
});

describe("the road's band helpers (R3)", () => {
  const pts = [flat(0, 10), flat(1000, 20), flat(2000, 5), flat(3000, 15), flat(4000, 30)];
  it("wideTop counts the steps from 200% to 220% of the line on from the road's last step, and is null past the axis", () => {
    // A $1,000 step and a $10,000 guideline: 200% is $20,000 and 220% $22,000, two steps on.
    expect(wideTop(pts, { hiStart: 1000 }, 10_000)).toBe(3000);
    expect(wideTop(pts, { hiStart: 3000 }, 10_000)).toBeNull();
    // 220% of a whole-dollar guideline is exact: $25,000 is $50,000 and $55,000, five steps apart, not six.
    expect(wideTop([flat(0, 1), flat(1000, 1), flat(100000, 1)], { hiStart: 50000 }, 25_000)).toBe(55000);
  });
  it("deepestFall is the start less the lowest point on the span, 0 where it never falls, null off the axis", () => {
    expect(deepestFall(pts, 1000, 4000)).toBe(15);
    expect(deepestFall(pts, 3000, 4000)).toBe(0);
    expect(deepestFall(pts, 500, 4000)).toBeNull();
  });
});

describe("stateMetrics on a curve with a care bill and a subsidy (R1)", () => {
  // California's single-1 archetype: a subsidy that pays the whole bill up to
  // $40,000 of pay and then ends, on a line rising fifty cents a dollar. The
  // points are unmarked, as the committed sweep's were before 2026-09-26.
  const subsidised = Array.from({ length: 101 }, (_, i) => {
    const e = i * 1000, subsidy = e < 40_000 ? SINGLE_1_BILL : 0;
    return flat(e, 20_000 + 0.5 * e + subsidy, { programs: { childcare: subsidy } });
  });
  const m = stateMetrics(evaluated(subsidised));

  it("reads the levels after the bill: the subsidy nets it to $0 on the road's low end, the family pays all of it at the top", () => {
    // The road for two (2026 FPL $21,640): $22,000 → the step out of $44,000.
    expect([m.roadLo, m.roadHi]).toEqual([22_000, 45_000]);
    expect(m.netAtRoadLo).toBe(20_000 + 11_000);
    expect(m.netAtRoadHi).toBe(20_000 + 22_500 - SINGLE_1_BILL);
  });

  it("moves no slope and no step: the subsidy's end is the cliff, whole, and the keep rate is the one the uncharged line had", () => {
    expect(m.biggestLoss).toBe(SINGLE_1_BILL - 500);
    expect(m.biggestLossAt).toBe(39_000);
    expect(m.biggestLossPrograms).toEqual(["childcare"]);
    expect(m.keepRate).toBe(Math.round(((20_000 + 22_500) - (20_000 + 11_000 + SINGLE_1_BILL)) / 23_000 * 10_000) / 10_000);
  });

  it("is the same whether the bill was charged on read or already at parse", () => {
    const charged = subsidised.map((p) => ({ ...p, netIncome: p.netIncome - SINGLE_1_BILL, childcareBill: SINGLE_1_BILL }));
    expect(stateMetrics(evaluated(charged))).toEqual(m);
  });
});

describe("stateMetrics on synthetic curves", () => {
  it("reports zero loss, zero danger width, safeExit 0, and leap 0 for a monotonic curve", () => {
    const pts = [flat(0, 10000), flat(50000, 15000), flat(100000, 21000)];
    // The road snaps to this curve's own $50,000 step — a three-point curve is
    // not a sweep — so its last step is the one out of $50,000 and the span
    // runs $0 → $100,000, keeping eleven cents of each dollar. The points are
    // unmarked, so the archetype's own care bill is charged at every one (R1):
    // the levels fall by it, the slope does not move.
    expect(stateMetrics(evaluated(pts))).toEqual({
      biggestLoss: 0, biggestLossAt: null, biggestLossPrograms: [], dangerWidth: 0, cliffCount: 0, deferredCliffCount: 0, safeExit: 0, leap: 0, leapIsLowerBound: false, axisTop: 100000,
      keepRate: 0.11, keepRateToLine: 0.1, netAtRoadLo: 10000 - SINGLE_1_BILL, netAtRoadHi: 21000 - SINGLE_1_BILL, roadLo: 0, roadHi: 100000, roadCliffCount: 0, roadWorst: null, biggestLossPosition: null,
      // On a $50,000 step 220% of the line is the same point as 200% of it, so the wide keep rate is the one to the line.
      keepRateWide: 0.1, roadWideHi: 50000, deepestFall: 0, pastRoadWorst: null, childcareAtRoadLo: 0,
    });
  });

  it("measures dangerWidth to the axis max when the zone never recovers, and reports safeExit null", () => {
    const pts = [flat(0, 20000), flat(50000, 30000), flat(100000, 22000)];
    const m = stateMetrics(evaluated(pts));
    expect(m.biggestLoss).toBe(8000);
    expect(m.biggestLossAt).toBe(50000);
    expect(m.biggestLossPrograms).toEqual([]); // a drop no program explains still names its step
    expect(m.cliffCount).toBe(1);
    expect(m.dangerWidth).toBe(50000); // from the $50k peak to the $100k axis end
    expect(m.safeExit).toBeNull(); // the zone never recovers within the sweep
    expect(m.leap).toBe(50000); // axisMax - zoneStart = 100000 - 50000
    expect(m.axisTop).toBe(100000);
  });
});
