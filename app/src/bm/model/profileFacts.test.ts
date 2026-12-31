import { expect, it } from "vitest";
import { ARCHETYPES, fpl2026, loadSummary, reachCell, STATE_CODES, stateDefaults, stateEmpiricalFor } from "@hotgap/core";
import { buildStateProfileViewModel, evaluatedStateCurve, perMonth } from "./index.js";

const summary = loadSummary();
const rulesMeta = { date: summary.generated.slice(0, 10), version: summary.model?.version ?? null };
const profile = (code: string, familyId = "single-2") => buildStateProfileViewModel({
  curve: evaluatedStateCurve(code, familyId), familyId, monthlyRent: stateDefaults(code).monthlyRent,
  empirical: stateEmpiricalFor(code), rulesMeta,
});

it("distinguishes capped tuition, a modeled gap and no help in the family budget", () => {
  for (const [code, key] of [["CO", "careCappedNote"], ["DC", "careCappedNoteDc"], ["TX", "careCapNote"]]) {
    const curve = evaluatedStateCurve(code, "single-2");
    const capped = code !== "TX";
    const points = curve.points.map(p => ({ ...p, childcareBill: capped ? 12000 : 24000,
      balanceBillingSaved: capped ? 12000 : undefined, programs: { ...p.programs, childcare: 10800 } }));
    const vm = buildStateProfileViewModel({ curve: { ...curve, points }, familyId: "single-2", monthlyRent: 1800, rulesMeta });
    expect(vm.hasCareCapGap).toBe(!capped);
    expect(vm.careNote?.key).toBe("places." + key);
    expect(vm.questions[0].notes).toContainEqual(vm.careNote);
    expect(vm.careNote?.fallback).toContain(capped ? "full market rate" : "may charge families the difference");
    expect(profile(code, "single-2-nosub").careNote).toBeNull();
  }
});

it("reconciles the capped DC bill, help, and out-of-pocket increase with the brief's waterfall", () => {
  const vm = profile("DC");
  const climb = vm.questions[2];
  const bill = climb.rows.find(r => r.label === "Child care bill")!.amountText;
  expect(bill).toBe("−$552");
  expect(climb.rows.find(r => r.label === "Child care help")!.amountText).toBe("$420");
  expect(climb.notes.find(n => n.key === "profile.careHoursClimbNote")?.params)
    .toMatchObject({ bill: bill.slice(1), hasNet: "yes", net: "$132" });
  expect(vm.lead.careHoursNote?.params?.amount).toBe("$132");
});

it("uses the displayed child care bill in every state's proration note", () => {
  for (const code of STATE_CODES) {
    const climb = profile(code).questions[2];
    const note = climb.notes.find(n => n.key === "profile.careHoursClimbNote");
    if (note) expect(climb.rows.find(r => r.label === "Child care bill")?.amountText, code).toBe("−" + note.params!.bill);
  }
});

it("uses the 2026 guideline and family-earnings road for each household, including dual earners and Alaska/Hawaii", () => {
  for (const [code, exact] of [["AK", 34150], ["HI", 31420], ["CO", 27320]] as const) {
    const vm = profile(code);
    expect(vm.fplAnnual).toBe(exact);
    expect(vm.lineAnnual).toBe(Math.round(exact / 1000) * 1000);
    expect(vm.twiceAnnual).toBe(Math.ceil(2 * exact / 1000) * 1000 + 1000);
    expect(vm.figure.keptSeries.at(-1)!.annualPay).toBe(vm.axisTop);
    if (code !== "CO") expect(vm.axisTop).toBeGreaterThan(150000);
  }
  // Dual-earner household subtracts the fixed $15,080 spouse pay from the 2026 4-person poverty line ($33,000).
  const dual = profile("CO", "married-dual-2");
  expect(dual.spousePay).toBe(15080);
  expect(dual.lineAnnual).toBe(18000);
  expect(dual.twiceAnnual).toBe(52000);
});

it("reports known IRS and USDA figures, isolates Colorado's child care observations and keeps earnings margins on earnings", () => {
  for (const code of STATE_CODES) {
    const vm = profile(code);
    const data = stateEmpiricalFor(code)!;
    expect(vm.countyName.length).toBeGreaterThan(0);
    expect(vm.questions.map(q => q.question.key)).toEqual(["enough", "adds", "climb", "ends", "reach", "affected", "who"].map(id => "profile.questions." + id));
    const [,,,, participation, reach, decisions] = vm.questions;
    expect(participation.rows[0]).toMatchObject({ badgeText: "We know", amountText: data.eitcParticipation.value + "%" });
    expect(participation.rows[1].amountText).toBe(data.snapTakeUp.value + "%");
    expect(participation.citations.some(c => c.url.includes("irs.gov"))).toBe(true);
    const evidence = JSON.stringify([participation, decisions]);
    if (code === "CO") {
      expect(evidence).toContain("14,517");
      expect(evidence).toContain("20,099");
      expect(evidence).toContain("117,000,000");
      expect(participation.callout?.amountText).toBe("$117,000,000");
      expect(decisions.callout).toBeUndefined();
      expect(decisions.rows.some(r => r.amountText === "$117,000,000")).toBe(false);
      expect(participation.rows[2].badgeText).toBe("Partly");
    } else {
      expect(evidence).not.toMatch(/14,517|20,099|117,000,000|Colorado|CCCAP|colorado\.gov/);
      expect(participation.callout).toBeNull();
      expect(decisions.callout).toBeUndefined();
      expect(participation.rows[2].badgeText).toBe("Not yet");
    }
    expect(vm.reach).toEqual(data.reach.cells["single-2"]);
    expect(reach.notes[0].key).toBe("profile.recordsNote");
    if (vm.reach!.medianBounds90) {
      for (const bound of vm.reach!.medianBounds90) expect(reach.rows[1].sublabel).toContain(bound.toLocaleString("en-US"));
      expect(reach.notes.some(n => n.key === "profile.seZeroNote")).toBe(false);
    }
    expect(JSON.stringify(vm)).not.toContain(String.fromCharCode(8212));
  }
  const mismatch = buildStateProfileViewModel({ familyId: "single-2", curve: evaluatedStateCurve("AK", "single-2"),
    monthlyRent: 900, rulesMeta, empirical: stateEmpiricalFor("CO") });
  expect(mismatch.questions[4].status).toBe("not_yet");
  expect(JSON.stringify(mismatch)).not.toContain("Colorado");
});

it("preserves exactly three suppressed Census cells with no invented count, across every surveyed shape", () => {
  const suppressed: string[] = [];
  for (const code of STATE_CODES) for (const a of ARCHETYPES.filter(a => !a.id.endsWith("-nosub"))) {
    const vm = profile(code, a.id), q = vm.questions[5];
    expect(vm.fplAnnual).toBe(fpl2026(code, 1 + Number(a.married) + a.childAges.length));
    if (reachCell(code, a.id) === null) {
      suppressed.push(code + "/" + a.id);
      expect(q).toMatchObject({ status: "not_yet", badgeKey: "sampleTooSmall", badgeText: "Sample too small", rows: [], answer: null });
      expect(q.missingNotes[0].key).toBe("profile.suppressedCell");
      expect(vm.reach).toMatchObject({ status: "suppressed", households: null, n: null, medianEarnings: null, medianBounds90: null });
    } else {
      expect(vm.reach!.households).toBeGreaterThan(0);
      expect(q.rows[0].amountText).toBe(vm.reach!.households!.toLocaleString("en-US"));
    }
  }
  expect(suppressed.sort()).toEqual(["DC/married-2", "DC/single-3", "ME/single-3"]);
}, 20000);

it("stacks only cash and credits and preserves gaps in coverage", () => {
  const curve = evaluatedStateCurve("CO", "single-2");
  curve.points = curve.points.map((p, i) => ({ ...p, programs: { ...p.programs, medicaid: i === 1 || i === 3 ? 50000 : 0 }, childPrograms: {} }));
  const vm = buildStateProfileViewModel({ curve, familyId: "single-2", monthlyRent: 1800, rulesMeta });
  expect(vm.figure.coverageRanges.filter(r => r.label.startsWith("Adults")).map(r => r.fromAnnual)).toEqual([1000, 3000]);
  expect(vm.figure.keptSeries[1].monthly).toBe(perMonth(curve.points[1].netIncome));
  expect(vm.figure.stackedHelp.at(-1)!.series[1].top).toBeLessThan(perMonth(50000));
});

it("uses the first and last available pay when a profile covers only a narrow range", () => {
  const curve = evaluatedStateCurve("CO", "single-2");
  for (const [first, last, lowerPay, upperPay] of [[30, 42, 30000, 42000], [5, 10, 10000, 10000], [60, 62, 60000, 60000]]) {
    const points = curve.points.slice(first, last + 1);
    const vm = buildStateProfileViewModel({ curve: { ...curve, points, axisTop: points.at(-1)!.earnings },
      familyId: "single-2", monthlyRent: 1800, rulesMeta });
    expect(vm.lineAnnual).toBe(lowerPay);
    expect(vm.twiceAnnual).toBe(upperPay);
    expect(vm.questions[2].status).toBe(lowerPay === upperPay ? "not_yet" : "known");
    expect(JSON.stringify(vm)).not.toMatch(/NaN|Infinity|pay doubles/);
  }
});
