import { CCDF_MONTHS, ccdfBillingVariables } from "./ccdfBalanceBilling.js";
import { LIHEAP_UPSTREAM_VARIABLES } from "./liheap.js";
import type { MaTafdcInputs } from "./maTafdc.js";
import { STATE_PREMIUM_ASSISTANCE } from "./statePremiumAssistance.js";
import { CASH_PROGRAMS, PROGRAM_END_MIN, YEAR, type CurvePoint, type ProgramId, type TaxBreakdown } from "./types.js";

export class PEParseError extends Error {}

type Entity = Record<string, Record<string, Record<string, unknown>>>;

const PERSON_PROGRAMS: Record<string, ProgramId> = {
  medicaid: "medicaid", chip: "chip", wic: "wic", ssi: "ssi",
  head_start: "headstart", early_head_start: "headstart",
};
/** The programs PolicyEngine reports per person, so they can be split by age. */
export const PERSON_LEVEL_PROGRAMS: ProgramId[] = [...new Set(Object.values(PERSON_PROGRAMS))];

const SPM_PROGRAMS: Record<string, ProgramId> = {
  snap: "snap", tanf: "tanf",
  free_school_meals: "schoolmeals", reduced_price_school_meals: "schoolmeals",
};
const TAX_PROGRAMS: Record<string, ProgramId> = {
  eitc: "eitc", refundable_ctc: "ctc", premium_tax_credit: "aca",
};

type Instance = Entity[string];
interface Result {
  axes?: { min: number; max: number; count: number }[][];
  households: Entity;
  spm_units: Entity;
  tax_units: Entity;
  people: Entity;
}

export interface ParseOptions {
  /** For replaying the old 1.764.6 recording only. */
  maTafdcDoubleCounted?: boolean;
  /** The served LIHEAP schedule is already in household benefits. */
  liheapCounted?: boolean;
}

function resultOf(body: unknown): Result {
  const b = body as { status?: string; message?: string; result?: Result };
  if (b?.status !== "ok" || !b.result) throw new PEParseError(`PolicyEngine error: ${b?.message ?? "unknown"}`);
  for (const group of ["households", "spm_units", "tax_units", "people"] as const) {
    if (!b.result[group] || !Object.keys(b.result[group]).length) throw new PEParseError(`missing ${group}`);
  }
  return b.result;
}

const snapNoise = (n: number) => Math.abs(n) < 1e-6 ? 0 : n;
type ReadNumber = (entity: Instance, name: string, period?: string) => number;

// A copay limits the family bill only in months the subsidy actually pays.
// Some states return a nonzero copay even for months with no assistance.
function providerBill(state: string, spm: Instance, read: ReadNumber, tuition: number, subsidy: number, oop?: number) {
  const rule = ccdfBillingVariables(state);
  if (!rule) return tuition;
  if (rule.peAbsorbsAboveRate) {
    // Colorado's childcare_expenses already includes all private-pay months.
    return subsidy > 0.01 && oop !== undefined ? Math.min(tuition, subsidy + Math.max(0, oop)) : tuition;
  }
  const { peSubsidyVariable: aid, peCopayVariable: fee } = rule;
  const fees = spm[fee];
  let limit = 0;
  if (aid in spm || (fees && CCDF_MONTHS.some(month => month in fees))) {
    const price = tuition / 12;
    for (const month of CCDF_MONTHS) {
      const payment = read(spm, aid, month);
      const copay = read(spm, fee, month);
      limit += payment > 0.01 ? Math.min(Math.max(0, price - payment), Math.max(0, copay)) : price;
    }
  } else if (fees && subsidy > PROGRAM_END_MIN) {
    // Older annual-only responses have no month-by-month breakdown.
    limit = Math.max(0, read(spm, fee));
  } else return tuition;
  const familyCost = Math.min(oop ?? Math.max(0, tuition - subsidy), limit);
  return Math.min(tuition, subsidy + familyCost);
}

function taxesOf(h: Instance, people: Instance[], read: ReadNumber, sumTax: (name: string) => number): TaxBreakdown {
  const sumPeople = (name: string) => people.reduce((n, person) => n + read(person, name), 0);
  // In 2.294.0 dependent_income_tax belongs to Person, including children
  // with their own returns. It is already part of the household total.
  const federalIncomeTax = sumTax("income_tax_before_refundable_credits") + sumPeople("dependent_income_tax");
  const employeePayrollTax = sumTax("employee_payroll_tax");
  const selfEmploymentTax = sumPeople("self_employment_tax");
  const stateIncomeTax = read(h, "household_state_tax_before_refundable_credits");
  const totalTaxBeforeCredits = read(h, "household_tax_before_refundable_credits");
  return {
    federalIncomeTax, employeePayrollTax, selfEmploymentTax, stateIncomeTax, totalTaxBeforeCredits,
    localAndOtherTax: snapNoise(totalTaxBeforeCredits - (federalIncomeTax + employeePayrollTax + selfEmploymentTax + stateIncomeTax)),
    federalRefundableCredits: sumTax("income_tax_refundable_credits_in_force"),
    stateRefundableCredits: read(h, "household_refundable_state_tax_credits"),
    localRefundableCredits: read(h, "household_refundable_local_tax_credits"),
    // Repayment is charged in federal tax and added back in refundable credits.
    repaidAdvancePtc: sumTax("repaid_advance_ptc_in_force"),
    ...(people.some((p) => "ak_permanent_fund_dividend" in p) ? { akPfd: sumPeople("ak_permanent_fund_dividend") } : {}),
  };
}

// Both wire formats use the same reader. An axis may echo a forced input
// as a scalar, while a batch of independent households must use scalars.
function parsePoint(
  earnings: number, h: Instance, spm: Instance, units: Instance[], people: Instance[],
  opts: ParseOptions, index = 0, count?: number,
): CurvePoint {
  function value(entity: Instance, name: string, period: string = YEAR): unknown {
    const v = entity[name]?.[period];
    if (!Array.isArray(v)) return v;
    if (v.length !== count) throw new PEParseError(`bad series for ${name}`);
    return v[index];
  }
  const read: ReadNumber = (entity, name, period) => {
    const v = value(entity, name, period);
    if (typeof v !== "number" || !Number.isFinite(v)) throw new PEParseError(`bad value for ${name}`);
    return v;
  };
  const sumTax = (name: string) => units.reduce((n, unit) => n + read(unit, name), 0);
  const programs = {} as Record<ProgramId, number>;
  const childPrograms: CurvePoint["childPrograms"] = {};
  const add = (id: ProgramId, amount: number) => { programs[id] = (programs[id] ?? 0) + amount; };
  for (const [name, id] of Object.entries(SPM_PROGRAMS)) add(id, read(spm, name));
  programs.housing = read(spm, value(spm, "housing_assistance") == null ? "spm_unit_capped_housing_subsidy" : "housing_assistance");
  if ("child_care_subsidies" in spm) programs.childcare = read(spm, "child_care_subsidies");
  for (const name of LIHEAP_UPSTREAM_VARIABLES) if (name in spm) add("liheap", read(spm, name));
  for (const [name, id] of Object.entries(TAX_PROGRAMS)) add(id, sumTax(name));
  for (const person of people) {
    const child = read(person, "age") < 18;
    for (const [name, id] of Object.entries(PERSON_PROGRAMS)) {
      if (!(name in person)) continue;
      const amount = read(person, name);
      add(id, amount);
      if (child) childPrograms[id] = (childPrograms[id] ?? 0) + amount;
    }
  }

  const state = String(value(h, "state_name") ?? "");
  const assistance = STATE_PREMIUM_ASSISTANCE.find((s) => s.state === state);
  const served = assistance?.variables.filter((name) => name in units[0]) ?? [];
  const statePremiumAssistance = served.reduce((total, name) => total + sumTax(name), 0);
  const taxes = "household_tax_before_refundable_credits" in h ? taxesOf(h, people, read, sumTax) : undefined;
  // marketplace_net_premium already deducts the allowed credit AND the
  // excess advance. Remove both receipts from raw net income. Federal tax
  // still includes the repayment, so the excess advance cancels once.
  const ptc = "premium_tax_credit_in_force" in units[0] ? sumTax("premium_tax_credit_in_force") : 0;
  const advance = ptc + (taxes?.repaidAdvancePtc ?? 0);
  const medicalOOP = read(spm, "spm_unit_medical_out_of_pocket_expenses");
  const subsidy = programs.childcare ?? 0;
  const rawOop = "childcare_expenses" in spm ? read(spm, "childcare_expenses") : undefined;
  const rawPreSubsidy = "spm_unit_pre_subsidy_childcare_expenses" in spm
    ? read(spm, "spm_unit_pre_subsidy_childcare_expenses")
    : rawOop !== undefined ? rawOop + subsidy : undefined;
  // household_net_income includes the subsidy. Subtract the provider's
  // total receipt once, including the family's share.
  const childcareBill = rawPreSubsidy === undefined ? undefined
    : providerBill(state, spm, read, rawPreSubsidy, subsidy, rawOop);
  const balanceBillingSaved = snapNoise(Math.max(0, (rawPreSubsidy ?? 0) - (childcareBill ?? 0)));
  const extraLiheap = opts.liheapCounted ? 0 : (programs.liheap ?? 0);
  const tracked = CASH_PROGRAMS.reduce((n, id) => n + (programs[id] ?? 0), 0) - extraLiheap;
  const otherBenefits = "household_benefits" in h ? snapNoise(read(h, "household_benefits") - tracked) : 0;
  const stateCredits = taxes?.stateRefundableCredits ?? ("household_refundable_tax_credits" in h
    ? snapNoise(read(h, "household_refundable_tax_credits") - programs.eitc - programs.ctc - ptc) : 0);

  let maTafdc: MaTafdcInputs | undefined;
  if ("ma_tafdc_payment_standard" in spm) {
    const eligible = value(spm, "ma_tafdc_non_financial_eligible");
    if (typeof eligible !== "boolean") throw new PEParseError("invalid Massachusetts eligibility");
    const sumPeople = (name: string) => people.reduce((n, person) => n + read(person, name), 0);
    maTafdc = {
      paymentStandard: read(spm, "ma_tafdc_payment_standard"),
      nonFinancialEligible: eligible,
      unearnedIncome: read(spm, "ma_tafdc_countable_unearned_income"),
      dependentCareDeduction: read(spm, "ma_tafdc_dependent_care_deduction"),
      clothingAllowance: sumPeople("ma_tafdc_clothing_allowance"),
      infantBenefit: sumPeople("ma_tafdc_infant_benefit"),
      duplicatedTanf: opts.maTafdcDoubleCounted ? Math.min(read(spm, "ma_tafdc"), programs.tanf, read(h, "household_state_benefits")) : 0,
      engineUsedCorrectedGrant: false,
    };
    if (Object.values(maTafdc).some((v) => typeof v === "number" && v < 0)) throw new PEParseError("invalid Massachusetts TAFDC inputs");
  }
  return {
    earnings, medicalOOP, programs, childPrograms, otherBenefits, stateCredits,
    netIncome: read(h, "household_net_income") - advance - medicalOOP + extraLiheap - (childcareBill ?? 0),
    totalCtc: "ctc" in units[0] ? sumTax("ctc") : programs.ctc,
    coverageGap: false,
    ...(taxes ? { taxes } : {}),
    ...("household_market_income" in h ? { marketIncome: read(h, "household_market_income") } : {}),
    ...(childcareBill !== undefined ? { childcareBill } : {}),
    ...(balanceBillingSaved > 0 ? { balanceBillingSaved } : {}),
    ...(served.length ? { statePremiumAssistance } : {}),
    ...(maTafdc ? { maTafdc } : {}),
  };
}

export function parsePEResponse(body: unknown, expectedCount: number, opts: ParseOptions = {}): CurvePoint[] {
  const r = resultOf(body);
  const axis = r.axes?.[0]?.[0];
  if (!axis || axis.count !== expectedCount) throw new PEParseError("missing or mismatched axes");
  const step = axis.count > 1 ? (axis.max - axis.min) / (axis.count - 1) : 0;
  const h = Object.values(r.households)[0], spm = Object.values(r.spm_units)[0];
  const units = Object.values(r.tax_units), people = Object.values(r.people);
  return Array.from({ length: expectedCount }, (_, i) => parsePoint(axis.min + step * i, h, spm, units, people, opts, i, expectedCount));
}

export function parseMultiPointResponse(body: unknown, earnings: readonly number[], opts: ParseOptions = {}): CurvePoint[] {
  if (!earnings.length) return [];
  const r = resultOf(body);
  // Index once. A batch prefixes every tax unit belonging to a household
  // with the same pN_, even when a household files more than one return.
  const returns = new Map<string, Instance[]>();
  for (const [id, unit] of Object.entries(r.tax_units)) {
    const prefix = id.slice(0, id.indexOf("_") + 1);
    const group = returns.get(prefix) ?? [];
    group.push(unit);
    returns.set(prefix, group);
  }
  return earnings.map((pay, i) => {
    const prefix = `p${i}_`;
    const h = r.households[prefix + "household"], spm = r.spm_units[prefix + "spm_unit"];
    const units = returns.get(prefix);
    if (!h || !spm || !units || !Array.isArray(h.members)) throw new PEParseError(`incomplete household ${i}`);
    const people = h.members.map((id: unknown) => {
      if (typeof id !== "string" || !r.people[id]) throw new PEParseError(`missing person ${id}`);
      return r.people[id];
    });
    return parsePoint(pay, h, spm, units, people, opts);
  });
}
