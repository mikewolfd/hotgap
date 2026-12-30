import { expect, it } from "vitest";
import { HOUSEHOLD_INPUT_FLAGS, type HouseholdFlagName, type HouseholdFlags } from "@hotgap/core";
import { bind, loadCatalog } from "../../lib/copy.js";
import { applyDiff, diffFlags, sameDiff, whatIfLabel, whatIfTag } from "./scenarios.js";

it("round-trips changes and removals for every household flag without editing the base", () => {
  const keys = Object.keys(HOUSEHOLD_INPUT_FLAGS) as HouseholdFlagName[];
  expect(keys).toHaveLength(43);
  for (const key of keys) {
    const value = HOUSEHOLD_INPUT_FLAGS[key].type === "boolean" ? true : "42";
    const next: HouseholdFlags = { [key]: value };
    const base = Object.freeze({});
    const add = diffFlags(base, next), remove = diffFlags(next, base);
    expect(add).toEqual(next);
    expect(remove).toEqual({ [key]: null });
    expect(applyDiff(base, add)).toEqual(next);
    expect(applyDiff(Object.freeze(next), remove)).toEqual(base);
    expect(sameDiff(add, remove)).toBe(false);
    expect(sameDiff(remove, { [key]: null })).toBe(true);
    expect(sameDiff(add, {})).toBe(false);
    for (const diff of [add, remove]) {
      for (const text of [whatIfLabel(diff, next), whatIfTag(diff, next)]) {
        expect(text).toBeTruthy();
        expect(text).not.toMatch(/\u2014|hotgap|\bundefined\b|\bNaN\b/i);
      }
    }
  }
});

it("compares diffs independent of order and distinguishes a deletion from an unchanged value", () => {
  const a = { state: "CA", rent: null, "ccdf-enrolled": true };
  const b = { "ccdf-enrolled": true, rent: null, state: "CA" };
  expect(sameDiff(a, b)).toBe(true);
  expect(sameDiff(a, { ...b, state: "CO" })).toBe(false);
  expect(sameDiff({}, { rent: null })).toBe(false);
  const flags = { state: "CA", "ccdf-enrolled": true };
  expect(diffFlags(flags, { ...flags })).toEqual({});
});

it("labels new, inverted and localized flags and names a move only once", async () => {
  const spouse = { "spouse-pay": "18", "spouse-unit": "hour", "spouse-hours": "20", "spouse-earnings": "18720" };
  expect(whatIfLabel(spouse, spouse)).toBe("Spouse's pay before taxes ($): $18.00 an hour, Spouse's hours per week: 20");
  expect(whatIfTag({ "spouse-hours": "20", "spouse-earnings": "18720" }, spouse)).toBe("Spouse's hours per week");
  expect(whatIfTag({ pay: "18.27" }, {})).toBe("$18.27");
  expect(whatIfLabel({ pay: "54000" }, { unit: "year" })).toContain("$54,000 a year");
  expect(whatIfLabel({ earnings: "54000" }, {})).toContain("$54,000 a year");
  expect(whatIfLabel({ state: "co", zip: null }, {})).toBe("CO");
  expect(whatIfLabel({ "no-snap": true }, { state: "CA" })).toBe("Food money (CalFresh): No");
  expect(whatIfLabel({ "no-snap": null }, { state: "CA" })).toContain("Yes");
  expect(whatIfLabel({ "heavy-hours": "55", "ccdf-enrolled": true, "continue-anyway": true, "medicare-stop": true }, {}))
    .toMatch(/55.*Medicare.*See working-family benefits only.*continuing-enrollment child care limit/);
  const t = bind((await loadCatalog("es-US")).bm);
  expect(whatIfLabel({ married: true, "no-wic": true }, {}, t)).toContain(t("setup.twoAdults"));
  expect(whatIfTag({}, {})).toBe("");
});
