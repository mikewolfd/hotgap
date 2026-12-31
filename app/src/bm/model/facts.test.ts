import { expect, it, vi } from "vitest";
import { bind, bmT, loadCatalog } from "../../lib/copy.js";
import {
  answersFor, ARCHETYPES, archetypeById, evaluateCurve, evaluateOffline, loadStateFile, loadSummary, PROGRAM_IDS, STATE_CODES,
  type CurvePoint, type HouseholdEvaluation, type HouseholdFlags, type UnclaimedBenefit,
} from "@hotgap/core";
import {
  buildStateProfileViewModel, buildStoryViewModel, buildVerdictFacts, civicProgramKey, emptySetup, evaluatedStateCurve,
  canPreviewSpouseShift, formatWeeklyHoursAtWage, isExactSpouseMatch, projectDualEarnerEvaluation, weeklyHoursAtWage,
  parseCalcUrl, renderMessage, setupFromFlags, validateSetup, withChildCount, type BmMessage, type BmTranslator, type VerdictFacts,
} from "./index.js";

function parity(f: VerdictFacts) {
  return JSON.stringify([f.headline.numbers, f.now.receipt, f.compared, f.drops, f.programs,
    f.unclaimed.map(({ title, detail, ...numbers }) => numbers), f.reportingRules, f.office,
    f.handout.dropsAhead, f.handout.unclaimedIncluded.map(u => [u.program, u.annualAmount])]);
}

it.each([
  { family: "one adult", married: false, spouseWorks: false, shapes: 5 },
  { family: "a couple with one earner", married: true, spouseWorks: false, shapes: 4 },
  { family: "a couple with two earners", married: true, spouseWorks: true, shapes: 3 },
])("keeps calculator and handout figures aligned in all states for $family", ({ married, spouseWorks, shapes }) => {
  let count = 0, deferred = 0, brackets = 0, seed = 20261229;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  const schedule = () => ({ hours: 15 + Math.floor(random() * 31), wage: +(7.25 + 44 * random()).toFixed(2) });
  for (const state of STATE_CODES) for (const shape of ARCHETYPES) {
    // Draw before filtering to preserve all 1,224 original pay and hours pairs.
    const schedules = [schedule(), schedule()];
    if (shape.married !== married || shape.spouseWorks !== spouseWorks) continue;
    const a = answersFor(state, shape);
    const file = loadStateFile(state)!;
    const curve = evaluatedStateCurve(state, shape.id);
    const evaluation = evaluateCurve(a, { year: file.year, currentEarnings: 0, points: file.archetypes[shape.id].points }, "archetype");
    for (const [i, { hours, wage }] of schedules.entries()) {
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
        const tol = p.receipt.mode === "exact_2_294" ? 5 : 0;
        if (p.receipt.reconciliationErrorAnnual > tol || p.nearSideReceipt && p.nearSideReceipt.reconciliationErrorAnnual > tol)
          throw Error("Unbalanced receipt");
      }
      if (JSON.stringify([c, h]).includes(String.fromCharCode(8212))) throw Error("Disallowed punctuation");
      count++;
    }
  }
  expect(count).toBe(51 * shapes * 2);
  expect(deferred).toBeGreaterThan(0);
  expect(brackets).toBeGreaterThan(0);
}, 30000);

function example(state = "CO", annual = 38000, id = "single-2") {
  const a = { ...answersFor(state, archetypeById(id)), annualEarnings: annual };
  const setup = setupFromFlags({ state, kids: a.childAges.join(","), married: a.married, earnings: String(annual),
    "childcare-subsidy": a.getsChildcareSubsidy });
  return { evaluation: evaluateOffline(a)!, setup, surface: "citizen" as const };
}

// A known child care drop between $35k and $36k of the first earner's pay.
// Vary tax and health costs too so a preview cannot pass by shifting just net income.
function couple(flags: HouseholdFlags = {}) {
  const setup = setupFromFlags({
    state: "DC", married: true, pay: "17", hours: "32", kids: "3,7", "childcare-subsidy": true,
    "spouse-pay": "18.50", "spouse-hours": "16", "heavy-hours": "46", ...flags,
  });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const { answers } = result;
  const points = Array.from({ length: 81 }, (_, i): CurvePoint => {
    const earnings = i * 1000, tax = i * 100, medicalOOP = 6000 + i * 10, childcareBill = 30000 + i;
    const programs = Object.fromEntries(PROGRAM_IDS.map(id => [id, 0])) as CurvePoint["programs"];
    programs.childcare = i <= 35 ? 30000 : 0;
    programs.snap = 1200;
    programs.chip = 4000;
    const gross = earnings + answers.spouseAnnualEarnings;
    return {
      earnings, marketIncome: gross, netIncome: gross + programs.childcare + 1200 + 2400 - tax - medicalOOP - childcareBill,
      medicalOOP, childcareBill, programs, childPrograms: { chip: 4000 }, coverageGap: false,
      otherBenefits: 0, stateCredits: 0, totalCtc: 2400,
      taxes: { totalTaxBeforeCredits: tax, federalIncomeTax: tax, employeePayrollTax: 0, selfEmploymentTax: 0,
        stateIncomeTax: 0, localAndOtherTax: 0, repaidAdvancePtc: 0, federalRefundableCredits: 2400,
        stateRefundableCredits: 0, localRefundableCredits: 0 },
    };
  });
  const evaluation = evaluateCurve(answers, { year: "2026", currentEarnings: answers.annualEarnings, points }, "live");
  return { setup, evaluation, surface: "citizen" as const, t: bmT };
}

it("switches premiums at the exact quoted threshold between two $1,000 samples", () => {
  const args = couple({ "spouse-pay": "0", "employer-coverage": true, "employer-plan-cost": "601" });
  const points = args.evaluation.curve.points;
  const at = (pay: number) => buildVerdictFacts({ ...args, evaluation: {
    ...args.evaluation, curve: { ...args.evaluation.curve, currentEarnings: pay },
  } });
  expect(points[72].esiReplaced).toBeUndefined();
  expect(points[73].esiReplaced).toBeDefined();
  const below = at(72409), above = at(72410);
  expect(below.levers.offer?.usedMarketplaceBecauseUnaffordable).toBe(true);
  expect(below.now.receipt.lines.find(l => l.id === "medicalOOP")!.annual).toBeCloseTo(-6724.09);
  expect(above.levers.offer?.affordable).toBe(true);
  // The children already have coverage, so only the two adults need the job plan.
  expect(above.levers.planEstimateMonthly).toBe(392);
  expect(above.now.jobPlan).toBe("quote");
  expect(above.now.receipt.lines.find(l => l.id === "medicalOOP")!.annual).toBe(-7212);
  const preview = projectDualEarnerEvaluation(args.evaluation, 500, 16).curve.points[72];
  expect(preview.esiReplaced?.medicalOOP).toBe(6725);
  expect(preview.medicalOOP).toBe(7212);
});

it("previews combined pay synchronously, shifts cutoffs, and keeps the original grid and each earner separate", () => {
  const args = couple(), base = args.evaluation;
  base.unclaimed = [{ program: "wic", annual: 1000 }];
  const original = structuredClone(base);
  const originalSpouse = 15392;
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("A preview cannot request a curve"));
  try {
    expect(canPreviewSpouseShift(args.setup)).toBe(true);
    expect(canPreviewSpouseShift({ ...args.setup, married: false })).toBe(false);
    expect(canPreviewSpouseShift({ ...args.setup, spouseHoursPerWeek: 81 })).toBe(false);
    expect(canPreviewSpouseShift({ ...args.setup, spouseHoursPerWeek: null })).toBe(false);
    expect(canPreviewSpouseShift({ ...args.setup, spouseHoursPerWeek: 0, spousePayAmount: "0" })).toBe(true);
    expect(canPreviewSpouseShift({ ...args.setup, spousePayAmount: "-5" })).toBe(false);
    expect(isExactSpouseMatch(base, originalSpouse, 16)).toBe(true);
    expect(isExactSpouseMatch(base, originalSpouse, 17)).toBe(false);
    expect(isExactSpouseMatch(base, originalSpouse + 1, 16)).toBe(false);
    expect(isExactSpouseMatch({ ...base, source: "archetype" }, originalSpouse, 16)).toBe(false);
    expect(projectDualEarnerEvaluation(base, originalSpouse, 16)).toBe(base);
    const changedHours = projectDualEarnerEvaluation(base, originalSpouse, 20);
    expect(changedHours.curve.points).toBe(base.curve.points);
    expect(changedHours.answers.spouseHoursPerWeek).toBe(20);
    expect(isExactSpouseMatch(changedHours, originalSpouse, 20)).toBe(false);
    const reset = projectDualEarnerEvaluation(base, 18.5 * 40 * 52, null);
    expect(buildVerdictFacts({ ...args, evaluation: reset }).hours!.spousePayDisplay).toBe("40 hrs/wk at $18.50/hr (assumed hours)");
    const higher = projectDualEarnerEvaluation(base, originalSpouse + 2000, 20);
    expect(higher.answers).toMatchObject({ spouseAnnualEarnings: 17392, spouseHoursPerWeek: 20, hoursPerWeek: 32 });
    expect(higher.curve.currentEarnings).toBe(base.curve.currentEarnings);
    expect(higher.curve.points[32]).toEqual({ ...base.curve.points[34], earnings: 32000 });
    expect(higher.curve.points[79]).toEqual({ ...base.curve.points[80], earnings: 79000 });
    expect(higher.analysis.nextCliff?.startEarnings).toBe(33000);
    expect(higher.escape.programEnds.childcare).toBe(33000);
    expect(higher.unclaimed).toBeNull();
    expect(isExactSpouseMatch(higher, 17392, 20)).toBe(false);
    const f = buildVerdictFacts({ ...args, evaluation: higher });
    expect(f.meta.spousePreview).toBe(true);
    expect(f.nextDrop).toMatchObject({ fromAnnual: 33000, householdFromAnnual: 50392 });
    expect(f.now.receipt.reconciliationErrorAnnual).toBeLessThan(0.01);
    const lower = projectDualEarnerEvaluation(base, originalSpouse - 1500, 15);
    expect(lower.curve.points[1]).toEqual({ ...base.curve.points[0], earnings: 1000 });
    const p = lower.curve.points[30];
    expect(p.netIncome).toBe((base.curve.points[28].netIncome + base.curve.points[29].netIncome) / 2);
    expect(p).toMatchObject({ medicalOOP: 6285, childcareBill: 30028.5, earnings: 30000,
      taxes: { totalTaxBeforeCredits: 2850 }, childPrograms: { chip: 4000 }, programs: { childcare: 30000 } });
    expect(() => projectDualEarnerEvaluation(base, NaN, 21)).toThrow(RangeError);
    expect(() => projectDualEarnerEvaluation(base, 1000, -1)).toThrow(RangeError);
    expect(base).toEqual(original);
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});

it("shows individual hours and combined pay, with a real choice between the highest average and selected cash", async () => {
  const args = couple();
  const f = buildVerdictFacts(args);
  const { hours, levers } = f;
  expect(hours).toBe(f.weeks);
  expect(hours).toMatchObject({ spouseHours: 16, spousePayDisplay: "16 hrs/wk at $18.50/hr",
    spouseAnnual: 15392, householdCombinedAnnual: 43680 });
  expect(renderMessage(hours!.headline, bmT)).toContain("Your hours (with your spouse at 16 hrs/wk at $18.50/hr)");
  expect(renderMessage(hours!.headline, bmT)).toContain("combined household pay is $43,680/yr");
  expect(levers).toMatchObject({ youWage: 17, youHours: 32, youPayUnit: "hour", married: true,
    spouseWage: 18.5, spouseHours: 16, spousePayUnit: "hour", spouseAnnual: 15392, hasEmployerCoverage: false });
  expect(levers.selected).toMatchObject({ hours: 32, wage: 17, spouseWage: 18.5, spouseHours: 16, householdAnnualPay: 43680,
    monthlySpendableCash: f.now.receipt.keptEachMonthMonthly, monthlyCashOnly: f.now.receipt.spendableCashMonthly,
    monthlyFoodAid: 100, monthlyAllIn: f.now.receipt.keptMonthly, annualTaxCredits: 2400 });
  expect(levers.selected.monthlyCashOnly + 100 + 200).toBe(levers.selected.monthlyAllIn);
  const maximum = Math.max(...hours!.points.map(p => p.keepsMonthly));
  expect(levers.optimal).toMatchObject({ hours: 39, wage: 17, monthlyAllIn: maximum, monthlySpendableCash: maximum - 200,
    monthlyCashOnly: maximum - 300, avoidsDrop: true, reason: bmT("levers.avoidsDrop"),
    deltaVsCurrentMonthly: maximum - f.now.receipt.keptMonthly });
  expect(f.office).toMatchObject({ phoneSource: "state", phone: "202-727-5355" });
  expect(f.meta.medicalOopAssumption).toBe("marketplace_adult_only");
  expect(f.now.receipt.medicalOopAssumption).toBe(f.meta.medicalOopAssumption);
  const picked = buildVerdictFacts({ ...args, pick: { kind: "pay", amount: 21 } });
  expect(picked.levers.selected).toMatchObject({ wage: 21, householdAnnualPay: 21 * 32 * 52 + 15392,
    monthlyAllIn: picked.compared!.snapshot.receipt.keptMonthly });
  expect(picked.levers.optimal!.wage).toBe(21);
  const heavy = buildVerdictFacts({ ...args, pick: { kind: "heavy" }, overtime: true });
  expect(heavy.levers.selected).toMatchObject({ hours: 46, householdAnnualPay: 17 * 49 * 52 + 15392 });
  expect(heavy.hours!.householdCombinedAnnual).toBe(heavy.levers.selected.householdAnnualPay);
  const legacy = buildVerdictFacts({ ...couple({ "spouse-pay": undefined, "spouse-hours": undefined, "spouse-earnings": "25000" }), surface: "helper" });
  expect(legacy.hours).toMatchObject({ spouseHours: null, spousePayDisplay: "$25,000/yr" });
  expect(renderMessage(legacy.hours!.headline, bmT)).toContain("The first earner's hours (with their spouse at $25,000/yr)");
  const implicit = buildVerdictFacts(couple({ "spouse-hours": undefined }));
  expect(implicit.hours!.spousePayDisplay).toContain("40 hrs/wk at $18.50/hr (assumed hours)");
  const es = bind((await loadCatalog("es-US")).bm);
  const translated = buildVerdictFacts({ ...args, locale: "es-US", t: es });
  expect(renderMessage(translated.hours!.headline, es)).toContain("tu cónyuge, 16 h/semana a $18.50/h");
  expect(translated.levers.optimal!.reason).toBe(es("levers.avoidsDrop"));
});

it("separates a couple's actual pay from the sample spouse used for offline benefit limits", () => {
  const args = couple();
  const evaluation = evaluateOffline(args.evaluation.answers)!;
  const f = buildVerdictFacts({ ...args, evaluation });
  const text = renderMessage(f.hours!.headline, bmT);
  expect(text).toContain("combined household pay is $43,680/yr");
  expect(text).toContain("sample household with $15,080/yr in spouse pay");
  expect(f.drops[0].householdFromAnnual).toBe(f.drops[0].fromAnnual + 15392);
  expect(isExactSpouseMatch(evaluation, 15392, 16)).toBe(false);
});

it("converts both sides of drops and known cutoffs into weekly hours, reversing overtime above 40", () => {
  const f = buildVerdictFacts(couple());
  const drop = f.drops[0];
  expect(f.handout.dropsAhead[0]).toBe(drop);
  expect(drop).toMatchObject({ fromAnnual: 35000, toAnnual: 36000, householdFromAnnual: 50392, householdToAnnual: 51392 });
  expect(drop.weeklyHoursAtWage).toBeCloseTo(36000 / (52 * 17));
  expect(drop.fromWeeklyHoursAtWage).toBeCloseTo(35000 / (52 * 17));
  expect(formatWeeklyHoursAtWage(drop.fromWeeklyHoursAtWage, 17, bmT)).toBe("about 40 hrs/wk at $17/hr");
  const care = f.programs.find(p => p.programId === "childcare")!;
  expect(care.weeklyHoursAtWage).toBe(drop.fromWeeklyHoursAtWage);
  expect(care.householdUntilAnnual).toBe(50392);
  expect(f.programs.filter(p => p.lastsPastAxis).every(p => p.weeklyHoursAtWage === null)).toBe(true);
  expect(weeklyHoursAtWage(17 * 52 * 55, 17, true)).toBe(50);
  expect(weeklyHoursAtWage(35000, 0)).toBeNull();
  expect(formatWeeklyHoursAtWage(null, 17)).toBeNull();
  expect(formatWeeklyHoursAtWage(60, 17, bmT)).toBe("about 60 hrs/wk at $17/hr");
  for (const hours of [60.01, 63, 96, 101]) expect(formatWeeklyHoursAtWage(hours, 17, bmT)).toBeNull();
  const salary = buildVerdictFacts(couple({ unit: "year", pay: "30000" }));
  expect(salary.hours).toBeNull();
  expect(salary.levers.optimal).toBeNull();
  expect(salary.drops[0].weeklyHoursAtWage).toBeNull();
  expect(salary.programs.every(p => p.weeklyHoursAtWage === null)).toBe(true);
});

it("matches coverage and food headings without giving coverage a dollar value, in both languages", async () => {
  const args = example("DC", 12000);
  args.evaluation.answers = { ...args.evaluation.answers, getsMedicaid: false, getsWic: false };
  args.evaluation.unclaimed = [{ program: "medicaid", annual: 5900 }, { program: "wic", annual: 1200 }];
  for (const locale of ["en", "es-US"] as const) {
    const { bm } = await loadCatalog(locale);
    const t = bind(bm);
    const forbidden = /\u2014|hotgap|\b(eligibility|portal|verify|compliance|case)\b/i;
    for (const section of [bm.setup, bm.hours, bm.levers, bm.verdict, bm.receipt, bm.unclaimed, bm.office]) {
      expect(JSON.stringify(section)).not.toMatch(forbidden);
    }
    for (const surface of ["citizen", "helper"] as const) {
      const f = buildVerdictFacts({ ...args, surface, locale, t });
      const [coverage, food] = f.unclaimed;
      const lead = locale === "en" ? (surface === "citizen" ? "Help you may qualify for" : "Help the household may qualify for")
        : (surface === "citizen" ? "Ayuda para la que podrías calificar" : "Ayuda para la que el hogar podría calificar");
      expect(renderMessage(coverage.title, t)).toBe(lead + ": " + coverage.displayName);
      expect(coverage).toMatchObject({ monthlyAmount: 0, annualAmount: 0 });
      expect(renderMessage(food.title, t)).toBe(lead + ": " + food.displayName + (locale === "en" ? " (about $100/mo)" : " (unos $100/mes)"));
      expect(t("unclaimed.titleAnon", { program: food.displayName })).not.toContain("$");
      expect(f.programs.filter(p => p.status === "could").every(p => p.weeklyHoursAtWage === null)).toBe(true);
    }
  }
});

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
  expect(f.drops[0]).toMatchObject({ primaryLabel: "Child care help (CCCAP)", isChildcare: true, newFamilyLimitAnnual: 41000 });
  expect(f.now.nearSideReceipt!.netIncomeAnnual - f.now.receipt.netIncomeAnnual).toBe(18600);
  for (const r of [f.now.nearSideReceipt!, f.now.receipt]) {
    expect(r.lines.find(l => l.id === "taxes")!.annual).toBe(-4360);
    expect(r.lines.find(l => l.id === "pay")!.annual).toBe(54500);
    expect(r.lines.reduce((s, l) => s + l.annual, 0)).toBe(r.netIncomeAnnual);
  }
  expect(f.headline.title.fallback).toContain("or about");
  expect(f.headline.title.fallback).toContain("yearly tax credits");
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
  expect(f.weeks!.nearlyRange.withinMonthly).toBe(50);
  const plateauEval = {
    ...args.evaluation,
    curve: {
      ...args.evaluation.curve,
      points: args.evaluation.curve.points.map(p => ({
        ...p,
        netIncome: p.earnings < 34000 ? 30000 + p.earnings * 0.5
          : p.earnings <= 52000 ? 48000 - Math.abs(p.earnings - 46000) * 0.04
          : 42000,
      })),
    },
  };
  expect(buildVerdictFacts({ ...input, evaluation: plateauEval }).weeks!.headline.key).toBe("hours.flatRangeLead");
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
    expect(f.now.receipt.netIncomeAnnual).toBe(base.netIncome - (base.programs.childcare ?? 0) - (base.balanceBillingSaved ?? 0) - base.programs.snap);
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

it("keeps a child's measured coverage when the adult falls in the Texas coverage gap", () => {
  const input = example("TX", 27000);
  const ev = input.evaluation;
  ev.answers = { ...ev.answers, getsMedicaid: false };
  ev.unclaimed = [];
  ev.unclaimedCurve = ev.curve.points.map(({ earnings }) => ({
    earnings, adultMedicaid: 0, childMedicaid: earnings < 40000 ? 6000 : 0,
  }));
  const f = buildVerdictFacts(input);
  expect(f.unclaimed).toMatchObject([{ program: "medicaid", displayName: "Texas Medicaid (children)" }]);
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
    expect(p.receipt.netIncomeAnnual).toBe(raw.netIncome - raw.programs.childcare - (raw.balanceBillingSaved ?? 0) - raw.programs.wic);
    expect(p.receipt.lines.find(l => l.id === "childcareBill")?.annual).toBe(-((raw.childcareBill ?? 0) + (raw.balanceBillingSaved ?? 0)));
    expect(p.receipt.reconciliationErrorAnnual).toBeLessThanOrEqual(p.receipt.mode === "exact_2_294" ? 5 : 0);
    expect(p.receipt.lines.filter(l => l.id === "childcare" || l.id === "wic").every(l => l.annual === 0)).toBe(true);
    expect(f.curveSeries[p.annualPay / f.step].keptMonthly).toBe(p.receipt.keptMonthly);
  }
  expect(f.drops.some(d => d.isChildcare)).toBe(false);
  expect(f.meta.ccdfMode).toBe("off");
  expect(f.waitlistedNotices.map(n => n.program)).toContain("childcare");
});

it("keeps only actual losses when an offline family does not receive child care help", () => {
  for (const [state, id] of [
    ["DE", "single-2"], ["DE", "single-2-nosub"], ["MT", "single-2"], ["MT", "single-2-nosub"], ["MT", "married-dual-3"],
  ]) {
    const args = example(state, 20000, id);
    args.evaluation.answers = { ...args.evaluation.answers, getsChildcareSubsidy: false };
    args.setup.getsChildcareSubsidy = false;
    // The offline picker normally maps a no-subsidy twin to its subsidized sibling.
    // Check the actual twin as well as the fallback that strips the subsidy.
    if (id.endsWith("-nosub")) {
      const file = loadStateFile(state)!;
      args.evaluation = evaluateCurve(args.evaluation.answers,
        { year: file.year, currentEarnings: 20000, points: file.archetypes[id].points }, "archetype");
    }
    const f = buildVerdictFacts(args);
    expect(f.drops.length).toBeGreaterThan(0);
    expect(f.drops.every(d => d.lossAnnual > 0 && d.lossPerMonth >= 0), state + id).toBe(true);
    expect(f.handout.dropsAhead).toEqual(f.drops.filter(d => d.isAhead));
  }
});

it("omits zero refunds and describes an unchanged side of a comparison as the same", () => {
  const base = example("AL", 20000, "single-0");
  const pts = base.evaluation.curve.points;
  const creditsOfPt = (p: CurvePoint) => p.taxes
    ? p.taxes.federalRefundableCredits + p.taxes.stateRefundableCredits + p.taxes.localRefundableCredits
    : p.programs.eitc + p.programs.ctc + (p.stateCredits ?? 0);
  const stepIdx = pts.findIndex((p, i) => i > 0 && pts[i - 1].netIncome - p.netIncome >= 1000 &&
    creditsOfPt(pts[i - 1]) === 0 && creditsOfPt(p) === 0);
  const fromPay = stepIdx > 0 ? pts[stepIdx - 1].earnings : 20000;
  const midPay = fromPay + 500;
  const pick = { kind: "pay" as const, amount: midPay };
  const current = buildVerdictFacts(example("AL", midPay, "single-0"));
  const changed = buildVerdictFacts({ ...example("AL", fromPay, "single-0"), pick });
  const samePay = [midPay + 1, midPay - 1, midPay].find(
    pay => buildVerdictFacts({ ...example("AL", pay, "single-0"), pick }).compared!.paycheckDeltaMonthly === 0,
  )!;
  const same = buildVerdictFacts({ ...example("AL", samePay, "single-0"), pick });
  for (const f of [current, changed, same]) {
    const target = f.compared?.snapshot ?? f.now;
    expect(target.nearSideReceipt?.atTaxTimeAnnual).toBe(0);
    expect(target.receipt.atTaxTimeAnnual).toBe(0);
    expect(f.headline.title.fallback).not.toMatch(/tax time|yearly tax credits|\$0 a month/);
  }
  expect(current.headline.title.key).toBe("verdict.nowBracketHeadline");
  expect(changed.headline.title.key).toBe("verdict.compareBracketHeadline");
  expect(same.compared!.paycheckDeltaMonthly).toBe(0);
  expect(same.headline.title.fallback).toContain("about the same each month");
});

it("keeps Step 5 checked Medicaid in reportingRules even when modeled off at current pay, and avoids flatRangeLead on a rising 60h edge", () => {
  const args = example("CO", 38000, "single-2");
  args.setup.getsMedicaid = true;
  args.evaluation.answers = { ...args.evaluation.answers, getsMedicaid: true };
  // Force Medicaid $0 across the curve to verify checked Step 5 intent still yields a reporting rule.
  args.evaluation.curve.points = args.evaluation.curve.points.map(p => ({
    ...p, programs: { ...p.programs, medicaid: 0 }, childPrograms: { ...p.childPrograms, medicaid: 0 },
  }));
  const f = buildVerdictFacts({ ...args, pick: { kind: "pay", amount: 42000 } });
  expect(f.reportingRules.some(r => r.program === "medicaid")).toBe(true);

  // Monotonically rising curve into the 60h cap must use singleBestLead, not flatRangeLead.
  const risingSetup = setupFromFlags({ state: "CO", pay: "25", hours: "40", kids: "3,7" });
  const risingPoints = args.evaluation.curve.points.map(p => ({ ...p, netIncome: 15000 + p.earnings * 0.55 }));
  const risingEv = evaluateCurve(args.evaluation.answers, { year: "2026", currentEarnings: 25 * 2080, points: risingPoints }, "live");
  const rising = buildVerdictFacts({ evaluation: risingEv, setup: risingSetup, surface: "citizen" });
  expect(rising.weeks!.best.hours).toBe(60);
  expect(rising.weeks!.headline.key).toBe("hours.singleBestLead");
});

it("keeps Texas Medicaid's cutoff and offer outside the current coverage gap", () => {
  for (const annual of [2000, 50000]) {
    const args = example("TX", annual);
    const f = buildVerdictFacts(args);
    expect(f.now.inCoverageGap).toBe(false);
    const medicaidRows = f.programs.filter(p => p.programId === "medicaid");
    expect(medicaidRows).toHaveLength(2);
    expect(medicaidRows[0]).toMatchObject({
      displayName: "Texas Medicaid (adults)", status: annual === 2000 ? "on" : "off", untilAnnual: 4000, note: { key: "programs.toPay", fallback: "to $4,000" },
    });
    expect(medicaidRows[1]).toMatchObject({
      displayName: "Texas Medicaid (children)", status: annual === 2000 ? "on" : "off", untilAnnual: 40000, note: { key: "programs.toPay", fallback: "to $40,000" },
    });
  }
  const args = example("TX", 2000);
  args.evaluation.answers = { ...args.evaluation.answers, getsMedicaid: false };
  args.evaluation.unclaimed = [{ program: "medicaid", annual: 1000 }];
  const f = buildVerdictFacts(args);
  expect(f.programs.find(p => p.programId === "medicaid")).toMatchObject({ status: "could", note: { key: "programs.couldNote" } });
});

it("removes declined Medicaid from parent and child coverage and reporting, without changing cash or CHIP", () => {
  const args = example("CO", 20000);
  const original = structuredClone(args.evaluation.curve);
  const base = buildVerdictFacts(args);
  expect(base.now).toMatchObject({ adultCovered: true, kidsCovered: true });
  const setup = setupFromFlags(parseCalcUrl("?state=CO&earnings=20000&kids=3,7&no-medicaid=1&childcare-subsidy=1").flags);
  const valid = validateSetup(setup);
  if (!valid.ok) throw Error(JSON.stringify(valid.errors));
  const evaluation = evaluateOffline(valid.answers)!;
  const f = buildVerdictFacts({ ...args, setup, evaluation, pick: { kind: "pay", amount: 50000 } });
  expect(f.now).toMatchObject({ adultCovered: false, kidsCovered: false, receipt: base.now.receipt });
  expect(f.compared!.snapshot.kidsCovered).toBe(true);
  expect(f.curveSeries).toEqual(base.curveSeries);
  expect(f.programs.some(p => p.programId === "medicaid" && p.status === "on")).toBe(false);
  expect(f.reportingRules.some(r => r.program === "medicaid")).toBe(false);
  expect(evaluation.curve).toEqual(original);
  const ak = example("AK", 20000);
  ak.evaluation.answers = { ...ak.evaluation.answers, getsMedicaid: false };
  expect(buildVerdictFacts(ak).drops.flatMap(d => d.primaryPrograms)).not.toContain("medicaid");
});

it("keeps the county and basis for estimated costs when only a ZIP was entered", () => {
  const args = example("CO", 20000);
  const setup = { ...args.setup, state: "", zip: "80903", countyFips: null, countyName: null };
  const f = buildVerdictFacts({ ...args, setup });
  expect(f.countyName).toBe("El Paso County");
  for (const field of [f.provenance.rent, f.provenance.childcare]) {
    expect(field).toMatchObject({ tag: "estimate", basis: { params: { place: "El Paso County" } } });
  }
});

it("translates whole messages with the exact catalog keys and arguments", () => {
  const seen = new Set<string>();
  const t: BmTranslator = (key, params) => {
    bmT(key, params); // The catalog rejects missing keys, missing arguments and extra arguments.
    seen.add(key);
    return "⟦" + key + "⟧";
  };
  const visited = new WeakSet<object>();
  function check(value: unknown): void {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    if ("key" in value && "fallback" in value) {
      const msg = value as BmMessage;
      if ("context" in msg || msg.fallback.includes("⟦") || msg.fallback.includes(String.fromCharCode(8212))) {
        throw Error("Mixed translation or invalid punctuation in " + msg.fallback);
      }
      if (!msg.key && msg.params) throw Error("Parameters on a fallback with no translation");
      const rendered = renderMessage(msg, t);
      if (rendered !== (msg.key ? "⟦" + msg.key + "⟧" : msg.fallback)) throw Error("Text attached to " + msg.key);
      return;
    }
    for (const v of Object.values(value)) check(v);
  }
  expect(renderMessage({ key: "", fallback: "A complete sentence." }, t)).toBe("A complete sentence.");
  const familyId = "single-2";
  const curves = STATE_CODES.map(code => evaluatedStateCurve(code, familyId));
  for (const selectedCodes of [[], ["CO"], ["AK", "TX"]]) {
    const vm = buildStoryViewModel({ selectedCodes, curves, familyId, summaryMeta: loadSummary(), canonicalHref: "/places", t });
    check(vm);
    expect(vm.finding.title.key).toBe(["places.countryTitle", "places.singleTitle", "places.pairLead"][selectedCodes.length]);
    expect(vm.raise.title.key).toBe("places.raiseTitle");
    expect(vm.raise.detail.key).toBe("places.raiseDetail");
    expect(vm.provenance.citationText).not.toMatch(/⟦|\(CCDF\)/);
    if (!selectedCodes.length) expect(vm.finding.title.fallback).toMatch(/child care help ends in a sharp drop as pay rises/i);
  }
  check(buildStateProfileViewModel({ curve: evaluatedStateCurve("DC", "single-3"), familyId: "single-3",
    rulesMeta: { date: "2026", version: null }, monthlyRent: 1800, t }));
  for (const curve of curves) {
    const profile = buildStateProfileViewModel({ curve, familyId,
      rulesMeta: { date: "2026", version: null }, monthlyRent: 1800, t });
    check(profile);
    expect(profile.questions[3].answer?.key).toBe(profile.questions[3].rows.length ? "profile.drops" : "profile.noDrops");
    expect(profile.questions[3].answer?.fallback).not.toContain("What happens at each drop");
    const args = example(curve.code);
    const setup = setupFromFlags({ state: curve.code, pay: "18.27", kids: "3,7", "heavy-hours": "50" });
    for (const pick of [null, { kind: "pay", amount: 23 }, { kind: "heavy" }] as const) {
      check(buildVerdictFacts({ ...args, setup, pick, locale: "es-US", t }));
    }
  }
  for (const pay of [20000, 20500, 20501]) {
    const f = buildVerdictFacts({ ...example("AL", pay, "single-0"), pick: { kind: "pay", amount: 20500 }, locale: "es-US", t });
    check(f);
    expect(JSON.stringify(f.headline.title.params ?? {})).not.toMatch(/a month|at \$|\/year/);
  }
  const offers = example("CO", 12000);
  offers.evaluation.answers = { ...offers.evaluation.answers, getsMedicaid: false, getsSnap: false, getsChildcareSubsidy: false };
  offers.evaluation.unclaimed = [{ program: "snap", annual: 1200 }, { program: "medicaid", annual: 6000 }];
  check(buildVerdictFacts({ ...offers, surface: "helper", locale: "es-US", t }));
  check(validateSetup(withChildCount(emptySetup(), 2)));
  const setup = setupFromFlags({ state: "CO", pay: "19", married: true });
  check(validateSetup({ ...setup, heavyHours: 100, hoursPerWeek: 0, monthlyRent: -1 }));
  for (const invalid of [{ age: 15 }, { spouseAge: 120 }, { youYearsInUs: 101 }, { spouseYearsInUs: -1 }]) {
    const result = validateSetup({ ...setup, ...invalid });
    if (result.ok) throw Error("Invalid age or duration accepted");
    const field = result.errors[0].field;
    expect(result.errors[0].message.key).toBe("setup.errors." + (field.endsWith("YearsInUs") ? "years" : field));
    check(result);
  }
  check(buildVerdictFacts({ ...example("AL", 60000, "single-0"), locale: "es-US", t }));
  for (const key of ["verdict.nowAverage", "verdict.nowAverageSplit", "verdict.compareWithRefund", "verdict.compareEarned",
    "verdict.nextDropAhead", "verdict.nowBesideDropCaveat", "unclaimed.title", "unclaimed.titleCoverage",
    "profile.suppressedCell"]) expect(seen.has(key), key).toBe(true);
});

it("supports 1.5x overtime, splits cash vs food aid when divergent, and reconciles state tax credits in the program ladder", () => {
  const args = example("CO", 18.27 * 2080, "single-2");
  const baseSetup = setupFromFlags({ state: "CO", kids: "3,7", pay: "18.27", hours: "40", "heavy-hours": "50", "childcare-subsidy": true });
  const straight = buildVerdictFacts({ ...args, setup: baseSetup, pick: { kind: "heavy" } });
  const overtime = buildVerdictFacts({ ...args, setup: { ...baseSetup, overtime: true }, pick: { kind: "heavy" } });
  expect(straight.compared!.snapshot.annualPay).toBeCloseTo(18.27 * 50 * 52, 0);
  expect(overtime.compared!.snapshot.annualPay).toBeCloseTo(18.27 * 55 * 52, 0);
  expect(straight.headline.additionalDetails.some(m => m.key === "verdict.heavyStraightTime")).toBe(true);
  expect(overtime.headline.additionalDetails.some(m => m.key === "verdict.heavyWithOvertime")).toBe(true);
  expect(overtime.weeks!.overtime).toBe(true);

  const raise = buildVerdictFacts({ ...args, setup: baseSetup, pick: { kind: "pay", amount: 20.27 } });
  expect(raise.headline.additionalDetails.some(m => m.key === "verdict.cashVsFood")).toBe(true);
  expect(raise.programs.some(p => p.programId === "stateCredits")).toBe(true);
  expect(raise.programs.some(p => p.programId === "ctc" && p.displayName === "Refundable Child Tax Credit")).toBe(true);
  expect(raise.programs.find(p => p.programId === "aca")?.isPremiumCredit).toBe(true);

  // Overtime above 40 usual hours stays consistent across now, raises, and hours curve, and never crashes near axisTop.
  const otSetup = setupFromFlags({ state: "CO", kids: "3,7", pay: "55", hours: "50", "childcare-subsidy": true });
  const otArgs = example("CO", 55 * 50 * 52, "single-2");
  const otFacts = buildVerdictFacts({ ...otArgs, setup: { ...otSetup, overtime: true } });
  expect(otFacts.now.displayPay).toBe(55);
  expect(otFacts.weeks!.now).toBeDefined();
  // NC $53k-$55k cliff surfaces secondary SNAP loss alongside entry-limit child care, and ACA split labels adult vs family.
  const ncEnrolled = buildVerdictFacts({
    ...example("NC", 18.27 * 2080, "single-2"),
    setup: setupFromFlags({ state: "NC", kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true, "ccdf-enrolled": true }),
    pick: { kind: "pay", amount: 27 },
  });
  expect(ncEnrolled.headline.title.fallback).toContain("Check North Carolina's continuing child care limit before deciding on $27/hr");
  expect(ncEnrolled.headline.title.fallback).not.toContain("new-applicant limit");
  expect(ncEnrolled.headline.tone).toBe("warn");
  expect(ncEnrolled.headline.detail.fallback).toContain("entry limit for new applicants");
  const ncDetails = ncEnrolled.headline.additionalDetails.map(m => m.fallback);
  expect(ncDetails[0]).toContain("Enrolled families can earn more; if continuing child care covers this pay");
  expect(ncDetails[0]).toContain("Food and Nutrition Services");
  expect(ncDetails[0]).not.toContain("SNAP");
  // Medicare bypass uses warn tone and "rules and income" wording.
  const bypassed = buildVerdictFacts({
    ...args,
    setup: { ...baseSetup, medicareStop: true, continueAnyway: true },
  });
  expect(bypassed.headline.tone).toBe("warn");
  // Refundable CTC ladder notes non-refundable continuation to $200k.
  expect(raise.programs.find(p => p.programId === "ctc")?.note.fallback).toContain("non-refundable CTC continues in Taxes to $200k");
  // Universal breakfast-only states (AR, DC, DE, PA) NEVER show full universal school meals reporting copy — even on a live high-spouse-pay curve with constant $371 breakfast.
  const dcRaise = buildVerdictFacts({
    ...example("DC", 18.27 * 2080, "single-2"),
    setup: setupFromFlags({ state: "DC", kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true, "ccdf-enrolled": true }),
    pick: { kind: "pay", amount: 20.27 },
  });
  expect(dcRaise.reportingRules.find(r => r.program === "schoolmeals")?.schoolmealsUniversal).not.toBe(true);
  const dcHighSpouseSetup = setupFromFlags({ state: "DC", married: true, kids: "3,7", pay: "18.27", hours: "40", "spouse-earnings": "65000" });
  const dcBase = example("DC", 18.27 * 2080, "single-2");
  const dcConstBreakfastPts = dcBase.evaluation.curve.points.map(p => ({ ...p, programs: { ...p.programs, schoolmeals: 371 } }));
  const dcHighSpouseEval = evaluateCurve(
    { ...dcBase.evaluation.answers, married: true, spouseAnnualEarnings: 65000 },
    { year: "2026", currentEarnings: 18.27 * 2080, points: dcConstBreakfastPts },
    "live",
  );
  const dcHighSpouseFacts = buildVerdictFacts({
    setup: dcHighSpouseSetup, surface: "citizen", evaluation: dcHighSpouseEval, pick: { kind: "pay", amount: 20.27 },
  });
  expect(dcHighSpouseFacts.reportingRules.find(r => r.program === "schoolmeals")?.schoolmealsUniversal).toBe(false);
  // Full universal meals state (CO) marks schoolmealsUniversal = true.
  expect(raise.reportingRules.find(r => r.program === "schoolmeals")?.schoolmealsUniversal).toBe(true);
  // Now CO enrolled splits net child care deduction and updates plateau hint accurately.
  const coNow = buildVerdictFacts({ ...args, setup: { ...baseSetup, ccdfEnrolled: true } });
  expect(coNow.headline.detail.key).toBe("verdict.nowAverageSplitCare");
  expect(coNow.headline.additionalDetails.some(m => m.key === "verdict.nowPlateauHint" && m.fallback.includes("Raises up to +$5/hr"))).toBe(true);
  // Heavy week detail stays compact so #compare fits on one row.
  expect(overtime.heavyWeek!.detail).toBe("50h (1.5×)");
  expect(ncEnrolled.nextDrop?.secondaryCauseText).toBeTruthy();
  expect(ncEnrolled.headline.additionalDetails.some(m => m.key === "verdict.gapStillDropsBoth")).toBe(true);
  expect(raise.programs.find(p => p.programId === "aca")?.note.fallback).toMatch(/\(adult\).*?, then .*\(family\)/);
  expect(raise.reportingRules.find(r => r.program === "aca")?.acaAssumedOverMedicaid).toBe(true);
  // Non-program primary drops (e.g., NY/VT health premiums) never duplicate themselves in secondaryCauseText.
  for (const code of STATE_CODES) {
    const f = buildVerdictFacts({
      ...example(code, 18.27 * 2080, "single-2"),
      setup: setupFromFlags({ state: code, kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true, "ccdf-enrolled": true }),
    });
    for (const d of [...f.drops, ...(f.nextDrop ? [f.nextDrop] : [])]) {
      if (d.secondaryCauseText) expect(d.secondaryCauseText.fallback).not.toBe(d.causeText.fallback);
    }
  }
  // #hours never claims "the top of this chart" when bestHours < lastHours, and never claims cliffAvoidBestLead when best > avoidsDrop.
  const akHours = buildVerdictFacts({
    ...example("AK", 30 * 25 * 52, "single-2"),
    setup: setupFromFlags({ state: "AK", kids: "3,7", pay: "30", hours: "25", "childcare-subsidy": true, "ccdf-enrolled": true }),
  });
  if (akHours.weeks!.headline.key === "hours.singleBestDropLead") {
    expect(akHours.weeks!.headline.params?.atTop).toBe("no");
  }
  const mdHours = buildVerdictFacts({
    ...example("MD", 45 * 50 * 52, "single-2"),
    setup: setupFromFlags({ state: "MD", kids: "3,7", pay: "45", hours: "50", "childcare-subsidy": true, "ccdf-enrolled": true }),
  });
  expect(mdHours.weeks!.headline.key).toBe("hours.cliffAvoidNoRecoverLead");
  expect(mdHours.weeks!.headline.params?.hasRange).toBe("yes");
  const caHours60 = buildVerdictFacts({
    ...example("CA", 38.07 * 60 * 52, "single-2"),
    setup: setupFromFlags({ state: "CA", kids: "3,7", pay: "38.07", hours: "60", "childcare-subsidy": true, "ccdf-enrolled": true }),
  });
  expect(caHours60.weeks!.headline.key).toBe("hours.cliffAvoidNoRecoverLead");
  expect(caHours60.weeks!.headline.params?.hasRange).toBe("no");
});

it("tracks county provenance, clusters adjacent drops, sums rounded food rows, and surfaces cliff-avoiding hours", () => {
  // State-only selection tags the defaulted county as Our estimate; explicit ZIP tags You entered.
  const stateOnly = buildVerdictFacts({ ...example("CO", 38000, "single-2"), surface: "helper" });
  expect(stateOnly.provenance.place.tag).toBe("estimate");
  expect(stateOnly.provenance.place.basis?.key).toBe("provenance.countyBasisHelper");
  expect(stateOnly.provenance.hours.basis?.key).toBe("provenance.hoursBasisHelper");
  const withZip = buildVerdictFacts({
    ...example("CO", 38000, "single-2"),
    setup: setupFromFlags({ state: "CO", zip: "80903", kids: "3,7", earnings: "38000", "childcare-subsidy": true }),
  });
  expect(withZip.provenance.place.tag).toBe("entered");

  // Food aid row equals exact sum of rounded monthly SNAP + school meals + WIC lines.
  const r = stateOnly.now.receipt;
  const foodRowSum = r.lines.filter(l => l.id === "snap" || l.id === "schoolmeals" || l.id === "wic").reduce((s, l) => s + l.monthly, 0);
  expect(r.foodAidMonthly).toBe(foodRowSum);
  expect(r.spendableCashMonthly + r.foodAidMonthly).toBe(r.keptEachMonthMonthly);

  // "Past the drop" compare pill only appears when a drop is actively selected (not on Now).
  expect(stateOnly.compareOptions.some(o => o.label.key === "compare.keepsMoreAgain")).toBe(false);

  // NC single-2 at $18.27/hr clusters adjacent FNS + Subsidized Child Care drops into the full plunge.
  const ncSetup = setupFromFlags({ state: "NC", kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true, "ccdf-enrolled": true });
  const nc = buildVerdictFacts({ ...example("NC", 18.27 * 2080, "single-2"), setup: ncSetup });
  expect(nc.nextDrop).not.toBeNull();
  expect(nc.nextDrop!.isChildcare).toBe(true);
  expect(nc.nextDrop!.lossPerMonth).toBeGreaterThan(1000);

  // When a compared raise hits a cliff, #hours leads with cliff-avoiding hours without contradicting itself.
  const cliffSetup = setupFromFlags({ state: "CO", kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true });
  const coBase = example("CO", 18.27 * 2080, "single-2");
  const coProbe = buildVerdictFacts({ ...coBase, setup: cliffSetup });
  const firstBigDrop = coProbe.drops.find(d => d.isAhead && d.lossPerMonth >= 300)
    ?? coProbe.drops.find(d => d.isAhead && d.lossPerMonth >= 150) ?? coProbe.drops[0];
  const cliffWage = Math.ceil((firstBigDrop.toAnnual / 2080) * 100) / 100;
  const cliff = buildVerdictFacts({ ...coBase, setup: cliffSetup, pick: { kind: "pay", amount: cliffWage } });
  expect(cliff.weeks!.avoidsDropHours).not.toBeNull();
  expect(cliff.weeks!.avoidsDropHours!).toBeLessThan(40);
  expect(["hours.cliffAvoidBestLead", "hours.cliffAvoidLead"]).toContain(cliff.weeks!.headline.key);
  if (cliff.weeks!.best.hours <= cliff.weeks!.avoidsDropHours!) {
    expect(cliff.weeks!.headline.key).toBe("hours.cliffAvoidBestLead");
  }

  // Reporting checklist uses unsuffixed official Medicaid name even when programLadder splits adults/children.
  expect(cliff.reportingRules.find(r => r.program === "medicaid")?.displayName).toBe("Health First Colorado");

  // State-only flags omit defaulted county so reload/share preserves Our estimate.
  const stateOnlySetup = setupFromFlags({ state: "CO", kids: "3,7", pay: "18.27", hours: "40" });
  const stateOnlyValid = validateSetup(stateOnlySetup);
  expect(stateOnlyValid.ok && stateOnlyValid.flags.county).toBeUndefined();

  // NC entry-limit child care gap suppresses "Past the drop" & uses warn tone for enrolled families,
  // while explicit new applicants (ccdfEnrolled: false) still see the unhedged red entry-limit cliff.
  // Enrolled NC Now also qualifies Next drop inline with the entry-limit caveat.
  expect(nc.headline.additionalDetails.some(m => m.key === "verdict.nextDropAheadGap")).toBe(true);
  const ncDropWage = Math.ceil((nc.nextDrop!.toAnnual / 2080) * 100) / 100;
  const ncDrop = buildVerdictFacts({ ...example("NC", 18.27 * 2080, "single-2"), setup: ncSetup, pick: { kind: "pay", amount: ncDropWage } });
  expect(ncDrop.ccdfModelGap?.status).toBe("entry_only_model_gap");
  expect(ncDrop.headline.tone).toBe("warn");
  expect(ncDrop.compareOptions.some(o => o.label.key === "compare.keepsMoreAgain")).toBe(false);
  const ncNewAppSetup = setupFromFlags({ state: "NC", kids: "3,7", pay: "18.27", hours: "40", "childcare-subsidy": true });
  const ncNewAppDrop = buildVerdictFacts({ ...example("NC", 18.27 * 2080, "single-2"), setup: ncNewAppSetup, pick: { kind: "pay", amount: ncDropWage } });
  expect(ncNewAppDrop.headline.tone).toBe("bad");
  expect(ncNewAppDrop.compareOptions.some(o => o.label.key === "compare.keepsMoreAgain")).toBe(true);
  // At $27/hr in NC, avoidsDrop picks full-time 37h (above today's $38k pay), not part-time 25h.
  const ncAt27 = buildVerdictFacts({ ...example("NC", 18.27 * 2080, "single-2"), setup: ncNewAppSetup, pick: { kind: "pay", amount: 27 } });
  expect(ncAt27.weeks!.avoidsDropHours).toBeGreaterThanOrEqual(30);
  expect(ncAt27.weeks!.avoidsDropHours).toBeLessThan(40);

  // Heavy weeks with child care bill discloses fixed-care & yearly-credit caveat.
  const heavyCare = buildVerdictFacts({
    ...coBase,
    setup: setupFromFlags({ state: "CO", kids: "3,7", pay: "18.27", hours: "40", "heavy-hours": "50", "childcare-subsidy": true }),
    pick: { kind: "heavy" },
  });
  expect(heavyCare.headline.additionalDetails.some(m => m.key === "verdict.heavyFixedCare")).toBe(true);
});

it("keeps the original receipt when testing both earners, a plan and a bill, including a spouse-only comparison", () => {
  const baseline = couple({ hours: "40", "spouse-pay": "17", "spouse-hours": "25" });
  const before = buildVerdictFacts(baseline);
  const tested = couple({ hours: "40", "spouse-pay": "17", "spouse-hours": "35", "employer-coverage": true, childcare: "1500" });
  const f = buildVerdictFacts({ ...tested, baseline, pick: { kind: "schedule", hours: 32 } });
  expect(f.now).toEqual(before.now);
  expect(f.levers.selected.householdAnnualPay).toBe(59228);
  expect(f.compared?.payDeltaMonthly).toBe(147);
  expect(f.reportingRules[0].verbatimQuestion).toContain("Together, my spouse and I will earn $59,228 a year.");
  expect(f.compared?.combinedDeltaMonthly).toBe(f.levers.selected.monthlyAllIn - before.levers.selected.monthlyAllIn);
  expect(f.compared?.spendableCashDeltaMonthly).toBe(f.levers.selected.monthlyCashOnly - before.levers.selected.monthlyCashOnly);
  expect(f.headline.additionalDetails.some(m => m.key === "verdict.planOn")).toBe(true);
  const spouseOnly = buildVerdictFacts({ ...couple({ hours: "40", "spouse-pay": "17", "spouse-hours": "35" }), baseline });
  expect(spouseOnly.now).toEqual(before.now);
  expect(spouseOnly.compared?.payDeltaMonthly).toBe(737);
  expect(spouseOnly.compareOptions.some(o => o.active)).toBe(false);
  expect(spouseOnly.compared?.biggestNonPayChange).toBeNull();
});

it("keeps 60 as a chart endpoint without suggesting it, and only offers a better hour immediately before a drop", () => {
  const input = couple({ hours: "40" });
  for (const loss of [0, 1_200, 6_000]) {
    input.evaluation.curve.points = input.evaluation.curve.points.map(p => ({
      ...p, netIncome: p.earnings + 12_000 - (p.earnings >= 33_000 ? loss : 0),
    }));
    const f = buildVerdictFacts(input);
    expect(f.hours!.best.hours).toBe(60);
    expect(f.hours!.landmarkRows.map(p => p.hours)).not.toContain(59);
    if (loss === 6000) {
      expect(f.levers.shortcut).toMatchObject({ hours: 36, wage: 17 });
      expect(f.levers.shortcut!.delta).toBeGreaterThan(0);
      expect(f.headline.additionalDetails[0].key).toBe("verdict.nearby");
    } else expect(f.levers.shortcut).toBeNull();
  }
});

it("prices each unclaimed benefit at exact pay on the offer, program bar and handout", () => {
  const input = example("DC", 50388);
  const ev = input.evaluation;
  ev.answers = { ...ev.answers, getsSnap: false, getsWic: false, getsTanf: false };
  ev.unclaimed = [{ program: "snap", annual: 3276 }, { program: "wic", annual: 1200 }, { program: "tanf", annual: 1800 }];
  ev.unclaimedCurve = ev.curve.points.map(({ earnings }) => earnings <= 50000
    ? { earnings, snap: 3276, wic: 1200, tanf: 1800 } : { earnings, snap: 3000, wic: 600, tanf: 1200 });
  for (const surface of ["citizen", "helper"] as const) {
    const f = buildVerdictFacts({ ...input, surface, t: bmT });
    expect(f.unclaimed.map(u => u.monthlyAmount)).toEqual([264, 81, 131]);
    expect(f.handout.unclaimedIncluded).toEqual(f.unclaimed);
    for (const u of f.unclaimed) {
      expect(f.programs.find(p => p.programId === u.program)?.monthlyNow).toBe(u.monthlyAmount);
      expect(renderMessage(u.title, bmT)).toContain("$" + u.monthlyAmount + "/mo");
    }
  }
});

it("keeps MinnesotaCare on MN single-3 when the first paid Marketplace step has a small credit", () => {
  const f = buildVerdictFacts(example("MN", 50000, "single-3"));
  const bhp = f.programs.find(p => p.programId === "bhp");
  expect(bhp).toMatchObject({
    displayName: "MinnesotaCare (Basic Health Program)",
    status: "on",
    available: true,
    fromAnnual: 45000,
    untilAnnual: 67000,
  });
  const profile = buildStateProfileViewModel({
    curve: evaluatedStateCurve("MN", "single-3"),
    familyId: "single-3",
    rulesMeta: { date: "2026", version: null },
    monthlyRent: 1500,
    t: bmT,
  });
  expect(profile.hasBhp).toBe(true);
  expect(profile.figure.coverageRanges).toContainEqual(expect.objectContaining({
    label: "MinnesotaCare (Basic Health Program)", fromAnnual: 46000, toAnnual: 66000,
  }));
  expect(profile.questions[6].rows).toContainEqual(expect.objectContaining({
    label: "MinnesotaCare (Basic Health Program)", amountText: "$67,000",
  }));
});

it("reprices program bars and enrollment hints when weekly hours cross the 30-hour job-plan boundary", () => {
  const make = (hours: number) => {
    const setup = setupFromFlags({
      state: "DC", kids: "3", pay: "25", hours: String(hours),
      "no-medicaid": true, "employer-coverage": true, "employer-plan-cost": "150",
    });
    const valid = validateSetup(setup);
    if (!valid.ok) throw Error(JSON.stringify(valid.errors));
    const points = Array.from({ length: 81 }, (_, i): CurvePoint => {
      const earnings = i * 1000;
      const medicaid = earnings <= 20000 ? 15000 : 0;
      const aca = earnings >= 40000 ? 5000 : 0;
      const medicalOOP = earnings >= 40000 ? 4800 : 0;
      const programs = Object.fromEntries(PROGRAM_IDS.map(id => [id, 0])) as CurvePoint["programs"];
      programs.aca = aca;
      return {
        earnings, marketIncome: earnings, netIncome: earnings - medicalOOP,
        medicalOOP, childcareBill: 0, programs, childPrograms: {}, coverageGap: false,
        otherBenefits: 0, stateCredits: 0, totalCtc: 0,
      };
    });
    const evaluation = evaluateCurve(valid.answers, { year: "2026", currentEarnings: valid.answers.annualEarnings, points }, "live");
    evaluation.unclaimedCurve = points.map(({ earnings }) => ({
      earnings, adultMedicaid: earnings <= 20000 ? 15000 : 0, childMedicaid: 6000,
    }));
    return { setup, evaluation, surface: "citizen" as const, t: bmT };
  };

  // 40h ($52k) -> affordable $150/mo job plan replaces Marketplace and Healthy DC Plan.
  const ft = make(40);
  const nowFt = buildVerdictFacts(ft);
  expect(nowFt.programs.some(p => p.programId === "bhp" || p.programId === "aca")).toBe(false);
  // Negative control: 35h ($45.5k) stays >= 30h, so job plan still replaces both.
  const stillFt = buildVerdictFacts({ ...ft, pick: { kind: "schedule", hours: 35 } });
  expect(stillFt.programs.some(p => p.programId === "bhp" || p.programId === "aca")).toBe(false);
  // Dropping below 30h (25h = $32.5k, inside DC BHP $20k-$40k) restores both BHP and ACA bars and names Healthy DC Plan.
  const ptBhp = buildVerdictFacts({ ...ft, pick: { kind: "schedule", hours: 25 } });
  expect(ptBhp.programs.find(p => p.programId === "bhp")).toMatchObject({
    displayName: "Healthy DC Plan (Basic Health Program)", available: true, fromAnnual: 20000, untilAnnual: 40000,
  });
  expect(ptBhp.programs.find(p => p.programId === "aca")).toMatchObject({ fromAnnual: 40000, status: "off" });
  expect(ptBhp.compared?.enrollment?.params?.name).toBe("Healthy DC Plan");
  // Dropping below 30h at a higher wage (25h at $35/hr = $45.5k) turns Marketplace on and adds Marketplace reporting.
  const ptAca = buildVerdictFacts({ ...ft, pick: { kind: "schedule", hours: 25, amount: 35 } });
  expect(ptAca.programs.find(p => p.programId === "aca")?.status).toBe("on");
  expect(ptAca.reportingRules.some(r => r.program === "aca")).toBe(true);

  // Reverse direction: submitted at 25h ($32.5k, no job plan), sliding up to 35h ($45.5k) applies the job plan.
  const ptStart = make(25);
  expect(buildVerdictFacts(ptStart).programs.some(p => p.programId === "bhp")).toBe(true);
  const upToFt = buildVerdictFacts({ ...ptStart, pick: { kind: "schedule", hours: 35 } });
  expect(upToFt.programs.some(p => p.programId === "bhp" || p.programId === "aca")).toBe(false);
});

it("disambiguates CHIP with (children, CHIP) when Medicaid and CHIP share an official state name", async () => {
  const make = (state: string, getsMedicaid: boolean, opts: { pay?: string; pick?: { kind: "pay"; amount: number }; locale?: "en" | "es-US"; t?: typeof bmT } = {}) => {
    const setup = setupFromFlags({
      state, kids: "3,7", pay: opts.pay ?? "22", hours: "40", ...(getsMedicaid ? {} : { "no-medicaid": true }),
    });
    const valid = validateSetup(setup);
    if (!valid.ok) throw Error(JSON.stringify(valid.errors));
    const points = Array.from({ length: 91 }, (_, i): CurvePoint => {
      const earnings = i * 1000;
      const adultMed = earnings <= 37000 ? 8000 : 0;
      const childMed = earnings <= 42000 ? 6000 : 0;
      const chip = earnings >= 43000 && earnings <= 83000 ? 5000 : 0;
      const programs = Object.fromEntries(PROGRAM_IDS.map(id => [id, 0])) as CurvePoint["programs"];
      programs.medicaid = getsMedicaid ? adultMed + childMed : 0;
      programs.chip = getsMedicaid ? chip : 0;
      return {
        earnings, marketIncome: earnings, netIncome: earnings, medicalOOP: 0, childcareBill: 0,
        programs, childPrograms: getsMedicaid ? { medicaid: childMed, chip } : {}, coverageGap: false,
        otherBenefits: 0, stateCredits: 0, totalCtc: 0,
      };
    });
    const evaluation = evaluateCurve(valid.answers, { year: "2026", currentEarnings: valid.answers.annualEarnings, points }, "live");
    if (!getsMedicaid) {
      evaluation.unclaimedCurve = points.map(({ earnings }) => ({
        earnings,
        adultMedicaid: earnings <= 37000 ? 8000 : 0,
        childMedicaid: earnings <= 42000 ? 6000 : 0,
        chip: earnings >= 43000 && earnings <= 83000 ? 5000 : 0,
      }));
    }
    return buildVerdictFacts({ setup, evaluation, surface: "citizen", locale: opts.locale ?? "en", t: opts.t, pick: opts.pick });
  };

  for (const getsMedicaid of [false, true]) {
    const ma = make("MA", getsMedicaid, { t: bmT });
    expect(ma.programs.filter(p => p.programId === "medicaid" || p.programId === "chip").map(p => p.displayName))
      .toEqual(["MassHealth (adults)", "MassHealth (children)", "MassHealth (children, CHIP)"]);
    const dc = make("DC", getsMedicaid, { t: bmT });
    expect(dc.programs.find(p => p.programId === "chip")?.displayName).toBe("DC Healthy Families");
  }
  // Enrolled CHIP reporting rule & verdict handoff (both with translator and English fallback without t).
  const maEnrolled = make("MA", true, { pay: "19", pick: { kind: "pay", amount: 24 }, t: bmT });
  const handoff = maEnrolled.headline.additionalDetails.find(m => m.key === "verdict.handoff")!;
  expect(handoff.params).toEqual({ from: "MassHealth (children)", to: "MassHealth (children, CHIP)" });
  expect(handoff.fallback).toBe("Child coverage changes from MassHealth (children) to MassHealth (children, CHIP).");
  const maChipReport = make("MA", true, { pay: "24", pick: { kind: "pay", amount: 26 }, t: bmT });
  expect(maChipReport.reportingRules.find(r => r.program === "chip")?.displayName).toBe("MassHealth (children, CHIP)");
  const es = bind((await loadCatalog("es-US")).bm);
  const maEs = make("MA", false, { locale: "es-US", t: es });
  expect(maEs.programs.find(p => p.programId === "chip")?.displayName).toBe("MassHealth (menores, CHIP)");
});
