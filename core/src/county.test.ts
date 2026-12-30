import { describe, it, expect } from "vitest";
import { countyName, CT_PLANNING_REGION_TO_LEGACY_COUNTY, ctRegionToLegacyCounty, isLegacyCtCounty, zipToCounty } from "./county.js";
import { readData } from "./data.js";

const legacyCT = {
  "09001": "Fairfield County",
  "09003": "Hartford County",
  "09005": "Litchfield County",
  "09007": "Middlesex County",
  "09009": "New Haven County",
  "09011": "New London County",
  "09013": "Tolland County",
  "09015": "Windham County",
};

describe("zipToCounty", () => {
  it("resolves known ZIPs from the committed crosswalk", () => {
    expect(zipToCounty("94110")).toBe("06075"); // San Francisco
    expect(zipToCounty("90012")).toBe("06037"); // Los Angeles
    expect(zipToCounty("10001")).toBe("36061"); // New York County
  });

  it("returns null for malformed or unassigned ZIPs", () => {
    expect(zipToCounty("1234")).toBeNull();
    expect(zipToCounty("abcde")).toBeNull();
    expect(zipToCounty("00000")).toBeNull();
  });

  it("drops a county that disagrees with the caller's state", () => {
    expect(zipToCounty("94110", "CA")).toBe("06075");
    expect(zipToCounty("94110", "NY")).toBeNull();
  });

  it("keeps all eight legacy Connecticut counties in the 2020 ZIP crosswalk", () => {
    const table = readData<Record<string, string>>("zip5-county.json")!;
    const ct = Object.values(table).filter((fips) => fips.startsWith("09"));
    expect(ct).toHaveLength(288);
    expect([...new Set(ct)].sort()).toEqual(Object.keys(legacyCT));
  });

  it("keeps the dominant county for a border ZCTA only when its state matches", () => {
    // Fort Campbell spans the Kentucky–Tennessee line.
    expect(zipToCounty("42223")).toBe("47125");
    expect(zipToCounty("42223", "TN")).toBe("47125");
    expect(zipToCounty("42223", "KY")).toBeNull();
  });
});

describe("countyName", () => {
  it("keeps the full 2020 Gazetteer and adds nine Connecticut planning regions", () => {
    const codes = Object.keys(readData<Record<string, string>>("county-names.json")!);
    expect(codes).toHaveLength(3230);
    expect(codes.filter((fips) => fips.startsWith("72"))).toHaveLength(78);
  });

  it("names the municipio for every Puerto Rico ZCTA in the ZIP crosswalk", () => {
    const table = readData<Record<string, string>>("zip5-county.json")!;
    const pr = Object.values(table).filter((fips) => fips.startsWith("72"));
    expect(pr).toHaveLength(132);
    expect(pr.filter((fips) => !countyName(fips))).toEqual([]);
    expect(countyName("72001")).toBe("Adjuntas Municipio");
  });

  it("names a county the crosswalk can point at, as the gazetteer spells it", () => {
    expect(countyName(zipToCounty("80903")!)).toBe("El Paso County");
    expect(countyName("22071")).toBe("Orleans Parish");
    expect(countyName("35013")).toBe("Doña Ana County");
  });
  it("is null for a code the table lacks", () => {
    expect(countyName("99999")).toBeNull();
  });
});

describe("Connecticut county vintages", () => {
  it.each([
    ["09110", "Capitol Planning Region", "09003"],
    ["09120", "Greater Bridgeport Planning Region", "09001"],
    ["09130", "Lower Connecticut River Valley Planning Region", "09007"],
    ["09140", "Naugatuck Valley Planning Region", "09009"],
    ["09150", "Northeastern Connecticut Planning Region", "09015"],
    ["09160", "Northwest Hills Planning Region", "09005"],
    ["09170", "South Central Connecticut Planning Region", "09009"],
    ["09180", "Southeastern Connecticut Planning Region", "09011"],
    ["09190", "Western Connecticut Planning Region", "09001"],
  ])("names %s as %s and uses %s for 2020 lookups", (region, name, county) => {
    expect(countyName(region)).toBe(name);
    expect(ctRegionToLegacyCounty(region)).toBe(county);
  });

  it("preserves every legacy name and leaves other codes unchanged", () => {
    expect(Object.keys(CT_PLANNING_REGION_TO_LEGACY_COUNTY)).toHaveLength(9);
    for (const [fips, name] of Object.entries(legacyCT)) {
      expect(countyName(fips)).toBe(name);
      expect(isLegacyCtCounty(fips)).toBe(true);
    }
    for (const region of Object.keys(CT_PLANNING_REGION_TO_LEGACY_COUNTY)) expect(isLegacyCtCounty(region)).toBe(false);
    expect(isLegacyCtCounty("06075")).toBe(false);
    for (const fips of [...Object.keys(legacyCT), "06075", "09111", "99999", "", "constructor"]) {
      expect(ctRegionToLegacyCounty(fips)).toBe(fips);
    }
  });
});
