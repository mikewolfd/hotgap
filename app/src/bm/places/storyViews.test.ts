import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { loadSummary, STATE_CODES } from "@hotgap/core";
import { bind, bmT, loadCatalog } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { careFixture } from "./careFixtures.js";
import { buildStoryViewModel, evaluatedStateCurve, formatOfADollar, perMonth, PLACES_BENEFITS, type PlacesBenefit, type PlacesRaiseRange } from "../model/index.js";
import {
  familyLabel, mapSeries, publicStory, renderAnchorWays, renderPayTable, renderPlacesStrip, renderRaiseDotPlot, renderStateChart, renderStateMap, renderStoryMain, renderWhatToKnow,
} from "./storyViews.js";

const summaryMeta = loadSummary();
const dirty = "?lang=es-US&state=CO&wage=12&pay=100&hours=35&kids=4&rent=900&childcare=2&savings=8&status=1&no-snap&medicare-stop&heavy-hours=50&pin=1&compare=2#secret";
const opts = { hrefForStates: () => "/places" + dirty, tryItHref: "/" + dirty, t: bmT };
const css = readFileSync(new URL("../../../../design/system/benefits-meter.css", import.meta.url), "utf8");
function story(selectedCodes: string[], familyId = "single-2", raise?: PlacesRaiseRange, benefit: PlacesBenefit = "all", t = bmT) {
  const curves = (selectedCodes.length ? selectedCodes : STATE_CODES).map(code => evaluatedStateCurve(code, familyId));
  return publicStory(buildStoryViewModel({ curves, selectedCodes, familyId, raise, benefit, summaryMeta, t, canonicalHref: "https://example.org/places" + dirty }), t);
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
    const allowed = url.pathname === "/" ? ["state", "lang", "kids", "married"] : ["state", "with", "family", "benefit", "raise", "view", "lang"];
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
  const akExpected = money(perMonth(ak.points[60].netIncome));
  expect(buttons.find(b => b.includes('"AK"'))).toContain(akExpected);
  expect(html).toContain("Shapes show pay from $0 to $150,000");
  expect(html.match(/class="bm-help-shapes__item"/g)).toHaveLength(4);
  expect(html.match(/class="bm-small-curve"/g)).toHaveLength(51);
  expect(html.match(/<th scope="row"/g)).toHaveLength(51);
  expect(html).toContain('id="download-sweep"');
  expect(html).not.toContain("data-places-view");
  const care = story([], "single-2", undefined, "childcare");
  const first = care.allStates[0];
  const changed = { ...first, help: { ...first.help, cutOffSoonerAnnual: 20000 } };
  const map = renderStateMap({ ...care, allStates: [changed, ...care.allStates.slice(1)] });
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

it("quotes the private price beside each family's cost and uses only the collectible bill for shares", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  const render = (codes: ("CO" | "DC" | "TX")[], benefit: PlacesBenefit = "all", t = bmT, to = 60000) => {
    const vm = buildStoryViewModel({ curves: codes.map(careFixture), selectedCodes: codes, familyId: "single-2",
      benefit, summaryMeta, raise: { from: 40000, to }, t, canonicalHref: "/places" });
    return renderStoryMain(vm, { ...opts, t });
  };
  for (const state of ["CO", "DC"] as const) {
    const single = render([state]);
    expect(single).toContain("$100/mo of the $2,000/mo market rate for child care.");
    expect(single).toContain("participating providers can charge the family only that copay while help lasts");
    expect(single).not.toContain("above the state's payment cap for providers");
    const filtered = render([state], "childcare");
    expect(filtered).toContain("When help ends at $61,000, the full market rate ($2,000/mo) applies.");
    expect(filtered).toContain("90% of the capped bill of $1,000/mo. The family pays a $100 monthly copay. The local market rate is $2,000/mo.");
    expect(render([state], "childcare", es)).toContain("90% de la tarifa limitada de $1,000/mes");
    const ended = render([state], "all", bmT, 70000);
    expect(ended).toContain("$2,000/mo of the $2,000/mo market rate");
    expect(ended).not.toContain("only that copay");
  }
  const pair = render(["TX", "CO"]);
  expect(pair).toContain("In Colorado, the family pays $100/mo of the $2,000/mo market rate");
  expect(pair).toContain("In Texas, the family pays $1,100/mo of the $2,000/mo market rate");
  expect(pair.match(/limit participating providers to that copay/g)).toHaveLength(1);
  expect(pair.match(/includes the difference above the state's payment cap/g)).toHaveLength(1);
  expect(render(["TX"])).toContain("$1,100/mo of the $2,000/mo market rate for child care. This estimate includes the difference");
  expect(render(["TX"], "childcare")).toContain("45% of the $2,000 monthly bill. This family pays $1,100 a month");
  expect(render(["TX", "CO"], "all", es)).toContain("la familia paga $100/mes de la tarifa de mercado de $2,000/mes");
});

it("uses the selected pay range, one second line, permanent endpoints, and distinct comparison strokes", () => {
  const comparison = story(["CO", "TX"]);
  const cmpHtml = renderStoryMain(comparison, opts);
  expect(renderStateChart(comparison)).toContain(`>${money(comparison.finding.leadMonthly)} more</span>`);
  expect(cmpHtml).toContain("places-compare-gap");
  const amounts = comparison.shown.map(s => money(perMonth(s.points[60].netIncome)) + "/mo in " + s.name);
  for (const amount of amounts) expect(cmpHtml).toContain(amount);
  expect(cmpHtml).toContain("Texas has an adult health-coverage gap ($5k–$26k), while Colorado covers adults on Medicaid to $37k.");
  expect(cmpHtml).not.toMatch(/balance-billing|copay may be less/);
  // National H1 drops the double-meaning * and places * only on NC* and WV*, plus * legend in #raise key.
  const countryHtml = renderStoryMain(country, opts);
  expect(countryHtml).toContain("All programs combined at $60,000/yr");
  expect(countryHtml).toContain(`${country.nationalCounts.biggestDropFromCare} of 49 comparable places`);
  const care = story([], "single-2", undefined, "childcare");
  expect(renderStoryMain(care, opts)).toContain(`In ${care.nationalCounts.stopsAllAtOnce} of 49 places, child care help ends in a sharp drop as pay rises.`);
  for (const code of ["NC", "WV"]) expect(countryHtml).toContain(`data-code="${code}*"`);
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
  expect(styles).not.toMatch(/white-space:\s*nowrap|#[\da-f]{3,8}\b|\brgba?\(/i);
  for (const [, token] of styles.matchAll(/var\((--[\w-]+)/g)) expect(css).toContain(token + ":");
  const print = styles.split("@media print")[1];
  for (const hide of ["[data-bm-no-print]", ".places-no-print", "button:not(.bm-map__tile)", ".bm-skip-link", ".places-toast", ".places-strip"]) expect(print).toContain(hide);
});

it("keeps each program in the headline, map, ranking, table, citation and links in both languages", async () => {
  for (const lang of ["en", "es-US", "qps-ploc"]) {
    const t = bind((await loadCatalog(lang)).bm);
    for (const benefit of PLACES_BENEFITS) {
      for (const codes of [[], ["NC"], ["CO", "TX"]]) {
        const vm = story(codes, "single-2", undefined, benefit, t);
        const html = renderStoryMain(vm, { ...opts, t });
        guard(html);
        const h1 = html.match(/<h1 [^>]*>(.*?)<\/h1>/)![1];
        expect(vm.provenance.citationText).toContain(h1.replaceAll("&amp;", "&").replaceAll("&#39;", "'"));
        if (!codes.length) {
          expect(html.match(/class="bm-map__tile"/g)).toHaveLength(51);
          expect(html.match(/class="bm-help-shapes__item"/g)).toHaveLength(4);
          if (benefit !== "all") expect(html.match(/class="places-rank"/g)).toHaveLength(51);
        } else if (benefit !== "all") expect(html).toContain("benefit=" + benefit);
        if (!["all", "childcare"].includes(benefit)) {
          expect(html + vm.provenance.citationText).not.toMatch(/NC\*|WV\*|entry limit|continuing limit|límite de ingreso inicial/i);
        }
        if (benefit !== "all") expect(html).not.toMatch(/kept per extra dollar|Money kept each month|download-sweep/);
        if (benefit === "medicaid") expect(html).not.toMatch(/bm-chart__line|\/mo\b|a month|al mes|keptMonthly/);
      }
    }
  }
}, 20000);

it("switches the whole scope and disables child care when the family has no modeled subsidy", () => {
  for (const selectedFamily of ["single-0", "married-0", "single-2-nosub", "married-3"]) {
    const html = renderPlacesStrip({ states: [], families: [], selectedCodes: [], selectedFamily, benefit: "childcare", tryItHref: "/" });
    expect(html).toMatch(/data-benefit="all" aria-pressed="true"/);
    expect(html).toMatch(/data-benefit="childcare" aria-pressed="false" disabled/);
    expect(html).toContain('<option value="childcare" disabled>');
  }
});

it("prints one amount in each income tile's accessible name and one entry-limit explanation at the map", () => {
  const map = renderStateMap(country);
  expect(map).toContain('aria-label="Alabama, $2,596 a month before rent at $60,000 a year"');
  expect(map).not.toContain("596, Alabama");
  expect(map.match(/NC, WV/g)).toHaveLength(1);
  const intro = renderStoryMain(country, opts).split("<figure")[0];
  expect(intro).not.toMatch(/NC\*|WV\*|1 adult, 2 children/);
  expect(renderRaiseDotPlot(country)).not.toContain("even after typical rent");
});

it("prints the same child care cutoff on every tile, in each example and on each ranking row", () => {
  const vm = story([], "single-2", undefined, "childcare");
  const map = mapSeries(vm), ranking = renderRaiseDotPlot(vm);
  const examples = renderAnchorWays(vm);
  const rows = [...ranking.matchAll(/<button [^>]*data-state="(\w+)"[^>]*>([\s\S]*?)<\/button>/g)];
  expect(rows).toHaveLength(51);
  for (const [, code, row] of rows) {
    const state = vm.allStates.find(s => s.code === code)!;
    const pay = state.points.filter(p => p.programs.childcare > 0).at(-1)!.earnings;
    const plus = pay === state.axisTop ? "+" : "";
    expect(map.get(code)!.value).toBe("$" + pay / 1000 + "k" + plus);
    expect(row).toContain(money(pay) + plus + "/yr");
    if (vm.anchors.some(a => a.state.code === code)) {
      const item = examples.split("</li>").find(item => item.includes(state.name));
      expect(item).toContain(money(pay));
    }
  }
});

it("shows adult Medicaid and BHP limits separately and scopes health and SNAP notes", () => {
  const vm = story([], "single-2", undefined, "medicaid");
  const map = mapSeries(vm), rank = renderRaiseDotPlot(vm);
  for (const code of ["MN", "OR", "DC", "NY"]) {
    expect(map.get(code)).toMatchObject({ value: "$37k", basic: "BHP $54k" });
    const row = rank.split('data-state="' + code + '"')[1].split("</button>")[0];
    expect(row).toContain("Adults $37,000/yr");
    expect(row).toContain("BHP $54,000/yr");
    expect(row).toContain('fill="var(--bm-accent)"');
  }
  const comparison = (benefit: PlacesBenefit, codes = ["CO", "TX"]) =>
    renderStoryMain(story(codes, "single-2", undefined, benefit), opts);
  expect(comparison("medicaid")).not.toContain("Basic Health Program ranges");
  expect(comparison("medicaid", ["OR", "TX"])).toContain("Basic Health Program ranges");
  const snap = comparison("snap");
  expect(snap).toContain("200% of the federal poverty line");
  expect(snap).toContain("165% of the federal poverty line");
  expect(snap).not.toContain("The percentage shows");
  for (const benefit of ["all", "childcare"] as const) {
    for (const codes of [[], ["CO"], ["CO", "VA"]]) {
      const html = renderStoryMain(story(codes, "single-2", undefined, benefit), opts);
      const note = html.split("What to know")[1].split("</section>")[0];
      if (codes.length) expect(note).toContain("Colorado bars participating child care providers");
      else expect(note).toContain(bmT("places.careModel"));
      if (benefit === "childcare" && codes.length) {
        expect(html).toContain("the subsidy pays each month");
        expect(html).not.toContain("Each number shows the last yearly pay");
      }
    }
  }
});

it("explains zero Marketplace help at the selected pay and shows what the family pays", () => {
  const vm = story([], "single-2", undefined, "aca");
  const rank = renderRaiseDotPlot(vm);
  const map = renderStateMap(vm);
  for (const code of ["NY", "DC", "MN", "OR"]) {
    const row = rank.split('data-state="' + code + '"')[1].split("</button>")[0];
    expect(row).toMatch(/Covered by .*Basic Health Program.*at \$40,000\/yr/);
    expect(row).not.toContain("$0 a month at $40,000");
    expect(map.split('data-state="' + code + '"')[1].split("</button>")[0]).toContain("Covered by");
  }
  expect(rank).toContain("At $40,000/yr · $415/mo in help · Family pays $60/mo");
  expect(rank).toContain("higher local plan prices");
  const low = renderRaiseDotPlot(story([], "single-2", { from: 20000, to: 60000 }, "aca"));
  expect(low).toContain("Covered by Medicaid at $20,000/yr");
  expect(low).toContain("Adult coverage gap at $20,000/yr");
  const table = renderPayTable(story(["NY", "TX"], "single-2", undefined, "aca"));
  expect(table).toMatch(/\$20,000<\/th><td>\$0 · Medicaid<\/td>\s*<td>\$0 · Adult coverage gap<\/td>/);
  expect(table).toContain("$40,000</th><td>$0 · Essential Plan (Basic Health Program)</td>");
});

it("uses complete examples and four distinct tax credit patterns", () => {
  for (const benefit of ["all", "snap", "credits"] as const) {
    const vm = story([], "single-2", undefined, benefit);
    const examples = renderAnchorWays(vm);
    expect(examples.match(/\.<\/p><\/li>/g)).toHaveLength(4);
    if (benefit === "snap") expect(examples).toContain("In Oklahoma, monthly food money drops by $548");
    if (benefit === "credits") {
      expect(vm.anchors.map(a => a.role)).toEqual(["patternTaxPeak", "patternFederal", "patternTaxDrop", "patternTaxLast"]);
      expect(examples).toContain("yearly credits fall by $1,595");
      expect(examples).toContain("still gets $2,740 in yearly credits");
    }
  }
});

it("names the billing rule for each state and both sides of a comparison, in either order", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  for (const t of [bmT, es]) {
    for (const [codes, key, params] of [
      [["CO"], "careBarred", { state: "Colorado" }],
      [["DC"], "careBarred", { state: "Washington, DC" }],
      [["TX"], "careAllowed", { state: "Texas" }],
      [["CO", "DC"], "careBothBarred", { first: "Colorado", second: "Washington, DC" }],
      [["TX", "CO"], "careMixed", { barred: "Colorado", other: "Texas" }],
      [["CO", "TX"], "careMixed", { barred: "Colorado", other: "Texas" }],
      [["TX", "VA"], "careBothAllowed", { first: "Texas", second: "Virginia" }],
    ] as const) {
      const vm = story([...codes], "single-2", undefined, "all", t);
      const note = renderWhatToKnow(vm, t);
      expect(note).toContain(t("places." + key, params));
      expect(note).not.toContain("11 ");
      const html = renderStoryMain(vm, { ...opts, t });
      expect(html.split('<div class="places-finding')[1].split("<figure")[0]).not.toContain(t("method.kept"));
      expect(renderStateChart(vm, t)).toContain(t("method.kept"));
    }
  }
  expect(renderWhatToKnow(country)).toContain("CO, DC, MA, ME, NE, NM, OH, OK, RI, WA, WV");
});

it("uses a single child care caption, shows the first private price, and limits exceptions to affected states", () => {
  const render = (...codes: string[]) => renderStoryMain(story(codes, "single-2", undefined, "childcare"), opts);
  const co = render("CO");
  expect(co).toContain("Shows how much of the child care bill");
  expect(co).toContain("When help ends at $104,000, the full market rate ($2,773/mo) applies.");
  expect(co).not.toMatch(/Each line shows|unless marked otherwise|no health plan through work/);
  expect(render("TX")).not.toContain("When help ends at");
  expect(render("NC")).toContain("unless marked otherwise");
  expect(render("CO", "DC")).toContain("Each line shows how much");
});
