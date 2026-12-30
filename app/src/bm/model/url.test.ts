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

it("round trips a schedule, its optional rate and independent helper pins", () => {
  for (const hours of [0, 34, 60, 80]) {
    const state = parseCalcUrl(`?pay=17&compare-hours=${hours}&compare=20.27&pin=36h@21&pin=heavy`);
    expect(state.compare).toEqual({ kind: "schedule", hours, amount: 20.27 });
    expect(state.pins).toEqual([{ kind: "schedule", hours: 36, amount: 21 }, { kind: "heavy" }]);
    expect(parseCalcUrl(buildCalcHref("helper", state).split("?")[1])).toEqual(state);
  }
  expect(buildCalcHref("citizen", parseCalcUrl("?compare-hours=34"))).toBe("/?compare-hours=34");
  expect(parseCalcUrl("?compare-hours=42&compare=heavy").compare).toEqual({ kind: "heavy" });
  for (const invalid of ["", "-1", "1.5", "81", "Infinity"]) {
    expect(parseCalcUrl("?compare=20.27&compare-hours=" + invalid).compare).toEqual({ kind: "pay", amount: 20.27 });
  }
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

it("keeps the submitted spouse, insurance and bill separate from a tested schedule in shared links", () => {
  const saved = parseCalcUrl("?married=1&hours=40&pay=17&spouse-pay=17&spouse-hours=25&childcare=1596&compare-hours=32" +
    "&compare-spouse-hours=35&compare-spouse-pay=18.5&compare-plan=1&compare-childcare=0&compare-enrolled=0&compare-overtime=0");
  expect(saved.flags).toMatchObject({ hours: "40", "spouse-pay": "17", "spouse-hours": "25", childcare: "1596" });
  expect(saved.household).toEqual({ spouseHours: 35, spousePay: 18.5, plan: true, childcare: 0, ccdfEnrolled: false, overtime: false });
  expect(saved.compare).toEqual({ kind: "schedule", hours: 32 });
  for (const surface of ["citizen", "helper"] as const) {
    expect(parseCalcUrl(buildCalcHref(surface, saved).split("?")[1])).toEqual(saved);
  }
  expect(parseCalcUrl("?compare-spouse-hours=81&compare-plan=no&compare-childcare=-1").household).toEqual({});
});
