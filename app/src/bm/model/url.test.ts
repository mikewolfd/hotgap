import { expect, it } from "vitest";
import { HOUSEHOLD_FLAGS } from "@hotgap/core";
import { buildBlankCalcHref, buildCalcHref, buildPlacesHref, buildTryItHref, parseCalcUrl, parsePlacesUrl } from "./url.js";

const domain = { states: ["CO", "AK"], families: ["single-2", "married-1"] };
const dirty = new URLSearchParams(Object.fromEntries(Object.keys(HOUSEHOLD_FLAGS).map(key => [key, "secret"])));
dirty.set("lang", "es-US");
for (const key of ["compare", "pin", "whatif", "anon", "hide-unclaimed", "household"]) dirty.set(key, "secret");

it("round trips distinct pay, comparison, pins and helper controls", () => {
  const state = parseCalcUrl("?pay=18.27&unit=hour&compare=19.27&pin=heavy&pin=22&pin=24&anon=1&hide-unclaimed=snap,wic&continue-anyway=1");
  expect(state.flags).toEqual({ pay: "18.27", unit: "hour" });
  expect(state.compare).toEqual({ kind: "pay", amount: 19.27 });
  expect(state.pins).toEqual([{ kind: "heavy" }, { kind: "pay", amount: 22 }]);
  const href = buildCalcHref("helper", state, dirty);
  expect(href).toContain("/caseworker?pay=18.27&unit=hour&compare=19.27");
  expect(parseCalcUrl(href.split("?")[1])).toEqual(state);
  expect(buildCalcHref("citizen", state)).toBe("/?pay=18.27&unit=hour&compare=19.27");
  expect(parseCalcUrl("?compare=-1&pin=NaN&pin=&pin=Infinity")).toMatchObject({ compare: null, pins: [] });
});

it("reads legacy diffs, including removals, and only writes modern controls", () => {
  const state = parseCalcUrl("?whatif=pay%3D22%26married%3D%26housing%3D1&whatif=other%3D1");
  expect(state.whatIfs).toEqual([{ pay: "22", married: null, housing: true }]);
  expect(buildCalcHref("helper", state)).toBe("/caseworker");
  expect(parsePlacesUrl("?household=married-1&with=AK&raise=30000-20000&view=profile", domain))
    .toEqual({ family: "married-1", benefit: "all", states: [], raise: { from: 40000, to: 60000 }, view: "overview" });
});

it("constructs public URLs from an allowlist even with every household key in the language input", () => {
  const view = parsePlacesUrl("?state=CO&with=AK&family=married-1&raise=20000-50000&view=profile", domain);
  const result = buildPlacesHref(view, dirty);
  expect(result).toBe("/places?state=CO&with=AK&family=married-1&raise=20000-50000&lang=es-US");
  expect(parsePlacesUrl(result.split("?")[1], domain)).toEqual(view);
  expect(buildPlacesHref({ ...view, states: [] }, dirty)).toBe("/places?family=married-1&raise=20000-50000&lang=es-US");
  expect(buildBlankCalcHref("helper", dirty)).toBe("/caseworker?lang=es-US");
  expect(buildTryItHref({ langParams: dirty })).toBe("/?lang=es-US");
  expect(buildTryItHref({ state: "CO", family: "married-1", langParams: dirty })).toBe("/?state=CO&married=1&kids=3&lang=es-US");
});

it("round trips the six public filters with states, profile, raise and language", () => {
  for (const benefit of ["all", "childcare", "medicaid", "snap", "aca", "credits"]) {
    for (const path of ["", "state=CO", "state=CO&view=profile", "state=CO&with=AK"]) {
      const parsed = parsePlacesUrl("?" + path + "&benefit=" + benefit + "&raise=20000-50000", domain);
      const link = buildPlacesHref(parsed, dirty);
      expect(parsed.benefit).toBe(benefit);
      expect(link.includes("benefit=")).toBe(benefit !== "all");
      expect(link).not.toContain("secret");
      expect(parsePlacesUrl(link.split("?")[1], domain)).toEqual(parsed);
    }
  }
  expect(parsePlacesUrl("?benefit=garbage", domain).benefit).toBe("all");
  for (const family of ["single-0", "married-0", "married-1", "single-2-nosub"]) {
    const view = parsePlacesUrl("?benefit=childcare&family=" + family, { ...domain, families: [family] });
    expect(view.benefit).toBe("all");
    expect(buildPlacesHref({ ...view, benefit: "childcare" })).not.toContain("benefit");
  }
});
