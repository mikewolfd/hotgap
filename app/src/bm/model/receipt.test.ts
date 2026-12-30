import { describe, expect, it } from "vitest";
import { answersFor, ARCHETYPES, archetypeById, CASH_PROGRAMS, employerCoverageAtPoint, PROGRAM_IDS, STATE_CODES, type CurvePoint, type TaxBreakdown } from "@hotgap/core";
import { buildReceipt, evaluatedStateCurve, interpolateReceipt, monthlyDelta, perMonth, type ReceiptModel } from "./index.js";

function check(r: ReceiptModel, expected: number, tolerance: number) {
  const sum = r.lines.reduce((n, row) => n + row.annual, 0);
  if (r.netIncomeAnnual !== expected || !(Math.abs(sum - expected) <= tolerance) ||
      !(r.reconciliationErrorAnnual <= tolerance) || !(Math.abs(r.reconciledSumAnnual - expected) <= tolerance)) {
    throw Error(JSON.stringify({ r, expected, sum }));
  }
}

it("rounds equal magnitudes alike, with no negative zero or hidden dollar in a delta", () => {
  for (const n of [0, 1, 5.99, 6, 1182, 12120.01, 100000]) {
    expect(perMonth(-n)).toBe(-perMonth(n) || 0);
    expect(Object.is(perMonth(-n), -0)).toBe(false);
  }
  expect(perMonth(-1182)).toBe(-99);
  expect(monthlyDelta(6, 12)).toBe(0);
  expect(monthlyDelta(12, 6)).toBe(0);
});

it("reconciles every committed grid point (exact or legacy) and synthetic exact/legacy variants across every state and shape", () => {
  let committed = 0, legacy = 0, exact = 0, seed = 294;
  for (const state of STATE_CODES) for (const shape of ARCHETYPES) {
    const a = answersFor(state, shape);
    const { points } = evaluatedStateCurve(state, shape.id);
    for (const p of points) {
      const r = buildReceipt(p, a, { point0: points[0] });
      // Whole-dollar rounded sweep points with unrounded exact taxes can differ
      // by up to a few dollars/year from integer netIncome; legacy residual is 0.
      if (p.taxes) {
        check(r, p.netIncome, 5);
        if (r.mode !== "exact_2_294" || r.baselineBadge !== null) throw Error("Expected exact mode");
      } else {
        check(r, p.netIncome, 0);
        if (r.baselineBadge?.fallback !== "new-applicant 2026 baseline") throw Error("Missing baseline");
      }
      committed++;
    }
    // Always verify explicit legacy (no-taxes) mode even after sweeps ship 2.299.4 taxes.
    const stripped = points.map(({ taxes: _t, ...rest }) => rest);
    const legacyReceipt = buildReceipt(stripped[Math.min(40, stripped.length - 1)], a, { point0: stripped[0] });
    check(legacyReceipt, stripped[Math.min(40, stripped.length - 1)].netIncome, 0);
    if (legacyReceipt.mode !== "legacy_residual_2_145" || legacyReceipt.baselineBadge?.fallback !== "new-applicant 2026 baseline") {
      throw Error("Expected legacy baseline");
    }
    legacy++;
    for (let i = 0; i < 3; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const p = points[seed % points.length];
      const pay = p.earnings, wage = pay + a.spouseAnnualEarnings;
      const employeePayrollTax = i === 0 ? 0 : wage * 0.0765;
      const selfEmploymentTax = i === 0 ? pay * 0.1413 : 0;
      const federalIncomeTax = Math.max(0, wage - 23000) * 0.12;
      const stateIncomeTax = state === "TX" ? 0 : 0.04 * wage;
      const localAndOtherTax = state === "NY" || state === "MD" ? 0.03 * wage : 0;
      const localRefundableCredits = state === "NY" ? 285 : 0;
      const akPfd = state === "AK" ? 1000 * (1 + Number(a.married) + a.childAges.length) : 0;
      const taxes = { employeePayrollTax, selfEmploymentTax, federalIncomeTax, stateIncomeTax, localAndOtherTax,
        totalTaxBeforeCredits: federalIncomeTax + employeePayrollTax + selfEmploymentTax + stateIncomeTax + localAndOtherTax,
        federalRefundableCredits: p.programs.eitc + p.programs.ctc, stateRefundableCredits: p.stateCredits,
        localRefundableCredits, akPfd, repaidAdvancePtc: 0 };
      const cash = CASH_PROGRAMS.reduce((n, id) => n + (p.programs[id] ?? 0), p.otherBenefits);
      const expected = wage + akPfd + cash - p.medicalOOP - (p.childcareBill ?? 0) - taxes.totalTaxBeforeCredits +
        p.programs.eitc + p.programs.ctc + p.stateCredits + localRefundableCredits;
      const r = buildReceipt({ ...p, taxes, netIncome: expected }, a);
      check(r, expected, 0.01);
      if (r.mode !== "exact_2_294" || r.baselineBadge !== null) throw Error("Expected exact tax rows");
      exact++;
    }
  }
  expect(committed).toBeGreaterThan(90000);
  expect(legacy).toBeGreaterThan(500);
  expect(exact).toBeGreaterThan(1000);
}, 30000);

it("separates the Alaska dividend even when current residual taxes are positive", () => {
  const a = answersFor("AK", archetypeById("single-0"));
  const { points } = evaluatedStateCurve("AK", "single-0");
  const r = buildReceipt(points[80], a, { point0: points[0] });
  expect(r.lines.find(l => l.id === "akPfd")?.annual).toBe(1000);
  expect(r.lines.find(l => l.id === "taxes")?.annual).toBeLessThan(0);
});

// Compact extracts from Wave 1's PolicyEngine US 2.294.0 responses after
// evaluateCurve. One parent with children 3 and 7, $1,600 care except CO
// (Denver voucher), NY county 36061. Keep original float precision and totals.
interface Recording {
  state: string;
  earnings: number;
  netIncome: number;
  medicalOOP: number;
  childcareBill: number;
  otherBenefits: number;
  programs: Partial<CurvePoint["programs"]>;
  taxes: TaxBreakdown;
}
const recordings: Recording[] = [
  { state: "CO", earnings: 38000, netIncome: 56797.447265625, medicalOOP: 446, childcareBill: 0, otherBenefits: -0.00042724609375,
    programs: { snap: 3417, schoolmeals: 1119.5999755859375, housing: 8616, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 3074.199951171875, selfEmploymentTax: 0, stateIncomeTax: 609.4000244140625,
      totalTaxBeforeCredits: 3683.60009765625, localAndOtherTax: 0.0001220703125,
      federalRefundableCredits: 7359.43359375, stateRefundableCredits: 1686.1085205078125, localRefundableCredits: 0, repaidAdvancePtc: 0 } },
  { state: "CA", earnings: 50000, netIncome: 48800.7431640625, medicalOOP: 2985, childcareBill: 19200, otherBenefits: -0.00042724609375,
    programs: { snap: 948, schoolmeals: 1119.5999755859375, childcare: 19200, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 4475, selfEmploymentTax: 0, stateIncomeTax: 5,
      totalTaxBeforeCredits: 4480, localAndOtherTax: 0,
      federalRefundableCredits: 3469.23388671875, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0 } },
  { state: "TX", earnings: 40000, netIncome: 45113.27783203125, medicalOOP: 1676, childcareBill: 19200, otherBenefits: -0.00042724609375,
    programs: { snap: 2874, schoolmeals: 1119.5999755859375, childcare: 17003.537109375, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 3060, selfEmploymentTax: 0, stateIncomeTax: 0,
      totalTaxBeforeCredits: 3060, localAndOtherTax: 0,
      federalRefundableCredits: 7323.23388671875, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0 } },
  { state: "AK", earnings: 30000, netIncome: 51462.0234375, medicalOOP: 0, childcareBill: 19200, otherBenefits: 599.9995727539062,
    programs: { snap: 9789, schoolmeals: 1812.5999755859375, childcare: 18000, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 2445, selfEmploymentTax: 0, stateIncomeTax: 0,
      totalTaxBeforeCredits: 2445, localAndOtherTax: 0,
      federalRefundableCredits: 9176.513671875, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0, akPfd: 3000 } },
  { state: "MA", earnings: 15000, netIncome: 42610.0078125, medicalOOP: 0, childcareBill: 19200, otherBenefits: 1000,
    programs: { snap: 6111, tanf: 8712, schoolmeals: 1119.5999755859375, childcare: 19200, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 1216.5, selfEmploymentTax: 0, stateIncomeTax: 0,
      totalTaxBeforeCredits: 1216.5, localAndOtherTax: 0,
      federalRefundableCredits: 7875, stateRefundableCredits: 3280, localRefundableCredits: 0, repaidAdvancePtc: 0 } },
  { state: "NY", earnings: 38000, netIncome: 49756.6953125, medicalOOP: 0, childcareBill: 19200, otherBenefits: -0.00042724609375,
    programs: { snap: 3843, schoolmeals: 1119.5999755859375, childcare: 19128.80078125, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 0, employeePayrollTax: 3102.35986328125, selfEmploymentTax: 0, stateIncomeTax: 1090.574951171875,
      totalTaxBeforeCredits: 5027.4150390625, localAndOtherTax: 834.480224609375,
      federalRefundableCredits: 7386.4892578125, stateRefundableCredits: 2838.395751953125, localRefundableCredits: 938.916015625, repaidAdvancePtc: 0 } },
  { state: "MD", earnings: 65000, netIncome: 54617.69921875, medicalOOP: 2033.98046875, childcareBill: 19200, otherBenefits: -0.00006103515625,
    programs: { childcare: 18887.6640625, wic: 728.9082641601562 },
    taxes: { federalIncomeTax: 38.6826171875, employeePayrollTax: 4972.5, selfEmploymentTax: 0, stateIncomeTax: 2210.104248046875,
      totalTaxBeforeCredits: 8764.892578125, localAndOtherTax: 1543.605712890625,
      federalRefundableCredits: 0, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0 } },
];

function point(r: Recording): CurvePoint {
  const programs = Object.fromEntries(PROGRAM_IDS.map(id => [id, r.programs[id] ?? 0])) as CurvePoint["programs"];
  return { ...r, programs, childPrograms: {}, coverageGap: false, stateCredits: r.taxes.stateRefundableCredits, totalCtc: 4400 };
}

describe("2.294.0 tax records", () => {
  it("explains the premium charged at the displayed point and on both sides of a cutoff", () => {
    const a = answersFor("CA", archetypeById("single-2"));
    const base = point(recordings.find(r => r.state === "CA")!);
    const free = buildReceipt({ ...base, medicalOOP: 0 }, a);
    const adults = buildReceipt({ ...base, childPrograms: { chip: 4000 }, medicalOOP: 6300 }, a);
    const family = buildReceipt(base, a);
    const offer = { ...a, hasEmployerCoverage: true, employerPlanMonthly: 150 };
    const job = buildReceipt(employerCoverageAtPoint(base, offer), offer);
    const expensive = { ...offer, employerPlanMonthly: 5000 };
    expect(buildReceipt(employerCoverageAtPoint(base, expensive), expensive).medicalOopAssumption).toBe("marketplace_family");
    expect(free.medicalOopAssumption).toBe("none");
    expect(adults.lines.find(l => l.id === "medicalOOP")?.monthly).toBe(-525);
    expect(adults.medicalOopAssumption).toBe("marketplace_adult_only");
    expect(family.medicalOopAssumption).toBe("marketplace_family");
    expect(job.medicalOopAssumption).toBe("employer_plan");
    expect(buildReceipt(base, { ...a, hasEmployerCoverage: true, hoursPerWeek: 18 }).medicalOopAssumption).toBe("marketplace_family");
    expect(interpolateReceipt(free, adults, 0.2).medicalOopAssumption).toBe("marketplace_adult_only");
    expect(interpolateReceipt(adults, family, 0.4, "near").medicalOopAssumption).toBe("marketplace_adult_only");
    expect(interpolateReceipt(adults, family, 0.4, "far").medicalOopAssumption).toBe("marketplace_family");
  });

  it.each(recordings)("reconciles $state including taxes and credits outside the federal return", r => {
    const a = answersFor(r.state, archetypeById("single-2"));
    const p = point(r);
    const result = buildReceipt(p, a);
    check(result, r.netIncome, 0.01);
    expect(result.creditsBreakdown.local).toBe(r.taxes.localRefundableCredits);
    expect(result.spendableCashMonthly + result.foodAidMonthly).toBe(result.keptEachMonthMonthly);
    expect(result.lines.find(l => l.id === "akPfd")?.annual).toBe(r.taxes.akPfd ?? 0);
    const taxes = result.lines.find(l => l.id === "taxes")!;
    expect(taxes.subLines!.reduce((n, l) => n + l.annual, 0)).toBeCloseTo(taxes.annual, 2);
    if (r.state === "MD" || r.state === "NY") expect(taxes.subLines!.some(l => l.id === "localAndOtherTax" && l.annual < 0)).toBe(true);
    const broken = buildReceipt({ ...p, netIncome: p.netIncome + 2 }, a);
    expect(broken.reconciliationErrorAnnual).toBeGreaterThan(1.98);
  });

  it("restores steady income once and follows the modeled SSDI stop even with a nonzero answer", () => {
    const a = { ...answersFor("MA", archetypeById("single-2")), ssdiMonthly: 600, childSupportMonthly: 250, unemploymentMonthly: 300 };
    const base = point(recordings.find(r => r.state === "MA")!);
    for (const ssdi of [7200, 0]) {
      const extra = ssdi + 6600;
      const earnings = ssdi ? 15000 : 21000;
      const netIncome = base.netIncome + extra + earnings - base.earnings;
      for (const otherBenefits of [base.otherBenefits + ssdi, base.otherBenefits + extra]) {
        const r = buildReceipt({ ...base, earnings, netIncome, otherBenefits }, a);
        check(r, netIncome, 0.01);
        expect(r.lines.find(l => l.id === "otherBenefits")).toMatchObject({
          annual: base.otherBenefits + extra, noteKey: "receipt.rows.otherBenefitsWithNonWage",
        });
      }
    }
  });
});
