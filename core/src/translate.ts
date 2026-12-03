import { DEFAULT_HOURS } from "./income.js";
import { liheapUpstreamVariable } from "./liheap.js";
import { derivedHoursPerWeek } from "./minWage.js";
import { ESI_EMPLOYEE_CONTRIBUTION, fpl2025 } from "./policyYear.js";
import { CHILDCARE_MAX_AGE } from "./stateDefaults.js";
import { statePremiumAssistanceFor } from "./statePremiumAssistance.js";
import { householdSize, YEAR, type HouseholdAnswers, type ImmigrationStatus } from "./types.js";

export interface AxisSpec {
  /** Top of the earnings sweep, in dollars. */
  max: number;
  /** Dollars between sampled points. */
  step: number;
  /** Number of points, including both endpoints. */
  count: number;
}

/**
 * The earnings axis for one household.
 *
 * The floor is $150,000, not $100,000: 400% of the 2025 poverty line — where
 * the ACA premium subsidy ends, usually the largest cliff on the curve — is
 * $106,600 for a family of three and $128,600 for a family of four, so a
 * $100k axis cut the biggest cliff off the top of its own chart. Above
 * $100,000 of pay the axis follows 1.5× earnings instead.
 *
 * The axis stays at $1,000 steps up to $350,000, which covers every household
 * validateAnswers admits in every state (Alaska, six children: $315,000);
 * beyond that the step widens so a very high earner's request stays near 350
 * points. A wider step raises the cliff-detection
 * floor (see analyze.ts), which is the price of not asking PolicyEngine for
 * 751 points.
 */
export function axisSpec(a: HouseholdAnswers): AxisSpec {
  // The axis must run past the 400%-FPL end of the premium tax credit for this
  // household's size ($106,600 for three, $128,600 for four, $150,600 for five
  // on the 2025 guidelines) with room for the curve to recover, or the
  // biggest cliff sits at the top of its own chart and every safe exit past
  // it reads as "never".
  const pastSubsidyCliff = 4 * fpl2025(a.state, householdSize(a)) + 40_000;
  const wanted = Math.ceil(Math.max(150_000, a.annualEarnings * 1.5, pastSubsidyCliff) / 5000) * 5000;
  const step = Math.max(1000, Math.ceil(wanted / 350_000) * 1000);
  // Round the top up to a whole number of steps: `wanted` is a multiple of
  // $5,000 and `step` need not divide it (a $150,000 earner wants $225,000 at
  // a $2,000 step), and a fractional point count is not a valid axis.
  const max = Math.ceil(wanted / step) * step;
  return { max, step, count: max / step + 1 };
}

type Vars = Record<string, Record<string, number | string | boolean | null>>;
const y = (value: number | string | boolean | null): Record<string, number | string | boolean | null> => ({ [YEAR]: value });

// Asked for on EVERY person, children included. Children used to be asked
// only for medicaid/chip/head_start, so a child's WIC and a disabled child's
// SSI landed in the untracked otherBenefits remainder instead of being named
// (the constant $723 "other" in every stored curve with a child under 5 is
// that child's WIC).
const PERSON_VARS = ["medicaid", "chip", "wic", "ssi"];
const SPM_VARS = ["snap", "tanf", "spm_unit_capped_housing_subsidy", "free_school_meals", "reduced_price_school_meals", "spm_unit_medical_out_of_pocket_expenses"];
// `ctc` is the whole child tax credit and `refundable_ctc` only the refundable
// part; both are requested because a step can move one without the other.
// `premium_tax_credit_in_force` (policyengine-us #10773) is the used ACA
// credit counted inside `household_refundable_tax_credits` and
// `household_net_income`; parse.ts nets it out alongside net-of-PTC MOOP so
// the subsidy is neither double-counted nor misread as a state credit.
const TAX_VARS = ["eitc", "ctc", "refundable_ctc", "premium_tax_credit", "premium_tax_credit_in_force"];

export interface PayloadOptions {
  /**
   * Whether a disabled person is also claimed to be disabled *for SSI*.
   * Default true. `fetchSplicedForSSDI` sends false on its above-SGA request:
   * work at substantial gainful activity bars a new disability finding, so a
   * person who keeps `is_ssi_disabled` there is granted SSI (and SSI-linked
   * Medicaid) they could never actually get — OH at $22–24k showed SSI $1,438
   * and Medicaid $11,078 vanishing at $24k as a cliff that does not exist.
   */
  ssiPathway?: boolean;
  /**
   * Ask for the state's modeled premium assistance (statePremiumAssistance.ts).
   * Only an endpoint that has the variable may be asked — the hosted API
   * rejects the request — so client.ts probes first and sets this.
   */
  statePremiumAssistance?: boolean;
  /** The model already carries the parent-limit corrections, so no override is attached (policyOverrides.ts). */
  parentLimitsUpstream?: boolean;
  /**
   * Ask for the state's modeled LIHEAP schedule (liheap.ts: dc_liheap_payment,
   * ma_liheap, il_liheap) when the household says it gets energy assistance.
   * Only an endpoint that has the variable may be asked, so client.ts probes
   * first and sets this. The served series is used only where it is non-zero
   * somewhere on the curve (evaluate.ts applyLiheap): every one of the three
   * is capped at or keyed on a fuel and heating bill HotGap never asks for.
   */
  liheap?: boolean;
  /**
   * Override `you`'s `weekly_hours_worked_before_lsr` independently of any
   * earning spouse. Used by derived-hours sweep points so a two-earner couple's
   * fixed full-time spouse keeps 40 hours while the axis earner ramps 0 → 40.
   */
  youHoursPerWeek?: number;
  /**
   * Fraction of full-time care (`0..1`) to send for this point: scales the
   * annual child-care bill and attendance days proportionally, and when `< 1`
   * omits `meets_ccdf_activity_test` so PolicyEngine evaluates each state's own
   * work-hours activity test rather than bypassing it at low hours.
   */
  childcareFraction?: number;
}

/** Per-point overrides for a non-axis multi-household request (buildMultiPointPayload). */
export interface PointOverride {
  earnings: number;
  youHoursPerWeek?: number;
  childcareFraction?: number;
}

// `is_disabled: true` alone does not unlock SSI in PolicyEngine — only
// `is_ssi_disabled: true` does (verified live 2026-07-11). We set both on any
// person marked disabled so SSI/SSDI-related cliffs are modeled. Non-disabled
// people get neither key at all (omitted, not `false`) so payloads — and
// therefore cache keys — stay canonical between otherwise-identical requests.
function applyDisability(person: Vars, disabled: boolean, ssiPathway: boolean): void {
  if (!disabled) return;
  person.is_disabled = y(true);
  if (ssiPathway) person.is_ssi_disabled = y(true);
}

/**
 * The childcare bill, and whether PolicyEngine is allowed to subsidize it.
 *
 * `childcare_expenses` is NOT an input: upstream defines it as
 * `pre_subsidy_childcare_expenses - child_care_subsidies`. Forcing it — which
 * is what HotGap did until now — leaves the pre-subsidy figure at $0, so every
 * state's CCDF formula has no provider charge to reimburse and returns $0.
 * That, not a missing variable, is why the July probe found nothing: verified
 * live 2026-09-15, a Colorado single parent with a 3-year-old and a
 * $9,600 bill gets $0 with the bill sent as `childcare_expenses` and $9,450
 * with the same bill sent as `spm_unit_pre_subsidy_childcare_expenses`
 * (docs/upstream/evidence/childcare-co-legacy-childcare-expenses.json).
 *
 * The subsidy is RATIONED — CCDF reaches roughly one in six eligible children
 * and most states run a waiting list — so it follows the same rule as Head
 * Start and a housing voucher: off unless the household says it has it. "Off"
 * here is the old payload exactly, so a household that does not claim the
 * subsidy gets byte-identical output to before. (The sweep claims it for every
 * archetype whose parents all work, archetypes.ts; either way the bill sent
 * here is the one parse.ts charges against net income.)
 *
 * Attendance is an ASSUMPTION, stated: full-day, full-week care (8 hours a day,
 * 5 days a week, 20 days a month), matching the full-day preschool price
 * `stateDefaults` already uses to value a Head Start slot. It is not a
 * gate but it does change the number — Colorado pays the whole $9,600 bill
 * without it and $9,450/$8,913/$7,513 with it, because the rate ceiling and
 * copay only bind once care has a duration (childcare-co-no-attendance.json).
 * Colorado's output is byte-identical with and without
 * `meets_ccdf_activity_test` or `weekly_hours_worked_before_lsr`
 * (childcare-co-no-activity-test.json, childcare-co-no-hours.json); other
 * states gate on one or the other, so both are sent (below, and in
 * buildPEPayload).
 */
function applyChildcareSubsidy(
  spmVars: Vars,
  people: Record<string, Vars>,
  a: HouseholdAnswers,
  adultKeys: ReadonlySet<string>,
  childcareFraction = 1,
): void {
  const fullAnnual = (a.monthlyChildcare ?? 0) * 12;
  const annual = childcareFraction < 1 ? Math.round(fullAnnual * childcareFraction) : fullAnnual;
  if (!a.getsChildcareSubsidy) {
    spmVars.childcare_expenses = y(annual);
    return;
  }
  spmVars.spm_unit_pre_subsidy_childcare_expenses = y(annual);
  // Let upstream compute what the family is left paying, so SNAP's
  // dependent-care deduction and the CDCC run on the net bill, not the gross.
  spmVars.childcare_expenses = y(null);
  // The AGGREGATE, not `<st>_child_care_subsidies`: one name in every state,
  // it spans the states whose own variable is defined per MONTH (CA, MA, …),
  // and 13 states' per-state variables are not in the deployed model at all —
  // asking for `ny_child_care_subsidies` is a 400 (childcare-ny-base.json).
  spmVars.child_care_subsidies = y(null);
  // Upstream's own switch for "the parents are in an approved activity"
  // (its docstring: use it for activities not individually modeled). Sent at
  // full time (`childcareFraction >= 1`) so older models where Nevada reads
  // only this switch stay covered; omitted on part-time derived-hours points
  // (`< 1`) so PolicyEngine enforces each state's actual minimum-hours rule
  // (verified across all 51 states on 2.145.7: 0 states need it at 40h, while
  // forcing it true overrides real 15–32h thresholds in 15 states).
  if (childcareFraction >= 1) spmVars.meets_ccdf_activity_test = y(true);
  const hoursPerDay = childcareFraction > 0 ? 8 : 0;
  const daysPerWeek = 5 * childcareFraction;
  const daysPerMonth = 20 * childcareFraction;
  for (const [name, person] of Object.entries(people)) {
    if (adultKeys.has(name)) continue;
    const age = (person.age as Record<string, number>)[YEAR];
    // A child past CCDF's age limit is in no care. Every younger child,
    // schoolchildren included, is sent full-day care scaled by days worked
    // (`5 × fraction` days/week, `20 × fraction` days/month): keeping bill and
    // attendance days on the same footing avoids hitting part-day hourly rate
    // drops or letting a full-time monthly cap over-subsidize a part-time bill.
    if (age > CHILDCARE_MAX_AGE) continue;
    person.childcare_hours_per_day = y(hoursPerDay);
    person.childcare_days_per_week = y(daysPerWeek);
    person.childcare_attending_days_per_month = y(daysPerMonth);
  }
}

/** The person-level variable the curve varies: wages, or self-employment income when the earner said so. */
export function earningsVariable(a: Pick<HouseholdAnswers, "selfEmployed">): "employment_income" | "self_employment_income" {
  return a.selfEmployed ? "self_employment_income" : "employment_income";
}

/**
 * Citizenship as PolicyEngine sees it: `immigration_status` for the benefit
 * rules and `ssn_card_type` for the tax credits' identification tests, which
 * PolicyEngine does not derive from each other. An SSN valid for work comes
 * with lawful permanent residence and the humanitarian statuses; DACA and
 * TPS carry one only alongside a work permit; an undocumented person has
 * none, so no EITC (26 U.S.C. 32(m)) and, from 2025, no refundable child tax
 * credit. Omitted for a citizen so the payload stays byte-identical.
 */
const PE_IMMIGRATION_STATUS: Record<Exclude<ImmigrationStatus, "citizen">, string> = {
  lpr: "LEGAL_PERMANENT_RESIDENT", refugee: "REFUGEE", asylee: "ASYLEE", deportation_withheld: "DEPORTATION_WITHHELD",
  cuban_haitian_entrant: "CUBAN_HAITIAN_ENTRANT", conditional_entrant: "CONDITIONAL_ENTRANT", paroled_one_year: "PAROLED_ONE_YEAR",
  daca: "DACA", tps: "TPS", undocumented: "UNDOCUMENTED",
};

function applyImmigration(person: Vars, status: ImmigrationStatus, yearsInUs: number | null): void {
  if (status === "citizen") return;
  person.immigration_status = y(PE_IMMIGRATION_STATUS[status]);
  person.ssn_card_type = y(status === "undocumented" ? "NONE" : status === "daca" || status === "tps" ? "NON_CITIZEN_VALID_EAD" : "CITIZEN");
  if (yearsInUs !== null) person.years_since_us_entry = y(yearsInUs);
}

/** A person with the programs every member is asked about (PERSON_VARS) left for PolicyEngine to compute. */
const person = (vars: Vars): Vars => {
  for (const v of PERSON_VARS) vars[v] = y(null);
  return vars;
};

export interface HouseholdEntities {
  people: Record<string, Vars>;
  families: Record<string, { members: string[] }>;
  marital_units: Record<string, { members: string[] }>;
  tax_units: Record<string, Record<string, unknown>>;
  spm_units: Record<string, Record<string, unknown>>;
  households: Record<string, Record<string, unknown>>;
}

function buildHouseholdEntities(
  a: HouseholdAnswers,
  opts: PayloadOptions,
  prefix: string,
  fixedEarnings?: number,
): HouseholdEntities {
  const key = (id: string) => (prefix ? `${prefix}${id}` : id);
  const youKey = key("you");
  const spouseKey = key("spouse");
  const ssiPathway = opts.ssiPathway ?? true;
  const you = person({ age: y(a.age) });
  applyImmigration(you, a.youStatus, a.youYearsInUs);
  // Liquid assets on the householder; SNAP sums them over the unit. Omitted
  // when zero so the payload, and the cache key built from it, stay canonical.
  if (a.savings > 0) you.bank_account_assets = y(a.savings);
  // A self-employed earner's wages are zero by construction; the axis (or fixed
  // point) varies self_employment_income instead.
  if (a.selfEmployed) you.employment_income = y(0);
  if (fixedEarnings !== undefined) you[earningsVariable(a)] = y(fixedEarnings);
  if (a.monthlyRent !== null) you.rent = y(a.monthlyRent * 12);
  // Hours are an ASSUMPTION when unasked: full time. `weekly_hours_worked_before_lsr`
  // defaults to 0 when unsent, and from policyengine-us 2.5.0 that zero is
  // read as "not working": SNAP's ABAWD rule (ages 18–64 and parents whose
  // youngest is 14+, after P.L. 119-21) pays $0 at every point of the curve,
  // and Maryland's and Massachusetts's child-care activity tests fail. The
  // hosted 1.764.6 model read the same zero leniently, which hid all of it
  // (verified 2026-09-15: TX childless adult at $12k, SNAP $1,473 hosted vs
  // $0 on 2.5.0 with hours unsent, $1,478 with 30). The curve is about pay
  // from work, so its earner works; the $0-pay point carries the same
  // boundary assumption rent and the child-care bill already do. Massachusetts
  // also scales its TAFDC dependent-care deduction by these hours.
  you.weekly_hours_worked_before_lsr = y(opts.youHoursPerWeek ?? a.hoursPerWeek ?? DEFAULT_HOURS);
  applyDisability(you, a.youDisabled, ssiPathway);
  // Non-wage income, annualized onto the householder. All three names verified
  // live 2026-09-14; all three land inside household_benefits, so they also
  // show up in a point's otherBenefits (see parse.ts). Omitted when zero so
  // the payload — and the cache key built from it — stays canonical.
  if (a.childSupportMonthly > 0) you.child_support_received = y(a.childSupportMonthly * 12);
  if (a.unemploymentMonthly > 0) you.unemployment_compensation = y(a.unemploymentMonthly * 12);
  if (a.ssdiMonthly > 0) you.social_security_disability = y(a.ssdiMonthly * 12);
  // Employer coverage requires all three inputs together to disqualify ACA
  // subsidies (verified live 2026-07-11). Only the two flags do any work:
  // the premium figure is inert — $6,500 and $13,000 produce byte-identical
  // output (verified live 2026-09-14) — and PolicyEngine documents the
  // variable as the EMPLOYER-paid premium, not the employee's share. We send
  // the MEPS-IC single-tier employee contribution because that is the figure
  // the money line uses; the tier the household actually pays is
  // evaluate.ts's esiTierAt, so this field carries one figure only. If the
  // variable ever starts doing work, switch this to the MEPS total premium
  // minus that contribution.
  //
  // The plan reaches the spouse and children too (evaluate.ts charges the
  // plus-one and family tiers), so the ACA firewall applies to them as well:
  // without these flags PolicyEngine kept computing a premium credit for the
  // rest of the family, and "ACA ends" could appear on a household that was
  // never on the marketplace. Medicaid and CHIP for the children are
  // untouched by the flags (verified 2026-09-16, both endpoints).
  const esiFlags: Vars = a.hasEmployerCoverage ? { has_esi: y(true), offered_aca_disqualifying_esi: y(true) } : {};
  if (a.hasEmployerCoverage) Object.assign(you, esiFlags, { employer_sponsored_insurance_premiums: y(ESI_EMPLOYEE_CONTRIBUTION.single) });

  const people: Record<string, Vars> = { [youKey]: you };
  const adultKeys = new Set<string>([youKey]);
  if (a.married) {
    adultKeys.add(spouseKey);
    people[spouseKey] = person({ age: y(a.spouseAge), employment_income: y(a.spouseAnnualEarnings), ...esiFlags });
    applyImmigration(people[spouseKey], a.spouseStatus, a.spouseYearsInUs);
    // Only a spouse with earnings works the hours; a stay-at-home spouse at 40
    // hours a week would be a different household.
    if (a.spouseAnnualEarnings > 0) people[spouseKey].weekly_hours_worked_before_lsr = y(a.hoursPerWeek ?? DEFAULT_HOURS);
    applyDisability(people[spouseKey], a.spouseDisabled, ssiPathway);
  }
  // Enrollment flags like `is_enrolled_in_head_start` do NOT work in
  // PolicyEngine. Take-up "off" instead forces the program's dollar value to
  // 0 as an input; "on" leaves it null so PolicyEngine computes it (verified
  // live 2026-07-11).
  const hsValue = a.getsHeadStart ? null : 0;
  a.childAges.forEach((age, i) => {
    const child = person({ age: y(age), early_head_start: y(hsValue), head_start: y(hsValue), ...esiFlags });
    // WIC has no take-up switch upstream; like Head Start, "off" forces the value.
    if (!a.getsWic) child.wic = y(0);
    applyDisability(child, a.childDisabled[i] ?? false, ssiPathway);
    people[key(`child${i + 1}`)] = child;
  });
  // The entitlements a household says it does not get. PolicyEngine's own
  // take-up switches, so everything downstream — SNAP's dependent-care
  // deduction, the premium credit a Medicaid-eligible adult cannot have —
  // follows. Omitted when on (the default) so nothing changes for anyone
  // else; verified on both endpoints 2026-09-16.
  if (!a.getsMedicaid) for (const member of Object.values(people)) member.takes_up_medicaid_if_eligible = y(false);

  const members = Object.keys(people);
  const spmVars: Vars = {};
  if (!a.getsSnap) spmVars.takes_up_snap_if_eligible = y(false);
  if (!a.getsTanf) spmVars.takes_up_tanf_if_eligible = y(false);
  applyChildcareSubsidy(spmVars, people, a, adultKeys, opts.childcareFraction ?? 1);
  if (a.state === "MA" && a.childAges.length > 0) {
    for (const v of ["ma_tafdc", "ma_tafdc_payment_standard", "ma_tafdc_non_financial_eligible", "ma_tafdc_countable_unearned_income", "ma_tafdc_dependent_care_deduction"]) spmVars[v] = y(null);
    for (const member of Object.values(people)) {
      member.ma_tafdc_clothing_allowance = y(null);
      member.ma_tafdc_infant_benefit = y(null);
    }
  }
  for (const v of SPM_VARS) spmVars[v] = y(null);
  // A household fact, sent when true and omitted otherwise (PolicyEngine's
  // default is false, and the payload stays canonical): it halves Michigan's
  // Home Heating Credit (verified on the droplet 2026-09-16, $180.38 → $90.19)
  // and picks the heat-in-rent row of the LIHEAP schedules upstream models.
  if (a.heatInRent) spmVars.heat_expense_included_in_rent = y(true);
  const liheap = liheapUpstreamVariable(a.state);
  if (opts.liheap && a.getsEnergyAssistance && liheap) spmVars[liheap] = y(null);
  if (!a.getsHousing) {
    spmVars.spm_unit_capped_housing_subsidy = y(0);
    // Not the same variable: `household_benefits` reads `housing_assistance`,
    // the HUD payment PolicyEngine makes to any income-eligible renter because
    // `takes_up_housing_assistance_if_eligible` defaults true, and forcing the
    // capped subsidy to 0 leaves that untouched. It leaked into otherBenefits
    // in the sweep — $2,963/yr for a Los Angeles adult, $2,471 in Johnson
    // County, Kansas (only where upstream encodes a PHA utility allowance,
    // since HotGap sends the rent as SNAP's `rent`, not HUD's
    // `pre_subsidy_rent`). Traced 2026-09-16; core/src/stateOtherBenefits.ts
    // carried the label until this switch closed it.
    spmVars.takes_up_housing_assistance_if_eligible = y(false);
  } else {
    // A voucher holder's rent is what HUD's payment standard is measured
    // against; SNAP's `rent` is the other input and is sent regardless.
    if (a.monthlyRent !== null) you.pre_subsidy_rent = y(a.monthlyRent * 12);
  }
  // WORKAROUND — remove when upstream stops zeroing the credit for non-filers
  // who take APTC (policyengine-us #9479).
  // `aca_ptc` multiplies by `tax_unit_is_filer`, which PolicyEngine derives
  // from the filing thresholds — so a childless couple past the end of the
  // EITC but under the $32,200 joint threshold is "not a filer" and gets no
  // premium credit while still being charged the full premium (IL couple at
  // $30,000, verified live 2026-09-15: PTC $0, MOOP $19,870, after-health
  // income $6,914; with this flag PTC $18,779, MOOP $1,090, $25,694). Anyone
  // claiming a premium tax credit files a return, so say so.
  const taxVars: Vars = { tax_unit_is_filer: y(true) };
  for (const v of TAX_VARS) taxVars[v] = y(null);
  const assistance = statePremiumAssistanceFor(a.state);
  if (opts.statePremiumAssistance && assistance) taxVars[assistance.variable] = y(null);

  const householdVars: {
    members: string[];
    state_name: ReturnType<typeof y>;
    household_net_income: ReturnType<typeof y>;
    household_benefits: ReturnType<typeof y>;
    household_state_benefits: ReturnType<typeof y>;
    household_refundable_tax_credits: ReturnType<typeof y>;
    county_fips?: ReturnType<typeof y>;
  } = {
    members,
    state_name: y(a.state),
    household_net_income: y(null),
    // Asked for so a cliff can report what it cost even when the program that
    // caused it is one HotGap does not name (parse.ts's otherBenefits).
    household_benefits: y(null),
    // State benefits used to be asked for only in Massachusetts; every state
    // has some, and a cliff driven by one of them was otherwise unexplained.
    household_state_benefits: y(null),
    // The refundable credits that ARE inside household_net_income, so a step
    // in net income can be attributed to them rather than guessed at.
    household_refundable_tax_credits: y(null),
  };
  if (a.countyFips) householdVars.county_fips = y(a.countyFips);

  return {
    people,
    families: { [key("family")]: { members } },
    marital_units: { [key("marital_unit")]: { members: a.married ? [youKey, spouseKey] : [youKey] } },
    tax_units: { [key("tax_unit")]: { members, ...taxVars } },
    spm_units: { [key("spm_unit")]: { members, ...spmVars } },
    households: { [key("household")]: householdVars },
  };
}

export function buildPEPayload(a: HouseholdAnswers, opts: PayloadOptions = {}): { household: object } {
  const entities = buildHouseholdEntities(a, opts, "");
  const axis = axisSpec(a);
  return {
    household: {
      ...entities,
      axes: [[{ name: earningsVariable(a), min: 0, max: axis.max, count: axis.count, period: YEAR }]],
    },
  };
}

/**
 * Every axis earnings point below full-time minimum-wage pay for `a.state`,
 * paired with its derived weekly hours and proportional care fraction (`hours / 40`).
 */
export function partTimePointsFor(a: HouseholdAnswers, axis: AxisSpec): PointOverride[] {
  const out: PointOverride[] = [];
  for (let e = 0; e <= axis.max; e += axis.step) {
    const hours = derivedHoursPerWeek(a.state, e);
    if (hours >= DEFAULT_HOURS) break;
    out.push({ earnings: e, youHoursPerWeek: hours, childcareFraction: hours / DEFAULT_HOURS });
  }
  return out;
}

/**
 * A single non-axis PolicyEngine payload packing `points.length` independent
 * households (`p0_* .. p{N-1}_*`), each with its own fixed earnings, work
 * hours and scaled child-care bill/attendance. Lets the sweep evaluate an
 * entire state's part-time earnings band in one vectorized request.
 */
export function buildMultiPointPayload(
  a: HouseholdAnswers,
  points: readonly PointOverride[],
  opts: PayloadOptions = {},
): { household: HouseholdEntities } {
  const merged: HouseholdEntities = { people: {}, families: {}, marital_units: {}, tax_units: {}, spm_units: {}, households: {} };
  points.forEach((pt, i) => {
    const e = buildHouseholdEntities(
      a,
      {
        ...opts,
        ...(pt.youHoursPerWeek !== undefined ? { youHoursPerWeek: pt.youHoursPerWeek } : {}),
        ...(pt.childcareFraction !== undefined ? { childcareFraction: pt.childcareFraction } : {}),
      },
      `p${i}_`,
      pt.earnings,
    );
    Object.assign(merged.people, e.people);
    Object.assign(merged.families, e.families);
    Object.assign(merged.marital_units, e.marital_units);
    Object.assign(merged.tax_units, e.tax_units);
    Object.assign(merged.spm_units, e.spm_units);
    Object.assign(merged.households, e.households);
  });
  return { household: merged };
}
