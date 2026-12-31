import { CASH_PROGRAMS, ccdfBarsBalanceBilling, childCoverageAt, PROGRAM_END_MIN, type TaxBreakdown } from "@hotgap/core";
import type { CurvePoint, HouseholdAnswers, ProgramId } from "@hotgap/core";
import type { BmMessage } from "./index.js";

export type ReceiptMode = "exact_2_294" | "legacy_residual_2_145";
export type MedicalOopAssumption = "none" | "employer_plan" | "marketplace_adult_only" | "marketplace_family";

export type ReceiptLineId =
  | "pay"
  | "spousePay"
  | "akPfd"
  | "taxes"
  | "credits"
  | "snap"
  | "schoolmeals"
  | "childcare"
  | "housing"
  | "tanf"
  | "wic"
  | "ssi"
  | "headstart"
  | "liheap"
  | "otherBenefits"
  | "medicalOOP"
  | "childcareBill";

export type TaxSubLineId =
  | "federalIncomeTax"
  | "employeePayrollTax"
  | "selfEmploymentTax"
  | "stateIncomeTax"
  | "localAndOtherTax";

export interface ReceiptTaxSubLine {
  id: TaxSubLineId;
  labelKey: string;
  annual: number;
  monthly: number;
}

export interface ReceiptLine {
  id: ReceiptLineId;
  programId: ProgramId | null;
  kind: "income" | "tax" | "credit" | "benefit" | "cost";
  onlyWhenPresent: boolean;
  isCost: boolean;
  isAnnualRefund: boolean;
  plural: boolean;
  annual: number;
  monthly: number;
  subLines?: readonly ReceiptTaxSubLine[];
  noteKey?: string;
}

export interface ReceiptModel {
  mode: ReceiptMode;
  medicalOopAssumption: MedicalOopAssumption;
  baselineBadge: BmMessage | null;
  lines: readonly ReceiptLine[];
  netIncomeAnnual: number;
  reconciledSumAnnual: number;
  reconciliationErrorAnnual: number;
  keptMonthly: number;
  keptEachMonthAnnual: number;
  keptEachMonthMonthly: number;
  foodAidMonthly: number;
  spendableCashMonthly: number;
  atTaxTimeAnnual: number;
  creditsBreakdown: {
    federal: number;
    state: number;
    local: number;
  };
}

export function perMonth(yearly: number): number {
  const magnitude = Math.round(Math.abs(yearly) / 12);
  return magnitude && yearly < 0 ? -magnitude : magnitude;
}

export const monthlyDelta = (fromAnnual: number, toAnnual: number) => perMonth(toAnnual) - perMonth(fromAnnual);

export type CareCapMode = "capped" | "gap" | "none";

export const marketTuition = (p: CurvePoint) => (p.childcareBill ?? 0) + (p.balanceBillingSaved ?? 0);

export function careCapMode(state: string, gross: number, bill: number, help: number, saved: number): CareCapMode {
  if (help <= 0) return "none";
  if (saved > 0) return "capped";
  // Other states don't report the gap separately. Keep the existing 10%
  // screen for a likely gap, but never infer one where billing is barred.
  return gross > 0 && bill - help > gross * 0.1 && !ccdfBarsBalanceBilling(state) ? "gap" : "none";
}

/** The subsidy pays part of the collectible bill. Only the private price
 * includes tuition that a participating provider cannot collect. */
export function careAtPay(state: string, p: CurvePoint, spousePay: number) {
  const bill = p.childcareBill ?? 0, help = p.programs.childcare ?? 0;
  const capMode = careCapMode(state, p.earnings + spousePay, bill, help, p.balanceBillingSaved ?? 0);
  return { capMode, cost: perMonth(bill - help), marketBill: perMonth(marketTuition(p)) };
}

type Income = HouseholdAnswers | Pick<HouseholdAnswers, "state" | "spouseAnnualEarnings" | "ssdiMonthly" | "childSupportMonthly" | "unemploymentMonthly">;

function premiumBasis(p: CurvePoint): MedicalOopAssumption {
  if (p.medicalOOP <= 0) return "none";
  if (p.esiReplaced) return "employer_plan";
  return childCoverageAt(p) > PROGRAM_END_MIN ? "marketplace_adult_only" : "marketplace_family";
}
const taxIds: TaxSubLineId[] = [
  "federalIncomeTax", "employeePayrollTax", "selfEmploymentTax", "stateIncomeTax", "localAndOtherTax",
];

function subLines(t: TaxBreakdown): ReceiptTaxSubLine[] {
  return taxIds.filter((id, i) => i < 2 || Math.abs(t[id]) >= 0.005).map(id => ({
    id, labelKey: `receipt.taxSubLines.${id}`, annual: -t[id] || 0, monthly: perMonth(-t[id]),
  }));
}

export function creditsOf(p: CurvePoint): ReceiptModel["creditsBreakdown"] {
  const t = p.taxes;
  return t
    ? { federal: t.federalRefundableCredits, state: t.stateRefundableCredits, local: t.localRefundableCredits }
    : { federal: (p.programs.eitc ?? 0) + (p.programs.ctc ?? 0), state: p.stateCredits ?? 0, local: 0 };
}

export function totalCredits({ federal, state, local }: ReceiptModel["creditsBreakdown"]): number {
  return federal + state + local;
}

function residualTax(p: CurvePoint, spousePay: number): number {
  const cash = CASH_PROGRAMS.reduce((sum, id) => sum + (p.programs[id] ?? 0), p.otherBenefits ?? 0);
  return p.earnings + spousePay + totalCredits(creditsOf(p)) + cash - p.medicalOOP - (p.childcareBill ?? 0) - p.netIncome;
}

function line(id: ReceiptLineId, kind: ReceiptLine["kind"], annual: number, onlyWhenPresent = false): ReceiptLine {
  return {
    id, kind, annual: annual === 0 ? 0 : annual, monthly: perMonth(annual), onlyWhenPresent,
    programId: kind === "benefit" && id !== "otherBenefits" ? id as ProgramId : null,
    isCost: kind === "cost" || kind === "tax", isAnnualRefund: kind === "credit",
    plural: ["taxes", "credits", "schoolmeals", "medicalOOP"].includes(id),
  };
}

function total(lines: readonly ReceiptLine[], creditsBreakdown: ReceiptModel["creditsBreakdown"],
  mode: ReceiptMode, medicalOopAssumption: MedicalOopAssumption, netIncome?: number): ReceiptModel {
  const sum = lines.reduce((n, row) => n + row.annual, 0);
  const netIncomeAnnual = netIncome ?? sum;
  // A residual computed in floating point can differ by an ulp when summed in display order.
  const noise = Number.EPSILON * lines.reduce((n, row) => n + Math.abs(row.annual), 1) * lines.length;
  const reconciledSumAnnual = mode === "legacy_residual_2_145" && Math.abs(sum - netIncomeAnnual) <= noise
    ? netIncomeAnnual : sum;
  const credits = totalCredits(creditsBreakdown);
  const keptEachMonthAnnual = netIncomeAnnual - credits;
  const keptEachMonthMonthly = perMonth(keptEachMonthAnnual);
  const foodAidMonthly = lines.reduce((n, row) =>
    row.id === "snap" || row.id === "schoolmeals" || row.id === "wic" ? n + row.monthly : n, 0);
  return {
    mode, medicalOopAssumption, lines, netIncomeAnnual, reconciledSumAnnual, creditsBreakdown,
    baselineBadge: mode === "legacy_residual_2_145"
      ? { key: "receipt.legacyBaselineBadge", fallback: "new-applicant 2026 baseline" } : null,
    reconciliationErrorAnnual: Math.abs(reconciledSumAnnual - netIncomeAnnual),
    keptMonthly: perMonth(netIncomeAnnual), keptEachMonthAnnual,
    keptEachMonthMonthly,
    foodAidMonthly,
    spendableCashMonthly: keptEachMonthMonthly - foodAidMonthly,
    atTaxTimeAnnual: Math.round(credits),
  };
}

export function buildReceipt(p: CurvePoint, a: Income, opts: { point0?: CurvePoint; isArchetypeFallback?: boolean } = {}): ReceiptModel {
  const t = p.taxes;
  const credits = creditsOf(p);
  const spouse = a.spouseAnnualEarnings;
  const paidAnyway = t ? 0 : Math.max(0, -residualTax(opts.point0 ?? p, spouse));
  const taxes = t ? t.totalTaxBeforeCredits : residualTax(p, spouse) + paidAnyway;
  const dividend = t?.akPfd ?? (a.state === "AK" ? paidAnyway : 0);
  const care = p.childcareBill ?? 0;
  const steady = 12 * (a.childSupportMonthly + a.unemploymentMonthly);
  // evaluateCurve removes these two steady incomes from otherBenefits. Parsed
  // points already include them. Restore only that known difference, never SSDI.
  let other = (p.otherBenefits ?? 0) + (a.state === "AK" ? 0 : paidAnyway);
  if (t && steady && Math.abs(residualTax(p, spouse + dividend + steady) - taxes) <= 0.01) other += steady;

  const lines = [
    line("pay", "income", p.earnings), line("spousePay", "income", spouse, true), line("akPfd", "income", dividend, true),
    { ...line("taxes", "tax", -taxes), subLines: t ? subLines(t) : [], noteKey: "receipt.rows.taxesNote" },
    { ...line("credits", "credit", totalCredits(credits)), noteKey: "receipt.rows.creditsNote" },
    ...(["snap", "schoolmeals", "childcare", "housing", "tanf", "wic", "ssi", "headstart", "liheap"] as const)
      .map(id => line(id, "benefit", p.programs[id] ?? 0, id !== "snap" && !(id === "childcare" && care > 0))),
    { ...line("otherBenefits", "benefit", other, true),
      ...(steady || a.ssdiMonthly ? { noteKey: "receipt.rows.otherBenefitsWithNonWage" } : {}) },
    line("medicalOOP", "cost", -p.medicalOOP), line("childcareBill", "cost", -care, true),
  ];
  return total(lines, credits, t ? "exact_2_294" : "legacy_residual_2_145", premiumBasis(p), p.netIncome);
}

/** Hold help and bills on one side of a discontinuity. Pay and tax still describe the typed pay. */
export function interpolateReceipt(a: ReceiptModel, b: ReceiptModel, share: number, side?: "near" | "far"): ReceiptModel {
  const weight = side === "near" ? 0 : side === "far" ? 1 : share;
  const mix = (x: number, y: number, w = weight) => x + (y - x) * w;
  const lines = a.lines.map((row, i) => {
    const next = b.lines[i];
    const annual = mix(row.annual, next.annual, row.id === "pay" || row.id === "taxes" ? share : weight);
    const result = { ...row, annual, monthly: perMonth(annual) };
    if (row.id === "taxes" && a.mode === "exact_2_294") {
      result.subLines = taxIds.flatMap(id => {
        const x = row.subLines?.find(s => s.id === id);
        const y = next.subLines?.find(s => s.id === id);
        const tax = mix(x?.annual ?? 0, y?.annual ?? 0, share);
        return x || y ? [{ id, labelKey: `receipt.taxSubLines.${id}`, annual: tax, monthly: perMonth(tax) }] : [];
      });
    }
    return result;
  });
  const x = a.creditsBreakdown, y = b.creditsBreakdown;
  // At a drop the premium and its explanation must come from the same side.
  const basis = weight === 1 || (weight > 0 && a.medicalOopAssumption === "none")
    ? b.medicalOopAssumption : a.medicalOopAssumption;
  return total(lines, { federal: mix(x.federal, y.federal), state: mix(x.state, y.state), local: mix(x.local, y.local) },
    a.mode, basis, side ? undefined : mix(a.netIncomeAnnual, b.netIncomeAnnual));
}
