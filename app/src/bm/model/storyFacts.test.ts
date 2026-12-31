import { expect, it } from "vitest";
import { CCDF_BALANCE_BILLING_BARRED_STATES, loadStateFile, loadSummary, readData, STATE_CODES } from "@hotgap/core";
import { benefitAnnual, careAtPay, creditsOf, lastPay, payBands, PLACES_BENEFITS, totalCredits, buildStoryViewModel, evaluatedStateCurve, formatOfADollar, perMonth, type EvaluatedCurveFile } from "./index.js";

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
  const vm = buildStoryViewModel({ ...input, benefit: "childcare" });
  expect(vm.mode).toBe("country");
  expect(vm.nationalCounts.totalJurisdictions).toBe(51);
  expect(vm.nationalCounts.modeledJurisdictions + vm.nationalCounts.entryGapCount).toBe(51);
  expect(vm.nationalCounts.endedByComparePay + vm.nationalCounts.partlyCoveredAtComparePay + vm.nationalCounts.mostlyCoveredAtComparePay).toBe(vm.nationalCounts.modeledJurisdictions);
  expect(new Set(vm.anchors.map(a => a.state.code)).size).toBe(4);
  expect(vm.anchors.map(a => a.role)).toEqual(["most_lasts", "most_stops", "soonest_stops", "fades"]);
  const [lasting, stops, early, gradual] = vm.anchors.map(a => a.state.help);
  expect(lasting.lastAnnual).toBe(vm.anchors[0].state.axisTop);
  expect(stops.ending).toBe("stops");
  expect(early.lastAnnual).toBe(Math.min(...vm.allStates.filter(s => s.help.ending === "stops").map(s => s.help.lastAnnual!)));
  expect(gradual.ending).not.toBe("stops");
  const coverage = (s: typeof vm.allStates[number]) => s.help.covered.reduce((n, share) => n + share, 0);
  expect(coverage(vm.anchors[0].state)).toBeGreaterThan(coverage(vm.anchors[2].state));
  const rotated = curves.map((c, i) => ({ ...c, code: curves[(i + 1) % curves.length].code })).reverse();
  const moved = buildStoryViewModel({ ...input, benefit: "childcare", curves: rotated });
  expect(moved.anchors.map(a => a.state.name)).toEqual(vm.anchors.map(a => a.state.name));
  expect(vm.provenance.canonicalHref).toBe("https://example.org/places?family=single-2&benefit=childcare&raise=40000-60000&lang=es-US");
  expect(vm.provenance.citationText).not.toMatch(/80903|18\.27|secret/);
});

it("uses combined income when the family has no modeled care bill", () => {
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

it("ranks all 51 places by the selected measure and limits entry-only flags to care", () => {
  for (const benefit of PLACES_BENEFITS) {
    const vm = buildStoryViewModel({ ...input, benefit });
    expect(vm.ranked).toHaveLength(51);
    expect(new Set(vm.anchors.map(a => a.state.code)).size).toBe(4);
    expect(vm.nationalCounts.modeledJurisdictions).toBe(["childcare", "all"].includes(benefit) ? 49 : 51);
    const values = vm.ranked.map(s => s.rankValue ?? -1);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    for (const s of vm.allStates) {
      const fields = s.points.map(p => p.taxes);
      const expected = benefit === "all" ? perMonth(s.points[60].netIncome)
        : benefit === "medicaid" ? lastPay(s.coverage.basic) ?? lastPay(s.coverage.adults)
        : benefit === "snap" ? perMonth(s.points[40].programs.snap)
        : benefit === "childcare" ? s.points.filter(p => p.programs.childcare > 0).at(-1)?.earnings ?? null
        : benefit === "credits" ? Math.round(Math.max(...fields.map(t => t!.federalRefundableCredits + t!.stateRefundableCredits + t!.localRefundableCredits)))
        : perMonth(Math.max(...s.points.map(p => p.programs.aca + (p.statePremiumAssistance ?? 0))));
      expect(s.rankValue, s.code + benefit).toBe(expected);
    }
  }
});

it("separates the adult limit, children's coverage, expansion and observed gaps", () => {
  const vm = buildStoryViewModel({ ...input, benefit: "medicaid" });
  const state = (code: string) => vm.allStates.find(s => s.code === code)!;
  expect(state("CO").coverage).toMatchObject({ expanded: true, adults: [{ from: 0, through: 37000 }], kids: [{ from: 0, through: 72000 }], gaps: [] });
  expect(state("TX").coverage).toMatchObject({ expanded: false, adults: [{ from: 0, through: 4000 }], kids: [{ from: 0, through: 56000 }], gaps: [{ from: 5000, through: 26000 }] });
  expect(state("WI").coverage).toMatchObject({ expanded: false, gaps: [] });
  for (const code of ["MN", "NY", "OR", "DC"]) expect(state(code).coverage.basic).toEqual([{ from: 38000, through: 54000 }]);
  expect(vm.allStates.every(s => s.series === null)).toBe(true);
  const adult = evaluatedStateCurve("TX", "single-0");
  const noMedicaid = buildStoryViewModel({ ...input, curves: [adult], familyId: "single-0", benefit: "medicaid" });
  expect(noMedicaid.ranked[0].rankValue).toBeNull();
  expect(noMedicaid.ranked[0].coverage.gaps[0].from).toBe(0);
});

it("preserves multiple premium bands, extra state help and the exact and legacy refund bases", () => {
  const vm = buildStoryViewModel({ ...input, benefit: "aca" });
  const co = vm.allStates.find(s => s.code === "CO")!;
  expect(co.series!.bands).toEqual([{ from: 38000, through: 67000 }, { from: 73000, through: 106000 }]);
  expect(co.series!.extraPeakAnnual).toBeGreaterThan(0);
  expect(vm.allStates.find(s => s.code === "CT")!.series!.bands.at(-1)?.through).toBe(133000);
  expect(payBands(co.points, () => false)).toEqual([]);
  const p = co.points[40];
  expect(benefitAnnual(p, "credits")).toBe(totalCredits(creditsOf(p)));
  expect(benefitAnnual({ ...p, taxes: undefined }, "credits")).toBe(p.programs.eitc + p.programs.ctc + p.stateCredits);
  const snap = buildStoryViewModel({ ...input, benefit: "snap" });
  expect(["GA", "IA", "CO"].map(c => snap.allStates.find(s => s.code === c)!.snapLimit)).toEqual([130, 160, 200]);
});

it("uses the last observed pay with child care, including help at the highest pay tested", () => {
  const vm = buildStoryViewModel({ ...input, benefit: "childcare" });
  const limits = Object.fromEntries(vm.allStates.map(s => [s.code, s.help.lastAnnual]));
  expect(limits).toMatchObject({ CA: 91000, IL: 91000, PA: 89000, DE: 88000, IN: 72000, CO: 103000 });
  for (const s of vm.allStates) {
    const last = s.points.filter(p => p.programs.childcare > 0).at(-1)!;
    expect(s.help.lastAnnual, s.code).toBe(last.earnings);
    expect(s.help.ending === "lasts", s.code).toBe(last.earnings === s.axisTop);
  }
});

it("ranks through Basic Health Programs and names the non-expansion exceptions for this family", () => {
  const vm = buildStoryViewModel({ ...input, benefit: "medicaid" });
  expect(vm.ranked.slice(0, 4).map(s => s.code).sort()).toEqual(["DC", "MN", "NY", "OR"]);
  for (const s of vm.ranked.slice(0, 4)) {
    expect(lastPay(s.coverage.adults)).toBe(37000);
    expect(s.rankValue).toBe(54000);
  }
  expect(vm.finding.detail.fallback).toContain("41 of 51 places expanded Medicaid. In 8 of the other 10");
  expect(vm.finding.detail.fallback).toContain("Tennessee and Wisconsin");
  const adults = buildStoryViewModel({ ...input, familyId: "single-0", benefit: "medicaid",
    curves: STATE_CODES.map(s => evaluatedStateCurve(s, "single-0")) });
  expect(adults.finding.detail.fallback).toContain("In 9 of the other 10");
  expect(adults.finding.detail.fallback).toContain("Wisconsin");
  expect(adults.finding.detail.fallback).not.toContain("Tennessee");
});

it("separates tuition from the copay and never infers a gap where providers cannot charge one", () => {
  const base = curves[0].points[40];
  const p = { ...base, childcareBill: 24000, balanceBillingSaved: undefined, programs: { ...base.programs, childcare: 10800 } };
  for (const code of CCDF_BALANCE_BILLING_BARRED_STATES) {
    expect(careAtPay(code, p, 0).capMode).toBe("none");
    expect(careAtPay(code, { ...p, childcareBill: 12000, balanceBillingSaved: 12000 }, 0))
      .toEqual({ marketBill: 2000, cost: 100, capMode: "capped" });
  }
  expect(careAtPay("TX", p, 0)).toEqual({ marketBill: 2000, cost: 1100, capMode: "gap" });
  expect(careAtPay("TX", p, 92000).capMode).toBe("none");
  expect(careAtPay("TX", { ...p, programs: { ...p.programs, childcare: 0 } }, 0))
    .toEqual({ marketBill: 2000, cost: 2000, capMode: "none" });
});

it("uses the precomputed no-subsidy twin at full market tuition with no subsidy filter", () => {
  const familyId = "single-2-nosub";
  const vm = buildStoryViewModel({ ...input, familyId, benefit: "childcare",
    curves: STATE_CODES.map(s => evaluatedStateCurve(s, familyId)) });
  expect(vm.benefit).toBe("all");
  expect(vm.nationalCounts.modeledJurisdictions).toBe(51);
  expect(vm.provenance.canonicalHref).toContain("family=single-2-nosub");
  expect(vm.finding.detail.fallback).toContain("pays the full child care bill");
  expect(vm.provenance.citationText).toContain("no child care help");
  expect(vm.provenance.canonicalHref).not.toContain("benefit=");
  expect(vm.allStates.every(s => s.help.lastAnnual === null)).toBe(true);
  const point = vm.allStates.find(s => s.code === "CO")!.points[40];
  const aided = curves.find(s => s.code === "CO")!.points[40];
  expect(point.childcareBill).toBeCloseTo(aided.childcareBill! + (aided.balanceBillingSaved ?? 0));
  expect(point.childcareBill).toBeGreaterThan(0);
  expect(benefitAnnual(point, "childcare")).toBe(0);
});
