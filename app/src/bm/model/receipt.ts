import { CASH_PROGRAMS, type TaxBreakdown } from "@hotgap/core";
import type { CurvePoint, HouseholdAnswers, ProgramId } from "@hotgap/core";
import type { BmMessage } from "./index.js";

export type ReceiptMode = "exact_2_294" | "legacy_residual_2_145";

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

type Income = Pick<HouseholdAnswers, "state" | "spouseAnnualEarnings" | "ssdiMonthly" | "childSupportMonthly" | "unemploymentMonthly">;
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
  mode: ReceiptMode, netIncome?: number): ReceiptModel {
  const sum = lines.reduce((n, row) => n + row.annual, 0);
  const netIncomeAnnual = netIncome ?? sum;
  // A residual computed in floating point can differ by an ulp when summed in display order.
  const noise = Number.EPSILON * lines.reduce((n, row) => n + Math.abs(row.annual), 1) * lines.length;
  const reconciledSumAnnual = mode === "legacy_residual_2_145" && Math.abs(sum - netIncomeAnnual) <= noise
    ? netIncomeAnnual : sum;
  const credits = totalCredits(creditsBreakdown);
  const keptEachMonthAnnual = netIncomeAnnual - credits;
  const foodAidAnnual = lines.reduce((n, row) =>
    row.id === "snap" || row.id === "schoolmeals" || row.id === "wic" ? n + row.annual : n, 0);
  const keptEachMonthMonthly = perMonth(keptEachMonthAnnual);
  const foodAidMonthly = perMonth(foodAidAnnual);
  return {
    mode, lines, netIncomeAnnual, reconciledSumAnnual, creditsBreakdown,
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
  return total(lines, credits, t ? "exact_2_294" : "legacy_residual_2_145", p.netIncome);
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
  return total(lines, { federal: mix(x.federal, y.federal), state: mix(x.state, y.state), local: mix(x.local, y.local) },
    a.mode, side ? undefined : mix(a.netIncomeAnnual, b.netIncomeAnnual));
}
