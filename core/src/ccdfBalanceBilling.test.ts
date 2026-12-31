import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CCDF_BALANCE_BILLING_BARRED_STATES, ccdfBalanceBillingRule, ccdfBarsBalanceBilling,
  ccdfBillingVariables, ccdfCopayVariable, type CcdfBalanceBillingFile,
} from "./ccdfBalanceBilling.js";
import { provideData, readData } from "./data.js";
import { STATE_CODES } from "./states.js";

const file = "ccdf-balance-billing.json";
const data = readData<CcdfBalanceBillingFile>(file)!;
const barred = ["CO", "DC", "MA", "ME", "NE", "NM", "OH", "OK", "RI", "WA", "WV"];

describe("Urban Institute CCDF balance billing", () => {
  it("covers the 50 states and DC with matching policy codes and copay variables", () => {
    expect(Object.keys(data.states).sort()).toEqual([...STATE_CODES].sort());
    expect(data.peCopayVersion).toBe("2.299.4");
    expect(data.source).toContain("CopayCostExceedMaxRate");
    expect(CCDF_BALANCE_BILLING_BARRED_STATES).toEqual(barred);
    const byCode = (code: number) => STATE_CODES.filter(st => data.states[st].urbanCode === code).sort();
    expect(byCode(1)).toEqual(barred);
    expect(byCode(2)).toEqual(["AR", "DE", "GA", "IA", "IL", "OR", "TX", "VA"]);
    expect(byCode(3)).toHaveLength(32);
    for (const state of STATE_CODES) {
      const rule = ccdfBalanceBillingRule(state);
      expect(rule).toEqual(data.states[state]);
      expect(rule.policy).toBe(["prohibited", "permitted_conditional", "family_pays_difference"][rule.urbanCode - 1]);
      expect(ccdfBarsBalanceBilling(state)).toBe(rule.policy === "prohibited");
      expect(ccdfCopayVariable(state)).toBe(rule.peCopayVariable ?? null);
      const variables = ccdfBillingVariables(state.toLowerCase());
      if (rule.policy === "prohibited") {
        expect(variables).toEqual({
          peSubsidyVariable: rule.peSubsidyVariable, peCopayVariable: rule.peCopayVariable,
          ...(state === "CO" && { peAbsorbsAboveRate: true }),
        });
        expect(!!rule.peAbsorbsAboveRate).toBe(state === "CO");
      } else expect(variables).toBeNull();
    }
    expect(() => ccdfBalanceBillingRule("XX")).toThrow(RangeError);
    for (const key of ["toString", "constructor", "__proto__"]) {
      expect(ccdfBillingVariables(key)).toBeNull();
      expect(ccdfBarsBalanceBilling(key)).toBe(false);
    }
  });

  it("can translate and parse without the source file and reads the notes lazily", () => {
    try {
      provideData({ [file]: null });
      expect(() => ccdfBalanceBillingRule("DC")).toThrow(file);
      for (const state of STATE_CODES) {
        expect(ccdfCopayVariable(state)).toBe(data.states[state].peCopayVariable ?? null);
        expect(ccdfBarsBalanceBilling(state)).toBe(barred.includes(state));
      }
    } finally {
      provideData({ [file]: data });
    }
    expect(ccdfBalanceBillingRule("co").sourceNote).toContain("optional activities");
    for (const path of ["./ccdfBalanceBilling.ts", "./data.ts", "../../worker/src/index.ts"]) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      expect(source).not.toMatch(/\b(?:import|export)\s+(?:[^;]*?\s+from\s*)?["'][^"']*ccdf-balance-billing\.json["']/);
    }
  });
});
