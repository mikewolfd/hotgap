import { bmT } from "../../lib/copy.js";
import { listOf, money, reachWord, signedMoney } from "../../lib/format.js";
import {
  buildPlacesHref, parsePlacesUrl, renderMessage, type BmTranslator, type ProfileBarRow,
  type ProfileQuestionCard, type StateProfileViewModel,
} from "../model/index.js";
import { dropLine, each, esc, gridlines, linePath, moneyScale, onScale, plotSvg, scrollRegion, when } from "../shared/html.js";
import { familyLabel, hasCare, modelGap, payAxis, renderViewTabs, rulesLine, thousands, tryItBand } from "./storyViews.js";

const chips = { known: "bm-chip--known", partial: "bm-chip--partial", not_yet: "bm-chip--unknown" };

function chip(status: ProfileQuestionCard["status"], t: BmTranslator, badgeKey?: ProfileQuestionCard["badgeKey"]): string {
  const key = badgeKey ?? (status === "not_yet" ? "notYet" : status);
  return `<span class="bm-chip ${chips[status]}">${esc(t("profile.badges." + key))}</span>`;
}

function bars(rows: readonly ProfileBarRow[], t: BmTranslator): string {
  if (!rows.length) return "";
  return `<div class="places-bars">${each(rows, row => {
    const segments = each(row.segments, ([start, end, tone]) =>
      `<span class="places-bar-seg" style="left:${start}%;width:${end - start}%;background:var(--places-tone-${tone})"></span>`);
    const badge = row.status ? chip(row.status, t) : "";
    return `<div class="places-bar-row${when(row.strong, " places-bar-row--strong")}">
      <span>${esc(row.label)} ${badge}${when(row.sublabel, `<small>${esc(row.sublabel)}</small>`)}</span>
      <span aria-hidden="true"${when(segments, ' class="places-bar-track"')}>${segments}</span>
      <span class="places-bar-amount">${row.status === "not_yet" ? "" : esc(row.amountText)}</span></div>`;
  })}</div>`;
}

export function renderProfileFigure(vm: StateProfileViewModel, t: BmTranslator = bmT): string {
  const { axisTop, fplAnnual, lineAnnual, twiceAnnual, spousePay, figure: { keptSeries, stackedHelp, marks, coverageRanges } } = vm;
  const x = (pay: number) => onScale(pay, axisTop);
  const kept = moneyScale(keptSeries.map(p => p.monthly));
  const path = linePath(keptSeries.map(p => [x(p.annualPay), kept.yOf(p.monthly)]));
  const band = `<rect x="${x(lineAnnual)}%" y="0" width="${+(x(twiceAnnual) - x(lineAnnual)).toFixed(2)}%" height="300" fill="var(--bm-warn-fill)"></rect>`;
  const items = each(marks, mark => `<li><span class="places-mark">${mark.index}</span> ${esc(money(mark.toAnnual))} · ${esc(mark.causeText)} · ${esc(t("places.monthly", { amount: signedMoney(-mark.lossMonthly) }))}</li>`);
  const pins = each(marks, (mark, i) => {
    const close = i > 0 && x(mark.toAnnual) - x(marks[i - 1].toAnnual) < 12;
    return `<span class="places-mark${when(close, " places-mark--lower")}" aria-hidden="true" style="--x:${x(mark.toAnnual)}">${mark.index}</span>`;
  });
  const keptLabel = keptSeries.filter(p => p.annualPay === lineAnnual || p.annualPay === twiceAnnual)
    .map(p => t("profile.keptAt", { amount: money(p.monthly), pay: money(p.annualPay) })).join(". ");
  const layers = stackedHelp.filter(layer => layer.series.some(p => p.top > p.bottom));
  const help = moneyScale(layers.flatMap(layer => layer.series.map(p => p.top)));
  const stack = each(layers, ({ kind, series }) => {
    const upper = linePath(series.map(p => [x(p.annualPay), help.yOf(p.top)]));
    const lower = linePath([...series].reverse().map(p => [x(p.annualPay), help.yOf(p.bottom)]));
    return `<path d="${upper} ${lower.replace("M", "L")} Z" fill="var(--places-tone-${kind})" stroke="var(--bm-card)" stroke-width="2" vector-effect="non-scaling-stroke"></path>`;
  });
  const key = each(layers, ({ kind }) =>
    `<span class="bm-legend__item"><span class="bm-legend__swatch" style="background:var(--places-tone-${kind})"></span>${esc(t("profile." + kind))}</span>`);
  const amounts = layers.map(({ kind, series }) => {
    const p = series.find(p => p.annualPay === lineAnnual)!;
    return `${t("profile." + kind)} ${money(p.top - p.bottom)}`;
  });
  const coverage: ProfileBarRow[] = coverageRanges.map(r => ({
    label: r.label, sublabel: t("profile.span", { from: money(r.fromAnnual), to: money(r.toAnnual) + (r.lastsPastAxis ? "+" : "") }),
    segments: [[x(r.fromAnnual), x(r.toAnnual), "muted"]], amountText: thousands(r.toAnnual) + (r.lastsPastAxis ? "+" : ""),
  }));
  const bandCaption = spousePay > 0
    ? t("profile.bandDual", { line: money(fplAnnual), spouse: money(spousePay), from: money(lineAnnual), to: money(twiceAnnual) })
    : t("profile.band", { line: money(fplAnnual), from: money(lineAnnual), to: money(twiceAnnual) });
  return `<figure class="bm-card bm-chart bm-chart--scaled">
    <figcaption class="bm-chart__caption"><h2 class="bm-card__title">${esc(t("profile.kept"))}</h2>
      <p class="bm-chart__key">${esc(bandCaption)}</p></figcaption>
    ${when(items, `<ol class="places-marks">${items}</ol>`)}
    <div class="bm-chart__plot">${gridlines(kept, money)}
      ${plotSvg(keptLabel, band + each(marks, m => dropLine(m.toAnnual, axisTop)) + `<path class="bm-chart__line" d="${path}"></path>`)}${pins}</div>
    <h3 class="bm-card__title">${esc(t("profile.programs"))}</h3><div class="bm-legend">${key}</div>
    <div class="bm-chart__plot places-plot--short">${gridlines(help, money)}
      ${plotSvg(t("profile.stackAt", { pay: money(lineAnnual), amounts: listOf(amounts) }), stack)}</div>
    ${payAxis(axisTop, t)}
    <h3 class="bm-card__title">${esc(t("profile.health"))}</h3>
    ${coverage.length ? bars(coverage, t) : `<p>${esc(t("programs.notCovered"))}</p>`}
    <p class="bm-caption">${esc(t("profile.coverageNote"))} ${esc(rulesLine(vm.provenance, t))}</p>
  </figure>`;
}

// Source URLs come from public records. Preserve the source path and discard any private query or fragment.
function sources(card: ProfileQuestionCard): string {
  const links = card.citations.map(c => {
    const label = esc(c.label), vintage = c.vintage ? ` (${esc(reachWord(c.vintage))})` : "";
    let url: URL;
    try { url = new URL(c.url); } catch { return label + vintage; }
    if (url.protocol !== "https:" && url.protocol !== "http:") return label + vintage;
    return `<a href="${esc(url.origin + url.pathname)}" rel="noreferrer">${label}${vintage}</a>`;
  });
  return [...new Set(links)].join(" · ");
}

function decisions(card: ProfileQuestionCard, t: BmTranslator): string {
  return `<div class="bm-table-scroll"${scrollRegion(renderMessage(card.question, t))}><table class="bm-table places-who-table">
    <thead><tr><th scope="col">${esc(t("profile.program"))}</th><th scope="col">${esc(t("profile.authority"))}</th><th scope="col">${esc(t("profile.limit"))}</th></tr></thead>
    <tbody>${each(card.rows, r => `<tr><th scope="row">${esc(r.label)}</th><td>${esc(r.sublabel ?? "")}</td><td>${esc(r.amountText)}</td></tr>`)}</tbody></table></div>`;
}

export function renderProfileCard(card: ProfileQuestionCard, t: BmTranslator = bmT, vm?: StateProfileViewModel): string {
  const unknown = card.status === "not_yet";
  const isReach = card.id === "how_many_families_touched";
  const isDecisions = card.id === "who_can_change_and_cost";
  const rows = unknown ? [] : card.rows;
  const citations = sources(card);
  const stamp = vm ? `${vm.stateName} · ${familyLabel(vm.familyId, t)} · ${rulesLine(vm.provenance, t)}` : "";
  const notes = each(card.notes, n => `<p class="bm-caption">${esc(renderMessage(n, t))}</p>`);
  const missing = card.missingNotes.map(n => renderMessage(n, t))
    .filter(note => !rows.some(r => r.status === "not_yet" && r.label === note));
  // The only observed cost in this card carries its own source. Program limits alone do not establish a cost.
  if (isDecisions && !card.citations.length) missing.push(t("profile.waitCost"));
  const missingText = card.id === "who_actually_gets_it" ? listOf(missing) : missing.join(" ");
  const gaps = missingText ? `<p class="bm-caption">${esc(missingText)}</p>` : "";
  const callout = card.callout ? `<div class="places-callout"><p class="places-callout__title">${esc(renderMessage(card.callout.title, t))}</p>
    <p class="places-callout__figure">${esc(card.callout.amountText)}</p>
    <p class="bm-caption">${esc(card.callout.label)}${when(card.callout.sublabel, ` (${esc(card.callout.sublabel!)})`)}</p></div>` : "";
  const rent = vm && card.id === "enough_to_live_on" ? `<p class="bm-caption">${esc(t("profile.rentNote", { rent: money(vm.monthlyRent) }))}</p>` : "";
  const figure = isReach && rows.length ? `<p class="bm-profile-card__figure">${esc(rows[0].amountText)}</p><p>${esc(rows[0].label)}</p>` : "";
  const body = isDecisions && !unknown ? decisions(card, t) : bars(isReach ? rows.slice(1) : rows, t);
  return `<section class="bm-card bm-profile-card${when(card.wide, " places-profile-card--wide")}${when(unknown, " places-profile-card--unknown")}" data-question="${esc(card.id)}">
    <header class="bm-card__header"><h2 class="bm-card__title">${esc(renderMessage(card.question, t))}</h2>${chip(card.status, t, card.badgeKey)}</header>
    <div class="bm-card__body">${figure}${card.answer ? `<p class="places-profile-answer">${esc(renderMessage(card.answer, t))}</p>` : ""}
      ${body}${callout}${rent}${notes}${gaps}${card.whyNamed ? `<p class="places-why">${esc(renderMessage(card.whyNamed, t))}</p>` : ""}</div>
    <footer class="bm-card__footnote bm-caption">${citations}${stamp ? `<p>${esc(stamp)}</p>` : citations ? "" : "PolicyEngine US"}</footer>
  </section>`;
}

export function renderProfileMain(vm: StateProfileViewModel, opts: {
  tryItHref: string; seeAllHref: string; t?: BmTranslator;
}): string {
  const { t = bmT } = opts;
  const url = new URL(opts.seeAllHref, "https://example.invalid");
  const { raise } = parsePlacesUrl(url.search, { states: [], families: [vm.familyId] });
  const all = buildPlacesHref({ states: [], family: vm.familyId, view: "overview", raise }, url.searchParams);
  return `<div class="bm-page__main places-profile">
    ${renderViewTabs("profile", t)}
    <div class="places-profile-top"><h1 class="bm-page-title">${esc(renderMessage(vm.lead.title, t))}</h1>
    <p class="places-summary">${esc(renderMessage(vm.lead.summary, t))}</p>
    <p class="places-why">${esc(familyLabel(vm.familyId, t))} · ${esc(renderMessage(vm.lead.why, t))}</p></div>
    ${when(hasCare(vm.familyId), modelGap([{ name: vm.stateName, ccdfModelStatus: vm.ccdfModelStatus }], t))}
    ${renderProfileFigure(vm, t)}
    <div class="bm-profile-grid">${each(vm.questions, q => renderProfileCard(q, t, vm))}</div>
    <p class="places-no-print"><a class="bm-button" id="see-all" href="${esc(all)}">${esc(t("places.seeEveryState"))}</a></p>
    ${tryItBand(opts.tryItHref, t)}</div>`;
}
