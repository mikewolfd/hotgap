import { expect, it } from "vitest";
import { loadStateFile, loadSummary, readData, STATE_CODES } from "@hotgap/core";
import { buildStoryViewModel, evaluatedStateCurve, formatOfADollar, perMonth, type EvaluatedCurveFile } from "./index.js";

const familyId = "single-2";
const curves = STATE_CODES.map(code => evaluatedStateCurve(code, familyId));
const input = { familyId, curves, selectedCodes: [], summaryMeta: loadSummary(),
  canonicalHref: "https://example.org/places?state=CO&pay=18.27&zip=80903&kids=3,7&pin=heavy&lang=es-US#secret" };

it("reads all 51 corrected curves, rejects mismatched files, and never substitutes raw net income", () => {
  const co = curves.find(c => c.code === "CO")!;
  const file = loadStateFile("CO")!;
  const evaluated = structuredClone(readData<EvaluatedCurveFile>("curves/CO.json")!);
  expect(co.points[50].netIncome).toBe(evaluated.archetypes[familyId].netIncome[50]);
  expect(co.points[50].netIncome).not.toBe(file.archetypes[familyId].points[50].netIncome);
  evaluated.archetypes[familyId].netIncome[50] += 1;
  expect(() => evaluatedStateCurve("CO", familyId, { evaluated })).toThrow("mismatch");
  expect(curves).toHaveLength(51);
  expect(curves.every(c => !!c.countyName)).toBe(true);
  expect(curves.find(c => c.code === "CT")!.countyName).toContain("Planning Region");
});

it("applies Rule 19 to actual dollars at the higher pay, including losses and a changed raise", () => {
  for (const raise of [{ from: 40000, to: 60000 }, { from: 10000, to: 30000 }, { from: 50000, to: 90000 }]) {
    const vm = buildStoryViewModel({ ...input, raise });
    const { rows, moreOnFewerCents } = vm.raise;
    expect(rows).toHaveLength(51);
    const independent = curves.map(c => {
      const before = c.points[raise.from / c.step].netIncome, after = c.points[raise.to / c.step].netIncome;
      return { code: c.code, after: perMonth(after), before: perMonth(before), share: (after - before) / (raise.to - raise.from) };
    }).sort((a, b) => b.after - a.after);
    expect(rows.map(r => r.afterMonthly)).toEqual(independent.map(r => r.after));
    for (const row of rows) {
      const expected = independent.find(s => s.code === row.code)!;
      expect(row).toMatchObject({ beforeMonthly: expected.before, afterMonthly: expected.after, shareOfExtraDollar: expected.share });
    }
    expect(independent.slice(0, 13).map(r => r.code)).not.toContain(rows[50].code);
    if (raise.from === 40000) expect(moreOnFewerCents).not.toBeNull();
    if (moreOnFewerCents) {
      const { better, steepest } = moreOnFewerCents;
      expect(better.beforeMonthly).toBeGreaterThan(steepest.beforeMonthly);
      expect(better.afterMonthly).toBeGreaterThan(steepest.afterMonthly);
      expect(better.shareOfExtraDollar).toBeLessThan(steepest.shareOfExtraDollar);
    }
  }
  expect([0.11, -0.25, 1.14, -0.001, 0].map(formatOfADollar)).toEqual(["11¢", "−25¢", "$1.14", "−0.1¢", "0¢"]);
});

it("chooses four distinct examples by shape, independently of input order and state identity", () => {
  const vm = buildStoryViewModel(input);
  expect(vm.mode).toBe("country");
  expect(vm.nationalCounts.totalJurisdictions).toBe(51);
  expect(vm.nationalCounts.modeledJurisdictions + vm.nationalCounts.entryGapCount).toBe(51);
  expect(vm.nationalCounts.endedByComparePay + vm.nationalCounts.partlyCoveredAtComparePay + vm.nationalCounts.mostlyCoveredAtComparePay).toBe(vm.nationalCounts.modeledJurisdictions);
  expect(new Set(vm.anchors.map(a => a.state.code)).size).toBe(4);
  expect(vm.anchors.map(a => a.role)).toEqual(["most_lasts", "most_stops", "soonest_stops", "fades"]);
  const [lasting, stops, early, gradual] = vm.anchors.map(a => a.state.help);
  expect(lasting.endsAnnual).toBeNull();
  expect(stops.ending).toBe("stops");
  expect(early.endsAnnual).toBe(Math.min(...vm.allStates.filter(s => s.help.ending === "stops").map(s => s.help.endsAnnual!)));
  expect(gradual.ending).not.toBe("stops");
  const coverage = (s: typeof vm.allStates[number]) => s.help.covered.reduce((n, share) => n + share, 0);
  const generous = [...vm.allStates].sort((a, b) => coverage(b) - coverage(a)).slice(0, 13);
  expect(generous.map(s => s.code)).not.toContain(vm.raise.rows.at(-1)!.code);
  const rotated = curves.map((c, i) => ({ ...c, code: curves[(i + 1) % curves.length].code })).reverse();
  const moved = buildStoryViewModel({ ...input, curves: rotated });
  expect(moved.anchors.map(a => a.state.name)).toEqual(vm.anchors.map(a => a.state.name));
  expect(vm.provenance.canonicalHref).toBe("https://example.org/places?family=single-2&raise=40000-60000&lang=es-US");
  expect(vm.provenance.citationText).not.toMatch(/80903|18\.27|secret/);
});

it("uses money help for the four examples when the family has no modeled care bill", () => {
  const familyId = "single-0";
  const curves = STATE_CODES.map(s => evaluatedStateCurve(s, familyId));
  const vm = buildStoryViewModel({ ...input, curves, familyId });
  expect(new Set(vm.anchors.map(a => a.state.code)).size).toBe(4);
  expect(vm.finding.title.fallback).not.toContain("child care");
  expect(vm.nationalCounts.endedByComparePay).toBe(0);
});

it("uses the actual single and common pair axes, including a family above $200k", () => {
  const familyId = "married-3";
  const curves = ["AK", "HI"].map(s => evaluatedStateCurve(s, familyId));
  const alaska = buildStoryViewModel({ ...input, familyId, curves, selectedCodes: ["AK"] });
  expect(alaska.chartAxisTop).toBe(curves[0].axisTop);
  expect(alaska.chartAxisTop).toBeGreaterThan(200000);
  const pair = buildStoryViewModel({ ...input, familyId, curves, selectedCodes: ["AK", "HI"] });
  expect(pair.chartAxisTop).toBe(Math.min(...curves.map(s => s.axisTop)));
  expect(pair.pairNotes).not.toBeNull();
  const difference = Math.abs(perMonth(curves[0].points[60].netIncome) - perMonth(curves[1].points[60].netIncome));
  expect(pair.finding.leadMonthly).toBe(difference < 50 ? 0 : difference);
});
