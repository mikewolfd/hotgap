import {
  countyName, CT_PLANNING_REGION_TO_LEGACY_COUNTY, PROGRAM_IDS, provideData,
  readData, STATE_CODES, stateProgramNames,
} from "@hotgap/core";
import { describe, expect, test, vi } from "vitest";
import { countyBare, countyWords, localProgramName, localProgramPair, programName } from "./names.js";

describe("county names", () => {
  test("all nine Connecticut planning regions keep their own names in both languages", async () => {
    const fips = Object.keys(CT_PLANNING_REGION_TO_LEGACY_COUNTY);
    expect(fips).toHaveLength(9);
    // Load a second page so the real locale resolver supplies the Spanish catalog.
    vi.resetModules();
    vi.stubGlobal("location", { search: "?lang=es-US" });
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("navigator", { languages: [] });
    try {
      const es = await import("./names.js");
      for (const code of fips) {
        const name = countyName(code)!;
        const bare = name.replace(/ Planning Region$/, "");
        expect(countyWords(name)).toBe(`${bare} Planning Region`);
        expect(countyBare(name)).toBe(bare);
        expect(es.countyWords(name)).toBe(`Región de Planificación de ${bare}`);
        expect(es.countyBare(name)).toBe(bare);
      }
      expect(es.countyWords("San Juan Municipio")).toBe("Municipio de San Juan");
      expect(es.countyWords("Carson City")).toBe("Carson City");
      expect(es.countyWords("District of Columbia")).toBe("District of Columbia");
      expect(es.localProgramName("CA", "ssi")).toBe("Seguridad de Ingreso Suplementario (SSI)");
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  test.each([
    ["District of Columbia", "District of Columbia"], ["Carson City", "Carson City"],
    ["San Juan Municipio", "San Juan"], ["Juneau City and Borough", "Juneau"],
    ["Richmond city", "Richmond"], ["Orleans Parish", "Orleans"],
  ])("strips only the recognized suffix of %s", (full, bare) => {
    expect(countyWords(full)).toBe(full);
    expect(countyBare(full)).toBe(bare);
  });
});

describe("local program names", () => {
  test("both languages use the state's plain, official and statutory names across all 51 jurisdictions", () => {
    expect(STATE_CODES).toHaveLength(51);
    for (const state of STATE_CODES) {
      const table = stateProgramNames(state);
      for (const [key, row] of Object.entries(table)) {
        const id = key === "schoolMeals" || key === "headStart" ? key.toLowerCase() : key;
        for (const loc of ["en", "es-US"] as const) {
          const plain = loc === "en" ? row.plainName : row.plainSpanishName;
          const official = (loc === "es-US" && row.spanishName) || row.shortName || row.officialName;
          const expected = { plain, official, statutory: row.statutoryRegister };
          for (const program of new Set([key, id])) {
            expect(localProgramPair(state, program, loc), `${state} ${program} ${loc}`).toEqual(expected);
            expect(localProgramName(state, program, loc)).toBe(official);
          }
        }
      }
    }
  });

  test("uses shared names before hydration, then picks up local names without a reload", () => {
    const table = readData("program-names.json");
    try {
      provideData({ "program-names.json": null });
      for (const id of PROGRAM_IDS) {
        const name = programName(id);
        expect(localProgramName("CA", id)).toBe(name);
        expect(localProgramPair("CA", id)).toEqual({ plain: name, official: name, statutory: name });
      }
      expect(localProgramName("CA", "schoolMeals")).toBe("School meals");
      expect(localProgramPair("CA", "headStart").official).toBe("Head Start");
      expect(localProgramName("CA", "constructor")).toBe("constructor");
    } finally {
      provideData({ "program-names.json": table });
    }
    expect(localProgramName(" ca ", "snap")).toBe("CalFresh");
    expect(localProgramPair("CO", "childcare").official).toBe("CCCAP");
  });
});
