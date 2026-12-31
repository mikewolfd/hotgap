import {
  axisSpec, childcareMonthlyFor, countyName, DEFAULT_HOURS, ESI_EMPLOYEE_CONTRIBUTION, fromAnnual, PAY_UNITS, rawAnswersFromFlags,
  spouseAnnualFrom, stateDefaults, stateDefaultsProvenance, validateAnswers, zipToCounty, zipToState,
} from "@hotgap/core";
import type { EsiTier, HouseholdAnswers, HouseholdFlags, ImmigrationStatus, PayUnit, StateDefaults } from "@hotgap/core";
import type { BmMessage } from "./index.js";

export { spouseAnnualFrom };

/** Before evaluation, price the whole household. Afterward use the tier core
 * selected for the people who still need coverage at this pay. */
export function estimatedPlanMonthly({ married, childCount }: Pick<SetupState, "married" | "childCount">, tier?: EsiTier | null) {
  const others = Number(married) + childCount;
  const plan = tier ?? (others === 0 ? "single" : others === 1 ? "plusOne" : "family");
  return Math.round(ESI_EMPLOYEE_CONTRIBUTION[plan] / 12);
}

export type ProvenanceTag = "entered" | "estimate";

export interface ProvenanceEntry {
  tag: ProvenanceTag;
  basis: BmMessage | null;
}

export interface SetupProvenance {
  place: ProvenanceEntry;
  household: ProvenanceEntry;
  medicareStop: ProvenanceEntry;
  pay: ProvenanceEntry;
  hours: ProvenanceEntry;
  currentHelp: ProvenanceEntry;
  rent: ProvenanceEntry;
  childcare: ProvenanceEntry;
}

export interface SetupState {
  zip: string;
  state: string;
  countyFips: string | null;
  countyName: string | null;

  married: boolean;
  childCount: number;
  childAges: (number | null)[];

  medicareStop: boolean | null;
  continueAnyway: boolean;

  payAmount: string;
  payUnit: PayUnit;
  hoursPerWeek: number | null;
  heavyHours: number | null;
  overtime: boolean;

  getsSnap: boolean;
  getsChildcareSubsidy: boolean;
  ccdfEnrolled: boolean;
  getsMedicaid: boolean;
  getsWic: boolean;
  getsHousing: boolean;
  getsTanf: boolean;

  monthlyRent: number | null;
  paysForCare: boolean;
  monthlyChildcare: number | null;

  age: number;
  spouseAge: number | null;
  youDisabled: boolean;
  spouseDisabled: boolean;
  childDisabled: boolean[];
  spouseAnnualEarnings: number;
  spousePayAmount: string;
  spousePayUnit: PayUnit;
  spouseHoursPerWeek: number | null;
  userEnteredSpouseHours: boolean;
  ssdiMonthly: number;
  childSupportMonthly: number;
  unemploymentMonthly: number;
  selfEmployed: boolean;
  savings: number;
  youStatus: ImmigrationStatus;
  spouseStatus: ImmigrationStatus;
  youYearsInUs: number | null;
  spouseYearsInUs: number | null;
  getsHeadStart: boolean;
  getsEnergyAssistance: boolean;
  heatInRent: boolean;
  hasEmployerCoverage: boolean;
  employerPlanMonthly: number | null;

  userEnteredCounty: boolean;
  userEnteredRent: boolean;
  userEnteredChildcare: boolean;
  userEnteredHours: boolean;
  confirmedCurrentHelp: boolean;
}

export interface SetupValidationError {
  field:
    | "zip" | "state" | "childAges" | "medicareStop" | "payAmount"
    | "hoursPerWeek" | "heavyHours" | "monthlyRent" | "monthlyChildcare" | "employerPlanMonthly"
    | "age" | "spouseAge" | "spouseAnnualEarnings" | "spouseHoursPerWeek" | "savings"
    | "ssdiMonthly" | "childSupportMonthly" | "unemploymentMonthly"
    | "youYearsInUs" | "spouseYearsInUs" | "confirmedCurrentHelp" | "youStatus" | "spouseStatus";
  index?: number;
  message: BmMessage;
}

export type SetupValidationResult =
  | { ok: true; flags: HouseholdFlags; answers: HouseholdAnswers; provenance: SetupProvenance }
  | { ok: false; errors: readonly SetupValidationError[]; provenance: SetupProvenance };

export function emptySetup(): SetupState {
  return {
    zip: "", state: "", countyFips: null, countyName: null,
    married: false, childCount: 0, childAges: [], childDisabled: [],
    medicareStop: null, continueAnyway: false,
    payAmount: "", payUnit: "hour", hoursPerWeek: null, heavyHours: null, overtime: false,
    getsSnap: false, getsChildcareSubsidy: false, ccdfEnrolled: false, getsMedicaid: false,
    getsWic: false, getsHousing: false, getsTanf: false, confirmedCurrentHelp: false,
    monthlyRent: null, paysForCare: false, monthlyChildcare: null, age: 30, spouseAge: null,
    youDisabled: false, spouseDisabled: false, spouseAnnualEarnings: 0, spousePayAmount: "", spousePayUnit: "hour",
    spouseHoursPerWeek: DEFAULT_HOURS, userEnteredSpouseHours: false,
    ssdiMonthly: 0, childSupportMonthly: 0, unemploymentMonthly: 0, selfEmployed: false, savings: 0,
    youStatus: "citizen", spouseStatus: "citizen", youYearsInUs: null, spouseYearsInUs: null,
    getsHeadStart: false, getsEnergyAssistance: false, heatInRent: false, hasEmployerCoverage: false, employerPlanMonthly: null,
    userEnteredCounty: false, userEnteredRent: false, userEnteredChildcare: false, userEnteredHours: false,
  };
}

export function withChildCount(s: SetupState, childCount: number): SetupState {
  if (!Number.isInteger(childCount) || childCount < 0 || childCount > 6) throw new RangeError("childCount");
  return { ...s, childCount,
    childAges: Array.from({ length: childCount }, (_, i) => s.childAges[i] ?? null),
    childDisabled: Array.from({ length: childCount }, (_, i) => s.childDisabled[i] ?? false),
  };
}

export function withChildcareSubsidy(s: SetupState, checked: boolean): SetupState {
  return { ...s, getsChildcareSubsidy: checked, ccdfEnrolled: checked, paysForCare: checked,
    ...(!checked || !s.monthlyChildcare ? { monthlyChildcare: null, userEnteredChildcare: false } : {}) };
}

const spousePay = (s: SetupState) => s.spousePayAmount.trim()
  ? spouseAnnualFrom(s.spousePayAmount, s.spousePayUnit, s.spouseHoursPerWeek) : s.spouseAnnualEarnings;

function defaultsFor(state: string): StateDefaults | null {
  if (!state) return null;
  try { return stateDefaults(state); } catch { return null; }
}

const stateFor = (s: SetupState) => s.state.trim().toUpperCase() || zipToState(s.zip) || "";

export function setupCounty(s: SetupState, state = stateFor(s)): string | null {
  return s.countyFips || zipToCounty(s.zip, state);
}

const numberOrNull = (v?: string) => v?.trim() ? Number(v) : null;
const validHours = (n: number) => Number.isInteger(n) && n >= 1 && n <= 80;

function spouseInputError(s: SetupState): SetupValidationError | null {
  const h = s.spouseHoursPerWeek;
  const paidHourly = s.spousePayUnit === "hour" && Number(s.spousePayAmount) > 0;
  const missingHours = h === null && s.userEnteredSpouseHours;
  if ((paidHourly && (missingHours || h === 0)) || (h !== null && h !== 0 && !validHours(h))) {
    return { field: "spouseHoursPerWeek", message: {
      key: "setup.errors.spouseHoursRange", fallback: "Enter 1 to 80 whole hours a week for your spouse.",
    } };
  }
  const annual = spousePay(s);
  if (!PAY_UNITS.includes(s.spousePayUnit) || !Number.isFinite(annual) || annual < 0 || annual > 500_000) {
    return { field: "spouseAnnualEarnings", message: {
      key: "setup.errors.spousePayRange", fallback: "Enter 0 or more for spouse's pay (up to $500,000 a year).",
    } };
  }
  return null;
}

/** A typed zero can preview leaving work. A blank setup has no second pay to adjust. */
export function canPreviewSpouseShift(s: SetupState): boolean {
  return s.married && (!!s.spousePayAmount.trim() || s.spouseAnnualEarnings > 0) && !spouseInputError(s);
}

export function isCompleteUrlFlags(f: HouseholdFlags): boolean {
  if (!(f.pay ?? f.earnings)?.trim() || f.kids?.split(",").some(v => !v.trim())) return false;
  const h = numberOrNull(f["heavy-hours"]);
  if (h !== null && (!validHours(h) || (f.unit ?? "hour") === "hour" && h <= Number(f.hours ?? DEFAULT_HOURS))) return false;
  if (f.married && (f["spouse-unit"] ?? "hour") === "hour" && Number(f["spouse-pay"]) > 0 &&
      !validHours(numberOrNull(f["spouse-hours"]) ?? DEFAULT_HOURS)) return false;
  return validateAnswers(rawAnswersFromFlags(f)).ok;
}

export function setupFromFlags(f: HouseholdFlags, resolveDefaults = defaultsFor): SetupState {
  const complete = isCompleteUrlFlags(f);
  const zip = f.zip ?? "";
  const state = f.state?.trim().toUpperCase() || zipToState(zip) || "";
  const defaults = state ? resolveDefaults(state) : null;
  const countyFips = f.county ?? zipToCounty(zip, state) ?? defaults?.countyFips ?? null;
  const childAges = f.kids ? f.kids.split(",").map(numberOrNull) : [];
  const disabled = f["kids-disabled"]?.split(",");
  const annual = f.pay === undefined && f.earnings !== undefined;
  const married = !!f.married;
  const enteredPay = married ? f["spouse-pay"]?.trim() : "";
  const legacyPay = married ? f["spouse-earnings"]?.trim() : "";
  const spousePayAmount = enteredPay || legacyPay || "";
  const spousePayUnit = (!enteredPay && legacyPay ? "year" : married ? f["spouse-unit"] ?? "hour" : "hour") as PayUnit;
  const enteredHours = married ? numberOrNull(f["spouse-hours"]) : null;
  const spouseHoursPerWeek = enteredHours ?? (spousePayUnit === "hour" ? DEFAULT_HOURS : null);
  const youStatus = (f.status ?? "citizen") as ImmigrationStatus;
  const spouseStatus = (married ? f["spouse-status"] ?? "citizen" : "citizen") as ImmigrationStatus;
  const hasHelp = complete || ["no-snap", "no-wic", "no-medicaid", "no-tanf"].some(k => Object.hasOwn(f, k));
  const hasStopBenefit = !!(f["medicare-stop"] || Number(f.ssdi ?? 0) > 0);
  return {
    ...emptySetup(), zip, state, countyFips, countyName: countyFips ? countyName(countyFips) : null,
    married, childCount: childAges.length, childAges,
    childDisabled: childAges.map((_, i) => disabled?.[i]?.trim() === "1"),
    medicareStop: hasStopBenefit || (complete ? false : null),
    continueAnyway: !!(hasStopBenefit && f["continue-anyway"]),
    payAmount: f.pay ?? f.earnings ?? "", payUnit: annual ? "year" : (f.unit ?? "hour") as PayUnit,
    hoursPerWeek: numberOrNull(f.hours), heavyHours: numberOrNull(f["heavy-hours"]),
    getsSnap: hasHelp && !f["no-snap"], getsMedicaid: hasHelp && !f["no-medicaid"],
    getsWic: hasHelp && !f["no-wic"], getsTanf: hasHelp && !f["no-tanf"],
    getsHousing: !!f.housing, getsChildcareSubsidy: !!f["childcare-subsidy"],
    ccdfEnrolled: !!(f["childcare-subsidy"] && f["ccdf-enrolled"]),
    paysForCare: !!f["childcare-subsidy"] || Number(f.childcare) > 0,
    monthlyRent: numberOrNull(f.rent), monthlyChildcare: f["childcare-subsidy"] && f.childcare === "0" ? null : numberOrNull(f.childcare),
    age: Number(f.age ?? 30), spouseAge: married ? Number(f["spouse-age"] ?? 30) : null,
    youDisabled: !!f.disabled, spouseDisabled: !!(married && f["spouse-disabled"]),
    spousePayAmount, spousePayUnit, spouseHoursPerWeek, userEnteredSpouseHours: enteredHours !== null,
    spouseAnnualEarnings: spouseAnnualFrom(spousePayAmount, spousePayUnit, spouseHoursPerWeek),
    ssdiMonthly: Number(f.ssdi ?? 0),
    childSupportMonthly: Number(f["child-support"] ?? 0), unemploymentMonthly: Number(f.unemployment ?? 0),
    selfEmployed: !!f["self-employed"], savings: Number(f.savings ?? 0),
    youStatus, spouseStatus,
    youYearsInUs: youStatus !== "citizen" ? numberOrNull(f["years-in-us"]) : null,
    spouseYearsInUs: married && spouseStatus !== "citizen" ? numberOrNull(f["spouse-years-in-us"]) : null,
    getsHeadStart: !!f["head-start"], getsEnergyAssistance: !!f["energy-assistance"],
    heatInRent: !!f["heat-in-rent"], hasEmployerCoverage: !!f["employer-coverage"],
    employerPlanMonthly: f["employer-coverage"] ? numberOrNull(f["employer-plan-cost"]) : null,
    userEnteredCounty: !!(f.county || (zip && zipToCounty(zip, state))), userEnteredRent: !!f.rent, userEnteredChildcare: !!f.childcare, userEnteredHours: !!f.hours,
    confirmedCurrentHelp: complete,
  };
}

export function flagsFromSetup(s: SetupState): HouseholdFlags {
  const flags: HouseholdFlags = {};
  if (s.state.trim()) flags.state = s.state.trim().toUpperCase();
  if (s.zip) flags.zip = s.zip;
  if (s.userEnteredCounty && s.countyFips) flags.county = s.countyFips;
  if (s.age !== 30) flags.age = String(s.age);
  if (s.married) {
    flags.married = true;
    if (s.spouseAge !== null && s.spouseAge !== 30) flags["spouse-age"] = String(s.spouseAge);
    if (s.spouseDisabled) flags["spouse-disabled"] = true;
    const spouseAnnual = spousePay(s);
    if (s.spousePayAmount.trim()) flags["spouse-pay"] = s.spousePayAmount.trim();
    if (flags["spouse-pay"] || s.spousePayUnit !== "hour") flags["spouse-unit"] = s.spousePayUnit;
    if (s.spouseHoursPerWeek !== null && (s.userEnteredSpouseHours || s.spouseHoursPerWeek !== DEFAULT_HOURS)) {
      flags["spouse-hours"] = String(s.spouseHoursPerWeek);
    }
    if (Number.isFinite(spouseAnnual) && spouseAnnual !== 0) flags["spouse-earnings"] = String(spouseAnnual);
    if (s.spouseStatus !== "citizen") flags["spouse-status"] = s.spouseStatus;
    if (s.spouseYearsInUs !== null) flags["spouse-years-in-us"] = String(s.spouseYearsInUs);
  }
  if (s.childCount) {
    flags.kids = s.childAges.join(",");
    if (s.childDisabled.some(Boolean)) flags["kids-disabled"] = s.childAges.map((_, i) => s.childDisabled[i] ? 1 : 0).join(",");
  }
  if (s.medicareStop) {
    flags["medicare-stop"] = true;
    if (s.continueAnyway) flags["continue-anyway"] = true;
  }
  if (s.payAmount.trim()) flags.pay = s.payAmount.trim();
  if (s.payUnit !== "hour") flags.unit = s.payUnit;
  if (s.userEnteredHours && s.hoursPerWeek !== null) flags.hours = String(s.hoursPerWeek);
  if (s.heavyHours !== null) flags["heavy-hours"] = String(s.heavyHours);
  if (s.userEnteredRent && s.monthlyRent !== null) flags.rent = String(s.monthlyRent);
  if (s.userEnteredChildcare && s.monthlyChildcare !== null) flags.childcare = String(s.monthlyChildcare);
  if (s.youDisabled) flags.disabled = true;
  if (s.youStatus !== "citizen") flags.status = s.youStatus;
  if (s.youYearsInUs !== null) flags["years-in-us"] = String(s.youYearsInUs);
  if (s.savings !== 0) flags.savings = String(s.savings);
  if (s.ssdiMonthly !== 0) flags.ssdi = String(s.ssdiMonthly);
  if (s.childSupportMonthly !== 0) flags["child-support"] = String(s.childSupportMonthly);
  if (s.unemploymentMonthly !== 0) flags.unemployment = String(s.unemploymentMonthly);
  if (s.selfEmployed) flags["self-employed"] = true;
  if (s.hasEmployerCoverage) {
    flags["employer-coverage"] = true;
    if (s.employerPlanMonthly !== null) flags["employer-plan-cost"] = String(s.employerPlanMonthly);
  }
  if (s.heatInRent) flags["heat-in-rent"] = true;
  if (s.getsEnergyAssistance) flags["energy-assistance"] = true;
  if (s.getsHousing) flags.housing = true;
  if (s.getsHeadStart) flags["head-start"] = true;
  if (s.getsChildcareSubsidy) {
    flags["childcare-subsidy"] = true;
    if (s.ccdfEnrolled) flags["ccdf-enrolled"] = true;
  }
  if (!s.getsSnap) flags["no-snap"] = true;
  if (!s.getsMedicaid) flags["no-medicaid"] = true;
  if (!s.getsTanf) flags["no-tanf"] = true;
  if (!s.getsWic) flags["no-wic"] = true;
  return flags;
}

export function setupProvenance(s: SetupState, supplied?: StateDefaults | null, surface: "citizen" | "helper" = "citizen"): SetupProvenance {
  const state = stateFor(s);
  const defaults = supplied === undefined ? defaultsFor(state) : supplied;
  const entry = (entered: boolean, basis: BmMessage | null = null): ProvenanceEntry =>
    entered ? { tag: "entered", basis: null } : { tag: "estimate", basis };
  const county = setupCounty(s, state) ?? defaults?.countyFips;
  const place = s.countyName || (county && countyName(county)) || state;
  const rawVintage = defaults && defaultsFor(state) ? stateDefaultsProvenance(state).rent.vintage : "FY2026";
  const vintageMatch = rawVintage.match(/\b(FY\d{4}|\d{4})\b/i);
  const vintage = vintageMatch ? vintageMatch[1].toUpperCase() : "FY2026";
  const helper = surface === "helper";
  return {
    place: entry(s.userEnteredCounty, state && place ? {
      key: helper ? "provenance.countyBasisHelper" : "provenance.countyBasis", params: { place },
      fallback: `${place} (largest county). Add a ZIP code for ${helper ? "their" : "your"} county's costs and office.`,
    } : null),
    household: entry(s.childAges.every(age => age !== null)),
    medicareStop: entry(s.medicareStop !== null), pay: entry(!!s.payAmount), currentHelp: entry(s.confirmedCurrentHelp),
    hours: entry(s.userEnteredHours && s.hoursPerWeek !== null, {
      key: helper ? "provenance.hoursBasisHelper" : "provenance.hoursBasis",
      fallback: `Assumed 40 hours a week. Change it if ${helper ? "they" : "you"} work different hours.`,
    }),
    rent: entry(s.userEnteredRent && s.monthlyRent !== null, defaults && {
      key: s.childCount === 0
        ? (helper ? "provenance.rentBasisNoKidsHelper" : "provenance.rentBasisNoKids")
        : (helper ? "provenance.rentBasisHelper" : "provenance.rentBasis"),
      params: { place, vintage },
      fallback: s.childCount === 0
        ? `Typical two-bedroom rent for ${place} (HUD ${vintage}); higher than typical 1-bedroom rent, which can raise SNAP. Use ${helper ? "their" : "your"} real rent if known.`
        : `Typical two-bedroom rent for ${place} (HUD ${vintage}). Use ${helper ? "their" : "your"} real rent if known.`,
    }),
    childcare: entry(s.userEnteredChildcare && s.monthlyChildcare !== null, defaults && {
      key: s.getsChildcareSubsidy
        ? (helper ? "provenance.childcareBasisSubsidizedHelper" : "provenance.childcareBasisSubsidized")
        : (helper ? "provenance.childcareBasisHelper" : "provenance.childcareBasis"),
      params: { place },
      fallback: s.getsChildcareSubsidy
        ? `Full provider price before assistance for ${place} (not the copay). Use the provider's full rate if known.`
        : `Typical child care cost for ${place}. Use ${helper ? "their" : "your"} real bill if known.`,
    }),
  };
}

export function validateSetup(s: SetupState, opts: { axisTop?: number } = {}): SetupValidationResult {
  const state = stateFor(s);
  const defaults = defaultsFor(state);
  const provenance = setupProvenance(s, defaults);
  const errors: SetupValidationError[] = [];
  const badAge = (index: number) => errors.push({ field: "childAges", index, message: {
    key: "setup.errors.kidAge", params: { num: index + 1 }, fallback: `Enter an age from 0 to 17 for child ${index + 1}.`,
  } });
  if (!Number.isInteger(s.childCount) || s.childCount < 0 || s.childCount > 6 || s.childAges.length > s.childCount) badAge(0);
  for (let i = 0; i < Math.min(s.childCount, 6); i++) {
    const age = s.childAges[i];
    if (age == null || !Number.isInteger(age) || age < 0 || age > 17) badAge(i);
  }
  if (s.medicareStop === null) errors.push({ field: "medicareStop", message: {
    key: "setup.errors.medicare", fallback: "Choose Yes or No for Medicare, SSI, SSDI, or Social Security retirement.",
  } });
  if (!s.confirmedCurrentHelp) errors.push({ field: "confirmedCurrentHelp", message: {
    key: "setup.q5Hint", fallback: "Check what the household already receives today.",
  } });
  if (!PAY_UNITS.includes(s.payUnit)) {
    errors.push({ field: "payAmount", message: { key: "setup.errors.period", fallback: "Choose a pay period." } });
    return { ok: false, errors, provenance };
  }
  const flags = flagsFromSetup(s);
  // Only answers sent to the calculator include estimated costs. A shared
  // link must still distinguish an estimate from an explicitly entered zero.
  const raw = rawAnswersFromFlags(flags);
  if (s.childCount && !s.paysForCare && !s.getsChildcareSubsidy) raw.monthlyChildcare ??= 0;
  if (defaults) {
    raw.countyFips ??= setupCounty(s, state) ?? defaults.countyFips;
    raw.monthlyRent ??= defaults.monthlyRent;
    if (s.childCount && !errors.some(e => e.field === "childAges")) {
      raw.monthlyChildcare ??= s.childAges.reduce<number>((sum, age) => sum + childcareMonthlyFor(defaults, age!), 0);
    }
  }
  if ((s.paysForCare || s.getsChildcareSubsidy) && raw.monthlyChildcare === 0) {
    errors.push({ field: "monthlyChildcare", message: {
      key: "setup.errors.carePositive", fallback: "Enter the full price before help, or choose No for free care.",
    } });
  }
  for (const field of ["monthlyRent", "monthlyChildcare"] as const) {
    const amount = s[field];
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) raw[field] = amount;
  }
  const validated = validateAnswers(raw);
  const hours = s.hoursPerWeek ?? DEFAULT_HOURS;
  const top = opts.axisTop ?? (validated.ok ? axisSpec(validated.value).max : 500_000);
  const axisTop = "$" + top.toLocaleString("en-US");
  if (!validHours(hours)) errors.push({ field: "hoursPerWeek", message: {
    key: "setup.errors.hoursRange", params: { axisTop }, fallback: `Enter 1 to 80 hours a week, up to ${axisTop} a year.`,
  } });
  if (s.heavyHours !== null && (!validHours(s.heavyHours) || s.payUnit === "hour" && s.heavyHours <= hours)) {
    errors.push({ field: "heavyHours", message: { key: "setup.errors.heavyHoursRange",
      fallback: "Enter a heavy week longer than your usual week, up to 80 hours, or leave it blank." } });
  }
  if (!validated.ok && !["annualEarnings", "childAges", "hoursPerWeek", "spouseAnnualEarnings", "spouseHoursPerWeek"].includes(validated.detail)) {
    if (validated.detail === "state" || validated.detail === "countyFips" || validated.message.code !== "validate.field") {
      errors.push({ field: s.zip ? "zip" : "state", message: { key: "setup.errors.place", fallback: "Enter a 5-digit ZIP code or pick a state." } });
    } else if (validated.detail === "employerPlanMonthly") {
      errors.push({ field: validated.detail, message: { key: "setup.errors.planCost",
        fallback: "Enter a monthly cost from $0 to $5,000 or leave it blank." } });
    } else if (validated.detail === "age" || validated.detail === "spouseAge") {
      const field = validated.detail;
      errors.push({ field, message: { key: "setup.errors." + field,
        fallback: field === "age" ? "Enter your age from 16 to 110." : "Enter your spouse's age from 16 to 110." } });
    } else if (validated.detail === "youYearsInUs" || validated.detail === "spouseYearsInUs") {
      errors.push({ field: validated.detail, message: { key: "setup.errors.years", fallback: "Enter the number of years in the US, from 0 to 100." } });
    } else if (validated.detail === "youStatus" || validated.detail === "spouseStatus") {
      errors.push({ field: validated.detail, message: { key: "setup.more." + validated.detail,
        fallback: validated.detail === "youStatus" ? "Your immigration status" : "Spouse's immigration status" } });
    } else {
      errors.push({ field: validated.detail as SetupValidationError["field"],
        message: { key: "setup.errors.nonNegative", fallback: "Enter 0 or more." } });
    }
  }
  const effHours = s.payUnit === "hour" && s.overtime && validHours(hours) && hours > 40 ? 40 + (hours - 40) * 1.5 : hours;
  const annual = s.payUnit === "hour" && s.overtime && validHours(hours) && hours > 40
    ? Number(s.payAmount) * effHours * 52 : Number(raw.annualEarnings);
  if (!s.payAmount.trim()) {
    errors.push({ field: "payAmount", message: { key: "setup.errors.payRequired",
      fallback: "Enter pay before taxes." } });
  } else if (!Number.isFinite(annual) || annual < 0 || annual > Math.min(top, 500_000)) {
    const max = "$" + Math.floor(fromAnnual(Math.min(top, 500_000), s.payUnit, validHours(hours) ? effHours : DEFAULT_HOURS)).toLocaleString("en-US");
    const unitSuffix = s.payUnit === "hour" ? "/hr" : `/${s.payUnit}`;
    errors.push({ field: "payAmount", message: { key: "setup.errors.payRange", params: { min: "$0", max, unit: s.payUnit, axisTop },
      fallback: `Enter pay between $0 and ${max}${unitSuffix}. This page covers yearly pay up to ${axisTop}.` } });
  }
  if (s.married) {
    const error = spouseInputError(s);
    if (error) errors.push(error);
  }
  return validated.ok && errors.length === 0
    ? { ok: true, flags, answers: validated.value, provenance }
    : { ok: false, errors, provenance };
}
