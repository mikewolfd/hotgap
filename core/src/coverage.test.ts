import { describe, it, expect } from "vitest";
import { ARCHETYPES } from "./archetypes.js";
import { stateCoverage } from "./coverage.js";
import type { StateCoverage } from "./data.js";
import { NON_EXPANSION_STATES } from "./policyYear.js";
import { REACH_CELL_DEFINITION } from "./reachLookup.js";
import { STATE_PREMIUM_ASSISTANCE, UNMODELED_STATE_PREMIUM_ASSISTANCE } from "./statePremiumAssistance.js";
import { STATE_CODES } from "./states.js";
import { point, type PointOver } from "./testing.js";
import type { CurvePoint } from "./types.js";

/** A flat three-point curve; `otherBenefits` and `statePremiumAssistance` are what the tests vary. */
const curve = (over: PointOver = {}): CurvePoint[] => [0, 1000, 2000].map((earnings) => point(earnings, 10000, over));
const curves = (over?: PointOver) => Object.fromEntries(ARCHETYPES.map((a) => [a.id, curve(over)]));
const model = { endpoint: "127.0.0.1:8099", version: "2.5.0" };

describe("stateCoverage — corrections", () => {
  it("reports no parent overrides on the six corrected states", () => {
    for (const state of ["TX", "MS", "GA", "FL", "WY", "SC"]) expect(stateCoverage(state, curves()).corrections.policyOverrides).toEqual([]);
  });

  it("lists New York's emptied BHP list for every archetype, and nothing for a state with no override", () => {
    const [override] = stateCoverage("NY", curves()).corrections.policyOverrides;
    expect(override.parameter).toBe("gov.hhs.basic_health_program.eligibility.expanded_income_limit_states");
    expect(Object.values(override.values)).toEqual(ARCHETYPES.map(() => []));
    expect(override.note).toContain("#9471");
    expect(stateCoverage("CA", curves()).corrections.policyOverrides).toEqual([]);
  });

  it("applies the TAFDC correction to Massachusetts alone", () => {
    expect(stateCoverage("MA", curves()).corrections.maTafdc).toMatchObject({ applies: true, note: expect.stringContaining("#9469") });
    expect(stateCoverage("CT", curves()).corrections.maTafdc.applies).toBe(false);
  });

  it("reports assigned variables only when every point carries the modeled amount", () => {
    for (const { state, variables } of STATE_PREMIUM_ASSISTANCE) {
      const served = stateCoverage(state, curves({ statePremiumAssistance: 900 })).corrections.premiumAssistance;
      expect(served.source).toBe("modeled");
      for (const variable of variables) expect(served.code).toContain(variable);
      const mixed = { ...curves({ statePremiumAssistance: 900 }), "single-0": curve() };
      expect(stateCoverage(state, mixed).corrections.premiumAssistance.source).toBe("none");
    }
    expect(stateCoverage("RI", curves()).corrections.premiumAssistance.program).toBeNull();
  });

  it("names a program modeled upstream that this sweep's endpoint did not serve, as a gap for that sweep only", () => {
    // Maryland has no local table, so a sweep without the engine's figure is a gap.
    const md = stateCoverage("MD", curves());
    expect(md.corrections.premiumAssistance).toMatchObject({ source: "none", program: "Maryland Young Adult Premium Assistance" });
    expect(md.unmodeled[0]).toMatchObject({ program: "Maryland Young Adult Premium Assistance", note: expect.stringContaining("did not serve") });
    expect(stateCoverage("MD", curves({ statePremiumAssistance: 1 })).unmodeled).toEqual([]);
  });

  it("writes every note for the reader who will quote it: a sentence, the issue as the cite, the code pointer beside it (S9)", () => {
    for (const state of ["TX", "MA", "CT", "CO", "NY"]) {
      const c = stateCoverage(state, curves()).corrections;
      const notes = [c.maTafdc, c.premiumAssistance, c.childcareSubsidy, c.coverageGap, c.liheap!, ...c.policyOverrides];
      for (const n of notes) {
        expect(n.note, `${state}: ${n.note}`).toMatch(/^[A-Z].*\.$/);
        expect(n.note, `${state}: ${n.note}`).not.toMatch(/WORKAROUND|\.ts\b|household_net_income|household_health_benefits|\bFPL\b/);
      }
      for (const n of [c.maTafdc, c.premiumAssistance, c.childcareSubsidy, c.coverageGap, c.liheap!]) expect(n.code).toMatch(/\.ts\b/);
      // Every correction that works around an upstream defect names the issue.
      for (const n of [c.childcareSubsidy, c.coverageGap]) if (n.applies) expect(n.note).toMatch(/policyengine-us #\d{4}/);
      for (const o of c.policyOverrides) expect(o.note).toMatch(/policyengine-us #\d{4}/);
    }
    expect(stateCoverage("MA", curves()).corrections.maTafdc.cite).toMatch(/^https:\/\/www\.mass\.gov\//);
  });

  it("uses native child-care benefits and flags the coverage gap in non-expansion states", () => {
    expect(stateCoverage("CT", curves()).corrections.childcareSubsidy).toMatchObject({ applies: false, source: "in net income", note: expect.stringContaining("#9503") });
    expect(stateCoverage("TX", curves()).corrections.coverageGap).toMatchObject({ applies: true, note: expect.stringContaining("#9472") });
    expect(stateCoverage("CA", curves()).corrections.coverageGap.applies).toBe(false);
  });
});

describe("stateCoverage — unmodeled and otherBenefits", () => {
  it("names the child-care subsidy only where the sweep found it unmodeled; LIHEAP is a boundary, never an unmodeled row (Plan 7)", () => {
    expect(stateCoverage("TX", curves()).unmodeled).toEqual([]);
    const flagged = stateCoverage("TX", curves(), { childcareSubsidyUnmodeled: ["TX"] }).unmodeled.map((u) => u.program);
    expect(flagged).toEqual(["Child-care subsidy (CCDF)"]);
    expect(stateCoverage("TX", curves(), { childcareSubsidyUnmodeled: ["MA"] }).unmodeled).toHaveLength(0);
  });

  it("writes LIHEAP's boundary per state — the limit in words, the top band, the served share — and the note that says why it is not in net income", () => {
    const tx = stateCoverage("TX", curves());
    expect(tx.liheap).toMatchObject({ limitKind: "150% of the poverty guideline", limit: { kind: "fpg", pct: 150 }, topBand: { min: 1200, max: 1200 }, shape: "staircase", servedShare: 0.03, upstream: null, readOn: "2026-09-16" });
    expect(tx.liheap?.sources.limits).toMatch(/^https:\/\/liheapch\.acf\.gov\//);
    expect(tx.corrections.liheap).toMatchObject({ applies: false, source: "boundary", program: "LIHEAP", code: expect.stringContaining("liheap.ts"), cite: expect.stringMatching(/^https:\/\//) });
    expect(tx.corrections.liheap?.note).toMatch(/^HotGap shows where energy assistance \(LIHEAP\) stops in this state — 150% of the poverty guideline — .*about 3% of its income-eligible households in FY2024.*\.$/);
    expect(stateCoverage("MA", curves()).liheap).toMatchObject({ limitKind: "60% of state median income", upstream: { variable: "ma_liheap" }, servedShare: 0.18 });
    expect(stateCoverage("MD", curves()).liheap?.limitKind).toBe("39% to 60% of state median income, rising with household size");
    expect(stateCoverage("SC", curves()).liheap?.limitKind).toContain("FY2025");
    // Hawaii's profile was not read: the note says so instead of inventing a share.
    expect(stateCoverage("HI", curves()).liheap?.servedShare).toBeNull();
    expect(stateCoverage("HI", curves()).corrections.liheap?.note).toContain("the FY2024 profile does not give");
  });

  it("Michigan's LIHEAP is the Home Heating Credit, counted in state credits (Plan 7, Phase 0)", () => {
    const mi = stateCoverage("MI", curves());
    expect(mi.unmodeled.map((u) => u.program)).not.toContain("LIHEAP");
    expect(mi.corrections.liheap).toMatchObject({ applies: false, source: "in net income", program: "Home Heating Credit", note: expect.stringContaining("halves") });
    expect(mi.corrections.liheap?.cite).toMatch(/^https:\/\/liheapch\.acf\.gov\//);
    expect(mi.liheap).toMatchObject({ limitKind: "110% of the poverty guideline", upstream: { variable: "mi_home_heating_credit", counted: "state credit" }, servedShare: 0.85 });
  });

  it("scopes a gap every state shares as `all` and a state's own as `state` (places review S8)", () => {
    for (const state of STATE_CODES) {
      const entries = stateCoverage(state, curves(), { childcareSubsidyUnmodeled: [state] }).unmodeled;
      for (const u of entries) expect(u.scope, `${state}: ${u.program}`).toBe(u.program === "LIHEAP" ? "all" : "state");
    }
    // NJ's premium program is modeled since the NJ/WA pass, so the state-scoped entry here is the child-care gap.
    expect(stateCoverage("NJ", curves({ statePremiumAssistance: 0 }), { childcareSubsidyUnmodeled: ["NJ"] }).unmodeled.map((u) => [u.program, u.scope])).toEqual([["Child-care subsidy (CCDF)", "state"]]);
    expect(stateCoverage("NJ", curves({ statePremiumAssistance: 0 })).unmodeled).toEqual([]);
  });

  it("labels the remainder from the traced table, reports an untraced one as such, and ignores noise", () => {
    const nj = stateCoverage("NJ", { ...curves(), "single-0": curve({ otherBenefits: 450.4 }) }).otherBenefits;
    expect(nj).toEqual([{ variable: "nj_property_tax_relief", label: expect.stringContaining("ANCHOR"), message: { code: "coverage.otherBenefits.nj_property_tax_relief" }, maxAnnualInSweep: 450 }]);
    expect(stateCoverage("TX", curves({ otherBenefits: 800 })).otherBenefits).toEqual([{ variable: null, label: expect.stringContaining("not yet identified"), message: { code: "coverage.otherBenefits.unidentified" }, maxAnnualInSweep: 800 }]);
    expect(stateCoverage("TX", curves({ otherBenefits: 99 })).otherBenefits).toEqual([]);
    expect(stateCoverage("CA", curves()).otherBenefits).toEqual([]);
  });
});

describe("stateCoverage — vintages", () => {
  it("reads rent, county and the child-care basis off state-defaults.json, and the reach vintages off reach.json", () => {
    const { vintages } = stateCoverage("CT", curves(), { model });
    expect(vintages.model).toEqual(model);
    expect(vintages.rent.publisher).toContain("HUD");
    expect(vintages.rent.vintage).toContain("FY2026");
    expect(vintages.county.publisher).toContain("Census");
    expect(vintages.county.vintage).toContain("Vintage 2024");
    // Connecticut's most populous "county" is a 2022+ planning region, now carried in county-names.json alongside the 2020 counties.
    expect(vintages.county).toMatchObject({ fips: "09110", name: "Capitol Planning Region" });
    // Connecticut maps Capitol Planning Region (09110) to Hartford County (09003) for NDCP child-care prices.
    expect(vintages.childcare).toEqual({
      infant: "county 2018 (09110 Capitol Planning Region → 09003 Hartford County)",
      toddler: "county 2018 (09110 Capitol Planning Region → 09003 Hartford County)",
      preschool: "county 2018 (09110 Capitol Planning Region → 09003 Hartford County)",
      schoolAge: "county 2018 (09110 Capitol Planning Region → 09003 Hartford County)",
    });
    expect(vintages.reach).toEqual({ basis: expect.stringContaining("PUMS"), cellDefinition: REACH_CELL_DEFINITION, vintages: ["2024-1yr"], growthFactor: 1.067533 });
    // Who "families like this" are is `cellDefinition` (R15), never an English sentence inside the basis the Spanish page prints.
    expect(vintages.reach.basis).not.toContain("children's ages");
    // A small state's cells lean on the 5-Year file; the block says so.
    expect(stateCoverage("WY", curves()).vintages.reach.vintages).toEqual(["2020-2024-5yr", "2024-1yr"]);
    expect(stateCoverage("WY", curves()).vintages.model).toBeNull();
  });
});

describe("stateCoverage — the county named (places review B4)", () => {
  it("names the archetypes' county from the gazetteer, keeping a parish, a municipality and the District as published", () => {
    const county = (state: string) => stateCoverage(state, curves()).vintages.county;
    expect(county("OH")).toMatchObject({ fips: "39049", name: "Franklin County" });
    expect(county("LA").name).toBe("East Baton Rouge Parish");
    expect(county("AK").name).toBe("Anchorage Municipality");
    expect(county("DC").name).toBe("District of Columbia");
    expect(county("CT")).toMatchObject({ fips: "09110", name: "Capitol Planning Region" });
    // Every state and DC has both a FIPS and a non-null display name.
    for (const state of STATE_CODES) {
      const c = county(state);
      expect(c.fips, state).toMatch(/^\d{5}$/);
      expect(c.name !== null, state).toBe(true);
    }
  });
});

describe("stateCoverage — every state", () => {
  const keys = (c: StateCoverage) => ({
    top: Object.keys(c).sort(),
    corrections: Object.keys(c.corrections).sort(),
    vintages: Object.keys(c.vintages).sort(),
  });
  const expected = keys(stateCoverage("CA", curves()));

  it("derives a complete block for all 51 states, agreeing with the tables it is built from", () => {
    for (const state of STATE_CODES) {
      const c = stateCoverage(state, curves());
      expect(keys(c), state).toEqual(expected);
      expect(c.corrections.coverageGap.applies, state).toBe(NON_EXPANSION_STATES.has(state));
      expect(c.corrections.childcareSubsidy.source, state).toBe("in net income");
      expect(c.corrections.maTafdc.applies, state).toBe(state === "MA");
      const premium = c.corrections.premiumAssistance;
      expect(premium.source, state).toBe("none");
      const known = STATE_PREMIUM_ASSISTANCE.some((s) => s.state === state) || UNMODELED_STATE_PREMIUM_ASSISTANCE.some((s) => s.state === state);
      expect(premium.program !== null, state).toBe(known);
      expect(c.unmodeled.map((u) => u.program), state).not.toContain("LIHEAP");
      expect(c.corrections.liheap?.source, state).toBe(state === "MI" ? "in net income" : "boundary");
      expect(c.liheap?.limitKind, state).toMatch(/^\d+% (to \d+% )?of (the poverty guideline|state median income)/);
      for (const o of c.corrections.policyOverrides) expect(o.source.startsWith("https://"), state).toBe(true);
    }
  });
});
