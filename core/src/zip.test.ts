import { describe, it, expect } from "vitest";
import { readData } from "./data.js";
import { STATE_CODES } from "./states.js";
import { isTerritoryZip, resolvePlace, zipToState } from "./zip.js";

describe("zipToState", () => {
  it("maps well-known ZIPs to their state", () => {
    expect(zipToState("94110")).toBe("CA");
    expect(zipToState("10001")).toBe("NY");
    expect(zipToState("60601")).toBe("IL");
  });
  it("rejects malformed input and unassigned prefixes", () => {
    expect(zipToState("1234")).toBeNull();
    expect(zipToState("abcde")).toBeNull();
    expect(zipToState("")).toBeNull();
    expect(zipToState("00000")).toBeNull();
  });
  it("keeps unsupported prefixes such as 969 out of the state table and resolves Honolulu", () => {
    const table = readData<Record<string, string>>("zip3-state.json")!;
    expect(table).not.toHaveProperty("969");
    expect(Object.values(table).filter((code) => !STATE_CODES.includes(code))).toEqual([]);
    expect(zipToState("96910")).toBeNull();
    expect(zipToState("96813")).toBe("HI");
  });
});

describe("isTerritoryZip", () => {
  it("flags territory prefixes and nothing else", () => {
    expect(isTerritoryZip("00901")).toBe(true); // Puerto Rico
    expect(isTerritoryZip("96910")).toBe(true); // Guam et al.
    expect(isTerritoryZip("94110")).toBe(false);
    expect(isTerritoryZip("96813")).toBe(false); // Honolulu
  });
});

describe("resolvePlace", () => {
  it("uses the ZIP's 2020 Connecticut county and maps explicit planning regions for PolicyEngine", () => {
    expect(resolvePlace({ zip: "06103" })).toEqual({ ok: true, state: "CT", countyFips: "09003" });
    expect(resolvePlace({ zip: "06066" })).toEqual({ ok: true, state: "CT", countyFips: "09013" });
    expect(resolvePlace({ state: "CT", countyFips: "09110" })).toEqual({ ok: true, state: "CT", countyFips: "09003" });
    expect(resolvePlace({ zip: "06103", countyFips: "09180" })).toEqual({ ok: true, state: "CT", countyFips: "09011" });
  });
  it("drops a cross-state county instead of attaching it to the ZIP prefix's state", () => {
    expect(resolvePlace({ zip: "06390" })).toEqual({ ok: true, state: "CT", countyFips: null });
    expect(resolvePlace({ zip: "42223" })).toEqual({ ok: true, state: "KY", countyFips: null });
  });
  it("resolves a ZIP to its state and county, letting a given county win", () => {
    expect(resolvePlace({ zip: "94110" })).toEqual({ ok: true, state: "CA", countyFips: "06075" });
    expect(resolvePlace({ zip: "94110", state: "CA", countyFips: "06037" })).toEqual({ ok: true, state: "CA", countyFips: "06037" });
  });
  it("passes a state and county through when there is no ZIP", () => {
    expect(resolvePlace({ state: "TX" })).toEqual({ ok: true, state: "TX", countyFips: null });
    expect(resolvePlace({})).toEqual({ ok: true, state: undefined, countyFips: null });
  });
  it("names the reason a ZIP cannot be used, in English and as a code with its parameters (app/README.md § Languages)", () => {
    expect(resolvePlace({ zip: "96910" })).toMatchObject({ ok: false, message: { code: "place.territory" } });
    expect(resolvePlace({ zip: "00901" })).toEqual({ ok: false, detail: "HotGap does not model US territories yet", message: { code: "place.territory" } });
    expect(resolvePlace({ zip: "00000" })).toEqual({ ok: false, detail: "no state for ZIP 00000", message: { code: "place.noState", params: { zip: "00000" } } });
    expect(resolvePlace({ zip: "94110", state: "NY" })).toEqual({ ok: false, detail: "ZIP 94110 is in CA, not NY", message: { code: "place.stateMismatch", params: { zip: "94110", zipState: "CA", state: "NY" } } });
  });
});
