import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { loadSummary, STATE_CODES } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { buildStoryViewModel, evaluatedStateCurve, formatOfADollar, perMonth, type PlacesRaiseRange } from "../model/index.js";
import {
  familyLabel, publicStory, renderPlacesStrip, renderRaiseDotPlot, renderStateChart, renderStateMap, renderStoryMain,
} from "./storyViews.js";

const summaryMeta = loadSummary();
const dirty = "?lang=es-US&state=CO&wage=12&pay=100&hours=35&kids=4&rent=900&childcare=2&savings=8&status=1&no-snap&medicare-stop&heavy-hours=50&pin=1&compare=2#secret";
const opts = { hrefForStates: () => "/places" + dirty, tryItHref: "/" + dirty, t: bmT };
const css = readFileSync(new URL("../../../../design/system/benefits-meter.css", import.meta.url), "utf8");
function story(selectedCodes: string[], familyId = "single-2", raise?: PlacesRaiseRange) {
  const curves = (selectedCodes.length ? selectedCodes : STATE_CODES).map(code => evaluatedStateCurve(code, familyId));
  return publicStory(buildStoryViewModel({ curves, selectedCodes, familyId, raise, summaryMeta, t: bmT, canonicalHref: "https://example.org/places" + dirty }));
}
const country = story([]);

it("names the actual county and both earners in citations without claiming a one-state median", () => {
  const single = story(["AK"], "married-3");
  expect(single.provenance.citationText).toContain(single.shown[0].where);
  expect(single.provenance.citationText).not.toContain("typical state");
  expect(single.finding.title.fallback).toContain("Alaska");
  const pair = story(["CO", "TX"], "married-dual-3");
  for (const s of pair.shown) expect(pair.provenance.citationText).toContain(s.where);
  expect(pair.provenance.citationText).toContain("both working");
  expect(pair.provenance.citationText).toContain(pair.provenance.canonicalHref);
  expect(pair.provenance.citationText).not.toMatch(/wage=|kids=|rent=|secret/);
});

function guard(html: string, requireLinks = true) {
  expect(html).not.toMatch(/\u2014|hotgap|\bhg\x2d|\b(eligibility|portal|verify|compliance|case)\b|\bNaN\b|undefined/i);
  const classes = [...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
  for (const name of new Set(classes.filter(c => c.startsWith("bm-")))) expect(css).toMatch(new RegExp("\\." + name + "(?![\\w-])"));
  const links = [...html.matchAll(/href="([^"]+)"/g)];
  if (requireLinks) expect(links.length).toBeGreaterThan(0);
  for (const [, href] of links) {
    const url = new URL(href.replaceAll("&amp;", "&"), "https://example.org");
    expect(url.hash).toBe("");
    const allowed = url.pathname === "/" ? ["state", "lang"] : ["state", "with", "family", "raise", "view", "lang"];
    expect([...url.searchParams.keys()].every(key => allowed.includes(key))).toBe(true);
  }
}

it("opens with 51 alphabetical buttons, one roving tab stop, four examples and a complete table and small curves", () => {
  const html = renderStoryMain(country, { ...opts, activeTileCode: "ME" });
  const buttons = [...html.matchAll(/<button class="bm-map__tile"[^>]+>/g)].map(m => m[0]);
  expect(buttons).toHaveLength(51);
  expect(buttons.map(b => b.match(/data-state="(\w+)"/)![1])).toEqual(country.allStates.map(s => s.code));
  expect(buttons.filter(b => b.includes('tabindex="0"'))).toEqual([expect.stringContaining('data-state="ME"')]);
  expect(buttons.every(b => b.includes("aria-label=") && b.includes("--row:") && b.includes("--column:"))).toBe(true);
  const ak = country.allStates.find(s => s.code === "AK")!;
  const akExpected = ak.help.endsAnnual === null ? money(ak.axisTop) : money(ak.help.endsAnnual);
  expect(buttons.find(b => b.includes('"AK"'))).toContain(akExpected);
  expect(html).toContain("on the same $0 to $150,000 yearly pay scale");
  expect(html.match(/class="bm-help-shapes__item"/g)).toHaveLength(4);
  expect(html.match(/class="bm-small-curve"/g)).toHaveLength(51);
  expect(html.match(/<th scope="row"/g)).toHaveLength(51);
  expect(html).toContain('id="download-sweep"');
  expect(html).not.toContain("data-places-view");
  const first = country.allStates[0];
  const changed = { ...first, help: { ...first.help, cutOffSoonerAnnual: 20000 } };
  const map = renderStateMap({ ...country, allStates: [changed, ...country.allStates.slice(1)] });
  expect(map.match(/class="bm-help-shape__mark"/g)).toHaveLength(1);
  expect(map).toMatch(/data-state="AK"[^>]*tabindex="0"/);
});

it("pairs monthly dollars with each extra dollar in descending order of actual monthly dollars, including losses", () => {
  const html = renderRaiseDotPlot(country);
  const rows = [...html.matchAll(/class="bm-gains__row([^"]*)" data-state="(\w+)"[^>]*>.*?class="bm-gains__amount">([^<]+)<\/span><span class="bm-gains__value">([^<]+)/g)];
  expect(rows).toHaveLength(51);
  const amounts = rows.map(([, , code, dollars, share]) => {
    const state = country.allStates.find(s => s.code === code)!;
    const before = state.points.find(p => p.earnings === country.raise.range.from)!.netIncome;
    const after = state.points.find(p => p.earnings === country.raise.range.to)!.netIncome;
    expect(dollars).toBe(money(perMonth(after)));
    expect(share).toBe(formatOfADollar((after - before) / 20000));
    return perMonth(after);
  });
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  expect(rows.filter(r => r[1].includes("--loss"))).toHaveLength(country.raise.lessCount);
  const total = (s: typeof country.allStates[number]) => s.help.covered.reduce((sum, v) => sum + v, 0);
  const generous = [...country.allStates].sort((a, b) => total(b) - total(a)).slice(0, 13);
  expect(generous.map(s => s.code)).not.toContain(rows.at(-1)![2]);
  const { better, steepest } = country.raise.moreOnFewerCents!;
  const callout = html.slice(0, html.indexOf('class="bm-frame"'));
  for (const r of [better, steepest]) expect(callout).toContain(`${money(r.afterMonthly)} a month in ${r.name}`);
  const large = renderRaiseDotPlot(story([], "single-3", { from: 160000, to: 170000 }));
  expect(large.split('id="raise-to">')[1].split("</select>")[0]).toBe('<option value="170000" selected>$170,000</option>');
});

it("uses the selected pay range, one second line, permanent endpoints, and distinct comparison strokes", () => {
  const comparison = story(["CO", "TX"]);
  const cmpHtml = renderStoryMain(comparison, opts);
  expect(renderStateChart(comparison)).toContain(`>${money(comparison.finding.leadMonthly)} more</span>`);
  expect(cmpHtml).toContain("places-compare-gap");
  expect(cmpHtml).toContain("$4,052/mo in Texas vs. $2,922/mo in Colorado.");
  expect(cmpHtml).toContain("Texas has an adult health-coverage gap ($5k–$26k), while Colorado covers adults on Medicaid to $37k.");
  expect(cmpHtml).toContain("participating providers cannot bill where rules bar balance-billing");
  expect(cmpHtml.match(/bar balance-billing/g)).toHaveLength(2);
  // Single-state CO Quick summary surfaces the modeled child care copay caveat upfront.
  const coSingleHtml = renderStoryMain(story(["CO"]), opts);
  expect(coSingleHtml).toContain("(after $1,662/mo modeled child care; copay may be less)");
  // National H1 drops the double-meaning * and places * only on NC* and WV*, plus * legend in #raise key.
  const countryHtml = renderStoryMain(country, opts);
  expect(countryHtml).toContain("In 45 of 49 places, child care help ends in a sharp drop as pay rises.");
  expect(countryHtml).toContain("NC* and WV*");
  expect(countryHtml).toContain("* Entry limit only (NC, WV)");
  expect(countryHtml).toContain("of 49 at continuing limits");
  expect(countryHtml).toContain("Each state is modeled in its largest county.");
  expect(countryHtml).not.toContain("Assumes they already have");
  const coNm = renderStateChart(story(["CO", "NM"]));
  expect(coNm).toContain(">Colorado</span>");
  expect(coNm).toContain(">New Mexico</span>");
  guard(coNm, false);
  for (const [codes, id, top] of [[["AK"], "single-2", 175], [["HI"], "single-2", 165], [["AK"], "married-3", 230],
    [["AK", "HI"], "single-2", 165]] as const) {
    const chart = renderStateChart(story([...codes], id));
    expect(chart).toContain('class="bm-chart__tick" style="--x:0">$0<');
    expect(chart).toContain(`class="bm-chart__tick" style="--x:100">$${top}k<`);
    expect(chart.match(/bm-chart__tick--second-line/g)).toHaveLength(1);
    expect(chart).toContain('class="bm-chart__tick bm-chart__optional"');
    expect(chart.includes("bm-chart__line--compare")).toBe(codes.length === 2);
    expect(chart).not.toMatch(/NaN|Infinity/);
  }
});

it("shows entry limits only when the story counts child care help", () => {
  for (const familyId of ["married-1", "married-2", "married-3", "single-2-nosub"]) {
    for (const states of [["NC"], ["NC", "WV"]]) {
      const html = renderStoryMain(story(states, familyId), opts);
      expect(html).toContain("No child care help");
      expect(html).not.toContain("entry limit");
    }
  }
  for (const [familyId, who] of [["single-0", "an adult age 30"], ["married-0", "two adults age 30"]] as const) {
    for (const states of [["NC"], ["NC", "WV"]]) {
      const html = renderStoryMain(story(states, familyId), opts);
      expect(html).toContain(`Modeled for ${who} with no health plan through work.`);
      expect(html).not.toContain("No child care help");
      expect(html).not.toContain("entry limit");
    }
  }
  expect(renderStoryMain(country, opts)).toContain("entry limit");
  expect(renderStoryMain(story(["NC"], "married-dual-2"), opts)).toContain("entry limit");
});

it("keeps caller and browser answers out of every link and citation, and uses only shipped classes and plain copy", () => {
  for (const vm of [country, story(["NC"]), story(["CO", "WV"]), story([], "single-0"), story(["AK"], "married-dual-3")]) {
    const html = renderStoryMain(vm, opts);
    guard(html);
    expect(vm.provenance.citationText).not.toMatch(/secret|wage|pay=|hours=|rent=|childcare=|kids=|savings=|status=|no-snap|medicare-stop|heavy-hours|pin=|compare=/);
    expect(html.match(/<h1 /g)).toHaveLength(1);
    expect(html.includes("data-places-view")).toBe(vm.mode === "single");
    if (vm.shown.some(s => s.ccdfModelStatus === "entry_only_model_gap")) {
      expect(html).toContain('class="bm-notice"');
      expect(html).toContain("entry limit");
    }
    if (vm.familyId === "single-0") expect(html).not.toMatch(/child care help covers|entry limit/);
  }
  // Single-state Quick summary never repeats county+state in the caption when already in title or detail.
  const coSingle0 = renderStoryMain(story(["CO"], "single-0"), opts);
  expect(coSingle0.split("<figure")[0].match(/El Paso County, Colorado/g)).toHaveLength(1);
  const coSingle2 = renderStoryMain(story(["CO"], "single-2"), opts);
  expect(coSingle2.split("<figure")[0].match(/El Paso County, Colorado/g)).toHaveLength(1);
  const strip = renderPlacesStrip({ states: [{ code: "CO", name: '<img src="x">' }],
    families: [{ id: "single-2", label: familyLabel("single-2") }], selectedCodes: [], selectedFamily: "single-2", tryItHref: opts.tryItHref });
  guard(strip, false);
  expect(strip).not.toContain('id="try-it"');
  expect(strip).toContain('id="beside" hidden');
  expect(strip).toContain("&lt;img");
});

it("keeps browser code in the entry point, restricts imports and design tokens, and honors the print attributes", () => {
  const folder = new URL(".", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".ts"))) {
    const src = readFileSync(new URL(file, folder), "utf8");
    for (const [, id] of src.matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)["']([^"']+)["']/g)) {
      if (file.endsWith(".test.ts") && ["node:fs", "vitest"].includes(id)) continue;
      if (file === "main.ts" && ["@hotgap/design-system/styles.css", "./places.css"].includes(id)) continue;
      expect(id).toMatch(/^(?:@hotgap\/core|\.\/\w+\.js|\.\.\/(?:shared\/html|model\/index)\.js|\.\.\/\.\.\/lib\/\w+\.js)$/);
    }
    if (!file.endsWith(".test.ts") && file !== "main.ts") {
      const pure = src.split("export async function renderSvgToPng")[0];
      expect(pure).not.toMatch(/\b(?:window|document|location|fetch)\b|\.(?:findLastIndex|toSorted)\(/);
    }
  }
  const styles = readFileSync(new URL("places.css", folder), "utf8");
  expect(styles).not.toMatch(/#[\da-f]{3,8}\b|\brgba?\(/i);
  for (const [, token] of styles.matchAll(/var\((--(?:font-)?bm-[\w-]+)/g)) expect(css).toContain(token + ":");
  const print = styles.split("@media print")[1];
  for (const hide of ["[data-bm-no-print]", ".places-no-print", "button:not(.bm-map__tile)", ".bm-skip-link", ".places-toast", ".places-strip"]) expect(print).toContain(hide);
});
