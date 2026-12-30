import { parseArgs } from "node:util";
import { describe, expect, it } from "vitest";
import { evaluateCurve } from "./evaluate.js";
import { flagsFromSearchParams, HOUSEHOLD_INPUT_FLAGS, rawAnswersFromFlags, searchParamsFromFlags } from "./flags.js";
import { point } from "./testing.js";
import { buildPEPayload } from "./translate.js";
import { validateAnswers } from "./validate.js";

describe("rawAnswersFromFlags", () => {
  it("is the CLI's household: pay annualized by unit and hours, kids and their flags paired, take-up off, entitlements on", () => {
    const v = validateAnswers(rawAnswersFromFlags({ zip: "94110", kids: "7,3", "kids-disabled": "0,1", pay: "18.27", hours: "30", married: true, "spouse-earnings": "12000", "no-wic": true }));
    expect(v.ok && v.value).toMatchObject({
      state: "CA", countyFips: "06075", married: true, age: 30, spouseAge: 30,
      childAges: [3, 7], childDisabled: [true, false],
      annualEarnings: 18.27 * 30 * 52, hoursPerWeek: 30, spouseAnnualEarnings: 12000,
      getsHeadStart: false, getsChildcareSubsidy: false, getsSnap: true, getsWic: false,
      monthlyRent: null, monthlyChildcare: null,
    });
  });
  it("takes --earnings as annual and --unit year/month as given", () => {
    expect(rawAnswersFromFlags({ state: "tx", earnings: "30000" })).toMatchObject({ state: "TX", annualEarnings: 30000 });
    expect(rawAnswersFromFlags({ state: "TX", pay: "2500", unit: "month" })).toMatchObject({ annualEarnings: 30000 });
    expect(rawAnswersFromFlags({ state: "TX", pay: "30000", unit: "year" })).toMatchObject({ annualEarnings: 30000 });
  });
  it("leaves a missing pay for validateAnswers to name", () => {
    expect(validateAnswers(rawAnswersFromFlags({ state: "TX" }))).toMatchObject({ ok: false, detail: "annualEarnings" });
  });
});

describe("flags ⇄ URL query", () => {
  it("round-trips a monthly employee quote via CLI and URL, preserving zero", () => {
    for (const amount of ["0", "150.25", "5000"]) {
      const { values } = parseArgs({ args: ["--employer-coverage", "--employer-plan-cost", amount], options: HOUSEHOLD_INPUT_FLAGS });
      const flags = flagsFromSearchParams(searchParamsFromFlags(values));
      expect(flags).toEqual(values);
      expect(rawAnswersFromFlags(flags)).toMatchObject({ hasEmployerCoverage: true, employerPlanMonthly: Number(amount) });
    }
    expect(rawAnswersFromFlags({ "employer-plan-cost": " " }).employerPlanMonthly).toBeNull();
  });
  it("shares spouse pay and hours across the CLI, URLs and API without using the first earner's hours", () => {
    const args = ["--state", "DC", "--married", "--pay", "17", "--hours", "30", "--spouse-pay", "20",
      "--spouse-unit", "hour", "--spouse-hours", "24", "--spouse-earnings", "9999"];
    const { values } = parseArgs({ args, options: HOUSEHOLD_INPUT_FLAGS });
    const flags = flagsFromSearchParams(searchParamsFromFlags(values));
    expect(flags).toEqual(values);
    expect(rawAnswersFromFlags(flags)).toMatchObject({ annualEarnings: 26520, spouseAnnualEarnings: 24960, spouseHoursPerWeek: 24 });
    expect(rawAnswersFromFlags({ ...flags, "spouse-hours": undefined })).toMatchObject({ spouseAnnualEarnings: 41600, spouseHoursPerWeek: null });
    expect(rawAnswersFromFlags({ ...flags, "spouse-unit": "month" }).spouseAnnualEarnings).toBe(240);
    expect(validateAnswers(rawAnswersFromFlags({ ...flags, "spouse-unit": "day" }))).toMatchObject({ ok: false, detail: "spouseAnnualEarnings" });
  });
  it("shares all household flags with the CLI and forwards only enrollment and the stop override from page choices", () => {
    const names = Object.keys(HOUSEHOLD_INPUT_FLAGS);
    expect(names).toHaveLength(44);
    expect(names.filter(k => ["compare", "pin", "whatif", "household", "anon", "hide-unclaimed", "lang", "json", "help", "offline", "family", "raise", "view", "with"].includes(k))).toEqual([]);
    const args = ["--heavy-hours", "48", "--medicare-stop", "--continue-anyway", "--ccdf-enrolled"];
    const { values } = parseArgs({ args, options: HOUSEHOLD_INPUT_FLAGS });
    const q = searchParamsFromFlags(values);
    expect(q.toString()).toBe("heavy-hours=48&medicare-stop=1&continue-anyway=1&ccdf-enrolled=1");
    expect(flagsFromSearchParams(q)).toEqual(values);
    expect(rawAnswersFromFlags(values)).toEqual({ ...rawAnswersFromFlags({}), ccdfEnrolled: true, excludeMedicareSsi: true });
    expect(rawAnswersFromFlags({ "childcare-subsidy": true })).not.toHaveProperty("ccdfEnrolled");
    expect(rawAnswersFromFlags({ "medicare-stop": true })).not.toHaveProperty("excludeMedicareSsi");
    expect(flagsFromSearchParams(new URLSearchParams("heavy-hours=&medicare-stop=0&continue-anyway=false&ccdf-enrolled=0"))).toEqual({});

    // Bypassing the Medicare/SSI stop screen must actually exclude SSI & Medicare Part B.
    const bypassed = validateAnswers(rawAnswersFromFlags({
      state: "CO", earnings: "30000", disabled: true, ssdi: "1000", "medicare-stop": true, "continue-anyway": true,
    }));
    expect(bypassed.ok).toBe(true);
    if (bypassed.ok) {
      const payload = buildPEPayload(bypassed.value).household as { people: { you: Record<string, unknown> } };
      expect(payload.people.you.is_disabled).toEqual({ "2026": true });
      expect(payload.people.you.is_ssi_disabled).toBeUndefined();
      const ev = evaluateCurve(bypassed.value, { year: "2026", currentEarnings: 30000, points: [point(0, 20000, { medicalOOP: 1200 }), point(30000, 35000, { medicalOOP: 1200 })] }, "live");
      // Without applyMedicare, medicalOOP stays 1200 rather than being replaced by Medicare Part B ($2,434.80).
      expect(ev.curve.points[1].medicalOOP).toBe(1200);
    }
  });
  it("round-trips, writing only what was said", () => {
    const flags = flagsFromSearchParams(new URLSearchParams("zip=94110&kids=3%2C7&pay=30000&unit=year&married&housing=1&disabled=0&rent="));
    expect(flags).toEqual({ zip: "94110", kids: "3,7", pay: "30000", unit: "year", married: true, housing: true });
    expect(searchParamsFromFlags(flags).toString()).toBe("zip=94110&married=1&kids=3%2C7&pay=30000&unit=year&housing=1");
    expect(flagsFromSearchParams(searchParamsFromFlags(flags))).toEqual(flags);
  });
  it("ignores keys that are not household flags", () => {
    expect(flagsFromSearchParams(new URLSearchParams("state=CA&offline=1&utm_source=x"))).toEqual({ state: "CA" });
    expect(Object.keys(HOUSEHOLD_INPUT_FLAGS)).not.toContain("offline");
  });
});
