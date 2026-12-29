import { archetypeById, archetypeSpousePay, CASH_PROGRAMS } from "@hotgap/core";
import { bmT, fill, locale } from "../../lib/copy.js";
import { listOf, money, signedMoney, tickMoney } from "../../lib/format.js";
import {
  buildPlacesHref, buildTryItHref, creditsOf, english, formatOfADollar, lastIndexMatching, perMonth,
  renderMessage, STORY_COMPARE_PAY, totalCredits, type BmTranslator, type StoryStateRecord, type StoryViewModel,
} from "../model/index.js";
import {
  card, disclosure, dropLine, each, esc, explainedButton, forScreenReaders, gridlines, linePath,
  moneyScale, onScale, payTicks, payTickValues, plotSvg, scrollRegion, when,
} from "../shared/html.js";
import { TILES, TILE_ORDER } from "./tiles.js";

export interface StoryRenderOptions {
  hrefForStates: (codes: readonly string[]) => string;
  tryItHref: string;
  activeView?: "overview" | "profile";
  activeTileCode?: string;
  t?: BmTranslator;
}

export const thousands = (pay: number) => tickMoney(pay, "year");
export const hasCare = (familyId: string) => {
  const a = archetypeById(familyId);
  return a.childAges.length > 0 && (!a.married || a.spouseWorks) && a.subsidy !== false;
};

export function familyLabel(familyId: string, t: BmTranslator = bmT): string {
  const a = archetypeById(familyId);
  const spanish = locale() === "es-US";
  const couple = spanish ? (a.spouseWorks ? "2 adultos, ambos trabajan" : "2 adultos, uno trabaja")
    : (a.spouseWorks ? "2 adults, both working" : "2 adults, one working");
  const children = fill(spanish ? "{n, plural, =0 {sin hijos} one {1 hijo de {ages} años} other {# hijos de {ages} años}}"
    : "{n, plural, =0 {no children} one {1 child aged {ages}} other {# children aged {ages}}}",
    { n: a.childAges.length, ages: listOf(a.childAges.map(String)) });
  const extras = a.subsidy === false ? [spanish ? "sin ayuda para el cuidado infantil" : "no child care help"] : [];
  return [a.married ? couple : t("setup.oneAdult"), children, ...extras].join(", ");
}

export function assumptions(familyId: string, status?: StoryStateRecord["ccdfModelStatus"], t: BmTranslator = bmT): string {
  const family = archetypeById(familyId);
  const pay = family.spouseWorks ? `One adult earns ${money(archetypeSpousePay(family))} a year while the other’s pay changes. ` : "";
  if (!hasCare(familyId)) return pay + "No child care help or health plan through work is counted.";
  if (status === "entry_only_model_gap") return pay + "Uses the child care limit for new families. Assumes no health plan through work.";
  return pay + t("method.assumes");
}

export function rulesLine(meta: { rulesDate: string; modelVersion: string | null }, t: BmTranslator = bmT) {
  const { rulesDate: date, modelVersion: version } = meta;
  return version ? t("footer.rules", { date, version }) : t("footer.rulesUnversioned", { date });
}

/** A direct state link only loads that state's data. Its raise cannot describe a national median. */
export function publicStory(vm: StoryViewModel, t: BmTranslator = bmT): StoryViewModel {
  const { shown, familyId, provenance, raise } = vm;
  const finding = { ...vm.finding };
  if (vm.mode === "single" && !hasCare(familyId)) {
    const r = raise.rows.find(row => row.code === shown[0].code)!;
    finding.title = finding.detail;
    const change = r.afterMonthly - r.beforeMonthly;
    const amount = change ? `${money(Math.abs(change))} ${change < 0 ? "less" : "more"}` : "the same amount";
    finding.detail = english(`When pay rises from ${money(raise.range.from)} to ${money(raise.range.to)} a year, the family keeps ${amount} each month.`);
  }
  const title = renderMessage(finding.title, t);
  const where = shown.length ? listOf(shown.map(s => s.where)) : "Each state’s largest county";
  const citationText = [t("brand.name") + ".", title, ...(title.includes(where) ? [] : [where + "."]), familyLabel(familyId, t) + ".",
    assumptions(familyId, shown.length === 1 ? shown[0].ccdfModelStatus : undefined, t), rulesLine(provenance, t), provenance.canonicalHref].join(" ");
  return { ...vm, finding, provenance: { ...provenance, citationText } };
}

// Even caller-supplied links are rebuilt. In particular, the calculator's family shortcut expands to personal flags.
export function cleanTryIt(href: string): string {
  const langParams = new URL(href, "https://example.invalid").searchParams;
  return buildTryItHref({ state: langParams.get("state") ?? undefined, langParams });
}

export function cleanPlaces(href: string, states: readonly string[], family: string, raise: StoryViewModel["raise"]["range"]): string {
  const params = new URL(href, "https://example.invalid").searchParams;
  return buildPlacesHref({ states, family, raise, view: "overview" }, params);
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
  tryItHref: string;
  t?: BmTranslator;
}): string {
  const { states, families, selectedCodes: [first, second], selectedFamily, t = bmT } = opts;
  const compare = t("places.secondStateNone");
  return `<div class="bm-row">
    <label class="bm-field">${forScreenReaders(t("places.findStateTitle"))}<select class="bm-field__input" id="first-state">${renderStateOptions(states, t("places.firstStateNone"), first)}</select></label>
    <label class="bm-field" id="beside"${when(!first, " hidden")}>${forScreenReaders(compare)}<select class="bm-field__input" id="second-state">${renderStateOptions(states.filter(s => s.code !== first), compare, second)}</select></label>
    <label class="bm-field places-family">${forScreenReaders("Family")}<select class="bm-field__input" id="family-select">${renderFamilyOptions(families, selectedFamily)}</select></label>
  </div><a class="bm-button places-try" id="try-it" href="${esc(cleanTryIt(opts.tryItHref))}">${esc(t("nav.tryWithYourPay"))}</a>`;
}

export function renderViewTabs(activeView: "overview" | "profile", t: BmTranslator = bmT): string {
  return `<div class="bm-row places-no-print" role="group" aria-label="${esc(t("nav.byState"))}">
    ${each(["overview", "profile"], view => `<button type="button" class="bm-pill bm-pill--view" data-places-view="${view}" aria-pressed="${activeView === view}">${esc(t(view === "profile" ? "places.stateProfileTab" : "places.stateStoryTab"))}</button>`)}
  </div>`;
}

export function payAxis(axisTop: number): string {
  return `<div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
    ${payTicks(payTickValues(axisTop), axisTop, thousands)}
    <span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">yearly pay</span>
  </div>`;
}

export function modelGap(states: readonly Pick<StoryStateRecord, "name" | "ccdfModelStatus">[], t: BmTranslator): string {
  const gaps = states.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.name);
  return gaps.length ? `<p class="bm-notice">${esc(t("programs.ccdfModelGap", { state: listOf(gaps) }))}</p>` : "";
}

function ending(s: StoryStateRecord, t: BmTranslator) {
  const { ending, endsAnnual } = s.help;
  if (endsAnnual === 0) return "No child care help counted";
  return endsAnnual === null ? t("places.endingWords.lasts", { axisTop: money(s.axisTop) })
    : t("places.endingWords." + ending, { ends: money(endsAnnual) });
}

// Households without a subsidy use the same cash and credit series as the model's four examples.
export function mapSeries(vm: StoryViewModel) {
  const care = hasCare(vm.familyId);
  const series = vm.allStates.map(s => care ? s.help.covered : s.points.map(p =>
    perMonth(CASH_PROGRAMS.reduce((sum, id) => sum + (p.programs[id] ?? 0), (p.otherBenefits ?? 0) + totalCredits(creditsOf(p))))));
  const maximum = care ? 1 : Math.max(1, ...series.map(values => Math.max(...values)));
  return new Map(vm.allStates.map((s, i) => {
    const values = series[i];
    const atPay = values[s.points.findIndex(p => p.earnings === STORY_COMPARE_PAY)];
    const value = care ? (s.help.endsAnnual === null ? thousands(s.axisTop) + "+" : thousands(s.help.endsAnnual)) : money(atPay);
    return [s.code, { value, shares: care ? values : values.map(v => v / maximum) }];
  }));
}

export function helpPath(shares: readonly number[], x = 0, y = 0, width = 150, height = 100): string {
  const path = shares.map((share, i) => {
    if (share === shares[i - 1] && share === shares[i + 1]) return "";
    return `L${(x + i * width / (shares.length - 1)).toFixed(1)},${(y + (1 - share) * height).toFixed(1)}`;
  });
  return `M${x},${y + height}${path.join("")}V${y + height}Z`;
}

function helpShape(s: StoryStateRecord, shares: readonly number[]) {
  const cutoff = s.help.cutOffSoonerAnnual;
  const x = cutoff === null ? null : onScale(cutoff, s.axisTop) * 1.5;
  return `<svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true">
    <path d="${helpPath(shares)}"></path>${when(x !== null, `<line class="bm-help-shape__mark" x1="${x}" x2="${x}" y1="0" y2="100"></line>`)}</svg>`;
}

export function mapNote(vm: StoryViewModel, t: BmTranslator) {
  if (!hasCare(vm.familyId)) return `Benefits and refundable credits as pay rises. Each number shows monthly help at ${money(STORY_COMPARE_PAY)} a year.`;
  const tops = [...new Set(vm.allStates.map(s => s.axisTop))].sort((a, b) => a - b);
  const extra = tops.slice(1).map(top => {
    const names = vm.allStates.filter(s => s.axisTop === top).map(s => s.name);
    return `${listOf(names)} ${money(top)}`;
  });
  return [t("places.findStateNote", { axisTop: money(tops[0]) }), ...extra].join(" · ");
}

export function renderStateMap(vm: StoryViewModel, opts: { activeTileCode?: string; t?: BmTranslator } = {}): string {
  const { t = bmT, activeTileCode = TILE_ORDER[0] } = opts;
  const series = mapSeries(vm);
  const active = series.has(activeTileCode) ? activeTileCode : vm.allStates[0].code;
  const title = t("places.findStateTitle");
  const care = hasCare(vm.familyId);
  const tiles = each(vm.allStates, s => {
    const [row, col] = TILES[s.code], { shares, value } = series.get(s.code)!;
    const label = care ? `${s.name}, child care help ${ending(s, t)}` : `${s.name}, ${value} a month at ${money(STORY_COMPARE_PAY)}`;
    return `<button class="bm-map__tile" type="button" data-state="${esc(s.code)}" aria-label="${esc(label)}" tabindex="${s.code === active ? 0 : -1}" style="--row:${row};--column:${col}">${esc(s.code)}${helpShape(s, shares)}<span class="bm-map__value">${esc(value)}</span></button>`;
  });
  return `<figure class="bm-card"><figcaption class="bm-card__header"><h2 class="bm-card__title">${esc(title)}</h2>
    <p class="bm-card__note">${esc(mapNote(vm, t))}</p></figcaption>
    <div class="bm-card__body"><div class="bm-frame"><div class="bm-map" id="map" role="group" aria-label="${esc(title)}">${tiles}</div></div>
    ${when(care, `<p>${esc(t("places.howToRead"))}</p>`)}
    <p class="bm-caption">Each state’s largest county. Choose a square to see how much the family keeps. ${esc(rulesLine(vm.provenance, t))}</p></div></figure>`;
}

export function renderAnchorWays(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const series = mapSeries(vm);
  return card(t("places.fourWaysTitle"), `<div class="bm-card__body"><ul class="bm-help-shapes" role="list">${each(vm.anchors, ({ state, label }) => {
    const { shares, value } = series.get(state.code)!;
    const words = hasCare(vm.familyId) ? `In ${state.name} it ${ending(state, t)}.` : `${state.name}, ${value} a month at ${money(STORY_COMPARE_PAY)}.`;
    return `<li class="bm-help-shapes__item">${helpShape(state, shares)}<p><strong>${esc(renderMessage(label, t))}.</strong> ${esc(words)}</p></li>`;
  })}</ul></div>`);
}

export function renderWhatToKnow(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const n = vm.nationalCounts;
  return card(t("places.whatToKnowTitle"), `<div class="bm-card__body">
    <p><strong>A bigger drop can mean there was more help to lose.</strong> A raise of $1,000 a year costs this family over $1,000 a month in ${n.over1000DropCount} of ${n.totalJurisdictions} places.</p>
    ${when(hasCare(vm.familyId), `<p>In ${n.biggestDropFromCare} places, losing child care help causes the biggest drop.</p>`)}
    <p>${esc(assumptions(vm.familyId, undefined, t))}</p>${when(hasCare(vm.familyId), modelGap(vm.allStates, t))}
  </div>`);
}

export function raiseScale(rows: StoryViewModel["raise"]["rows"]) {
  const amounts = rows.flatMap(r => [r.beforeMonthly, r.afterMonthly]);
  const low = Math.floor(Math.min(...amounts) / 500) * 500, span = Math.max(...amounts) - low;
  return (value: number) => (value - low) / (span || 1);
}

export function centsExample({ moreOnFewerCents: pair }: StoryViewModel["raise"]) {
  if (!pair) return "";
  const { better: a, steepest: b } = pair;
  return `The family keeps more at both pays in ${a.name}, even though it keeps less of each extra dollar. After the raise, that’s ${money(a.afterMonthly)} a month in ${a.name} (${formatOfADollar(a.shareOfExtraDollar)} per dollar) and ${money(b.afterMonthly)} a month in ${b.name} (${formatOfADollar(b.shareOfExtraDollar)} per dollar).`;
}

export function renderRaiseDotPlot(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const { rows, range: { from, to } } = vm.raise;
  const title = renderMessage(vm.raise.title, t), detail = renderMessage(vm.raise.detail, t);
  const example = centsExample(vm.raise);
  const scale = raiseScale(rows);
  const pos = (n: number) => (scale(n) * 100).toFixed(2);
  const pays = Array.from({ length: Math.floor(vm.chartAxisTop / 10_000) }, (_, i) => (i + 1) * 10_000);
  const options = (choices: number[], selected: number) => each(choices, pay =>
    `<option value="${pay}"${when(pay === selected, " selected")}>${esc(money(pay))}</option>`);
  const label = [title, "Monthly amounts before and after, then the share kept per extra dollar.", ...rows.map(r =>
    `${r.name}, ${money(r.beforeMonthly)}, ${money(r.afterMonthly)}, ${formatOfADollar(r.shareOfExtraDollar)}`)].join(" ");
  return `<section class="bm-card" id="raise"><header class="bm-card__header"><h2 class="bm-card__title">${esc(title)}</h2>
    <div class="bm-row"><label class="bm-field">${forScreenReaders("Pay now")}<select class="bm-field__input" id="raise-from">${options(pays.slice(0, -1), from)}</select></label>
    <span>to</span><label class="bm-field">${forScreenReaders("Pay after the raise")}<select class="bm-field__input" id="raise-to">${options(pays.filter(p => p > from), to)}</select></label></div></header>
    <div class="bm-card__body"><p>${esc(detail)}</p>${when(example, `<p>${esc(example)}</p>`)}
    <div class="bm-frame"><p class="bm-gains__key" aria-hidden="true">
      <span><span class="bm-gains__dot"></span> Kept a month at ${esc(money(from))}</span>
      <span><span class="bm-gains__dot bm-gains__dot--after"></span> At ${esc(money(to))}, then that amount</span>
      <span>¢ kept per extra dollar</span><span class="bm-gains__row--loss"><span class="bm-gains__value">Red</span> means less than before</span>
    </p><div class="bm-gains" id="raise-bars" role="img" aria-label="${esc(label)}">${each(rows, r =>
      `<span class="bm-gains__row${when(r.isLoss, " bm-gains__row--loss")}" data-state="${esc(r.code)}" style="--from:${pos(r.beforeMonthly)};--to:${pos(r.afterMonthly)}"><span>${esc(r.name)}</span><span class="bm-gains__track"><span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">${esc(money(r.afterMonthly))}</span><span class="bm-gains__value">${esc(formatOfADollar(r.shareOfExtraDollar))}</span></span>`)}
    </div></div><p class="bm-caption">The highest monthly amount after the raise comes first. ${esc(t("method.kept"))} ${esc(rulesLine(vm.provenance, t))}</p>
    <p><button class="bm-button" id="save-raise" type="button">${esc(t("places.saveRaise"))}</button></p></div></section>`;
}

type Point = [number, number];
function lineOf(state: StoryStateRecord, top: number, yOf: (n: number) => number): Point[] {
  return state.points.filter(p => p.earnings <= top).map(p => [onScale(p.earnings, top), yOf(perMonth(p.netIncome))]);
}

export function renderSmallCurves(vm: StoryViewModel, hrefForStates: StoryRenderOptions["hrefForStates"], t: BmTranslator = bmT): string {
  const top = Math.max(...vm.allStates.map(s => s.axisTop));
  const scale = moneyScale(vm.allStates.flatMap(s => s.points.map(p => perMonth(p.netIncome))));
  const items = each(vm.allStates, s => {
    const d = s.biggestDrop;
    const href = cleanPlaces(hrefForStates([s.code]), [s.code], vm.familyId, vm.raise.range);
    const words = d.lossMonthly ? `${signedMoney(-d.lossMonthly)} at ${thousands(d.toAnnual)}` : t("programs.nothingNow");
    return `<li><a class="bm-small-curve" href="${esc(href)}">
      <span class="bm-small-curve__name">${esc(s.name)}</span><span class="bm-small-curve__detail">${esc(words)}</span>
      <svg class="bm-small-curve__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">${when(d.lossMonthly, dropLine(d.toAnnual, top))}<path class="bm-chart__line" d="${linePath(lineOf(s, top, scale.yOf))}"></path></svg></a></li>`;
  });
  return `<p>Monthly money kept as yearly pay rises to ${esc(money(top))}. Each line ends at the highest pay modeled for that state. The number shows the largest monthly drop and where it happens.</p><ul class="bm-small-curves" role="list">${items}</ul>`;
}

function table(title: string, headings: string[], rows: string): string {
  return `<div class="bm-table-scroll"${scrollRegion(title)}><table class="bm-table">
    <caption class="bm-sr-only">${esc(title)}</caption><thead><tr>${each(headings, heading => `<th scope="col">${esc(heading)}</th>`)}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

export function renderEveryStateTable(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const { from, to } = vm.raise.range;
  const raised = new Map(vm.raise.rows.map(row => [row.code, row]));
  const care = hasCare(vm.familyId);
  const headings = ["State", ...(care ? [`Bill covered at ${money(STORY_COMPARE_PAY)}`, "How child care help ends"] : []),
    `Kept a month at ${money(from)}`, `Kept a month at ${money(to)}`, "Kept per extra dollar", "Biggest monthly drop"];
  return table(t("places.everyStateTableTitle"), headings, each(vm.allStates, s => {
    const r = raised.get(s.code)!, d = s.biggestDrop, cutoff = s.help.cutOffSoonerAnnual;
    const bill = s.points.find(p => p.earnings === STORY_COMPARE_PAY)?.childcareBill;
    const note = cutoff === null ? "" : t("drops.newFamilyNote", { limit: money(cutoff) });
    return `<tr><th scope="row">${esc(s.name)}<span class="bm-table__note">${esc(s.countyName)}</span></th>
      ${when(care, `<td>${Math.round(100 * s.help.coveredAtComparePay)}%<span class="bm-table__note">${bill ? esc(money(perMonth(bill))) + " a month" : ""}</span></td>
      <td>${esc(ending(s, t))}<span class="bm-table__note">${esc(note)}</span></td>`)}
      <td>${esc(money(r.beforeMonthly))}</td><td>${esc(money(r.afterMonthly))}</td><td>${esc(formatOfADollar(r.shareOfExtraDollar))}</td>
      <td>${d.lossMonthly ? `${esc(money(d.lossMonthly))}<span class="bm-table__note">${esc(money(d.toAnnual))} · ${esc(d.causeLabel)}</span>` : "None"}</td></tr>`;
  }));
}

export function renderPayTable(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const [a, b] = vm.shown;
  const amounts = new Map(b?.points.map(p => [p.earnings, perMonth(p.netIncome)]));
  return table(t("receipt.caption"), ["Yearly pay", ...vm.shown.map(s => s.name), ...(b ? ["Difference"] : [])],
    each(a.points.filter(p => p.earnings <= vm.chartAxisTop), p => {
      const x = perMonth(p.netIncome), y = amounts.get(p.earnings);
      const difference = y === undefined ? "" : `<td>${esc(money(y))}</td><td>${x === y ? "Same" :
        `${esc(money(Math.abs(x - y)))}<span class="bm-table__note">more in ${esc(x > y ? a.name : b.name)}</span>`}</td>`;
      return `<tr><th scope="row">${esc(money(p.earnings))}</th><td>${esc(money(x))}</td>${difference}</tr>`;
    }));
}

interface Box { left: number; right: number; top: number; bottom: number }
const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Try names above and below the lines in phone-sized space. Reserve the lead label first.
// If neither side is clear, the caption still identifies the line by name and stroke pattern.
export function layOut(vm: StoryViewModel) {
  const { shown, chartAxisTop: top, finding } = vm;
  const scale = moneyScale(shown.flatMap(s => s.points.filter(p => p.earnings <= top).map(p => perMonth(p.netIncome))), 7500);
  const lines = shown.map(s => lineOf(s, top, scale.yOf));
  const drops = shown.map(s => s.biggestDrop).map(d => d.lossMonthly && d.toAnnual <= top ? onScale(d.toAnnual, top) : null);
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
  if (position >= 0) {
    const [x, y] = lines[position][lastIndexMatching(shown[position].points, p => p.earnings <= STORY_COMPARE_PAY)];
    const said = `${money(finding.leadMonthly)} more`, width = said.length * 3.3 + 8;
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
  for (const x of drops) if (x !== null) obstacles.push({ left: x - 1, right: x + 1, top: 0, bottom: 100 });
  const names = shown.length === 1 ? [] : shown.flatMap(({ name }, i) => {
    const line = lines[i], width = name.length * 3.6 + 5;
    for (let k = line.length - 2; k >= 1; k--) {
      const [x, y] = line[k];
      const box = [
        { under: false, left: x - width, right: x, top: y - 14, bottom: y - 1 },
        { under: true, left: x, right: x + width, top: y + 1, bottom: y + 14 },
      ].find(clear);
      if (box) {
        obstacles.push(box);
        return [{ x, y, name, position: i, under: box.under }];
      }
    }
    return [];
  });
  return { lines, scale, drops, lead, names };
}

const lineColor = (i: number) => i ? "bm-line-two" : "bm-line-one";
export function dropSummary(s: StoryStateRecord): string {
  const d = s.biggestDrop;
  return d.lossMonthly ? `${s.name} at ${thousands(d.toAnnual)} · ${d.causeLabel} · ${signedMoney(-d.lossMonthly)} a month` : `${s.name} · No drop`;
}

export function renderStateChart(vm: StoryViewModel, t: BmTranslator = bmT): string {
  const { shown, chartAxisTop: top } = vm;
  const { lines, scale, drops, lead, names } = layOut(vm);
  const pair = shown.length === 2;
  const stacked = pair && drops.some(x => x === null || x < 30 || x > 55);
  const labels = each(shown, (s, i) => {
    const x = drops[i] ?? 0;
    const before = !stacked && (pair ? (i === 0 ? x <= drops[1]! : x < drops[0]!) : x > 50);
    const text = dropSummary(s);
    return `<p class="bm-chart__drop-label${when(before, " bm-chart__drop-label--before")} ${lineColor(i)}" style="--x:${stacked ? 0 : x}">${esc(text).replaceAll(" · ", stacked ? " · " : "<br>")}</p>`;
  });
  const shapes = lines.map((line, i) =>
    (drops[i] === null ? "" : dropLine(shown[i].biggestDrop.toAnnual, top, " " + lineColor(i))) +
    `<path class="bm-chart__line${when(i, " bm-chart__line--compare")} ${lineColor(i)}" d="${linePath(line)}"></path>`).reverse().join("");
  const title = "Money kept each month";
  const label = `${title} up to ${money(top)} a year. ${shown.map(dropSummary).join(". ")}`;
  const pin = lead ? `<span class="bm-chart__dot ${lineColor(lead.position)}" style="--x:${lead.x};--y:${lead.y}"></span>
    <span class="bm-chart__tag${when(lead.below, " bm-chart__tag--below")}" style="--x:${lead.x};--y:${lead.at}">${esc(lead.said)}</span>` : "";
  return `<figure class="bm-card bm-chart bm-chart--scaled bm-chart--tall">
    <figcaption class="bm-chart__caption"><h2 class="bm-card__title">${title}</h2>
    <p class="bm-chart__key">${esc(t("method.kept"))} ${pair ? esc(`Solid line for ${shown[0].name}, dashed for ${shown[1].name}.`) : ""}</p></figcaption>
    <div class="bm-chart__drop-labels${when(stacked, " bm-chart__drop-labels--stacked")}" aria-hidden="true">${labels}</div>
    <div class="bm-chart__plot">${gridlines(scale, money)}${plotSvg(label, shapes)}
      <div aria-hidden="true">${each(names, n => `<span class="bm-chart__name${when(n.under, " bm-chart__name--under")} ${lineColor(n.position)}" style="--x:${n.x};--y:${n.y}">${esc(n.name)}</span>`)}${pin}</div>
    </div>${payAxis(top)}
    <p class="bm-caption">${esc(listOf(shown.map(s => s.where)))}. ${esc(assumptions(vm.familyId, pair ? undefined : shown[0].ccdfModelStatus, t))} ${esc(rulesLine(vm.provenance, t))}</p>
    ${when(hasCare(vm.familyId), modelGap(shown, t))}</figure>`;
}

export function renderStateDrops(vm: StoryViewModel, t: BmTranslator = bmT): string {
  if (!vm.steps.length) return "<p>No drop of $1,000 a year or more in this range.</p>";
  return `<ul class="bm-drops" role="list">${each(vm.steps, d => {
    const pay = money(d.toAnnual), pos = vm.shown.findIndex(s => s.code === d.stateCode);
    const cause = d.causeMessage ? renderMessage(d.causeMessage, t) : d.causeLabel;
    return `<li class="bm-drops__item"><span class="bm-drops__pay ${lineColor(pos)}">${vm.mode === "pair" ?
      `${esc(d.stateName)}<span class="bm-drops__yearly">${esc(pay)}</span>` : esc(pay)}</span>
      <span>${esc(cause)}. The family keeps ${esc(money(d.lossMonthly))} a month less than at ${esc(money(d.fromAnnual))}.</span></li>`;
  })}</ul>`;
}

function stateDetails(vm: StoryViewModel, href: string, t: BmTranslator) {
  const notes = [vm.pairNotes?.whyAheadCare, vm.pairNotes?.changesOverAt?.message].map(m => m ? `<p>${esc(renderMessage(m, t))}</p>` : "").join("");
  const shapes = hasCare(vm.familyId) ? `<ul class="bm-help-shapes" role="list">${each(vm.shown, s => {
    const cutoff = s.help.cutOffSoonerAnnual;
    return `<li class="bm-help-shapes__item">${helpShape(s, s.help.covered)}<p><strong>${esc(s.name)}</strong> · Child care help ${esc(ending(s, t))}.
      ${cutoff === null ? "" : esc(t("drops.newFamilyNote", { limit: money(cutoff) }))}</p></li>`;
  })}</ul>` : "";
  const help = shapes || notes ? card(shapes ? "How much of child care is covered" : t("places.whatToKnowTitle"),
    `<div class="bm-card__body">${shapes}${notes}</div>`) : "";
  return `<div class="bm-grid">${help}${card(vm.mode === "pair" ? "The biggest drop in each state" : t("drops.title"),
    `<div class="bm-card__body">${renderStateDrops(vm, t)}<p><a class="bm-button" id="see-all" href="${esc(href)}">${esc(t("places.seeEveryState"))}</a></p></div>`)}</div>`;
}

export function tryItBand(href: string, t: BmTranslator) {
  return `<section class="bm-band bm-band--good bm-band--offer places-no-print"><div class="bm-band__body">
    <h2 class="bm-band__title">What would a raise do for you?</h2><p>${esc(t("footer.privacy"))}</p></div>
    <a class="bm-button" id="to-calculator" href="${esc(cleanTryIt(href))}">${esc(t("nav.tryWithYourPay"))}</a></section>`;
}

export function renderStoryMain(vm: StoryViewModel, opts: StoryRenderOptions): string {
  const { t = bmT, activeTileCode, hrefForStates } = opts;
  const country = vm.mode === "country";
  const pages = country ? `<div class="places-columns places-columns--map">${renderStateMap(vm, { activeTileCode, t })}
    <div class="bm-stack">${renderAnchorWays(vm, t)}${renderWhatToKnow(vm, t)}</div></div>${renderRaiseDotPlot(vm, t)}` :
    renderStateChart(vm, t) + stateDetails(vm, cleanPlaces(hrefForStates([]), [], vm.familyId, vm.raise.range), t);
  const take = card(t("places.takeAwayTitle"), `<div class="bm-card__body"><div class="bm-grid">
    ${explainedButton("save-image", t(country ? "places.saveMap" : "places.saveChart"), "A picture with the finding, source and date.", "bm-button--primary")}
    ${explainedButton("cite", t("places.copyCitation"), "The finding, family, rules date and link.")}
    ${explainedButton("download", t("places.downloadData"), country ? "A CSV of help, raises and drops in every state." : "Monthly figures at every $1,000 of yearly pay. CSV.")}
    </div></div>`, { className: "places-no-print" });
  const tables = country ? disclosure("every-state", t("places.everyStateTableTitle"), renderEveryStateTable(vm, t)) +
    disclosure("every-curve", t("places.everyCurveTitle"), renderSmallCurves(vm, hrefForStates, t)) :
    disclosure("by-pay", "The figures, pay by pay", `<div class="places-figures">${renderPayTable(vm, t)}</div>`);
  const method = disclosure("story-method", t("method.title"), `<p>${esc(rulesLine(vm.provenance, t))} ${esc(t("method.gridStep"))}</p>
    <p>${esc(t("method.kept"))} ${esc(t("method.taxCredits"))}</p>${when(hasCare(vm.familyId), `<p>${esc(t("method.careLimit"))}</p>`)}
    ${when(country, `<button class="bm-button" type="button" id="download-sweep">Download all 49 columns for this family (CSV)</button>`)}`);
  return `<div class="bm-page__main">
    ${vm.mode === "single" ? renderViewTabs(opts.activeView ?? "overview", t) : ""}
    <div class="places-finding"><h1 class="bm-page-title">${esc(renderMessage(vm.finding.title, t))}</h1>
      <p class="places-summary">${esc(renderMessage(vm.finding.detail, t))}</p><p class="bm-caption">${esc(familyLabel(vm.familyId, t))}</p></div>
    ${pages}${take}<div>${tables}${method}</div>${tryItBand(opts.tryItHref, t)}</div>`;
}
