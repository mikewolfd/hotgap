import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { provideData, readData } from "./data.js";
import { programDisplayName, programRegisterPair, stateProgramNames, type ProgramName } from "./programNames.js";
import { STATE_CODES } from "./states.js";
import { PROGRAM_IDS } from "./types.js";

type Names = Record<string, ProgramName>;
const table = readData<{ federal: Names; states: Record<string, Names> }>("program-names.json")!;
const localIds = ["aca", "childcare", "chip", "medicaid", "snap", "tanf"];
const allIds = [...localIds, "wic", "ssi", "ssdi", "schoolMeals", "housing", "eitc", "ctc", "stateCredits", "liheap", "headStart"];

describe("program names", () => {
  it("covers exactly 51 jurisdictions and loads clean copy through readData", () => {
    expect(STATE_CODES).toHaveLength(51);
    expect(Object.keys(table.states).sort()).toEqual([...STATE_CODES].sort());
    expect(JSON.stringify(table)).not.toContain("\u2014");
    const source = readFileSync(new URL("./programNames.ts", import.meta.url), "utf8");
    expect(source).not.toContain("\u2014");
    expect(source).not.toMatch(/\bimport\s+(?:[^;]*?\s+from\s*)?["'][^"']+\.json["']/);
    expect(source).toContain('>("program-names.json")');
  });

  it("pairs both plain languages with an official name and a stable legal term in every jurisdiction", () => {
    expect(Object.keys(table.federal).sort()).toEqual([...allIds].sort());
    for (const state of STATE_CODES) {
      expect(Object.keys(table.states[state]).sort()).toEqual(localIds);
      const names = stateProgramNames(state);
      expect(Object.keys(names).sort()).toEqual([...allIds].sort());
      for (const id of allIds) {
        const entry = names[id];
        const en = programRegisterPair(state, id);
        const es = programRegisterPair(state, id, "es-US");
        expect(en.plain).toBe(entry.plainName);
        expect(es.plain).toBe(entry.plainSpanishName);
        expect(es.plain).not.toBe(en.plain);
        expect(en.official).toBe(entry.shortName ?? entry.officialName);
        expect(es.official).toBe(entry.spanishName ?? en.official);
        expect(en.statutory).toBe(table.federal[id].statutoryRegister);
        expect(es.statutory).toBe(en.statutory);
        expect([...Object.values(en), ...Object.values(es)].every(s => s.trim().length > 0)).toBe(true);
      }
    }
  });

  it("dates and sources both the federal labels and every local entry", () => {
    for (const names of [table.federal, ...Object.values(table.states)]) {
      for (const row of Object.values(names)) {
        expect(row.sourceUrl).toMatch(/^https:\/\/[^/]+\.(gov|org)\//);
        if (row.spanishName) expect(row.spanishSourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
        expect(row.verifiedOn).toBe("2026-12-29");
      }
    }
  });

  it.each([
    ["CA", "snap", "CalFresh"], ["AZ", "snap", "Nutrition Assistance"], ["NY", "snap", "SNAP"],
    ["CA", "medicaid", "Medi-Cal"], ["CO", "medicaid", "Health First Colorado"],
    ["PA", "medicaid", "Medical Assistance"], ["AZ", "medicaid", "AHCCCS"],
    ["WA", "medicaid", "Apple Health"], ["WI", "medicaid", "BadgerCare Plus"],
    ["CO", "chip", "Child Health Plan Plus (CHP+)"], ["GA", "chip", "PeachCare for Kids"],
    ["NY", "chip", "Child Health Plus"], ["AL", "chip", "ALL Kids"], ["FL", "chip", "Florida KidCare"],
    ["CO", "childcare", "CCCAP"], ["NY", "childcare", "CCAP"], ["TX", "childcare", "Child Care Services"],
    ["MA", "tanf", "TAFDC"], ["WA", "tanf", "WorkFirst"], ["NY", "tanf", "Family Assistance"],
    ["IL", "aca", "Get Covered Illinois"], ["DC", "aca", "DC Health Link"], ["TX", "aca", "HealthCare.gov"],
  ])("preserves the local name for %s %s", (state, id, name) => {
    expect(programDisplayName(state, id)).toBe(name);
    expect(programDisplayName(state.toLowerCase(), id, "es-US")).toBe(name);
  });

  it("links both Oregon coverage programs to the Oregon Health Plan landing page", () => {
    const { medicaid, chip } = stateProgramNames("OR");
    for (const program of [medicaid, chip]) {
      expect(program.officialName).toBe("Oregon Health Plan");
      expect(program.sourceUrl).toBe("https://www.oregon.gov/oha/hsd/ohp/pages/index.aspx");
    }
  });

  it("uses the 2026 enrollment platforms, including Oregon before its 2027 switch", () => {
    expect(STATE_CODES.filter(s => programDisplayName(s, "aca") === "HealthCare.gov")).toHaveLength(30);
    expect(programDisplayName("OR", "aca")).toBe("HealthCare.gov");
  });

  it("accepts existing core IDs and falls back without inventing a brand", () => {
    for (const id of PROGRAM_IDS) expect(programDisplayName("DC", id)).not.toBe(id);
    expect(programDisplayName("XX", "snap")).toBe("SNAP");
    expect(programDisplayName("CA", "ssi", "es-US")).toBe("Seguridad de Ingreso Suplementario (SSI)");
    expect(programDisplayName("CA", "unknown")).toBe("unknown");
    expect(programDisplayName("CA", "constructor")).toBe("constructor");
  });

  it("uses replacement data supplied after an earlier disk lookup", () => {
    const snap = { ...table.states.CA.snap, spanishName: "Nombre de prueba" };
    try {
      provideData({ "program-names.json": { ...table, states: { CA: { snap } } } });
      expect(programDisplayName("CA", "snap", "es-US")).toBe("Nombre de prueba");
    } finally {
      provideData({ "program-names.json": table });
    }
  });
});
