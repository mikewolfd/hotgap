import { expect, it } from "vitest";
import {
  answersFor, ARCHETYPES, archetypeById, evaluateCurve, evaluateOffline, loadStateFile, STATE_CODES,
  type CurvePoint, type HouseholdEvaluation, type UnclaimedBenefit,
} from "@hotgap/core";
import { buildVerdictFacts, civicProgramKey, evaluatedStateCurve, renderMessage, setupFromFlags, type VerdictFacts } from "./index.js";

function parity(f: VerdictFacts) {
  return JSON.stringify([f.headline.numbers, f.now.receipt, f.compared, f.drops, f.programs,
    f.unclaimed.map(({ title, detail, ...numbers }) => numbers), f.reportingRules, f.office,
    f.handout.dropsAhead, f.handout.unclaimedIncluded.map(u => [u.program, u.annualAmount])]);
}

it("keeps every calculator and handout figure aligned over 1,224 reproducible hourly households", () => {
  let count = 0, deferred = 0, brackets = 0, seed = 20261229;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  for (const state of STATE_CODES) for (const shape of ARCHETYPES) {
    const a = answersFor(state, shape);
    const file = loadStateFile(state)!;
    const curve = evaluatedStateCurve(state, shape.id);
    const evaluation = evaluateCurve(a, { year: file.year, currentEarnings: 0, points: file.archetypes[shape.id].points }, "archetype");
    for (let i = 0; i < 2; i++) {
      const hours = 15 + Math.floor(random() * 31), wage = +(7.25 + 44 * random()).toFixed(2);
      const annual = wage * hours * 52;
      const setup = setupFromFlags({ state, kids: a.childAges.join(","), married: a.married, pay: String(wage),
        hours: String(hours), "heavy-hours": String(hours + 5), "childcare-subsidy": a.getsChildcareSubsidy });
      const args = { setup, evaluation: { ...evaluation, curve: { ...evaluation.curve, currentEarnings: annual },
        answers: { ...a, annualEarnings: annual, hoursPerWeek: hours } },
        pick: i ? { kind: "heavy" as const } : { kind: "pay" as const, amount: wage + 2 } };
      const c = buildVerdictFacts({ ...args, surface: "citizen" });
      const h = buildVerdictFacts({ ...args, surface: "helper" });
      if (parity(c) !== parity(h) || h.axisTop !== curve.axisTop || h.now.annualPay !== annual) throw Error(state + shape.id);
      if (h.handout.dropsAhead.length !== h.drops.filter(d => d.isAhead).length ||
          h.handout.dropsAhead.some(d => !h.drops.includes(d) || d.toAnnual <= annual) ||
          h.unclaimed.length || h.handout.unclaimedIncluded.length) throw Error("Handout mismatch");
      for (const cliff of evaluation.deferred) {
        if (!h.drops.some(d => d.toAnnual === cliff.endEarnings && d.deferral === cliff.deferral)) throw Error("Lost timing");
        deferred++;
      }
      for (const p of [h.now, h.compared!.snapshot]) {
        if (p.besideDrop) brackets++;
        if (p.receipt.reconciliationErrorAnnual !== 0 || p.nearSideReceipt && p.nearSideReceipt.reconciliationErrorAnnual !== 0)
          throw Error("Unbalanced receipt");
      }
      if (JSON.stringify([c, h]).includes(String.fromCharCode(8212))) throw Error("Disallowed punctuation");
      count++;
    }
  }
  expect(count).toBe(1224);
  expect(deferred).toBeGreaterThan(0);
  expect(brackets).toBeGreaterThan(0);
}, 30000);

function example(state = "CO", annual = 38000, id = "single-2") {
  const a = { ...answersFor(state, archetypeById(id)), annualEarnings: annual };
  const setup = setupFromFlags({ state, kids: a.childAges.join(","), married: a.married, earnings: String(annual),
    "childcare-subsidy": a.getsChildcareSubsidy });
  return { evaluation: evaluateOffline(a)!, setup, surface: "citizen" as const };
}

it("prices both sides of a step at the same typed pay and interpolated exact tax, excluding the endpoints", () => {
  const args = example("CO", 54500);
  const a = { ...args.evaluation.answers, ccdfEnrolled: true };
  const points = args.evaluation.curve.points.map((p, i): CurvePoint => {
    const tax = 80 * i, credits = i < 55 ? 3600 : 3000, care = i < 55 ? 18000 : 0;
    return {
      ...p, otherBenefits: 0, medicalOOP: 1200, childcareBill: 20000,
      programs: { ...p.programs, snap: 0, schoolmeals: 0, wic: 0, tanf: 0, childcare: care, housing: 0, ssi: 0, headstart: 0, liheap: 0 },
      taxes: { federalIncomeTax: 0, employeePayrollTax: tax, selfEmploymentTax: 0, stateIncomeTax: 0, localAndOtherTax: 0,
        totalTaxBeforeCredits: tax, federalRefundableCredits: credits, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0 },
      netIncome: p.earnings + care + credits - tax - 21200,
    };
  });
  const at = (annual: number) => buildVerdictFacts({ ...args, newFamilyLimitAnnual: 41000,
    evaluation: evaluateCurve(a, { year: "2026", currentEarnings: annual, points }, "live") });
  for (const n of [54000, 55000]) expect(at(n).now.besideDrop).toBeNull();
  const f = at(54500);
  expect(f.now.besideDrop).toMatchObject({ stepFromAnnual: 54000, stepToAnnual: 55000, dropId: "drop-54000-55000" });
  expect(f.drops[0]).toMatchObject({ primaryLabel: "CCCAP", isChildcare: true, newFamilyLimitAnnual: 41000 });
  expect(f.now.nearSideReceipt!.netIncomeAnnual - f.now.receipt.netIncomeAnnual).toBe(18600);
  for (const r of [f.now.nearSideReceipt!, f.now.receipt]) {
    expect(r.lines.find(l => l.id === "taxes")!.annual).toBe(-4360);
    expect(r.lines.find(l => l.id === "pay")!.annual).toBe(54500);
    expect(r.lines.reduce((s, l) => s + l.annual, 0)).toBe(r.netIncomeAnnual);
  }
  expect(f.headline.title.fallback).toContain("or about");
  expect(f.headline.title.fallback).toContain("tax time");
  expect(f.headline.numbers.bracket).toBe(f.now.besideDrop);
  expect(f.meta.ccdfMode).toBe("continuing");
});

it("uses the actual second evaluation for heavy hours, ignores duplicate pins, and leads with the flat range", () => {
  const args = example();
  const setup = setupFromFlags({ state: "CO", pay: "18.27", hours: "40", "heavy-hours": "50", kids: "3,7" });
  const heavyEvaluation = example("CO", 47502).evaluation;
  const pins = [{ kind: "heavy" }, { kind: "pay", amount: 24 }, { kind: "pay", amount: 24 }, { kind: "pay", amount: 20 }, { kind: "pay", amount: 26 }] as const;
  const input = { ...args, setup, heavyEvaluation, pins, pick: pins[0] };
  args.evaluation.curve.currentEarnings = 18.27 * 2080;
  const baseline = buildVerdictFacts(input);
  heavyEvaluation.curve.points = heavyEvaluation.curve.points.map(p => ({ ...p, netIncome: p.netIncome - 1200, medicalOOP: p.medicalOOP + 1200 }));
  const f = buildVerdictFacts({ ...input, surface: "helper" });
  expect(baseline.pinned).toEqual([]);
  expect(f.pinned.map(p => p.pick)).toEqual([pins[1], pins[3]]);
  expect(f.compared).toBe(f.heavyWeek);
  expect(f.compared!.paycheckDeltaMonthly).toBe(baseline.compared!.paycheckDeltaMonthly - 100);
  expect(f.compared!.snapshot.annualPay).toBeCloseTo(47502);
  expect(f.weeks!.headline.key).toBe("hours.flatRangeLead");
  expect(f.weeks!.nearlyRange.withinMonthly).toBe(200);
  expect(f.reportingRules.some(r => r.verbatimQuestion.includes("50 hours"))).toBe(true);
});

it("keeps waitlists out of offers and rejects false prompts even if upstream sends them", () => {
  const illegal = ["childcare", "housing", "headstart"].map(program => ({ program, annual: 15000 })) as UnclaimedBenefit[];
  for (const state of STATE_CODES) {
    const args = example(state, 120000);
    const ev = args.evaluation;
    const evaluation: HouseholdEvaluation = { ...ev, answers: { ...ev.answers, getsChildcareSubsidy: false, getsSnap: false },
      unclaimed: [...illegal, { program: "snap", annual: 1600 }, { program: "tanf", annual: 2800 }, { program: "wic", annual: 0 }] };
    const f = buildVerdictFacts({ ...args, evaluation });
    expect(f.unclaimed).toEqual([]);
    expect(f.waitlistedNotices.map(n => n.program)).toEqual(["housing", "childcare", "headstart"]);
    expect(f.programs.some(p => f.waitlistedNotices.some(n => n.program === p.programId))).toBe(false);
    const base = ev.curve.points[120];
    expect(f.now.receipt.netIncomeAnnual).toBe(base.netIncome - (base.programs.childcare ?? 0) - base.programs.snap);
    expect(f.now.receipt.lines.filter(l => f.waitlistedNotices.some(n => n.program === l.id)).every(l => l.annual === 0)).toBe(true);
  }
});

it("filters adult coverage gaps and keeps a genuine offer separate from the receipt and optional handout", () => {
  const args = example("TX", 12000, "single-0");
  const ev = args.evaluation;
  ev.answers = { ...ev.answers, getsSnap: false, getsMedicaid: false };
  ev.unclaimed = [{ program: "medicaid", annual: 6000 }, { program: "snap", annual: 1200 }];
  const f = buildVerdictFacts({ ...args, excludedHandoutUnclaimed: ["snap"] });
  expect(f.unclaimed.map(u => u.program)).toEqual(["snap"]);
  expect(f.handout.unclaimedIncluded).toEqual([]);
  const h = buildVerdictFacts({ ...args, surface: "helper" });
  expect(h.handout.unclaimedIncluded[0]).toBe(h.unclaimed[0]);
  expect(h.now.receipt).toEqual(f.now.receipt);
  expect(f.now.inCoverageGap).toBe(true);
  expect(f.programs.find(p => p.programId === "medicaid")?.note.key).toBe("programs.notCovered");
});

it("uses state-specific names, timing and the Medicare stop and bypass on both surfaces", () => {
  expect(civicProgramKey("schoolMeals")).toBe("schoolmeals");
  expect(civicProgramKey("headStart")).toBe("headstart");
  for (const state of ["WV", "NC", "CO"]) {
    const args = example(state);
    args.setup.medicareStop = true;
    const f = buildVerdictFacts(args);
    expect(f.stopped).toBe(true);
    expect(f.notCountedBanner).toBe(false);
    expect(f.ccdfModelGap?.status).toBe(state === "CO" ? undefined : "entry_only_model_gap");
    expect(f.stopScreen.office).toBe(f.office);
    expect(f.office.fallback.phone).toBe("211");
    expect(buildVerdictFacts({ ...args, setup: { ...args.setup, continueAnyway: true } })).toMatchObject({ stopped: false, notCountedBanner: true });
  }
  expect(renderMessage({ key: "compare.now", fallback: "Now" }, key => key)).toBe("compare.now");
});
it("subtracts unreceived help from the entire offline baseline without mutating the source", () => {
  const args = example("CO", 38000);
  const ev = args.evaluation;
  ev.answers = { ...ev.answers, getsChildcareSubsidy: false, getsWic: false };
  args.setup = { ...args.setup, getsChildcareSubsidy: false, getsWic: false };
  const original = structuredClone(ev.curve);
  const f = buildVerdictFacts({ ...args, pick: { kind: "pay", amount: 40000 } });
  expect(ev.curve).toEqual(original);
  for (const p of [f.now, f.compared!.snapshot]) {
    const raw = original.points[p.annualPay / f.step];
    expect(raw.programs.childcare).toBeGreaterThan(0);
    expect(p.receipt.netIncomeAnnual).toBe(raw.netIncome - raw.programs.childcare - raw.programs.wic);
    expect(p.receipt.reconciliationErrorAnnual).toBe(0);
    expect(p.receipt.lines.filter(l => l.id === "childcare" || l.id === "wic").every(l => l.annual === 0)).toBe(true);
    expect(f.curveSeries[p.annualPay / f.step].keptMonthly).toBe(p.receipt.keptMonthly);
  }
  expect(f.drops.some(d => d.isChildcare)).toBe(false);
  expect(f.meta.ccdfMode).toBe("off");
  expect(f.waitlistedNotices.map(n => n.program)).toContain("childcare");
});
