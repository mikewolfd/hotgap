import { archetypeById, archetypeSpousePay, ccdfBarsBalanceBilling } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { dateWords, dayWords, listOf, listOfItems, money, signedMoney, tickMoney } from "../../lib/format.js";
import {
  buildPlacesHref, buildTryItHref, careAtPay, endingWords, formatOfADollar, inBand, lastIndexMatching, lastPay, perMonth, placesBenefit, PLACES_BENEFITS,
  renderMessage, STORY_COMPARE_PAY, type PlacesBenefit, type BmTranslator, type StoryStateRecord, type StoryViewModel,
} from "../model/index.js";
import {
  card, disclosure, dropLine, each, esc, explainedButton, forScreenReaders, gridlines, linePath,
  moneyScale, onScale, payTicks, payTickValues, PLOT_BOX, plotSvg, scrollRegion, when,
} from "../shared/html.js";
import {
  benefitName, coverageStatus, coverageSummary, exampleWords, hasKids, healthFacts, programAssumptions, programDrop, programFacts, programNote,
  publicPlanAt, renderCoverage, renderRanking, shortPay,
} from "./benefitViews.js";
import { coverageShape, TILES, TILE_ORDER } from "./tiles.js";

export interface StoryRenderOptions {
  hrefForStates: (codes: readonly string[]) => string;
  tryItHref: string;
  activeView?: "overview" | "profile";
  activeTileCode?: string;
  versionLagNote?: string;
  briefTeaser?: string;
  briefTeaserMeta?: string;
  t?: BmTranslator;
}

export const thousands = shortPay;
export const hasCare = (familyId: string) => placesBenefit("childcare", familyId) === "childcare";
export const keptMethodKey = (familyId: string) =>
  archetypeById(familyId).childAges.length > 0 ? "method.kept" : "method.keptNoKids";

export function familyLabel(familyId: string, t: BmTranslator = bmT): string {
  const a = archetypeById(familyId);
  const couple = t(a.spouseWorks ? "places.bothWork" : "places.oneWorks");
  const children = t("places.children", { n: a.childAges.length, ages: listOf(a.childAges.map(String)) });
  const family = [a.married ? couple : t("setup.oneAdult"), children].join(", ");
  return a.subsidy === false ? t("places.withoutCare", { family }) : family;
}

export function assumptions(familyId: string, status?: StoryStateRecord["ccdfModelStatus"], t: BmTranslator = bmT, code?: string): string {
  const family = archetypeById(familyId);
  const pay = family.spouseWorks ? t("places.secondPay", { pay: money(archetypeSpousePay(family)) }) + " " : "";
  if (!hasCare(familyId)) {
    return pay + (family.childAges.length === 0
      ? t("places.noCoverageNoKids", { married: family.married ? "yes" : "no" })
      : t("places.noCoverage"));
  }
  if (status === "entry_only_model_gap") return pay + t("places.newFamilies");
  return pay + t(code === "DC" ? "method.assumesDc" : "method.assumes");
}

export function rulesLine(meta: { rulesDate: string; modelVersion: string | null }, t: BmTranslator = bmT) {
  const { rulesDate: raw, modelVersion: version } = meta;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? dayWords(raw)
    : raw.includes("T") ? dateWords(raw) : raw;
  return version ? t("footer.rules", { date, version }) : t("footer.rulesUnversioned", { date });
}

export function scopeAssumptions(vm: StoryViewModel, t: BmTranslator, state?: StoryStateRecord) {
  return vm.benefit === "all" || vm.benefit === "childcare"
    ? assumptions(vm.familyId, state?.ccdfModelStatus, t, state?.code)
    : programAssumptions(vm, t);
}

export function publicStory(vm: StoryViewModel, t: BmTranslator = bmT, titleOverride?: StoryViewModel["finding"]["title"]): StoryViewModel {
  const { shown, familyId, provenance, finding } = vm;
  const title = renderMessage(titleOverride ?? finding.title, t);
  const where = shown.length ? listOf(shown.map(s => s.where)) : t("places.counties");
  const citationText = [t("brand.name") + ".", title, ...(title.includes(where) ? [] : [where + "."]), familyLabel(familyId, t) + ".",
    scopeAssumptions(vm, t, shown.length === 1 ? shown[0] : undefined), rulesLine(provenance, t), provenance.canonicalHref].join(" ");
  return { ...vm, finding, provenance: { ...provenance, citationText } };
}

// Even caller-supplied links are rebuilt. In particular, the calculator's family shortcut expands to personal flags.
export function cleanTryIt(href: string): string {
  const langParams = new URL(href, "https://example.invalid").searchParams;
  return buildTryItHref({ state: langParams.get("state") ?? undefined, langParams });
}

export function cleanPlaces(href: string, states: readonly string[], family: string, raise: StoryViewModel["raise"]["range"], benefit: PlacesBenefit = "all"): string {
  const params = new URL(href, "https://example.invalid").searchParams;
  return buildPlacesHref({ states, family, benefit, raise, view: "overview" }, params);
}

export function renderStateOptions(states: readonly { code: string; name: string }[], noneLabel: string, chosen?: string): string {
  return `<option value="">${esc(noneLabel)}</option>` + each(states, ({ code, name }) =>
    `<option value="${esc(code)}"${when(code === chosen, " selected")}>${esc(name)}</option>`);
}

export function renderFamilyOptions(families: readonly { id: string; label: string }[], chosen: string): string {
  return each(families, ({ id, label }) => `<option value="${esc(id)}"${when(id === chosen, " selected")}>${esc(label)}</option>`);
}

export function renderPlacesStrip(opts: {
  states: readonly { code: string; name: string }[];
  families: readonly { id: string; label: string }[];
  selectedCodes: readonly string[];
  selectedFamily: string;
  benefit?: PlacesBenefit;
  activeView?: "overview" | "profile";
  tryItHref: string;
  t?: BmTranslator;
}): string {
  const { states, families, selectedCodes: [first, second], selectedFamily, t = bmT } = opts;
  const compare = t("places.secondStateNone");
  const active = placesBenefit(opts.benefit, selectedFamily);
  const unavailable = (id: PlacesBenefit) => when(placesBenefit(id, selectedFamily) !== id, " disabled");
  const filter = opts.activeView === "profile" ? "" : `<div class="places-benefits" role="group" aria-label="${esc(t("places.benefit"))}">
    <span class="bm-label" aria-hidden="true">${esc(t("places.benefit"))}</span>
    ${each(PLACES_BENEFITS, id => `<button type="button" class="bm-button places-benefit" id="benefit-${id}" data-benefit="${id}" aria-pressed="${active === id}"${unavailable(id)}>${esc(benefitName(id, t))}</button>`)}
    <select id="benefit-select" class="bm-field__input" aria-label="${esc(t("places.benefit"))}">
      ${each(PLACES_BENEFITS, id => `<option value="${id}"${when(id === active, " selected")}${unavailable(id)}>${esc(benefitName(id, t))}</option>`)}
    </select></div>`;
  return `<div class="bm-row">
    <label class="bm-field">${forScreenReaders(t("places.findStateTitle"))}<select class="bm-field__input" id="first-state">${renderStateOptions(states, t("places.firstStateNone"), first)}</select></label>
    <label class="bm-field" id="beside"${when(!first, " hidden")}>${forScreenReaders(compare)}<select class="bm-field__input" id="second-state">${renderStateOptions(states.filter(s => s.code !== first), compare, second)}</select></label>
    <label class="bm-field places-family">${forScreenReaders(t("places.family"))}<select class="bm-field__input" id="family-select">${renderFamilyOptions(families, selectedFamily)}</select></label>
  </div>${filter}`;
}

export function renderViewTabs(activeView: "overview" | "profile", t: BmTranslator = bmT): string {
  return `<div class="bm-row places-no-print" role="group" aria-label="${esc(t("nav.byState"))}">
    ${each(["overview", "profile"], view => `<button type="button" class="bm-pill bm-pill--view" data-places-view="${view}" aria-pressed="${activeView === view}">${esc(t(view === "profile" ? "places.stateProfileTab" : "places.stateStoryTab"))}</button>`)}
  </div>`;
}

export function payAxis(axisTop: number, t = bmT): string {
  return `<div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
    ${payTicks(payTickValues(axisTop), axisTop, thousands)}
    <span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">${esc(t("places.axis"))}</span>
  </div>`;
}

export function modelGap(states: readonly Pick<StoryStateRecord, "name" | "ccdfModelStatus">[], t: BmTranslator): string {
  const gaps = states.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.name);
  if (!gaps.length) return "";
  const key = gaps.length > 1 ? "programs.ccdfModelGapMulti" : "programs.ccdfModelGap";
  return `<p class="bm-notice">${esc(t(key, { state: listOf(gaps) }))}</p>`;
}

function ending(s: StoryStateRecord, t: BmTranslator) {
  return renderMessage(endingWords(s), t);
}

// Plot all 51 tiles on the same horizontal x-scale (the shared baseline axisTop)
// so AK and HI are never visually compressed against contiguous states.
export function mapCommonAxisTop(vm: StoryViewModel): number {
  return Math.min(...vm.allStates.map(s => s.axisTop));
}

export function mapSeries(vm: StoryViewModel, t: BmTranslator = bmT) {
  const { benefit } = vm;
  const scaleTop = mapCommonAxisTop(vm);
  const values = vm.allStates.map(s => {
    const end = lastIndexMatching(s.points, p => p.earnings <= scaleTop) + 1;
    return benefit === "childcare" ? s.help.covered.slice(0, end) : s.series?.annual.slice(0, end).map(perMonth) ?? [];
  });
  const high = Math.max(1, ...values.map(row => Math.max(...row)));
  const low = Math.min(0, ...values.map(row => Math.min(...row)));
  const cutoff = (n: number | null, s: StoryStateRecord) =>
    n === null ? t("places.none") : thousands(n) + (n === s.axisTop ? "+" : "");
  return new Map(vm.allStates.map((s, i) => {
    const shares = values[i].map(v => (v - low) / (high - low));
    let value: string, basic = "", second = "";
    switch (benefit) {
      case "all": value = money(s.rankValue!); break;
      case "childcare": value = cutoff(s.help.lastAnnual, s); break;
      case "medicaid":
        value = cutoff(lastPay(s.coverage.adults), s);
        if (s.coverage.basic.length) basic = t("places.basicShort") + " " + cutoff(lastPay(s.coverage.basic), s);
        if (hasKids(vm)) second = cutoff(lastPay(s.coverage.kids), s);
        break;
      case "snap":
        value = cutoff(lastPay(s.series!.bands), s);
        if (s.snapLimit) second = s.snapLimit + "%";
        break;
      case "aca": {
        const { bands } = s.series!;
        value = bands.length ? thousands(bands[0].from) : t("places.none");
        second = bands.length ? cutoff(lastPay(bands), s) : "";
        break;
      }
      case "credits": value = money(s.series!.peakAnnual); second = money(perMonth(s.series!.peakAnnual)); break;
    }
    return [s.code, { value, basic, second, shares, scaleTop }];
  }));
}

export function helpPath(shares: readonly number[], x = 0, y = 0, width = 150, height = 100): string {
  const path = shares.map((share, i) => {
    if (share === shares[i - 1] && share === shares[i + 1]) return "";
    return `L${(x + i * width / (shares.length - 1)).toFixed(1)},${(y + (1 - share) * height).toFixed(1)}`;
  });
  return `M${x},${y + height}${path.join("")}V${y + height}Z`;
}

function helpShape(s: StoryStateRecord, shares: readonly number[], scaleTop = s.axisTop, vm?: StoryViewModel) {
  const cutoff = vm && vm.benefit !== "childcare" ? null : s.help.cutOffSoonerAnnual;
  const x = cutoff === null || cutoff > scaleTop ? null : onScale(cutoff, scaleTop) * 1.5;
  const extra = (vm?.benefit === "credits" || vm?.benefit === "aca") && s.series!.extraPeakAnnual > 0;
  const path = vm?.benefit === "medicaid" ? coverageShape(s.coverage, scaleTop, hasKids(vm))
    : `<path d="${helpPath(shares)}"${when(extra, ' fill="var(--bm-compare)"')}></path>`;
  return `<svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true">
    ${path}${when(x !== null, `<line class="bm-help-shape__mark" x1="${x}" x2="${x}" y1="0" y2="100"></line>`)}</svg>`;
}

export function mapNote(vm: StoryViewModel, t: BmTranslator) {
  if (vm.benefit === "credits") return t("places.creditsMap");
  const axisTop = money(mapCommonAxisTop(vm));
  if (vm.benefit === "all") return t("places.allMap", { axisTop, pay: money(vm.raise.range.to) });
  if (vm.benefit === "childcare") return t("places.findStateNote", { axisTop });
  return t(vm.benefit === "medicaid" && !hasKids(vm) ? "places.adultMap" : `places.${vm.benefit}Map`, { axisTop });
}

function tileWords(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  if (vm.benefit === "all") return t("places.tileMonthly", { state: s.name, amount: money(s.rankValue!), pay: money(vm.raise.range.to) });
  if (vm.benefit === "childcare") return t("places.tileCare", { state: s.name, ending: ending(s, t) });
  if (vm.benefit === "medicaid") return coverageSummary(vm, s, t);
  return [s.name, ...programFacts(vm, s, t)].join(" · ");
}

export function renderStateMap(vm: StoryViewModel, opts: { activeTileCode?: string; t?: BmTranslator } = {}): string {
  const { t = bmT, activeTileCode = TILE_ORDER[0] } = opts;
  const series = mapSeries(vm, t);
  const active = series.has(activeTileCode) ? activeTileCode : vm.allStates[0].code;
  const title = t(`places.${vm.benefit}MapTitle`);
  const tiles = each(vm.allStates, s => {
    const [row, col] = TILES[s.code], { shares, value, basic, second, scaleTop } = series.get(s.code)!;
    const code = vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap" ? s.code + "*" : s.code;
    const facts = tileWords(vm, s, t);
    // The income sentence already contains the exact amount. Other maps use
    // abbreviated cutoffs as well as the full ranges in the spoken description.
    const label = vm.benefit === "all" ? facts : [code, value, basic, second].filter(Boolean).join(" ") + ", " + facts;
    const marker = vm.benefit === "all"
      ? `<span class="places-postal" aria-hidden="true" data-code="${esc(code)}"></span>` : esc(code);
    return `<button class="bm-map__tile" type="button" data-state="${esc(s.code)}" aria-label="${esc(label)}" tabindex="${s.code === active ? 0 : -1}" style="--row:${row};--column:${col}">${marker} ${helpShape(s, shares, scaleTop, vm)}<span class="bm-map__value">${esc(value)}</span> ${when(basic, `<span class="bm-map__value places-bhp">${esc(basic)}</span>`)} ${when(second, `<span class="bm-map__value">${esc(second)}</span>`)}</button>`;
  });
  const howToRead = vm.benefit === "childcare" ? t("places.howToRead") + (vm.nationalCounts.cutOffSoonerCount ? " " + t("places.howToReadNewLimit") : "")
    : vm.benefit === "medicaid" ? t(hasKids(vm) ? "places.healthKey" : "places.adultKey") : "";
  const gapNote = vm.nationalCounts.entryGapCount ? t("places.careFooting", {
    total: vm.nationalCounts.modeledJurisdictions,
    states: listOfItems(vm.allStates.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code)),
  }) : "";
  return `<figure class="bm-card"><figcaption class="bm-card__header"><h2 class="bm-card__title">${esc(title)}</h2>
    <p class="bm-card__note">${esc(mapNote(vm, t))}</p></figcaption>
    <div class="bm-card__body">
    <div class="bm-frame"><div class="bm-map" id="map" role="group" aria-label="${esc(title)}">${tiles}</div></div>
    ${when(howToRead, `<p class="places-map-key">${esc(howToRead)}</p>`)}
    ${when(gapNote, `<p class="bm-caption">${esc(gapNote)}</p>`)}
    <p class="bm-caption">${esc(t("places.mapCaption"))} ${esc(rulesLine(vm.provenance, t))}</p></div></figure>`;
}

export function renderAnchorWays(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const series = mapSeries(vm, t);
  return card(t("places.fourWaysTitle"), `<div class="bm-card__body"><ul class="bm-help-shapes" role="list">${each(vm.anchors, ({ role, state, label }) => {
    const { shares, scaleTop } = series.get(state.code)!;
    let words: string;
    if (vm.benefit === "childcare") {
      const end = role === "fades" && state.help.ending === "lasts"
        ? t("places.endingWords.lastsGradual", { axisTop: money(state.axisTop) }) : ending(state, t);
      words = t("places.example", { state: state.name, ending: end });
    } else words = exampleWords(vm, { state, role, label }, t);
    return `<li class="bm-help-shapes__item">${helpShape(state, shares, scaleTop, vm)}<p><strong>${esc(renderMessage(label, t))}.</strong> ${esc(words)}</p></li>`;
  })}</ul></div>`);
}

function billingNote({ shown, mode }: StoryViewModel, t: BmTranslator) {
  if (mode === "country") return t("places.careModel");
  const [a, b] = shown;
  const firstBarred = ccdfBarsBalanceBilling(a.code);
  if (mode === "single") return t(firstBarred ? "places.careBarred" : "places.careAllowed", { state: a.name });
  if (firstBarred === ccdfBarsBalanceBilling(b.code)) {
    return t(firstBarred ? "places.careBothBarred" : "places.careBothAllowed", { first: a.name, second: b.name });
  }
  return t("places.careMixed", { barred: firstBarred ? a.name : b.name, other: firstBarred ? b.name : a.name });
}

export function renderWhatToKnow(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (vm.mode !== "country") {
    if (!vm.countsCare) return "";
    const notes = [billingNote(vm, t), t("places.careAccess", {
      health: vm.benefit === "all" ? "yes" : "no",
      entryGap: vm.shown.some(s => s.ccdfModelStatus === "entry_only_model_gap") ? "yes" : "no",
    })];
    return card(t("places.whatToKnowTitle"), `<div class="bm-card__body">${each(notes, note => `<p>${esc(note)}</p>`)}</div>`);
  }
  const n = vm.nationalCounts;
  const care = vm.benefit === "childcare";
  const firstNote = care
    ? t("places.coverageSplitAtPay", { pay: money(STORY_COMPARE_PAY), count: n.mostlyCoveredAtComparePay,
      partly: n.partlyCoveredAtComparePay, ended: n.endedByComparePay, total: n.modeledJurisdictions })
    : vm.benefit === "all" ? t("places.dropCount", { count: n.over1000DropCount, total: n.modeledJurisdictions })
    : programNote(vm, t);
  return card(t("places.whatToKnowTitle"), `<div class="bm-card__body">
    <p>${esc(firstNote)}</p>
    ${when(vm.countsCare, `<p>${esc(billingNote(vm, t))}</p>`)}
    ${when(vm.benefit === "all", `<p>${esc(t(keptMethodKey(vm.familyId)))}</p>`)}
    <p>${when(vm.benefit === "all" && !vm.countsCare, esc(scopeAssumptions(vm, t)) + " ")}${esc(t("places.largestCountyNote"))}</p>
  </div>`);
}

export function raiseScale(rows: StoryViewModel["raise"]["rows"]) {
  const amounts = rows.flatMap(r => [r.beforeMonthly, r.afterMonthly]);
  const low = Math.floor(Math.min(...amounts) / 500) * 500, span = Math.max(...amounts) - low;
  return (value: number) => (value - low) / (span || 1);
}

function raiseScaleTicks(rows: StoryViewModel["raise"]["rows"]): readonly { value: number; pct: number }[] {
  const amounts = rows.flatMap(r => [r.beforeMonthly, r.afterMonthly]);
  const low = Math.floor(Math.min(...amounts) / 500) * 500;
  const high = Math.max(...amounts);
  const span = high - low;
  if (span <= 0) return [];
  const step = span > 3500 ? 2000 : span > 1200 ? 1000 : 500;
  const ticks: { value: number; pct: number }[] = [];
  const first = Math.ceil(low / step) * step;
  for (let v = first; v <= high; v += step) {
    ticks.push({ value: v, pct: +((v - low) / span * 100).toFixed(2) });
  }
  return ticks;
}

export function centsExample({ moreOnFewerCents: pair }: StoryViewModel["raise"], t = bmT) {
  if (!pair) return "";
  const { better: a, steepest: b } = pair;
  return t("places.exampleShare", {
    first: a.name, second: b.name, a: money(a.afterMonthly), b: money(b.afterMonthly),
    rateA: formatOfADollar(a.shareOfExtraDollar), rateB: formatOfADollar(b.shareOfExtraDollar),
  });
}

export function renderRaiseDotPlot(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (vm.benefit !== "all") return renderRanking(vm, t);
  const { rows, range: { from, to } } = vm.raise;
  const title = renderMessage(vm.raise.title, t), detail = renderMessage(vm.raise.detail, t);
  const example = centsExample(vm.raise, t);
  const scale = raiseScale(rows);
  const ticks = raiseScaleTicks(rows);
  const tickLabel = (v: number) => v % 1000 === 0 ? thousands(v) : money(v);
  const tickRow = (extraClass = "") => ticks.length
    ? `<div class="places-gains-axis${extraClass}" aria-hidden="true"><span></span><span class="places-gains-axis__track">${each(ticks, tk =>
      `<span class="places-gains-axis__tick" style="left:${tk.pct}%">${esc(tickLabel(tk.value))}</span>`)}</span><span></span><span></span></div>`
    : "";
  const trackGuides = ticks.length
    ? ticks.map(tk => `<span class="places-gains__guide" style="left:${tk.pct}%"></span>`).join("")
    : "";
  const pos = (n: number) => (scale(n) * 100).toFixed(2);
  const pays = Array.from({ length: Math.floor(vm.chartAxisTop / 10_000) }, (_, i) => (i + 1) * 10_000);
  const options = (choices: number[], selected: number) => each(choices, pay =>
    `<option value="${pay}"${when(pay === selected, " selected")}>${esc(money(pay))}</option>`);
  const gapCodes = vm.countsCare
    ? new Set(vm.allStates.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code))
    : new Set<string>();
  const gapNote = gapCodes.size ? " " + t("places.entryGapFootnote") : "";
  const label = [title, t("places.raiseSummary"), ...rows.map(r =>
    `${r.name}, ${money(r.beforeMonthly)}, ${money(r.afterMonthly)}, ${formatOfADollar(r.shareOfExtraDollar)}`)].join(" ");
  return `<section class="bm-card" id="raise"><header class="bm-card__header"><h2 class="bm-card__title">${esc(title)}</h2>
    <div class="bm-row"><label class="bm-field">${forScreenReaders(t("places.payNow"))}<select class="bm-field__input" id="raise-from">${options(pays.slice(0, -1), from)}</select></label>
    <span>${esc(t("places.to"))}</span><label class="bm-field">${forScreenReaders(t("places.payAfter"))}<select class="bm-field__input" id="raise-to">${options(pays.filter(p => p > from), to)}</select></label></div></header>
    <div class="bm-card__body"><p>${esc(detail)}</p>${when(example, `<p>${esc(example)}</p>`)}
    <div class="bm-frame"><p class="bm-gains__key" aria-hidden="true">
      <span><span class="bm-gains__dot"></span> ${esc(t("places.keptAt", { pay: money(from) }))}</span>
      <span><span class="bm-gains__dot bm-gains__dot--after"></span> ${esc(t("places.afterKey", { pay: money(to) }))}</span>
      <span>${esc(t("places.centsKey"))}</span><span class="bm-gains__row--loss"><span class="bm-gains__value">${esc(t("places.red"))}</span> ${esc(t("places.lossKey"))}</span>${when(gapCodes.size, `<span>${esc(t("places.entryGapLegend", { states: [...gapCodes].join(", ") }))}</span>`)}
    </p><div class="places-gains-axes" aria-hidden="true">${tickRow()}${tickRow(" places-gains-axis--second")}</div>
    <div class="bm-gains" id="raise-bars" role="img" aria-label="${esc(label)}">${each(rows, r =>
      `<span class="bm-gains__row${when(r.isLoss, " bm-gains__row--loss")}" data-state="${esc(r.code)}" style="--from:${pos(r.beforeMonthly)};--to:${pos(r.afterMonthly)}"><span>${esc(r.name)}${when(gapCodes.has(r.code), "*")}</span><span class="bm-gains__track">${trackGuides}<span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">${esc(money(r.afterMonthly))}</span><span class="bm-gains__value">${esc(formatOfADollar(r.shareOfExtraDollar))}</span></span>`)}
    </div></div><p class="bm-caption">${esc(t("places.order"))} ${esc(familyLabel(vm.familyId, t))}. ${esc(t("places.largestCountyNote"))} ${esc(t(keptMethodKey(vm.familyId)))} ${esc(assumptions(vm.familyId, undefined, t))}${esc(gapNote)} ${esc(rulesLine(vm.provenance, t))}</p>
    <p><button class="bm-button" id="save-raise" type="button">${esc(t("places.saveRaise"))}</button></p></div></section>`;
}

type Point = [number, number];
function lineOf(state: StoryStateRecord, top: number, yOf: (n: number) => number): Point[] {
  return state.points.filter(p => p.earnings <= top).map((p, i) => [onScale(p.earnings, top), yOf(perMonth(state.series!.annual[i]))]);
}

export function renderSmallCurves(vm: StoryViewModel, hrefForStates: StoryRenderOptions["hrefForStates"], t: BmTranslator = bmT): string {
  const top = Math.max(...vm.allStates.map(s => s.axisTop));
  const scale = moneyScale(vm.allStates.flatMap(s => s.series!.annual.map(perMonth)), 0, 0);
  const items = each(vm.allStates, s => {
    const d = s.series!.drop;
    const href = cleanPlaces(hrefForStates([s.code]), [s.code], vm.familyId, vm.raise.range, vm.benefit);
    const words = d ? t("places.dropAt", { amount: signedMoney(-d.lossMonthly), pay: thousands(d.to) }) : t("places.noMonthlyDrop");
    return `<li><a class="bm-small-curve" href="${esc(href)}">
      <span class="bm-small-curve__name">${esc(s.name)}</span><span class="bm-small-curve__detail">${esc(words)}</span>
      <svg class="bm-small-curve__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">${d ? dropLine(d.to, top) : ""}<path class="bm-chart__line" d="${linePath(lineOf(s, top, scale.yOf))}"></path></svg></a></li>`;
  });
  return `<p>${esc(t("places.curvesNote", { top: money(top), measure: chartTitle(vm, t) }))}</p><ul class="bm-small-curves" role="list">${items}</ul>`;
}

function table(title: string, headings: string[], rows: string): string {
  return `<div class="bm-table-scroll"${scrollRegion(title)}><table class="bm-table">
    <caption class="bm-sr-only">${esc(title)}</caption><thead><tr>${each(headings, heading => `<th scope="col">${esc(heading)}</th>`)}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

export function renderEveryStateTable(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (vm.benefit !== "all") {
    const title = t(`places.${vm.benefit}MapTitle`);
    return table(title, [t("places.state"), title], each(vm.allStates, s => {
      const facts = vm.benefit === "medicaid" ? [coverageStatus(s, t), ...healthFacts(vm, s, t).map(r => r.label + " " + r.value)]
        : programFacts(vm, s, t);
      if (vm.benefit === "childcare") facts.unshift(ending(s, t));
      return `<tr><th scope="row">${esc(s.name)}${when(vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap", "*")}<span class="bm-table__note">${esc(s.countyName)}</span></th>
        <td class="places-table-facts">${each(facts, fact => `<div>${esc(fact)}</div>`)}</td></tr>`;
    }));
  }
  const { from, to } = vm.raise.range;
  const raised = new Map(vm.raise.rows.map(row => [row.code, row]));
  const headings = [t("places.state"),
    t("places.keptAt", { pay: money(from) }), t("places.keptAt", { pay: money(to) }), t("places.keptPerDollar"), t("places.biggest")];
  return table(t("places.everyStateTableTitle"), headings, each(vm.allStates, s => {
    const r = raised.get(s.code)!, d = s.biggestDrop;
    return `<tr><th scope="row">${esc(s.name)}${when(vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap", "*")}<span class="bm-table__note">${esc(s.countyName)}</span></th>
      <td>${esc(money(r.beforeMonthly))}</td><td>${esc(money(r.afterMonthly))}</td><td>${esc(formatOfADollar(r.shareOfExtraDollar))}</td>
      <td>${d.lossMonthly ? `${esc(money(d.lossMonthly))}<span class="bm-table__note">${esc(money(d.toAnnual))} · ${esc(d.causeLabel)}</span>` : esc(t("places.none"))}</td></tr>`;
  }));
}

export function renderPayTable(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const [a, b] = vm.shown;
  const caption = chartTitle(vm, t);
  const coverage = vm.benefit === "medicaid";
  const withDiff = b && !coverage;
  const value = (s: StoryStateRecord, i: number) => {
    if (coverage) {
      const pay = s.points[i].earnings;
      return listOf(healthFacts(vm, s, t).filter(r => inBand(r.bands, pay)).map(r => r.label)) || t("places.none");
    }
    const amount = s.series!.annual[i];
    if (vm.benefit === "aca" && amount === 0) {
      const pay = s.points[i].earnings;
      const reason = inBand(s.coverage.gaps, pay) ? t("places.gapLabel") : publicPlanAt(s, pay, t);
      if (reason) return money(0) + " · " + reason;
    }
    return vm.benefit === "credits" ? t("places.bothAmounts", { annual: money(amount), monthly: money(perMonth(amount)) }) : money(perMonth(amount));
  };
  return table(caption, [t("places.yearly"), ...vm.shown.map(s => s.name), ...(withDiff ? [t("places.difference")] : [])],
    each(a.points.filter(p => p.earnings <= vm.chartAxisTop), (p, i) => {
      const amounts = each(vm.shown, s => `<td>${esc(value(s, i))}</td>`);
      let difference = "";
      if (withDiff) {
        const delta = perMonth(a.series!.annual[i]) - perMonth(b.series!.annual[i]);
        difference = `<td>${delta === 0 ? esc(t("places.same")) :
          `${esc(money(Math.abs(delta)))}<span class="bm-table__note">${esc(t("places.moreIn", { state: delta > 0 ? a.name : b.name }))}</span>`}</td>`;
      }
      return `<tr><th scope="row">${esc(money(p.earnings))}</th>${amounts}${difference}</tr>`;
    }));
}

export function chartTitle(vm: StoryViewModel, t: BmTranslator) {
  return t(vm.benefit === "medicaid" ? "places.coverageTitle" : `places.${vm.benefit}Chart`);
}

interface Box { left: number; right: number; top: number; bottom: number }
const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Try names above and below the lines in phone-sized space. Reserve the lead label first.
// If neither side is clear, the caption still identifies the line by name and stroke pattern.
export function layOut(vm: StoryViewModel, t = bmT) {
  const { shown, chartAxisTop: top, finding } = vm;
  const amounts = shown.flatMap(s => s.series!.annual.slice(0, lastIndexMatching(s.points, p => p.earnings <= top) + 1).map(perMonth));
  const scale = vm.benefit === "all" ? moneyScale(amounts, 7500) : moneyScale(amounts, 0, 0);
  const lines = shown.map(s => lineOf(s, top, scale.yOf));
  const drops = shown.map(s => s.series!.drop).map(d => d && d.to <= top ? onScale(d.to, top) : null);
  const obstacles: Box[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [left, a] = line[i - 1], [right, b] = line[i];
      obstacles.push({ left, right, top: Math.min(a, b), bottom: Math.max(a, b) });
    }
  }
  const clear = (b: Box) => b.top >= 0 && b.bottom <= 100 && b.left >= 0 && b.right <= 100 && !obstacles.some(o => meets(o, b));
  const position = shown.findIndex(s => s.code === finding.aheadCode);
  let lead = null;
  let behind: { x: number; y: number; position: number } | null = null;
  if (position >= 0) {
    const [x, y] = lines[position][lastIndexMatching(shown[position].points, p => p.earnings <= vm.raise.range.to)];
    const otherPos = shown.length === 2 ? (position === 0 ? 1 : 0) : -1;
    if (otherPos >= 0) {
      const [bx, by] = lines[otherPos][lastIndexMatching(shown[otherPos].points, p => p.earnings <= vm.raise.range.to)];
      behind = { x: bx, y: by, position: otherPos };
    }
    const said = t("places.more", { amount: money(finding.leadMonthly) }), width = said.length * 3.3 + 8;
    const left = x * (1 - width / 100);
    // Allow a little more clearance on a steep segment. If both sides are busy,
    // keep the annotation on the side that hides the least of the two curves.
    const candidates = [0, 6, 12].flatMap(gap => [false, true].map(below => {
      const at = y + (below ? gap : -gap);
      const box = { below, at, left, right: left + width, top: below ? at + 4 : at - 17, bottom: below ? at + 17 : at - 4 };
      const cost = obstacles.reduce((n, o) => n + (meets(o, box) ? Math.hypot(o.right - o.left, o.bottom - o.top) : 0), 0);
      return { ...box, cost: cost + gap / 10 };
    })).filter(b => b.top >= 0 && b.bottom <= 100);
    const box = candidates.sort((a, b) => a.cost - b.cost)[0];
    obstacles.push(box);
    lead = { x, y, position, said, below: box.below, at: box.at };
  }
  const dropObstacles: Box[] = drops.flatMap(x => x === null ? [] : [{ left: x - 1, right: x + 1, top: 0, bottom: 100 }]);
  const clearAll = (b: Box) => clear(b) && !dropObstacles.some(o => meets(o, b));
  const names = shown.length === 1 || vm.benefit !== "all" ? [] : shown.flatMap(({ name }, i) => {
    const line = lines[i], width = name.length * 3.6 + 5;
    for (const check of [clearAll, clear]) {
      for (let k = line.length - 2; k >= 1; k--) {
        const [x, y] = line[k];
        const box = [
          { pos: "above-left" as const, left: x - width, right: x, top: y - 14, bottom: y - 1 },
          { pos: "under-right" as const, left: x, right: x + width, top: y + 1, bottom: y + 14 },
          { pos: "under-left" as const, left: x - width, right: x, top: y + 2, bottom: y + 15 },
          { pos: "above-right" as const, left: x, right: x + width, top: y - 14, bottom: y - 1 },
        ].find(check);
        if (box) {
          obstacles.push(box);
          return [{ x, y, name, position: i, under: box.pos === "under-right", pos: box.pos }];
        }
      }
    }
    return [];
  });
  return { lines, scale, drops, lead, behind, names };
}

const lineColor = (i: number) => i ? "bm-line-two" : "bm-line-one";
export function dropSummary(s: StoryStateRecord, t = bmT, includeState = true): string {
  const d = s.biggestDrop;
  if (!d.lossMonthly) return t("places.noDrop", { state: s.name });
  const cause = d.causeLabel.replace(/ a month\b/gi, "/mo").replace(/ al mes\b/gi, "/mes");
  return includeState
    ? t("places.dropSummary", { state: s.name, pay: thousands(d.toAnnual), cause, loss: signedMoney(-d.lossMonthly) })
    : t("places.dropSummarySingle", { pay: thousands(d.toAnnual), cause, loss: signedMoney(-d.lossMonthly) });
}

export function renderStateChart(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (vm.benefit === "medicaid") return renderCoverage(vm, t);
  const { shown, chartAxisTop: top } = vm;
  const { lines, scale, drops, lead, behind, names } = layOut(vm, t);
  const pair = shown.length === 2;
  const stacked = vm.benefit !== "all" || pair && drops.some(x => x === null || x < 30 || x > 55);
  const labels = each(shown, (s, i) => {
    const x = drops[i] ?? 0;
    const before = !stacked && (pair ? (i === 0 ? x <= drops[1]! : x < drops[0]!) : x > 50);
    const text = vm.benefit === "all" ? dropSummary(s, t, pair) : s.name + " · " + programDrop(s, t);
    return `<p class="bm-chart__drop-label${when(before, " bm-chart__drop-label--before")} ${lineColor(i)}" style="--x:${stacked ? 0 : x}">${esc(text).replaceAll(" · ", stacked ? " · " : "<br>")}</p>`;
  });
  const connector = lead && behind
    ? `<line class="places-compare-gap" x1="${(lead.x * PLOT_BOX.width / 100).toFixed(1)}" y1="${(lead.y * PLOT_BOX.height / 100).toFixed(1)}" x2="${(behind.x * PLOT_BOX.width / 100).toFixed(1)}" y2="${(behind.y * PLOT_BOX.height / 100).toFixed(1)}"></line>`
    : "";
  const shapes = lines.map((line, i) =>
    (drops[i] === null ? "" : dropLine(shown[i].series!.drop!.to, top, " " + lineColor(i))) +
    `<path class="bm-chart__line${when(i, " bm-chart__line--compare")} ${lineColor(i)}" d="${linePath(line)}"></path>`).reverse().join("") + connector;
  const title = chartTitle(vm, t);
  const label = [title, t("places.axis"), money(top), ...shown.map(s =>
    vm.benefit === "all" ? dropSummary(s, t) : s.name + " " + programDrop(s, t))].join(". ");
  const behindPin = behind ? `<span class="bm-chart__dot ${lineColor(behind.position)}" style="--x:${behind.x};--y:${behind.y}"></span>` : "";
  const pin = lead ? `${behindPin}<span class="bm-chart__dot ${lineColor(lead.position)}" style="--x:${lead.x};--y:${lead.y}"></span>
    <span class="bm-chart__tag${when(lead.below, " bm-chart__tag--below")}" style="--x:${lead.x};--y:${lead.at}">${esc(lead.said)}</span>` : "";
  const key = vm.benefit === "all" ? t(keptMethodKey(vm.familyId))
    : vm.benefit === "childcare" ? t(shown.length === 1 ? "places.careChartSingle" : "places.careChartKey") : t(`places.${vm.benefit}Detail`);
  return `<figure class="bm-card bm-chart bm-chart--scaled bm-chart--tall">
    <figcaption class="bm-chart__caption"><h2 class="bm-card__title">${esc(title)}</h2>
    <p class="bm-chart__key">${esc(key)} ${pair ? esc(t("places.lines", { first: shown[0].name, second: shown[1].name })) : ""}</p></figcaption>
    <div class="bm-chart__drop-labels${when(stacked, " bm-chart__drop-labels--stacked")}" aria-hidden="true">${labels}</div>
    <div class="bm-chart__plot">${gridlines(scale, money)}${plotSvg(label, shapes)}
      <div aria-hidden="true">${each(names, n => {
        const cls = n.pos === "under-right" ? " bm-chart__name--under"
          : n.pos === "under-left" ? " places-chart__name--under-left"
          : n.pos === "above-right" ? " places-chart__name--above-right" : "";
        return `<span class="bm-chart__name${cls} ${lineColor(n.position)}" style="--x:${n.x};--y:${n.y}${when(n.pos.endsWith("left"), `;max-width:${n.x}%`)}">${esc(n.name)}</span>`;
      })}${pin}</div>
    </div>${payAxis(top, t)}
    <p class="bm-caption">${esc(shown.map(s => s.where).join(" · "))}. ${vm.countsCare ? "" : esc(scopeAssumptions(vm, t, pair ? undefined : shown[0])) + " "}${esc(rulesLine(vm.provenance, t))}</p>
    ${when(vm.countsCare, modelGap(shown, t))}</figure>`;
}

export function renderStateDrops(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (!vm.steps.length) return `<p>${esc(t("places.noLargeDrop"))}</p>`;
  return `<ul class="bm-drops" role="list">${each(vm.steps, d => {
    const pay = money(d.toAnnual), pos = vm.shown.findIndex(s => s.code === d.stateCode);
    const primary = d.causeMessage ? renderMessage(d.causeMessage, t) : d.causeLabel;
    const cause = d.causeMessage && d.secondaryCauseMessage
      ? `${primary} + ${renderMessage(d.secondaryCauseMessage, t)}`
      : primary;
    return `<li class="bm-drops__item"><span class="bm-drops__pay ${lineColor(pos)}">${vm.mode === "pair" ?
      `${esc(d.stateName)}<span class="bm-drops__yearly">${esc(pay)}</span>` : esc(pay)}</span>
      <span>${esc(cause)}. ${esc(t("places.loss", { amount: money(d.lossMonthly), pay: money(d.fromAnnual) }))}</span></li>`;
  })}</ul>`;
}

function stateDetails(vm: StoryViewModel, href: string, t: BmTranslator) {
  const actions = `<div class="bm-row places-no-print">${when(vm.mode === "single", `<button type="button" class="bm-button bm-button--text places-brief-link" data-open-profile="1">${esc(t("places.seeFullBrief", { state: vm.shown[0].name }))}</button>`)}<a class="bm-button" id="see-all" href="${esc(href)}">${esc(t("places.seeEveryState"))}</a></div>`;
  if (vm.benefit === "medicaid") return actions;
  if (vm.benefit !== "all") {
    const details = each(vm.shown, s => {
      const facts = programFacts(vm, s, t);
      if (vm.benefit === "childcare") {
        const last = s.help.lastAnnual;
        const firstPrivate = last === null ? undefined : s.points.find(p => p.earnings > last);
        if (vm.mode === "single" && ccdfBarsBalanceBilling(s.code) && firstPrivate?.childcareBill) {
          facts.splice(1, 0, t("places.careFullRate", {
            pay: money(firstPrivate.earnings), market: money(perMonth(firstPrivate.childcareBill)),
          }));
        }
        facts.unshift(t("places.careEnds", { ending: ending(s, t) }));
        if (s.help.cutOffSoonerAnnual !== null) facts.push(t("drops.newFamilyNote", { limit: money(s.help.cutOffSoonerAnnual) }));
      }
      return card(s.name, `<div class="bm-card__body">${each(facts, fact => `<p>${esc(fact)}</p>`)}</div>`);
    });
    return `<div class="bm-grid">${details}</div>${actions}`;
  }
  const singleCareNote = vm.mode === "single" && hasCare(vm.familyId) && vm.shown[0] ? (() => {
    const s = vm.shown[0];
    const p = s.points.find(pt => pt.earnings === vm.raise.range.to);
    if (!p?.childcareBill) return "";
    const { marketBill, cost, capMode } = careAtPay(s.code, p, archetypeSpousePay(archetypeById(vm.familyId)));
    return `<p>${esc(t("places.singleCareMarketAtPay", {
      pay: money(p.earnings), amount: money(cost), bill: money(marketBill), state: s.name, capMode,
    }))}</p>`;
  })() : "";
  const notes = singleCareNote + [vm.pairNotes?.whyAheadCare, vm.pairNotes?.changesOverAt?.message].map(m => m ? `<p>${esc(renderMessage(m, t))}</p>` : "").join("");
  const context = (vm.mode === "pair" ? `<p>${esc(renderMessage(vm.finding.detail, t))}</p>` : "") + notes;
  const help = context ? card(t("places.drivers"), `<div class="bm-card__body">${context}</div>`) : "";
  return `<div class="bm-grid">${help}${card(vm.mode === "pair" ? t("places.eachDrop") : t("drops.title"),
    `<div class="bm-card__body">${renderStateDrops(vm, t)}</div>`)}</div>${actions}`;
}

export function tryItBand(href: string, t: BmTranslator, family: string, states: readonly { code: string; name: string }[]) {
  const langParams = new URL(href, "https://example.invalid").searchParams;
  // Only the selected public preset supplies household details. Never copy incoming calculator answers.
  const links = states.length ? each(states, ({ code, name }, i) => {
    const target = buildTryItHref({ state: code, family, langParams });
    return `<a class="bm-button" id="to-calculator${i ? "-" + code : ""}" data-run-state="${esc(code)}" href="${esc(target)}">${esc(t("places.runState", { state: name }))}</a>`;
  }) : `<a class="bm-button" id="to-calculator" href="${esc(cleanTryIt(href))}">${esc(t("nav.tryWithYourPay"))}</a>`;
  return `<section class="bm-band bm-band--good bm-band--offer places-no-print"><div class="bm-band__body">
    <h2 class="bm-band__title">${esc(t("places.tryTitle"))}</h2><p>${esc(t(states.length ? "places.runSetup" : "places.trySubline"))}</p></div>
    <div class="bm-row">${links}</div></section>`;
}

export function renderTakeAway(country: boolean, t: BmTranslator, includePrint = false, isDc = false, benefit: PlacesBenefit = "all"): string {
  const first = includePrint
    ? explainedButton("print-profile", t(isDc ? "places.printProfileDc" : "places.printProfile"), t(isDc ? "places.printProfileNoteDc" : "places.printProfileNote"), "bm-button--primary")
    : explainedButton("save-image", t(country ? "places.saveMap" : "places.saveChart"), t("places.imageNote"), "bm-button--primary");
  return card(t("places.takeAwayTitle"), `<div class="bm-card__body"><div class="bm-grid places-takeaway-grid">
    ${first}
    ${explainedButton("cite", t("places.copyCitation"), t("places.citationNote"))}
    ${explainedButton("download", t("places.downloadData"), benefit !== "all" ? t("places.programCsv", { program: benefitName(benefit, t) }) : country ? t("places.countryCsv") : t("places.stateCsv"))}
    </div></div>`, { className: "places-no-print" });
}

export function renderStoryMain(vm: StoryViewModel, opts: StoryRenderOptions): string {
  const { t = bmT, activeTileCode, hrefForStates, versionLagNote } = opts;
  const country = vm.mode === "country";
  const pages = country ? `<div class="places-columns places-columns--map">${renderStateMap(vm, { activeTileCode, t })}
    <div class="bm-stack">${renderAnchorWays(vm, t)}${renderWhatToKnow(vm, t)}</div></div>${renderRaiseDotPlot(vm, t)}` :
    renderStateChart(vm, t) + renderWhatToKnow(vm, t) +
    stateDetails(vm, cleanPlaces(hrefForStates([]), [], vm.familyId, vm.raise.range, vm.benefit), t);
  const take = renderTakeAway(country, t, false, false, vm.benefit);
  const tables = country ? disclosure("every-state", t("places.everyStateTableTitle"), renderEveryStateTable(vm, t)) +
    (vm.benefit === "medicaid" ? "" : disclosure("every-curve", t("places.everyCurveTitle"), renderSmallCurves(vm, hrefForStates, t))) :
    disclosure("by-pay", t("places.byPay"), `<div class="places-figures">${renderPayTable(vm, t)}</div>`);
  const keptKey = keptMethodKey(vm.familyId);
  const method = disclosure("story-method", t("method.title"), `<p>${esc(rulesLine(vm.provenance, t))} ${esc(t("method.gridStep"))}</p>
    <p>${vm.benefit === "all" ? esc(t(keptKey) + " " + t("method.taxCredits")) : esc(programAssumptions(vm, t))}</p>${when(vm.countsCare && !vm.shown.some(s => s.ccdfModelStatus === "entry_only_model_gap"), `<p>${esc(t("method.careLimit"))}</p>`)}
    ${when(country && vm.benefit === "all", `<button class="bm-button" type="button" id="download-sweep">${esc(t("places.sweep"))}</button>`)}`);
  const lag = versionLagNote ? `<p class="bm-caption places-lag-note" role="note">${esc(versionLagNote)}</p>` : "";
  const titleText = renderMessage(vm.finding.title, t);
  const detailText = vm.benefit === "all" && vm.mode === "pair" ? "" : renderMessage(vm.finding.detail, t);
  const secondPay = archetypeSpousePay(archetypeById(vm.familyId));
  const showSingleCounty = vm.mode === "single" && !!vm.shown[0]?.where &&
    !titleText.includes(vm.shown[0].where) && !detailText.includes(vm.shown[0].where);
  return `<div class="bm-page__main">
    ${vm.mode === "single" ? renderViewTabs(opts.activeView ?? "overview", t) : ""}
    <div class="places-finding${when(country, " places-national")}"><h1 class="bm-page-title">${esc(titleText)}</h1>
      ${when(detailText, `<p class="places-summary">${esc(detailText)}</p>`)}
      ${when(secondPay || showSingleCounty, `<p class="bm-caption">${esc([
        secondPay && t("places.secondPay", { pay: money(secondPay) }),
        showSingleCounty && t("places.singleCounty", { where: vm.shown[0]?.where ?? "" }),
      ].filter(Boolean).join(" · "))}</p>`)}
      ${when(vm.mode === "single" && vm.shown[0], `<p class="places-no-print places-brief-bar"><button type="button" class="bm-button bm-button--text places-brief-link places-brief-top-link" data-open-profile="1">${esc(opts.briefTeaser || t(vm.shown[0]?.code === "DC" ? "places.seeFullBriefActionDc" : "places.seeFullBriefAction", { state: vm.shown[0]?.name ?? "" }))}</button>${when(opts.briefTeaserMeta, `<span class="places-brief-meta">${esc(opts.briefTeaserMeta ?? "")}</span>`)}</p>`)}${lag}</div>
    ${pages}${tryItBand(opts.tryItHref, t, vm.familyId, vm.shown)}${take}<div>${tables}${method}</div></div>`;
}
