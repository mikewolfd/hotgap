import { expect, it } from "vitest";
import { buildPEPayload, childcareMonthlyFor, HOUSEHOLD_INPUT_FLAGS, stateDefaults, validateAnswers, type HouseholdFlags } from "@hotgap/core";
import { buildCalcHref, parseCalcUrl } from "./url.js";
import { emptySetup, flagsFromSetup, isCompleteUrlFlags, setupFromFlags, spouseAnnualFrom, validateSetup, withChildCount, withChildcareSubsidy } from "./setup.js";

it("requires each age, a Medicare answer and confirmation of current help", () => {
  const draft = withChildCount({ ...emptySetup(), zip: "80903", payAmount: "18.27" }, 2);
  expect(draft.childAges).toEqual([null, null]);
  const r = validateSetup(draft);
  expect(!r.ok && r.errors.map(e => e.field)).toEqual(["childAges", "childAges", "medicareStop", "confirmedCurrentHelp"]);
  for (const age of [null, -1, 18, 3.5, NaN]) {
    const v = validateSetup({ ...draft, childAges: [7, age], medicareStop: false, confirmedCurrentHelp: true });
    expect(!v.ok && v.errors[0]).toMatchObject({ field: "childAges", index: 1 });
  }
  const v = validateSetup(withChildcareSubsidy({ ...draft, childAges: [17, 0], medicareStop: false, confirmedCurrentHelp: true }, true));
  expect(v.ok).toBe(true);
  if (!v.ok) return;
  expect(v.flags).toMatchObject({ "childcare-subsidy": true, "ccdf-enrolled": true, "no-snap": true });
  expect(v.answers).toMatchObject({ ccdfEnrolled: true, state: "CO", monthlyRent: stateDefaults("CO").monthlyRent,
    monthlyChildcare: childcareMonthlyFor(stateDefaults("CO"), 0), childAges: [0, 17] });
  expect(v.provenance.rent.basis?.params?.place).toBe("El Paso County");
  expect(v.provenance.hours.tag).toBe("estimate");
  expect(v.provenance.currentHelp.tag).toBe("entered");
  expect(buildPEPayload(v.answers)).not.toEqual(buildPEPayload({ ...v.answers, ccdfEnrolled: false }));
});

it("covers all flag names including the legacy annual shorthand, without changing legacy take-up", () => {
  const flags: HouseholdFlags = {
    zip: "80903", state: "CO", county: "08041", age: "31", married: true, "spouse-age": "32",
    kids: "7,3", "kids-disabled": "1,0", disabled: true, "spouse-disabled": true, rent: "0", childcare: "100",
    pay: "18.27", unit: "week", hours: "35", "spouse-earnings": "20000", "spouse-pay": "20000",
    "spouse-unit": "year", "spouse-hours": "16", ssdi: "400", "child-support": "30",
    unemployment: "100", "head-start": true, housing: true, "childcare-subsidy": true, "energy-assistance": true,
    "heat-in-rent": true, "self-employed": true, savings: "3000", status: "lpr", "spouse-status": "tps",
    "years-in-us": "2", "spouse-years-in-us": "4", "no-snap": true, "no-tanf": true, "no-medicaid": true,
    "no-wic": true, "employer-coverage": true, "employer-plan-cost": "150.25", "heavy-hours": "45", "medicare-stop": true, "continue-anyway": true,
    "ccdf-enrolled": true,
  };
  expect(Object.keys({ ...flags, earnings: "1" }).sort()).toEqual(Object.keys(HOUSEHOLD_INPUT_FLAGS).sort());
  const s = setupFromFlags(flags);
  expect(flagsFromSetup(s)).toEqual(flags);
  expect(validateSetup(s)).toMatchObject({ ok: true, provenance: { rent: { tag: "entered" }, hours: { tag: "entered" } } });
  const legacy = setupFromFlags({ state: "CT", county: "09110", earnings: "35000", "childcare-subsidy": true });
  expect(legacy).toMatchObject({ payUnit: "year", medicareStop: false, confirmedCurrentHelp: true, getsSnap: true,
    ccdfEnrolled: false, countyName: "Capitol Planning Region" });
  expect(flagsFromSetup(legacy)).not.toHaveProperty("ccdf-enrolled");
  expect(isCompleteUrlFlags({ zip: "80903", kids: "3,,7", pay: "19" })).toBe(false);
  expect(isCompleteUrlFlags({ state: "CO" })).toBe(false);
  expect(setupFromFlags({
    state: "DC", pay: "17", "employer-plan-cost": "150", "ccdf-enrolled": true,
    "spouse-pay": "20", "spouse-hours": "25", "spouse-disabled": true,
    "spouse-status": "lpr", "spouse-years-in-us": "3", "years-in-us": "2",
  })).toMatchObject({
    employerPlanMonthly: null, ccdfEnrolled: false,
    spousePayAmount: "", spouseAnnualEarnings: 0, spouseDisabled: false,
    spouseStatus: "citizen", spouseYearsInUs: null, youYearsInUs: null,
  });
});

it("rejects invalid hours, over-axis pay, state mismatches and invalid detail fields", () => {
  const s = setupFromFlags({ state: "AK", pay: "67.20", hours: "40", kids: "0,3" });
  for (const heavyHours of [0, 40, 45.5, 81]) expect(validateSetup({ ...s, heavyHours }).ok).toBe(false);
  expect(validateSetup({ ...s, hoursPerWeek: 81 }).ok).toBe(false);
  expect(validateSetup({ ...s, monthlyRent: -1 }).ok).toBe(false);
  expect(validateSetup({ ...s, zip: "80903" }).ok).toBe(false);
  expect(validateSetup(s, { axisTop: 100000 }).ok).toBe(false);
  expect(validateSetup(s, { axisTop: 230000 }).ok).toBe(true);
});

it("shares only entered costs and hours while evaluating the same defaults after reopening", () => {
  const s = { ...setupFromFlags({ zip: "80903", pay: "19", kids: "3,7" }), state: "", countyFips: null, countyName: null };
  const defaults = stateDefaults("CO");
  const childcare = childcareMonthlyFor(defaults, 3) + childcareMonthlyFor(defaults, 7);
  const estimates = { monthlyRent: defaults.monthlyRent, monthlyChildcare: childcare, hoursPerWeek: 40 };
  for (const entered of [false, true]) {
    const setup = { ...s, ...estimates, paysForCare: true, userEnteredRent: entered, userEnteredChildcare: entered, userEnteredHours: entered };
    const v = validateSetup(setup);
    if (!v.ok) throw Error(JSON.stringify(v.errors));
    expect(v.answers).toMatchObject({ state: "CO", countyFips: "08041", monthlyRent: defaults.monthlyRent,
      monthlyChildcare: childcare, annualEarnings: 39520 });
    expect(validateAnswers(v.answers)).toEqual({ ok: true, value: v.answers });
    for (const flags of [flagsFromSetup(setup), v.flags]) {
      for (const key of ["rent", "childcare", "hours"]) expect(Object.hasOwn(flags, key)).toBe(entered);
      const href = buildCalcHref("citizen", { ...parseCalcUrl(""), flags, careEstimate: !entered });
      const saved = parseCalcUrl(href.split("?")[1]);
      const next = validateSetup({ ...setupFromFlags(saved.flags), ...(saved.careEstimate && { paysForCare: true }) });
      if (!next.ok) throw Error(JSON.stringify(next.errors));
      expect(next.answers).toEqual(v.answers);
      expect(buildPEPayload(next.answers)).toEqual(buildPEPayload(v.answers));
      for (const field of ["rent", "childcare", "hours"] as const) {
        expect(next.provenance[field].tag).toBe(entered ? "entered" : "estimate");
      }
    }
  }
  const v = validateSetup(s);
  if (!v.ok) throw Error(JSON.stringify(v.errors));
  expect(v.flags).not.toHaveProperty("rent");
  expect(v.flags).not.toHaveProperty("childcare");
  expect(v.answers).toMatchObject({ monthlyRent: defaults.monthlyRent, monthlyChildcare: 0 });
  expect(validateSetup(setupFromFlags(v.flags)).provenance).toEqual(v.provenance);
});

it("converts spouse pay across pay periods and validates spouse pay bounds", () => {
  expect(spouseAnnualFrom("", "hour")).toBe(0);
  expect(spouseAnnualFrom("18", "hour")).toBe(37440);
  expect(spouseAnnualFrom("600", "week")).toBe(31200);
  expect(spouseAnnualFrom("2500", "month")).toBe(30000);
  expect(spouseAnnualFrom("32000", "year")).toBe(32000);
  expect(Number.isNaN(spouseAnnualFrom("-5", "hour"))).toBe(true);
  const marriedHourly = {
    ...setupFromFlags({ state: "CO", married: true, kids: "3,7", pay: "19", hours: "40" }),
    spousePayAmount: "18", spousePayUnit: "hour" as const, spouseAnnualEarnings: 37440,
  };
  expect(flagsFromSetup(marriedHourly)["spouse-earnings"]).toBe("37440");
  const valid = validateSetup(marriedHourly);
  expect(valid.ok && valid.answers.spouseAnnualEarnings).toBe(37440);
  const bad = validateSetup({ ...marriedHourly, spousePayAmount: "-10", spouseAnnualEarnings: NaN });
  expect(!bad.ok && bad.errors.some(e => e.field === "spouseAnnualEarnings")).toBe(true);
  const hydrated = setupFromFlags({ state: "CO", married: true, kids: "3,7", pay: "19", "spouse-earnings": "25000" });
  expect(hydrated.spousePayAmount).toBe("25000");
  expect(hydrated.spousePayUnit).toBe("year");
  expect(hydrated.spouseHoursPerWeek).toBeNull();
  expect(validateSetup(hydrated)).toMatchObject({ ok: true, answers: { spouseAnnualEarnings: 25000 } });
});

it("round-trips each earner's own pay period and hours, including a change that leaves old annual pay stale", () => {
  const flags = { state: "DC", married: true, pay: "17", hours: "32", "spouse-pay": "18.50", "spouse-unit": "hour" };
  const setup = setupFromFlags(flags);
  expect(setup).toMatchObject({ spouseHoursPerWeek: 40, userEnteredSpouseHours: false, spouseAnnualEarnings: 38480 });
  expect(flagsFromSetup(setup)).not.toHaveProperty("spouse-hours");
  expect(spouseAnnualFrom("18.50", "hour", 16)).toBe(15392);
  expect(spouseAnnualFrom("18.27", "hour", 16)).toBe(15200.64);
  const legacy = setupFromFlags({ state: "DC", married: true, pay: "17", "spouse-earnings": "15200.64" });
  expect(flagsFromSetup(legacy)["spouse-earnings"]).toBe("15200.64");
  for (const h of [16, 40, 80]) {
    const edited = { ...setup, spouseHoursPerWeek: h, userEnteredSpouseHours: true };
    const result = validateSetup(edited);
    if (!result.ok) throw Error(JSON.stringify(result.errors));
    const annual = 18.5 * h * 52;
    expect(result.flags).toMatchObject({ ...flags, "spouse-earnings": String(annual), "spouse-hours": String(h) });
    expect(result.answers).toMatchObject({ hoursPerWeek: 32, spouseHoursPerWeek: h, spouseAnnualEarnings: annual });
    const href = buildCalcHref("citizen", { ...parseCalcUrl(""), flags: result.flags });
    const reopened = setupFromFlags(parseCalcUrl(href.split("?")[1]).flags);
    expect(reopened).toEqual({ ...edited, spouseAnnualEarnings: annual });
    expect(validateSetup(reopened)).toEqual(result);
    expect(flagsFromSetup({ ...edited, married: false })).not.toHaveProperty("spouse-hours");
  }
  for (const spouseHoursPerWeek of [0, -1, 80.5, 81, NaN, null]) {
    const v = validateSetup({ ...setup, spouseHoursPerWeek, userEnteredSpouseHours: true });
    expect(!v.ok && v.errors.map(e => e.field)).toEqual(["spouseHoursPerWeek"]);
  }
  expect(isCompleteUrlFlags({ ...flags, "spouse-hours": "0" })).toBe(false);
  expect(validateSetup({ ...setup, spouseHoursPerWeek: 0, spousePayAmount: "0" }).ok).toBe(true);
  for (const unit of ["week", "month", "year"]) {
    const s = setupFromFlags({ ...flags, "spouse-pay": "700", "spouse-unit": unit, "spouse-hours": "20" });
    expect(setupFromFlags(flagsFromSetup(s))).toEqual(s);
    expect(s.spouseAnnualEarnings).toBe(700 * (unit === "week" ? 52 : unit === "month" ? 12 : 1));
  }
});

it("uses zero for free care and never sends a zero bill with child care help", () => {
  const s = setupFromFlags({ zip: "20011", pay: "17", kids: "3" });
  const cost = (draft: typeof s) => {
    const validated = validateSetup(draft);
    if (!validated.ok) throw Error(JSON.stringify(validated.errors));
    return validated.answers.monthlyChildcare;
  };
  expect(cost(s)).toBe(0);
  expect(cost({ ...s, paysForCare: true })).toBe(1596);
  const assisted = withChildcareSubsidy({ ...s, monthlyChildcare: 0, userEnteredChildcare: true }, true);
  expect(assisted.paysForCare).toBe(true);
  expect(cost(assisted)).toBe(1596);
  expect(validateSetup({ ...assisted, monthlyChildcare: 0, userEnteredChildcare: true }).ok).toBe(false);
  expect(cost(withChildcareSubsidy(assisted, false))).toBe(0);
});
