import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readData } from "./data.js";
import { reportingRuleFor, type ReportingRule } from "./reportingRules.js";
import { STATE_CODES } from "./states.js";
import { PROGRAM_IDS } from "./types.js";

type Rules = Record<string, ReportingRule>;
const table = readData<{ federal: Rules; states: Record<string, Rules> }>("reporting-rules.json")!;

describe("reporting rules", () => {
  it("covers exactly 51 jurisdictions and loads clean copy through readData", () => {
    expect(STATE_CODES).toHaveLength(51);
    expect(Object.keys(table.states).sort()).toEqual([...STATE_CODES].sort());
    expect(JSON.stringify(table)).not.toContain("\u2014");
    const source = readFileSync(new URL("./reportingRules.ts", import.meta.url), "utf8");
    expect(source).not.toContain("\u2014");
    expect(source).not.toMatch(/\bimport\s+(?:[^;]*?\s+from\s*)?["'][^"']+\.json["']/);
    expect(source).toContain('>("reporting-rules.json")');
  });

  it("inherits federal guidance except for the three cited Colorado rules", () => {
    for (const state of STATE_CODES) {
      const overrides = state === "CO" ? ["childcare", "medicaid", "snap"] : [];
      expect(Object.keys(table.states[state]).sort()).toEqual(overrides);
      for (const id of [...PROGRAM_IDS, "ssdi", "stateCredits", "headStart", "schoolMeals"]) {
        const rule = reportingRuleFor(state, id);
        expect(rule.verifiedOn).toBe("2026-12-29");
        expect(rule.sourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
        expect(rule.citation).toBeTruthy();
        expect(rule.verbatimQuestion).toMatch(/\?$/);
        expect(rule.triggerSummary).toBeTruthy();
        if (overrides.includes(id)) {
          expect(rule.scope).toBe("state_verified");
          expect(rule.sourceUrl).toMatch(/\.(coloradosos|colorado)\.gov\//);
        } else {
          expect(rule.scope).toBe("federal_floor");
          expect(rule.stateNote).toMatch(/county.*vary.*portal.*caseworker/);
        }
      }
    }
  });

  it("distinguishes the reporting threshold from the entry limit and the tenth from a rolling deadline", () => {
    for (const state of ["CO", "CA"]) {
      const rule = reportingRuleFor(state, "snap");
      expect(rule).toMatchObject({ windowDays: 10, windowStarts: "month_end" });
      expect(rule.triggerSummary).toMatch(/130%.*10th/);
    }
    expect(reportingRuleFor("CA", "snap").citation).toContain("7 CFR 273.12(a)(5)");
    expect(reportingRuleFor("CA", "snap").triggerSummary).toContain("10 days of receipt");
    expect(reportingRuleFor("CO", "snap")).toMatchObject({
      citation: "10 CCR 2506-1, §§ 4.601(A)-(B) and 4.603(B), (D)-(E)",
      sourceUrl: expect.stringMatching(/#page=238$/),
    });
  });

  it("preserves child coverage and avoids assuming a national Medicaid or CHIP deadline", () => {
    for (const id of ["medicaid", "chip"]) {
      const rule = reportingRuleFor("TX", id);
      expect(rule.windowDays).toBeNull();
      expect(rule.triggerSummary).toMatch(/under 19.*12 months/);
      expect(rule.citation).toContain("1396a(e)(12)");
      expect(rule.citation).toContain(id === "medicaid"
        ? "42 CFR 435.916 and 435.926"
        : "42 CFR 435.916, 435.926, 457.342 and 457.343");
    }
    expect(reportingRuleFor(" co ", "medicaid")).toMatchObject({
      windowDays: 10, windowStarts: "change", triggerSummary: expect.stringContaining("PEAK"),
    });
  });

  it("links Head Start eligibility and the Early Head Start transition to the current rule", () => {
    expect(reportingRuleFor("OR", "headstart")).toMatchObject({
      citation: "45 CFR 1301.01(a) and (d), Head Start Act § 645(a)(1)(B)(v) (42 U.S.C. 9840)",
      sourceUrl: "https://www.ecfr.gov/current/title-45/section-1301.01",
    });
  });

  it("distinguishes the SSI wage reporting recommendation from the federal deadline", () => {
    const ssi = reportingRuleFor("OR", "ssi");
    expect(ssi).toMatchObject({ windowDays: 6, windowStarts: "month_end" });
    expect(ssi.triggerSummary).toContain("sixth day");
    expect(ssi.timingNote).toContain("10th day of the month following the change");
    expect(ssi.citation).toContain("20 CFR 416.714");
    expect(ssi.additionalSources).toContain("https://www.ecfr.gov/current/title-20/section-416.714");
  });

  it("uses state median income for child care and limits the ten-day rule to Colorado", () => {
    const co = reportingRuleFor("CO", "childcare");
    expect(co).toMatchObject({ windowDays: 10, windowStarts: "change" });
    expect(co.triggerSummary).toMatch(/12-month.*in writing.*85%/);
    const floor = reportingRuleFor("NC", "childcare");
    expect(floor.windowDays).toBeNull();
    expect(floor.triggerSummary).toMatch(/12 months.*85% of state median income/);
    expect(floor.citation).toContain("(h)(1)");
  });

  it("qualifies the housing and WIC limits and keeps tax reconciliation separate", () => {
    expect(reportingRuleFor("DC", "housing").triggerSummary).toMatch(/10%.*adjusted income.*Pay increases/);
    expect(reportingRuleFor("KS", "wic").triggerSummary).toMatch(/up to 12 months.*SNAP/);
    expect(reportingRuleFor("TX", "tanf").windowDays).toBeNull();
    expect(reportingRuleFor("XX", "aca")).toMatchObject({
      windowDays: 30, triggerSummary: expect.stringContaining("Form 8962"),
    });
    expect(() => reportingRuleFor("CA", "constructor")).toThrow(RangeError);
  });
});
