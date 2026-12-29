import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readData } from "./data.js";
import { NON_EXPANSION_STATES } from "./policyYear.js";
import { STATE_CODES } from "./states.js";
import { evaluateUnclaimedSuppression as screen, unclaimedRulesFor, type StateUnclaimedRules } from "./unclaimedSuppression.js";

const table = readData<{
  model: { name: string; version: string; asOf: string };
  states: Record<string, StateUnclaimedRules>;
}>("unclaimed-rules.json")!;
const adult = { annualIncome: 12_000, fpl2026: 15_960, hasChildren: false, hasYoungChild: false };
const parent = { ...adult, fpl2026: 21_640, hasChildren: true };

describe("unclaimed benefit prompts", () => {
  it("covers exactly 51 jurisdictions and loads clean copy through readData", () => {
    expect(STATE_CODES).toHaveLength(51);
    expect(Object.keys(table.states).sort()).toEqual([...STATE_CODES].sort());
    expect(JSON.stringify(table)).not.toContain("\u2014");
    const source = readFileSync(new URL("./unclaimedSuppression.ts", import.meta.url), "utf8");
    expect(source).not.toContain("\u2014");
    expect(source).not.toMatch(/\bimport\s+(?:[^;]*?\s+from\s*)?["'][^"']+\.json["']/);
    expect(source).toContain('>("unclaimed-rules.json")');
  });

  it("matches the pinned model and the independent expansion list for every state", () => {
    expect(table.model).toEqual({ name: "policyengine-us", version: "2.294.0", asOf: "2026-12-29" });
    for (const state of STATE_CODES) {
      const rule = unclaimedRulesFor(state);
      expect(rule.medicaidExpansion, state).toBe(!NON_EXPANSION_STATES.has(state));
      expect(rule.sourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
      expect(rule.verifiedOn).toBe(table.model.asOf);
      expect(rule.snapGrossLimitPctFpl).toBeGreaterThanOrEqual(130);
      expect(rule.snapGrossLimitPctFpl).toBeLessThanOrEqual(200);
      if (!rule.snapBbce) {
        expect(rule.snapGrossLimitPctFpl).toBe(130);
        expect(rule.snapAssetTestWaived).toBe(false);
      }
    }
    expect(() => unclaimedRulesFor("XX")).toThrow(RangeError);
  });

  it("retains finite asset tests and the 2026 changes in Arizona, Idaho and Indiana", () => {
    expect(unclaimedRulesFor("TX")).toMatchObject({ snapGrossLimitPctFpl: 165, snapBbce: true, snapAssetTestWaived: false });
    expect(unclaimedRulesFor("AZ")).toMatchObject({ snapGrossLimitPctFpl: 200, snapAssetTestWaived: true });
    expect(unclaimedRulesFor("AL")).toMatchObject({ snapGrossLimitPctFpl: 130, snapBbce: true, snapAssetTestWaived: true });
    for (const state of ["ID", "IN", "KS", "UT"]) expect(unclaimedRulesFor(state).snapBbce).toBe(false);
  });

  it.each([["CO", 200], ["TX", 165], ["IA", 160], ["KS", 130], ["NY", 200]] as const)(
    "only suppresses SNAP above the applicable ceiling in %s", (state, percent) => {
      const income = adult.fpl2026 * percent / 100;
      expect(screen(state, "snap", { ...adult, annualIncome: income }).suppress).toBe(false);
      expect(screen(state, "snap", { ...adult, annualIncome: income + 1 }).suppress).toBe(true);
    },
  );

  it("does not guess at New York expenses or treat an unusable denominator as proof", () => {
    expect(unclaimedRulesFor("NY")).toMatchObject({
      snapGrossLimitPctFpl: 130, snapEarnedLimitPctFpl: 150, snapCareLimitPctFpl: 200,
    });
    for (const fpl2026 of [0, -1, NaN, Infinity]) {
      expect(screen("KS", "snap", { ...adult, fpl2026 }).suppress).toBe(false);
    }
  });

  it("suppresses adult coverage-gap prompts without excluding eligible parents or children", () => {
    expect(screen("TX", "medicaid", adult).suppress).toBe(true);
    expect(screen("TX", "medicaid", parent).suppress).toBe(true);
    expect(screen("TX", "medicaid", { ...parent, annualIncome: 1_500 }).suppress).toBe(false);
    expect(screen("TN", "medicaid", parent).suppress).toBe(false);
    expect(screen("WI", "medicaid", adult).suppress).toBe(false);
    expect(screen("WI", "medicaid", { ...adult, annualIncome: 16_000 }).suppress).toBe(true);
    expect(screen("CO", "medicaid", adult).suppress).toBe(false);
    expect(screen("TX", "chip", parent).suppress).toBe(false);
    expect(screen("GA", "medicaid", adult).reason).toContain("Georgia Pathways");
  });

  it.each([
    ["TX", 21_640, 3_444], ["TX", 27_320, 4_380], ["MS", 21_640, 4_752],
    ["GA", 21_640, 6_576], ["FL", 21_640, 5_736], ["WY", 21_640, 9_936],
  ] as const)("uses the parent schedule for %s at a $%i guideline", (state, fpl2026, limit) => {
    expect(screen(state, "medicaid", { ...parent, fpl2026, annualIncome: limit }).suppress).toBe(false);
    expect(screen(state, "medicaid", { ...parent, fpl2026, annualIncome: limit + 1 }).suppress).toBe(true);
  });

  it("keeps adult restrictions separate from benefits for other household members", () => {
    const barred = { ...parent, isNonCitizenBar: true };
    expect(screen("CO", "medicaid", barred).suppress).toBe(true);
    expect(screen("CO", "snap", { ...adult, isNonCitizenBar: true }).suppress).toBe(true);
    for (const id of ["chip", "snap", "schoolMeals"]) {
      expect(screen("CO", id, barred)).toEqual({ suppress: false, rationedWaitlist: false, reason: null });
    }
  });

  it("names rationed benefits without treating an available slot as guaranteed", () => {
    for (const state of STATE_CODES) {
      const rules = unclaimedRulesFor(state);
      expect(rules.housingRationed && rules.childcareRationed).toBe(true);
      for (const program of ["housing", "childcare"]) {
        const result = screen(state, program, { ...parent, hasYoungChild: true });
        expect(result).toMatchObject({ suppress: false, rationedWaitlist: true });
        expect(result.reason).toContain("waiting list");
      }
    }
    expect(screen("XX", "housing", adult).rationedWaitlist).toBe(true);
    expect(screen("CA", "childcare", adult)).toMatchObject({ suppress: true, rationedWaitlist: true });
    expect(STATE_CODES.filter(s => unclaimedRulesFor(s).ccdfModelStatus === "entry_only_model_gap")).toEqual(["NC", "WV"]);
  });
});
