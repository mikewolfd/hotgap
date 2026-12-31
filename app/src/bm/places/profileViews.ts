import { bmT } from "../../lib/copy.js";
import { dayWords, listOf, money, reachWord, signedMoney } from "../../lib/format.js";
import {
  buildPlacesHref, parsePlacesUrl, renderMessage, type BmTranslator, type ProfileBarRow,
  type ProfileQuestionCard, type StateProfileViewModel,
} from "../model/index.js";
import { dropLine, each, esc, gridlines, linePath, moneyScale, onScale, plotSvg, scrollRegion, when } from "../shared/html.js";
import { assumptions, familyLabel, hasCare, modelGap, payAxis, renderTakeAway, renderViewTabs, rulesLine, thousands, tryItBand } from "./storyViews.js";

const tones = { care: "compare", food: "bar", credits: "accent", cash: "warn", good: "bar", drop: "drop", muted: "bar-off", ink: "ink" };
const chips = { known: "bm-chip--known", partial: "bm-chip--partial", not_yet: "bm-chip--unknown" };

// Only surface exception badges (Not yet / Sample too small) so status pills never read as answers to question headlines.
function chip(status: ProfileQuestionCard["status"], t: BmTranslator, badgeKey?: ProfileQuestionCard["badgeKey"], isDc = false): string {
  if (status !== "not_yet") return "";
  const key = badgeKey ?? (isDc ? "notYetDc" : "notYet");
  return `<span class="bm-chip ${chips[status]}">${esc(t("profile.badges." + key))}</span>`;
}

const formatVintage = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) ? dayWords(text) : reachWord(text);

function bars(rows: readonly ProfileBarRow[], t: BmTranslator, isDc = false, amountHeading = ""): string {
  if (!rows.length) return "";
  const head = amountHeading
    ? `<div class="places-bar-row places-bars__head" aria-hidden="true"><span></span><span></span><span class="places-bar-amount">${esc(amountHeading)}</span></div>`
    : "";
  return `<div class="places-bars">${head}${each(rows, row => {
    const segments = each(row.segments, ([start, end, tone]) =>
      `<span class="places-bar-seg" style="left:${start}%;width:${end - start}%;background:var(--bm-${tones[tone]})"></span>`);
    const marker = row.marker !== undefined
      ? `<span class="places-bar-mark" style="left:${row.marker}%"></span>` : "";
    const badge = row.status ? chip(row.status, t, undefined, isDc) : "";
    const sublabel = row.sublabel ? formatVintage(row.sublabel) : "";
    return `<div class="places-bar-row${when(row.strong, " places-bar-row--strong")}">
      <span>${esc(row.label)} ${badge}${when(sublabel, `<small>${esc(sublabel)}</small>`)}</span>
      <span aria-hidden="true"${when(segments, ' class="places-bar-track"')}>${segments}${marker}</span>
      <span class="places-bar-amount">${row.status === "not_yet" ? "" : esc(row.amountText)}</span></div>`;
  })}</div>`;
}

function coverageBars(rows: readonly ProfileBarRow[]): string {
  if (!rows.length) return "";
  return `<div class="places-coverage-bars">${each(rows, row => {
    const segments = each(row.segments, ([start, end, tone]) =>
      `<span class="places-bar-seg" style="left:${start}%;width:${end - start}%;background:var(--bm-${tones[tone]})"></span>`);
    return `<div class="places-coverage-row">
      <div class="places-coverage-head"><span>${esc(row.label)}${when(row.sublabel, ` <small>${esc(row.sublabel ?? "")}</small>`)}</span>
        <span class="places-bar-amount">${esc(row.amountText)}</span></div>
      <span aria-hidden="true" class="places-bar-track">${segments}</span></div>`;
  })}</div>`;
}

export function renderProfileFigure(vm: StateProfileViewModel, t: BmTranslator = bmT): string {
  const { axisTop, fplAnnual, lineAnnual, twiceAnnual, spousePay, figure: { keptSeries, stackedHelp, marks, coverageRanges } } = vm;
  const x = (pay: number) => onScale(pay, axisTop);
  const kept = moneyScale(keptSeries.map(p => p.monthly));
  const path = linePath(keptSeries.map(p => [x(p.annualPay), kept.yOf(p.monthly)]));
  const band = `<rect x="${x(lineAnnual)}%" y="0" width="${+(x(twiceAnnual) - x(lineAnnual)).toFixed(2)}%" height="300" fill="var(--bm-warn-fill)"></rect>`;
  const items = each(marks, mark => {
    const cause = mark.causeText.replace(/ a month\b/gi, "/mo").replace(/ al mes\b/gi, "/mes");
    return `<li><span class="places-mark">${mark.index}</span><span>${esc(money(mark.toAnnual))} · ${esc(cause)} <span class="places-mark-net">(${esc(t("drops.netMonthly", { amount: signedMoney(-mark.lossMonthly) }))})</span></span></li>`;
  });
  const tierX = [-Infinity, -Infinity, -Infinity];
  const pins = each(marks, mark => {
    const mx = x(mark.toAnnual);
    let tier = tierX.findIndex(prev => mx - prev >= 8);
    if (tier < 0) tier = 2;
    tierX[tier] = mx;
    const cls = tier === 1 ? " places-mark--lower" : tier === 2 ? " places-mark--lowest" : "";
    return `<span class="places-mark${cls}" aria-hidden="true" style="left:${mx}%">${mark.index}</span>`;
  });
  const keptLabel = keptSeries.filter(p => p.annualPay === lineAnnual || p.annualPay === twiceAnnual)
    .map(p => t("profile.keptAt", { amount: money(p.monthly), pay: money(p.annualPay) })).join(". ");
  const layers = stackedHelp.filter(layer => layer.series.some(p => p.top > p.bottom));
  const help = moneyScale(layers.flatMap(layer => layer.series.map(p => p.top)), 0, 0);
  const stack = each(layers, ({ kind, series }) => {
    const upper = linePath(series.map(p => [x(p.annualPay), help.yOf(p.top)]));
    const lower = linePath([...series].reverse().map(p => [x(p.annualPay), help.yOf(p.bottom)]));
    return `<path d="${upper} ${lower.replace("M", "L")} Z" fill="var(--bm-${tones[kind]})" stroke="var(--bm-card)" stroke-width="2" vector-effect="non-scaling-stroke"></path>`;
  });
  const key = each(layers, ({ kind }) =>
    `<span class="bm-legend__item"><span class="bm-legend__swatch" style="background:var(--bm-${tones[kind]})"></span>${esc(t("profile." + kind))}</span>`);
  const amounts = layers.map(({ kind, series }) => {
    const p = series.find(p => p.annualPay === lineAnnual)!;
    return `${t("profile." + kind)} ${money(p.top - p.bottom)}`;
  });
  const coverage: ProfileBarRow[] = coverageRanges.map(r => ({
    label: r.label,
    segments: [[x(r.fromAnnual), x(r.toAnnual), "muted"]],
    amountText: `${thousands(r.fromAnnual)}–${thousands(r.toAnnual)}${r.lastsPastAxis ? "+" : ""}`,
  }));
  const bandCaption = spousePay > 0
    ? t("profile.bandDual", { line: money(fplAnnual), spouse: money(spousePay), from: money(lineAnnual), to: money(twiceAnnual) })
    : t("profile.band", { from: money(lineAnnual), to: money(twiceAnnual) });
  const heroAssumptions = [
    assumptions(vm.familyId, vm.ccdfModelStatus, t, vm.code),
    vm.careNote && vm.ccdfModelStatus === "entry_only_model_gap" ? renderMessage(vm.careNote, t) : "",
  ].filter(Boolean).join(" ");
  const acaGapNotes = vm.figure.acaGaps.map(gap => t("profile.acaGapNote", {
    single: gap.fromAnnual === gap.toAnnual ? "yes" : "no",
    from: thousands(gap.fromAnnual),
    to: thousands(gap.toAnnual),
    returned: gap.returned ? "yes" : "no",
    starts: thousands(gap.startsAnnual),
    exitKind: gap.exitKind,
  }));
  const coverageCaption = [
    t(vm.hasBhp ? (vm.hasKids ? "profile.coverageNoteBhp" : "profile.coverageNoteBhpNoKids") : (vm.hasKids ? "profile.coverageNote" : "profile.coverageNoteNoKids")),
    ...acaGapNotes,
    heroAssumptions,
    rulesLine(vm.provenance, t),
  ].filter(Boolean).join(" ");
  return `<figure class="bm-card bm-chart bm-chart--scaled">
    <figcaption class="bm-chart__caption"><h2 class="bm-card__title">${esc(t("profile.kept", { who: vm.hasKids ? "family" : "household" }))}</h2>
      <p class="bm-chart__key">${esc(t(vm.hasKids ? "method.kept" : "method.keptNoKids"))} ${esc(bandCaption)}</p></figcaption>
    ${when(items, `<ol class="places-marks">${items}</ol>`)}
    <div class="bm-chart__plot">${gridlines(kept, money)}
      ${plotSvg(keptLabel, band + each(marks, m => dropLine(m.toAnnual, axisTop)) + `<path class="bm-chart__line" d="${path}"></path>`)}${pins}</div>
    <h3 class="bm-card__title">${esc(t("profile.programs"))}</h3><div class="bm-legend">${key}</div>
    <div class="bm-chart__plot places-plot--short">${gridlines(help, money)}
      ${plotSvg(t("profile.stackAt", { pay: money(lineAnnual), amounts: listOf(amounts) }), stack)}</div>
    ${payAxis(axisTop, t)}
    ${when(vm.abawdNote, `<p class="bm-caption">${esc(vm.abawdNote ? renderMessage(vm.abawdNote, t) : "")}</p>`)}
    <h3 class="bm-card__title">${esc(t("profile.health"))}</h3>
    ${coverage.length ? coverageBars(coverage) : `<p>${esc(t("programs.notCovered"))}</p>`}
    <p class="bm-caption">${esc(coverageCaption)}</p>
  </figure>`;
}

// Source URLs come from public records. Deduplicate identical sources and merge multiple vintages.
function sources(card: ProfileQuestionCard): string {
  const grouped = new Map<string, { label: string; href: string | null; vintages: string[] }>();
  for (const c of card.citations) {
    let href: string | null = null;
    try {
      const url = new URL(c.url);
      if (url.protocol === "https:" || url.protocol === "http:") href = url.origin + url.pathname;
    } catch { /* keep unlinked label */ }
    const key = `${c.label}|${href ?? ""}`;
    const existing = grouped.get(key) ?? { label: c.label, href, vintages: [] };
    if (c.vintage) {
      const v = formatVintage(c.vintage);
      if (!existing.vintages.includes(v)) existing.vintages.push(v);
    }
    grouped.set(key, existing);
  }
  const items = [...grouped.values()].map(({ label, href, vintages }) => {
    const suffix = vintages.length ? ` (${esc(vintages.join("; "))})` : "";
    const link = href ? `<a href="${esc(href)}" rel="noreferrer">${esc(label)}${suffix}</a>` : esc(label) + suffix;
    return `<li>${link}</li>`;
  });
  return items.length ? `<ul class="places-sources" role="list">${items.join("")}</ul>` : "";
}

function decisions(card: ProfileQuestionCard, title: string, t: BmTranslator): string {
  return `<div class="bm-table-scroll"${scrollRegion(title)}><table class="bm-table places-who-table">
    <thead><tr><th scope="col">${esc(t("profile.program"))}</th><th scope="col">${esc(t("profile.authority"))}</th><th scope="col">${esc(t("profile.limit"))}</th></tr></thead>
    <tbody>${each(card.rows, r => `<tr><th scope="row">${esc(r.label)}</th><td>${esc(r.sublabel ?? "")}</td><td>${esc(r.amountText)}</td></tr>`)}</tbody></table></div>`;
}

export function renderProfileCard(card: ProfileQuestionCard, t: BmTranslator = bmT, vm?: StateProfileViewModel): string {
  const unknown = card.status === "not_yet";
  const isReach = card.id === "how_many_families_touched";
  const isDecisions = card.id === "who_can_change_and_cost";
  const empiricalOnly = card.id === "who_actually_gets_it" || isReach;
  const rows = unknown ? [] : card.rows;
  const citations = sources(card);
  const stamp = vm && !empiricalOnly ? `${vm.stateName} · ${familyLabel(vm.familyId, t)} · ${rulesLine(vm.provenance, t)}` : "";
  const notes = each(card.notes, n => `<p class="bm-caption">${esc(renderMessage(n, t))}</p>`);
  const isDc = vm?.code === "DC";
  const missing = card.missingNotes.map(n => renderMessage(n, t))
    .filter(note => !rows.some(r => r.status === "not_yet" && r.label === note));
  const waitMissing = card.id === "who_actually_gets_it" && !card.callout && card.status !== "not_yet"
    ? t("profile.waitCost", { place: vm?.stateName || t("profile.thisPlace") }) : "";
  const missingText = [card.id === "who_actually_gets_it" ? listOf(missing) : missing.join(" "), waitMissing].filter(Boolean).join(" ");
  const gaps = missingText ? `<p class="bm-caption">${esc(missingText)}</p>` : "";
  const calloutVintage = card.callout?.countVintage ? formatVintage(card.callout.countVintage) : "";
  const calloutCount = card.callout?.countText
    ? t("profile.waitlistCountNote", {
      count: card.callout.countText,
      hasVintage: calloutVintage ? "yes" : "no",
      vintage: calloutVintage,
    }) : "";
  const callout = card.callout ? `<div class="places-callout"><p class="places-callout__title">${esc(renderMessage(card.callout.title, t))}</p>
    <p class="places-callout__figure">${esc(card.callout.amountText)}</p>
    <p class="bm-caption">${esc(card.callout.label)}${when(card.callout.sublabel, ` (${esc(formatVintage(card.callout.sublabel!))})`)}</p>${when(calloutCount, `<p class="bm-caption">${esc(calloutCount)}</p>`)}</div>` : "";
  const hasShortfall = rows.some(r => r.segments.some(([, , tone]) => tone === "drop"));
  const hasCashTick = rows.some(r => r.marker !== undefined);
  const rentKey = vm && !vm.hasKids
    ? "profile.rentRef2Br"
    : hasShortfall
    ? (hasCashTick ? "profile.rentNoteShortfallCashTick" : "profile.rentNoteShortfall")
    : (hasCashTick ? "profile.rentNoteCashTick" : "profile.rentNote");
  const rent = vm && card.id === "enough_to_live_on"
    ? `<p class="bm-caption">${esc(t(rentKey, { rent: money(vm.monthlyRent) }))}</p>` : "";
  const phaseDetail = card.phaseItems?.length ? (() => {
    const rendered = card.phaseItems.map(m => renderMessage(m, t));
    const joined = rendered.length === 1 ? rendered[0]
      : t("profile.listJoin", {
        many: rendered.length > 2 ? "yes" : "no",
        head: rendered.slice(0, -1).join(", "),
        last: rendered[rendered.length - 1],
      });
    return vm && !vm.hasKids && card.phaseHasMarketplace
      ? t("profile.noDropsDetailNoKids", { items: joined, married: vm.familySize >= 2 ? "yes" : "no" })
      : t("profile.noDropsDetail", { items: joined });
  })() : "";
  const detailText = card.answerDetail ? renderMessage(card.answerDetail, t) : phaseDetail;
  const figure = isReach && rows.length ? `<p class="bm-profile-card__figure">${esc(rows[0].amountText)}</p><p>${esc(rows[0].label)}</p>` : "";
  const title = renderMessage(card.question, t);
  const amountHeading = card.id === "enough_to_live_on" && vm
    ? t(vm.hasKids ? "profile.rentColHeader" : "profile.allInColHeader")
    : card.id === "how_help_ends" && rows.length > 0
    ? t("profile.netDropColHeader")
    : "";
  const body = isDecisions && !unknown ? decisions(card, title, t) : bars(isReach ? rows.slice(1) : rows, t, isDc, amountHeading);
  const footContent = `${citations}${stamp ? `<p>${esc(stamp)}</p>` : citations || empiricalOnly ? "" : "PolicyEngine US"}`;
  return `<section class="bm-card bm-profile-card${when(card.wide, " places-profile-card--wide")}${when(unknown, " places-profile-card--unknown")}" data-question="${esc(card.id)}">
    <header class="bm-card__header"><h2 class="bm-card__title">${esc(title)}</h2>${chip(card.status, t, card.badgeKey, isDc)}</header>
    <div class="bm-card__body">${figure}${card.answer ? `<p class="places-profile-answer">${esc(renderMessage(card.answer, t))}</p>` : ""}${detailText ? `<p class="places-profile-answer-detail">${esc(detailText)}</p>` : ""}
      ${body}${callout}${rent}${notes}${gaps}${card.whyNamed ? `<p class="places-why">${esc(renderMessage(card.whyNamed, t))}</p>` : ""}</div>
    ${when(footContent, `<footer class="bm-card__footnote bm-caption">${footContent}</footer>`)}
  </section>`;
}

export function renderProfileMain(vm: StateProfileViewModel, opts: {
  tryItHref: string; seeAllHref: string; versionLagNote?: string; t?: BmTranslator;
}): string {
  const { t = bmT, versionLagNote } = opts;
  const url = new URL(opts.seeAllHref, "https://example.invalid");
  const { raise, benefit } = parsePlacesUrl(url.search, { states: [], families: [vm.familyId] });
  const all = buildPlacesHref({ states: [], family: vm.familyId, view: "overview", raise, benefit }, url.searchParams);
  const lag = versionLagNote ? `<p class="bm-caption places-lag-note" role="note">${esc(versionLagNote)}</p>` : "";
  const primaryWhy = vm.lead.why ? renderMessage(vm.lead.why, t) : "";
  const whyLine = primaryWhy && vm.lead.whySecondary
    ? `${primaryWhy} + ${renderMessage(vm.lead.whySecondary, t)}`
    : primaryWhy;
  const whyParts = [
    whyLine,
    vm.lead.careHoursNote ? renderMessage(vm.lead.careHoursNote, t) : "",
  ].filter(Boolean);
  return `<div class="bm-page__main places-profile">
    ${renderViewTabs("profile", t)}
    <div class="places-profile-top"><p class="bm-label">${esc(t("places.fullScope"))}</p><h1 class="bm-page-title">${esc(renderMessage(vm.lead.title, t))}</h1>
    <p class="places-summary">${esc(renderMessage(vm.lead.summary, t))}</p>
    ${when(whyParts.length, `<p class="places-why">${esc(whyParts.join(" "))}</p>`)}${lag}</div>
    ${when(hasCare(vm.familyId), modelGap([{ name: vm.stateName, ccdfModelStatus: vm.ccdfModelStatus }], t))}
    ${renderProfileFigure(vm, t)}
    <div class="bm-profile-grid">${each(vm.questions, q => renderProfileCard(q, t, vm))}</div>
    <p class="places-no-print"><a class="bm-button" id="see-all" href="${esc(all)}">${esc(t("places.seeEveryState"))}</a></p>
    ${renderTakeAway(false, t, true, vm.code === "DC")}
    ${tryItBand(opts.tryItHref, t, vm.familyId, [{ code: vm.code, name: vm.stateName }])}</div>`;
}
