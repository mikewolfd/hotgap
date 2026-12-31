import { describe, it, expect } from "vitest";
import { STATE_CODES } from "./states.js";
import { stateDefaults } from "./stateDefaults.js";
import { ccdfContinuingSupport, buildMultiPointPayload, buildPEPayload, axisSpec, partTimePointsFor } from "./translate.js";
import { CCDF_BALANCE_BILLING_BARRED_STATES, ccdfBalanceBillingRule } from "./ccdfBalanceBilling.js";
import type { HouseholdAnswers } from "./index.js";

const base: HouseholdAnswers = {
  state: "CA", married: false, age: 30, spouseAge: null, childAges: [5],
  youDisabled: false, spouseDisabled: false, childDisabled: [false],
  monthlyRent: 1500, monthlyChildcare: null,
  annualEarnings: 30000, spouseAnnualEarnings: 0, hoursPerWeek: null,
  youStatus: "citizen", spouseStatus: "citizen", youYearsInUs: null, spouseYearsInUs: null,
  selfEmployed: false, savings: 0,
  getsHeadStart: false, getsHousing: false, getsChildcareSubsidy: false, getsEnergyAssistance: false, heatInRent: false, hasEmployerCoverage: false,
  getsSnap: true, getsTanf: true, getsMedicaid: true, getsWic: true,
  countyFips: null,
  ssdiMonthly: 0, childSupportMonthly: 0, unemploymentMonthly: 0,
};

describe("axisSpec", () => {
  it("floors the axis at $150k so the 400%-FPL subsidy cliff fits on it", () => {
    // 400% FPL is $106,600 for three and $128,600 for four (2025 guidelines):
    // the old $100k axis cut the biggest cliff off the top of its own chart.
    expect(axisSpec({ ...base, annualEarnings: 30000 })).toEqual({ max: 150_000, step: 1000, count: 151 });
    expect(axisSpec({ ...base, annualEarnings: 90000 })).toEqual({ max: 150_000, step: 1000, count: 151 });
  });

  it("runs past the 400%-FPL subsidy cliff for larger households", () => {
    // Four people: 400% FPL = $128,600 → axis to $170,000; five: $150,600 → $195,000.
    expect(axisSpec({ ...base, married: true, spouseAge: 30, childAges: [3, 7], childDisabled: [false, false] })).toEqual({ max: 170_000, step: 1000, count: 171 });
    expect(axisSpec({ ...base, married: true, spouseAge: 30, childAges: [1, 4, 9], childDisabled: [false, false, false] })).toEqual({ max: 195_000, step: 1000, count: 196 });
  });

  it("scales to 1.5× pay with a wider step, keeping the request near 250 points", () => {
    // $150k × 1.5 = $225,000 still fits under the $250,000 cap at $1,000 steps.
    expect(axisSpec({ ...base, annualEarnings: 150_000 })).toEqual({ max: 225_000, step: 1000, count: 226 });
    // $300k × 1.5 = $450,000 is not a whole number of $2,000 steps — the top
    // rounds up rather than asking for a fractional count.
    expect(axisSpec({ ...base, annualEarnings: 300_000 })).toEqual({ max: 450_000, step: 2000, count: 226 });
    expect(axisSpec({ ...base, annualEarnings: 500_000 })).toEqual({ max: 750_000, step: 3000, count: 251 });
    // The largest household validateAnswers admits, in the state with the highest guidelines, still gets $1,000 steps.
    expect(axisSpec({ ...base, state: "AK", married: true, spouseAge: 30, childAges: [1, 2, 3, 4, 5, 6], childDisabled: Array(6).fill(false) })).toEqual({ max: 315_000, step: 1000, count: 316 });
    // Alaska's guidelines are higher: a five-person household still gets $1,000 steps.
    expect(axisSpec({ ...base, state: "AK", married: true, spouseAge: 30, childAges: [1, 4, 9], childDisabled: [false, false, false] })).toEqual({ max: 230_000, step: 1000, count: 231 });
  });

  it("always yields a whole number of steps and both endpoints", () => {
    for (const annualEarnings of [0, 1, 12_345, 99_999, 150_001, 333_333, 500_000]) {
      const { max, step, count } = axisSpec({ ...base, annualEarnings });
      expect(max % step).toBe(0);
      expect(count).toBe(max / step + 1);
      expect(Number.isInteger(count)).toBe(true);
      expect(max).toBeGreaterThanOrEqual(150_000);
    }
  });
});

describe("buildPEPayload", () => {
  it("puts 'you' as the FIRST people key (the axis varies person 0)", () => {
    const p = buildPEPayload(base) as any;
    expect(Object.keys(p.household.people)[0]).toBe("you");
  });

  it("builds a single-parent household with one child and annual rent on 'you'", () => {
    const p = buildPEPayload(base) as any;
    expect(Object.keys(p.household.people)).toEqual(["you", "child1"]);
    expect(p.household.people.you.rent["2026"]).toBe(18000);
    expect(p.household.people.child1.age["2026"]).toBe(5);
    expect(p.household.people.child1.head_start["2026"]).toBe(0);
    expect(p.household.households.household.state_name["2026"]).toBe("CA");
    expect(p.household.spm_units.spm_unit.childcare_expenses["2026"]).toBe(0);
    expect(p.household.axes[0][0]).toMatchObject({ name: "employment_income", min: 0, max: 150000, count: 151, period: "2026" });
  });

  it("adds a spouse with fixed employment income when married", () => {
    const p = buildPEPayload({ ...base, married: true, spouseAnnualEarnings: 20000 }) as any;
    expect(p.household.people.spouse.employment_income["2026"]).toBe(20000);
    expect(p.household.marital_units.marital_unit.members).toEqual(["you", "spouse"]);
    expect(p.household.tax_units.tax_unit.members).toContain("spouse");
  });

  it("omits rent when unknown and includes childcare when given", () => {
    const p = buildPEPayload({ ...base, monthlyRent: null, monthlyChildcare: 800 }) as any;
    expect(p.household.people.you.rent).toBeUndefined();
    expect(p.household.spm_units.spm_unit.childcare_expenses["2026"]).toBe(9600);
  });

  it("requests every display variable as null", () => {
    const p = buildPEPayload(base) as any;
    expect(p.household.households.household.household_net_income["2026"]).toBeNull();
    expect(p.household.households.household.household_refundable_tax_credits["2026"]).toBeNull();
    // Asked for in every state now, not only Massachusetts.
    expect(p.household.households.household.household_state_benefits["2026"]).toBeNull();
    // spm_unit_capped_housing_subsidy is excluded here: with the take-up
    // default of getsHousing=false in `base`, it's forced to 0, not null
    // (covered by its own tests below).
    for (const v of ["snap", "tanf", "free_school_meals", "reduced_price_school_meals", "spm_unit_medical_out_of_pocket_expenses"])
      expect(p.household.spm_units.spm_unit[v]["2026"]).toBeNull();
    for (const v of ["eitc", "ctc", "refundable_ctc", "premium_tax_credit", "premium_tax_credit_in_force"])
      expect(p.household.tax_units.tax_unit[v]["2026"]).toBeNull();
    for (const v of ["medicaid", "chip", "wic", "ssi"])
      expect(p.household.people.you[v]["2026"]).toBeNull();
  });

  it("asks a CHILD for wic and ssi too, not just medicaid and chip", () => {
    // Until this landed, a child's WIC and a disabled child's SSI were never
    // named: they fell into parse.ts's untracked otherBenefits remainder.
    const p = buildPEPayload({ ...base, childAges: [2, 8], childDisabled: [false, true] }) as any;
    for (const child of ["child1", "child2"])
      for (const v of ["medicaid", "chip", "wic", "ssi"])
        expect(p.household.people[child][v]["2026"], `${child}.${v}`).toBeNull();
  });

  it("declares the tax unit a filer, so the premium tax credit is not zeroed", () => {
    // aca_ptc multiplies by tax_unit_is_filer. A childless couple at $30,000
    // in IL is under the $32,200 joint filing threshold, so PolicyEngine made
    // them a non-filer and charged the full premium with no credit (PTC $0,
    // MOOP $19,870); with the flag, PTC $18,779 and MOOP $1,090 (live
    // 2026-09-15). Anyone taking a marketplace subsidy files a return.
    expect((buildPEPayload(base) as any).household.tax_units.tax_unit.tax_unit_is_filer["2026"]).toBe(true);
    const couple = buildPEPayload({ ...base, married: true, spouseAge: 30, childAges: [], childDisabled: [] }) as any;
    expect(couple.household.tax_units.tax_unit.tax_unit_is_filer["2026"]).toBe(true);
  });

  it("sends weekly hours for the earners only, full time when unknown", () => {
    // weekly_hours_worked_before_lsr defaults to 0 when unsent, which
    // policyengine-us 2.5.0 reads as "not working": SNAP's ABAWD rule and two
    // states' child-care activity tests then pay $0 across the whole curve.
    const none = buildPEPayload(base) as any;
    expect(none.household.people.you.weekly_hours_worked_before_lsr["2026"]).toBe(40);

    const solo = buildPEPayload({ ...base, hoursPerWeek: 35 }) as any;
    expect(solo.household.people.you.weekly_hours_worked_before_lsr["2026"]).toBe(35);

    const couple = { ...base, hoursPerWeek: 35, married: true, spouseAge: 30, spouseAnnualEarnings: 20000 };
    const earningSpouse = buildPEPayload({ ...couple, spouseHoursPerWeek: 18 }, { youHoursPerWeek: 25 }) as any;
    expect(earningSpouse.household.people.spouse.weekly_hours_worked_before_lsr["2026"]).toBe(18);
    expect(earningSpouse.household.people.you.weekly_hours_worked_before_lsr["2026"]).toBe(25);
    const unaskedSpouse = buildPEPayload(couple) as any;
    expect(unaskedSpouse.household.people.spouse.weekly_hours_worked_before_lsr["2026"]).toBe(40);
    // A spouse with no earnings works no hours.
    const idleSpouse = buildPEPayload({ ...base, hoursPerWeek: 35, married: true, spouseAge: 30, spouseAnnualEarnings: 0 }) as any;
    expect(idleSpouse.household.people.spouse.weekly_hours_worked_before_lsr).toBeUndefined();
  });

  it("sends immigration status and the matching SSN card type for non-citizens only", () => {
    const citizen = buildPEPayload(base) as any;
    expect(citizen.household.people.you.immigration_status).toBeUndefined();
    expect(citizen.household.people.you.ssn_card_type).toBeUndefined();
    const lpr = buildPEPayload({ ...base, youStatus: "lpr", youYearsInUs: 3 }) as any;
    expect(lpr.household.people.you.immigration_status).toEqual({ "2026": "LEGAL_PERMANENT_RESIDENT" });
    expect(lpr.household.people.you.ssn_card_type).toEqual({ "2026": "CITIZEN" }); // an SSN valid for work
    expect(lpr.household.people.you.years_since_us_entry).toEqual({ "2026": 3 });
    const daca = buildPEPayload({ ...base, youStatus: "daca" }) as any;
    expect(daca.household.people.you.ssn_card_type).toEqual({ "2026": "NON_CITIZEN_VALID_EAD" });
    expect(daca.household.people.you.years_since_us_entry).toBeUndefined();
    const mixed = buildPEPayload({ ...base, married: true, spouseAge: 30, spouseStatus: "undocumented" }) as any;
    expect(mixed.household.people.you.immigration_status).toBeUndefined();
    expect(mixed.household.people.spouse.immigration_status).toEqual({ "2026": "UNDOCUMENTED" });
    expect(mixed.household.people.spouse.ssn_card_type).toEqual({ "2026": "NONE" });
    expect(mixed.household.people.child1.immigration_status).toBeUndefined(); // children modeled as citizens
  });

  it("sends savings as the householder's bank assets, only when there are any", () => {
    expect((buildPEPayload(base) as any).household.people.you.bank_account_assets).toBeUndefined();
    expect((buildPEPayload({ ...base, savings: 5000 }) as any).household.people.you.bank_account_assets).toEqual({ "2026": 5000 });
  });

  it("varies self_employment_income instead of wages for a self-employed earner", () => {
    const wage = buildPEPayload(base) as any;
    expect(wage.household.axes[0][0].name).toBe("employment_income");
    expect(wage.household.people.you.employment_income).toBeUndefined();
    const self = buildPEPayload({ ...base, selfEmployed: true }) as any;
    expect(self.household.axes[0][0].name).toBe("self_employment_income");
    expect(self.household.people.you.employment_income).toEqual({ "2026": 0 });
  });

  it("turns an entitlement off with PolicyEngine's own take-up switch, and says nothing when it is on", () => {
    const on = buildPEPayload({ ...base, married: true, spouseAge: 30 }) as any;
    expect(on.household.spm_units.spm_unit.takes_up_snap_if_eligible).toBeUndefined();
    expect(on.household.people.you.takes_up_medicaid_if_eligible).toBeUndefined();
    expect(on.household.people.child1.wic).toEqual({ "2026": null });
    const off = buildPEPayload({ ...base, married: true, spouseAge: 30, getsSnap: false, getsTanf: false, getsMedicaid: false, getsWic: false }) as any;
    expect(off.household.spm_units.spm_unit.takes_up_snap_if_eligible).toEqual({ "2026": false });
    expect(off.household.spm_units.spm_unit.takes_up_tanf_if_eligible).toEqual({ "2026": false });
    for (const who of ["you", "spouse", "child1"]) expect(off.household.people[who].takes_up_medicaid_if_eligible, who).toEqual({ "2026": false });
    expect(off.household.people.child1.wic).toEqual({ "2026": 0 });
  });

  it("always asks for the same Marketplace baseline for every household member", () => {
    const a = { ...base, married: true, spouseAge: 30 };
    const offer = { ...a, hasEmployerCoverage: true, employerPlanMonthly: 150 };
    const payload = buildPEPayload(offer, { statePremiumAssistance: true });
    expect(payload).toEqual(buildPEPayload(a, { statePremiumAssistance: true }));
    expect(JSON.stringify(payload)).not.toMatch(/has_esi|offered_aca_disqualifying_esi|employer_sponsored_insurance_premiums/);
    const batch = [{ earnings: 20000 }, { earnings: 40000 }];
    expect(buildMultiPointPayload(offer, batch)).toEqual(buildMultiPointPayload(a, batch));
  });

  it.each(CCDF_BALANCE_BILLING_BARRED_STATES)("requests monthly %s amounts in the same axis and batch payloads only when needed", state => {
    const a = { ...base, state, getsChildcareSubsidy: true, monthlyChildcare: 2000 };
    const rule = ccdfBalanceBillingRule(state);
    if (rule.policy !== "prohibited") throw Error(state);
    const spm = (answers: HouseholdAnswers) => (buildPEPayload(answers).household as any).spm_units.spm_unit;
    const batch = buildMultiPointPayload(a, [{ earnings: 10000, childcareFraction: 0.5 }, { earnings: 20000 }]);
    const months = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, "0")}`, null]));
    for (const variable of [rule.peSubsidyVariable, rule.peCopayVariable]) {
      expect(spm({ ...a, getsChildcareSubsidy: false })).not.toHaveProperty(variable);
      for (const unit of [spm(a), ...Object.values(batch.household.spm_units)]) {
        expect(unit.child_care_subsidies).toEqual({ "2026": null });
        if (state === "CO") expect(unit).not.toHaveProperty(variable);
        else expect(unit[variable]).toEqual(months);
      }
    }
  });

  it.each(["VA", "CA", "TX"])("omits monthly subsidy and copay variables for %s", state => {
    const request = buildPEPayload({ ...base, state, getsChildcareSubsidy: true });
    const spm = (request.household as any).spm_units.spm_unit;
    for (const st of CCDF_BALANCE_BILLING_BARRED_STATES) {
      const rule = ccdfBalanceBillingRule(st);
      if (rule.policy !== "prohibited") throw Error(st);
      expect(spm).not.toHaveProperty(rule.peCopayVariable);
      expect(spm).not.toHaveProperty(rule.peSubsidyVariable);
    }
  });

  it("drops only is_ssi_disabled when the SSI pathway is closed", () => {
    const disabled = { ...base, youDisabled: true, childAges: [8], childDisabled: [true] };
    const on = buildPEPayload(disabled) as any;
    const off = buildPEPayload(disabled, { ssiPathway: false }) as any;
    for (const who of ["you", "child1"]) {
      expect(on.household.people[who].is_ssi_disabled["2026"]).toBe(true);
      expect(off.household.people[who].is_disabled["2026"]).toBe(true);
      expect(off.household.people[who].is_ssi_disabled).toBeUndefined();
      delete on.household.people[who].is_ssi_disabled;
    }
    expect(off).toEqual(on);
  });

  it("puts the real ages on 'you' and the spouse instead of a hardcoded 30", () => {
    const p = buildPEPayload({ ...base, age: 67, married: true, spouseAge: 65, spouseAnnualEarnings: 20000 }) as any;
    expect(p.household.people.you.age["2026"]).toBe(67);
    expect(p.household.people.spouse.age["2026"]).toBe(65);
  });

  it("marks a disabled adult with BOTH is_disabled and is_ssi_disabled", () => {
    const p = buildPEPayload({
      ...base, youDisabled: true, married: true, spouseAge: 40, spouseDisabled: true, spouseAnnualEarnings: 20000,
    }) as any;
    expect(p.household.people.you.is_disabled["2026"]).toBe(true);
    expect(p.household.people.you.is_ssi_disabled["2026"]).toBe(true);
    expect(p.household.people.spouse.is_disabled["2026"]).toBe(true);
    expect(p.household.people.spouse.is_ssi_disabled["2026"]).toBe(true);
  });

  it("marks a disabled child with BOTH is_disabled and is_ssi_disabled", () => {
    const p = buildPEPayload({ ...base, childAges: [8], childDisabled: [true] }) as any;
    expect(p.household.people.child1.is_disabled["2026"]).toBe(true);
    expect(p.household.people.child1.is_ssi_disabled["2026"]).toBe(true);
  });

  it("omits disability keys entirely for non-disabled people (keeps payload canonical for the cache)", () => {
    const p = buildPEPayload({ ...base, married: true, spouseAge: 40, spouseAnnualEarnings: 20000 }) as any;
    expect(p.household.people.you.is_disabled).toBeUndefined();
    expect(p.household.people.you.is_ssi_disabled).toBeUndefined();
    expect(p.household.people.spouse.is_disabled).toBeUndefined();
    expect(p.household.people.spouse.is_ssi_disabled).toBeUndefined();
    expect(p.household.people.child1.is_disabled).toBeUndefined();
    expect(p.household.people.child1.is_ssi_disabled).toBeUndefined();
  });

  it("forces head_start to 0 on each child when the family does not get Head Start", () => {
    const p = buildPEPayload(base) as any;
    expect(p.household.people.child1.head_start["2026"]).toBe(0);
  });

  it("omits the head_start override when the family gets Head Start", () => {
    const p = buildPEPayload({ ...base, getsHeadStart: true }) as any;
    // still requested as an output (null), but not forced to 0 — mirrors the
    // housing-subsidy case below; PolicyEngine needs this requested to
    // compute the Head Start cliff (see live sanity check).
    expect(p.household.people.child1.head_start["2026"]).toBeNull();
  });

  it("requests the HUD payment even with take-up disabled", () => {
    const p = buildPEPayload(base) as any;
    expect(p.household.spm_units.spm_unit.housing_assistance["2026"]).toBeNull();
  });

  it("omits the housing override when the family gets housing help, and sends HUD's rent input", () => {
    const p = buildPEPayload({ ...base, getsHousing: true }) as any;
    // still requested as an output (null), but not forced to 0
    expect(p.household.spm_units.spm_unit.housing_assistance["2026"]).toBeNull();
    expect(p.household.spm_units.spm_unit.takes_up_housing_assistance_if_eligible).toBeUndefined();
    expect(p.household.people.you.pre_subsidy_rent).toEqual({ "2026": 1500 * 12 });
  });

  it("turns off HUD's own take-up switch when the family has no voucher — a different variable from the capped subsidy", () => {
    const p = buildPEPayload(base) as any;
    expect(p.household.spm_units.spm_unit.takes_up_housing_assistance_if_eligible).toEqual({ "2026": false });
    expect(p.household.people.you.pre_subsidy_rent).toBeUndefined();
  });

  it("asks for household_benefits so a cliff can price untracked programs", () => {
    const p = buildPEPayload(base) as any;
    expect(p.household.households.household.household_benefits["2026"]).toBeNull();
  });

  it("annualizes non-wage income onto 'you', omitting each variable when zero", () => {
    // All three variable names verified live against PolicyEngine 2026-09-14.
    const p = buildPEPayload({ ...base, ssdiMonthly: 1500, childSupportMonthly: 400, unemploymentMonthly: 300 }) as any;
    expect(p.household.people.you.social_security_disability["2026"]).toBe(18000);
    expect(p.household.people.you.child_support_received["2026"]).toBe(4800);
    expect(p.household.people.you.unemployment_compensation["2026"]).toBe(3600);
    const none = buildPEPayload(base) as any;
    expect(none.household.people.you.social_security_disability).toBeUndefined();
    expect(none.household.people.you.child_support_received).toBeUndefined();
    expect(none.household.people.you.unemployment_compensation).toBeUndefined();
  });

  it("adds county_fips to the household only when countyFips is set", () => {
    const withCounty = buildPEPayload({ ...base, countyFips: "06075" }) as any;
    expect(withCounty.household.households.household.county_fips["2026"]).toBe("06075");
    const without = buildPEPayload({ ...base, countyFips: null }) as any;
    expect(without.household.households.household.county_fips).toBeUndefined();
  });
});

describe("the child-care subsidy take-up toggle", () => {
  const withKids = { ...base, childAges: [3, 8], childDisabled: [false, false], monthlyChildcare: 800 };
  const spmOf = (a: HouseholdAnswers) =>
    (buildPEPayload(a).household as { spm_units: { spm_unit: Record<string, Record<string, unknown>> } }).spm_units.spm_unit;
  const peopleOf = (a: HouseholdAnswers) =>
    (buildPEPayload(a).household as { people: Record<string, Record<string, Record<string, unknown>>> }).people;

  it("sends the bill as childcare_expenses and asks for no subsidy when take-up is off", () => {
    const spm = spmOf(withKids);
    expect(spm.childcare_expenses).toEqual({ "2026": 9600 });
    expect(spm.spm_unit_pre_subsidy_childcare_expenses).toBeUndefined();
    expect(spm.child_care_subsidies).toBeUndefined();
    expect(peopleOf(withKids).child1.childcare_days_per_week).toBeUndefined();
  });

  it("sends the bill as the PRE-subsidy figure when take-up is on, and lets upstream net it down", () => {
    // childcare_expenses is upstream's `pre_subsidy - subsidies`, so forcing it
    // leaves the pre-subsidy figure at $0 and every state's CCDF formula has no
    // provider charge to reimburse. That is why the July probe found nothing.
    const spm = spmOf({ ...withKids, getsChildcareSubsidy: true });
    expect(spm.spm_unit_pre_subsidy_childcare_expenses).toEqual({ "2026": 9600 });
    expect(spm.childcare_expenses).toEqual({ "2026": null });
    // The aggregate, not `ca_child_care_subsidies`: 13 states' own variables
    // are not in the deployed model and asking for one is a 400.
    expect(spm.child_care_subsidies).toEqual({ "2026": null });
    // Nevada's activity gate reads only this input.
    expect(spm.meets_ccdf_activity_test).toEqual({ "2026": true });
    expect(spmOf(withKids).meets_ccdf_activity_test).toBeUndefined();
  });

  it("assumes full-time care for every child through 12 — the schoolchild too, whose NDCP price is a full-time rate — none past 12, and none for the adults", () => {
    const people = peopleOf({ ...withKids, childAges: [3, 8, 14], childDisabled: [false, false, false], getsChildcareSubsidy: true, married: true, spouseAge: 30 });
    for (const child of ["child1", "child2"]) {
      expect(people[child].childcare_hours_per_day, child).toEqual({ "2026": 8 });
      expect(people[child].childcare_days_per_week, child).toEqual({ "2026": 5 });
      expect(people[child].childcare_attending_days_per_month, child).toEqual({ "2026": 20 });
    }
    expect(people.child3.childcare_days_per_week).toBeUndefined();
    expect(people.you.childcare_days_per_week).toBeUndefined();
    expect(people.spouse.childcare_days_per_week).toBeUndefined();
  });

  it("leaves the provider type unset in every state now that MA and MD default to center care (#9485)", () => {
    for (const state of ["MA", "MD", "CO"]) {
      const people = peopleOf({ ...withKids, state, getsChildcareSubsidy: true });
      for (const who of ["you", "child1", "child2"]) {
        expect(Object.keys(people[who]).filter((k) => k.includes("provider_type")), `${state}.${who}`).toEqual([]);
      }
    }
  });

  it("still sends $0 as the pre-subsidy bill for a household that reports no childcare", () => {
    expect(spmOf({ ...base, getsChildcareSubsidy: true }).spm_unit_pre_subsidy_childcare_expenses).toEqual({ "2026": 0 });
  });
});

describe("the energy-assistance take-up toggle (Plan 7)", () => {
  const spmOf = (a: HouseholdAnswers, opts = {}) =>
    (buildPEPayload(a, opts).household as { spm_units: { spm_unit: Record<string, Record<string, unknown>> } }).spm_units.spm_unit;

  it("asks for the state's modeled schedule only with the toggle on, the probe's say-so, and a state upstream models", () => {
    const ma = { ...base, state: "MA" };
    expect(spmOf(ma).ma_liheap).toBeUndefined();
    expect(spmOf({ ...ma, getsEnergyAssistance: true }).ma_liheap).toBeUndefined();          // no probe answer yet
    expect(spmOf({ ...ma, getsEnergyAssistance: true }, { liheap: true }).ma_liheap).toEqual({ "2026": null });
    expect(spmOf({ ...base, state: "TX", getsEnergyAssistance: true }, { liheap: true })).not.toHaveProperty("tx_ceap");
    // Michigan's credit is a tax-unit variable already read through stateCredits: nothing to ask for.
    expect(Object.keys(spmOf({ ...base, state: "MI", getsEnergyAssistance: true }, { liheap: true })).filter((k) => /heating|liheap/.test(k))).toEqual([]);
  });

  it("sends heat-in-rent as the one household fact, when true, and stays byte-identical otherwise", () => {
    expect(spmOf(base).heat_expense_included_in_rent).toBeUndefined();
    expect(spmOf({ ...base, heatInRent: true }).heat_expense_included_in_rent).toEqual({ "2026": true });
    expect(JSON.stringify(buildPEPayload({ ...base, getsEnergyAssistance: false, heatInRent: false }))).toBe(JSON.stringify(buildPEPayload(base)));
  });
});

describe("derived hours and multi-point part-time payloads", () => {
  it("lists every axis step below full-time minimum-wage pay with proportional hours and care fraction", () => {
    const tx = partTimePointsFor({ ...base, state: "TX" }, { max: 150_000, step: 1000, count: 151 });
    expect(tx[0]).toEqual({ earnings: 0, youHoursPerWeek: 0, childcareFraction: 0 });
    expect(tx[tx.length - 1].earnings).toBe(15_000); // TX full-time min wage is $15,080
    expect(tx).toHaveLength(16);

    const ca = partTimePointsFor({ ...base, state: "CA" }, { max: 150_000, step: 1000, count: 151 });
    expect(ca[ca.length - 1].earnings).toBe(35_000); // CA full-time min wage is $35,152
    expect(ca).toHaveLength(36);
  });

  it("packs multiple part-time households into one non-axis request, keeping spouse full-time and scaling care bill/days", () => {
    const dual: HouseholdAnswers = {
      ...base, married: true, spouseAge: 30, spouseAnnualEarnings: 15_080, hoursPerWeek: 40,
      childAges: [3, 7], childDisabled: [false, false], monthlyChildcare: 2000, getsChildcareSubsidy: true,
    };
    const pts = [
      { earnings: 0, youHoursPerWeek: 0, childcareFraction: 0 },
      { earnings: 17_576, youHoursPerWeek: 20, childcareFraction: 0.5 },
    ];
    const h = buildMultiPointPayload(dual, pts).household;
    expect("axes" in h).toBe(false);
    // Point 0 ($0): 0h for you, spouse still 40h, $0 pre-subsidy care bill, 0 attendance, activity flag omitted.
    expect(h.people.p0_you.employment_income).toEqual({ "2026": 0 });
    expect(h.people.p0_you.weekly_hours_worked_before_lsr).toEqual({ "2026": 0 });
    expect(h.people.p0_spouse.weekly_hours_worked_before_lsr).toEqual({ "2026": 40 });
    expect(h.spm_units.p0_spm_unit.spm_unit_pre_subsidy_childcare_expenses).toEqual({ "2026": 0 });
    expect(h.spm_units.p0_spm_unit.meets_ccdf_activity_test).toBeUndefined();
    expect(h.people.p0_child1.childcare_hours_per_day).toEqual({ "2026": 0 });
    expect(h.people.p0_child1.childcare_days_per_week).toEqual({ "2026": 0 });
    expect(h.people.p0_child1.childcare_attending_days_per_month).toEqual({ "2026": 0 });
    expect(h.people.p0_you.childcare_days_per_week).toBeUndefined();
    expect(h.people.p0_spouse.childcare_days_per_week).toBeUndefined();

    // Point 1 (20h, fraction 0.5): half bill ($12,000), full 8h days on half the days/week & days/month, activity flag omitted.
    expect(h.people.p1_you.employment_income).toEqual({ "2026": 17_576 });
    expect(h.people.p1_you.weekly_hours_worked_before_lsr).toEqual({ "2026": 20 });
    expect(h.people.p1_spouse.weekly_hours_worked_before_lsr).toEqual({ "2026": 40 });
    expect(h.spm_units.p1_spm_unit.spm_unit_pre_subsidy_childcare_expenses).toEqual({ "2026": 12_000 });
    expect(h.spm_units.p1_spm_unit.meets_ccdf_activity_test).toBeUndefined();
    expect(h.people.p1_child2.childcare_hours_per_day).toEqual({ "2026": 8 });
    expect(h.people.p1_child2.childcare_days_per_week).toEqual({ "2026": 2.5 });
    expect(h.people.p1_child2.childcare_attending_days_per_month).toEqual({ "2026": 10 });
  });

  it("applies per-point forcedSpmVars in multi-point payloads and omits MA TAFDC inputs when TANF take-up is off", () => {
    const maWithKids: HouseholdAnswers = { ...base, state: "MA", childAges: [3], childDisabled: [false], getsTanf: true };
    const on = buildPEPayload(maWithKids).household as any;
    expect(on.spm_units.spm_unit.ma_tafdc).toEqual({ "2026": null });
    expect(on.people.child1.ma_tafdc_clothing_allowance).toEqual({ "2026": null });
    const off = buildPEPayload({ ...maWithKids, getsTanf: false }).household as any;
    expect(off.spm_units.spm_unit.takes_up_tanf_if_eligible).toEqual({ "2026": false });
    expect(off.spm_units.spm_unit.ma_tafdc).toBeUndefined();
    expect(off.spm_units.spm_unit.ma_tafdc_payment_standard).toBeUndefined();
    expect(off.people.child1.ma_tafdc_clothing_allowance).toBeUndefined();
    const multi = buildMultiPointPayload(maWithKids, [
      { earnings: 12000, forcedSpmVars: { ma_tafdc: 6400 } },
      { earnings: 25000, forcedSpmVars: { ma_tafdc: 1200 } },
    ]).household;
    expect(multi.spm_units.p0_spm_unit.ma_tafdc).toEqual({ "2026": 6400 });
    expect(multi.spm_units.p1_spm_unit.ma_tafdc).toEqual({ "2026": 1200 });
  });
});

describe("2.294.0 household inputs", () => {
  const entities = (changes: Partial<HouseholdAnswers>) => buildPEPayload({ ...base, ...changes }).household as any;

  it("translates Connecticut planning regions only at the engine boundary", () => {
    const legacy = ["09003", "09001", "09007", "09009", "09015", "09005", "09009", "09011", "09001"];
    for (const [i, county] of legacy.entries()) {
      const a = { ...base, state: "CT", countyFips: `091${i + 1}0` };
      expect(entities(a).households.household.county_fips["2026"]).toBe(county);
      expect(buildMultiPointPayload(a, [{ earnings: 1000 }]).household.households.p0_household.county_fips).toEqual({ "2026": county });
      expect(a.countyFips).toBe(`091${i + 1}0`);
    }
    expect(entities({ state: "CT", countyFips: "09013" }).households.household.county_fips["2026"]).toBe("09013");
    expect(entities({ state: "NY", countyFips: "36061" }).households.household.county_fips["2026"]).toBe("36061");
  });

  it("fills an unknown voucher rent and preserves both zero and user-entered rent", () => {
    for (const monthlyRent of [null, 0, 1800]) {
      const h = entities({ state: "CO", getsHousing: true, monthlyRent });
      expect(h.people.you.pre_subsidy_rent["2026"]).toBe((monthlyRent ?? stateDefaults("CO").monthlyRent) * 12);
      expect(h.spm_units.spm_unit.housing_assistance).toEqual({ "2026": null });
      expect(h.spm_units.spm_unit).not.toHaveProperty("spm_unit_capped_housing_subsidy");
    }
    expect(entities({ monthlyRent: null }).people.you).not.toHaveProperty("pre_subsidy_rent");
  });

  it("requests gross tax rows and includes every adult and child in the Alaska dividend", () => {
    const h = entities({ state: "AK", married: true, spouseAge: 30 });
    expect(Object.keys(h.people)).toHaveLength(3);
    for (const p of Object.values<any>(h.people)) {
      for (const name of ["dependent_income_tax", "self_employment_tax", "ak_permanent_fund_dividend"]) {
        expect(p[name]).toEqual({ "2026": null });
      }
    }
    for (const entity of [h.tax_units.tax_unit, h.households.household]) {
      for (const name of ["income_tax", "state_income_tax", "household_tax"]) expect(entity).not.toHaveProperty(name);
    }
    expect(entities({}).people.you).not.toHaveProperty("ak_permanent_fund_dividend");
  });
});

describe("continuing Child Care and Development Fund eligibility", () => {
  const claimant = { ...base, monthlyChildcare: 1000, getsChildcareSubsidy: true };
  const forState = (state: string, ccdfEnrolled?: boolean, getsChildcareSubsidy = true) =>
    buildPEPayload({ ...claimant, state, ccdfEnrolled, getsChildcareSubsidy }).household as any;
  const months = (value: boolean) => Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
    [`2026-${String(i + 1).padStart(2, "0")}`, value]));

  it("uses all 36 state switches and exactly six annual review limits", () => {
    const dual = STATE_CODES.filter((s) => ccdfContinuingSupport(s).status === "dual_threshold");
    expect(dual).toHaveLength(36);
    expect(dual).toEqual(expect.arrayContaining(["OK", "SC", "UT"]));
    expect(dual.filter((s) => ccdfContinuingSupport(s).threeTier).sort()).toEqual(["CO", "DE", "MN", "NE", "SD", "UT"]);
    expect(STATE_CODES.filter((s) => ccdfContinuingSupport(s).status === "entry_only_model_gap")).toEqual(["NC", "WV"]);
    for (const state of dual) {
      const { variables: [enrolled, review] } = ccdfContinuingSupport(state);
      const h = forState(state, true);
      const child = ["CT", "OR", "WA"].includes(state);
      const target = child ? h.people.child1 : h.spm_units.spm_unit;
      expect(target[enrolled], state).toEqual(["CT", "OR"].includes(state)
        ? { "2026": true } : months(!["CO", "SC"].includes(state)));
      expect(h.people.you).not.toHaveProperty(enrolled);
      if (review) expect(target[review], state).toEqual(months(true));
      const off = forState(state, true, false);
      expect(child ? off.people.child1 : off.spm_units.spm_unit).not.toHaveProperty(enrolled);
    }
  });

  it("defaults to entry and reverses South Carolina's continuing default for applicants", () => {
    for (const enrolled of [false, undefined]) {
      expect(forState("SC", enrolled).spm_units.spm_unit.sc_ccap_is_new_applicant).toEqual(months(true));
      expect(forState("UT", enrolled).spm_units.spm_unit).not.toHaveProperty("ut_ccap_enrolled");
    }
    expect(forState("SC", true).spm_units.spm_unit.sc_ccap_is_new_applicant).toEqual(months(false));
  });
});
