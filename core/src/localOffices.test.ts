import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readData } from "./data.js";
import { localOfficeFor, resolveLocalOffice, type CountyOffice, type StatePortal } from "./localOffices.js";
import { FIPS_TO_USPS, STATE_CODES } from "./states.js";

const table = readData<{ states: Record<string, StatePortal>; counties: Record<string, CountyOffice> }>("local-offices.json")!;
const fallback = {
  name: "211", phone: "211", url: "https://www.211.org",
  note: "211 is a free helpline that connects you to local benefits offices.",
};

describe("state portals and county offices", () => {
  it("covers exactly 51 jurisdictions and loads clean copy through readData", () => {
    expect(STATE_CODES).toHaveLength(51);
    expect(Object.keys(table.states).sort()).toEqual([...STATE_CODES].sort());
    expect(JSON.stringify(table)).not.toContain("\u2014");
    const source = readFileSync(new URL("./localOffices.ts", import.meta.url), "utf8");
    expect(source).not.toContain("\u2014");
    expect(source).not.toMatch(/\bimport\s+(?:[^;]*?\s+from\s*)?["'][^"']+\.json["']/);
    expect(source).toContain('>("local-offices.json")');
  });

  it("keeps the sourced state portal and 211 when no county is verified", () => {
    for (const state of STATE_CODES) {
      const statePortal = table.states[state];
      expect(statePortal.agencyName).toBeTruthy();
      expect(statePortal.url).toMatch(/^https:\/\//);
      expect(statePortal.sourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
      if (statePortal.agencySourceUrl) expect(statePortal.agencySourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
      expect(statePortal.verifiedOn).toBe(state === "DC" ? "2026-12-30" : "2026-12-29");
      expect(localOfficeFor(state)).toEqual({ statePortal, countyVerified: false, countyOffice: null, fallback });
    }
  });

  it("prefers a checked county phone, then a state phone, then free local referrals", () => {
    const dc = resolveLocalOffice("dc", "11001");
    expect(dc).toMatchObject({
      phone: "202-727-5355", phoneLabel: "DC Public Benefits Call Center", phoneSource: "state",
      countyVerified: false, countyOffice: null,
      statePortal: { agencyName: "District of Columbia Department of Human Services",
        agencySourceUrl: "https://dhcf.dc.gov/service/medicaid", url: "https://districtdirect.dc.gov/ua/",
        verifiedOn: "2026-12-30", phone: "202-727-5355", phoneLabel: "DC Public Benefits Call Center" },
    });
    expect(resolveLocalOffice("DC", "08041")).toEqual(dc);
    expect(resolveLocalOffice("CO", "08041")).toMatchObject({ phoneSource: "county", phone: "719-636-0000" });
    expect(resolveLocalOffice("WV")).toMatchObject({ phoneSource: "211", phone: "211", phoneLabel: expect.stringMatching(/free.*local offices/) });
  });

  it("only publishes individually checked numbers from government sources", () => {
    const verified: Record<string, string> = { "08031": "720-944-4347", "08041": "719-636-0000" };
    expect(Object.keys(table.counties).sort()).toEqual(Object.keys(verified));
    for (const [fips, office] of Object.entries(table.counties)) {
      expect(office.sourceUrl).toMatch(/^https:\/\/[^/]+\.gov\//);
      expect(office.directoryUrl).toBe("https://cdhs.colorado.gov/contact-your-county");
      expect(office.verifiedOn).toBe("2026-12-29");
      expect(office.phone).toBe(verified[fips]);
      expect(localOfficeFor(FIPS_TO_USPS[fips.slice(0, 2)], fips)).toMatchObject({
        countyVerified: true, countyOffice: office, fallback,
      });
    }
    expect(localOfficeFor("co", "08041").countyOffice?.name).toContain("El Paso");
    expect(localOfficeFor("CO", "08031").countyOffice?.name).toContain("Denver");
  });

  it("does not route across a state line or guess missing FIPS digits", () => {
    for (const fips of [null, "", "8031", "08059", "08031 ", "12345", "constructor"]) {
      expect(localOfficeFor("CO", fips)).toEqual({
        statePortal: table.states.CO, countyVerified: false, countyOffice: null, fallback,
      });
    }
    expect(localOfficeFor("TX", "08031")).toMatchObject({
      statePortal: table.states.TX, countyVerified: false, countyOffice: null, fallback,
    });
    expect(localOfficeFor("XX", "08041")).toEqual({
      statePortal: null, countyVerified: false, countyOffice: null, fallback,
    });
  });
});
