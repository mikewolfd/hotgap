import { archetypeById, archetypeSpousePay, STATE_PREMIUM_ASSISTANCE } from "@hotgap/core";
import { listOf, listOfItems, money, tickMoney } from "../../lib/format.js";
import {
  benefitAnnual, lastPay, perMonth, type AnchorStateExample, type BmTranslator, type PayBand, type PlacesBenefit,
  type StoryStateRecord, type StoryViewModel,
} from "../model/index.js";
import { each, esc, onScale, when } from "../shared/html.js";

export const benefitName = (benefit: PlacesBenefit, t: BmTranslator) => t(`places.${benefit}Label`);
export const hasKids = (vm: StoryViewModel) => archetypeById(vm.familyId).childAges.length > 0;
export const shortPay = (n: number) => tickMoney(n, "year");

export function programAssumptions(vm: StoryViewModel, t: BmTranslator) {
  const spousePay = archetypeSpousePay(archetypeById(vm.familyId));
  return [spousePay && t("places.secondPay", { pay: money(spousePay) }),
    t(`places.${vm.benefit}Method`)].filter(Boolean).join(" ");
}

export function bandWords(bands: readonly PayBand[], top: number, t: BmTranslator) {
  return listOf(bands.map(({ from, through }) => {
    const end = money(through) + (through === top ? "+" : "");
    return from === through ? end : money(from) + "–" + end;
  })) || t("places.none");
}

export function coverageStatus(s: StoryStateRecord, t: BmTranslator) {
  const c = s.coverage;
  return t(c.expanded ? "places.expanded" : "places.nonExpansion") +
    (c.gaps.length ? " · " + t("places.gapShort") : "");
}

export function healthFacts(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  const c = s.coverage;
  const row = (kind: "adults" | "basic" | "kids" | "gaps", label: string, tone: string) => ({
    kind, label: t(label), tone, bands: c[kind], value: bandWords(c[kind], s.axisTop, t),
  });
  const rows = [row("adults", "profile.adults", c.expanded ? "bar" : "warn")];
  if (c.basic.length || vm.shown.some(other => other.coverage.basic.length)) {
    rows.push(row("basic", c.basic.length ? "profile.bhp." + s.code : "places.basicLabel", "accent"));
  }
  if (hasKids(vm)) rows.push(row("kids", "places.kidsCoverage", "compare"));
  rows.push(row("gaps", "places.gapLabel", "drop"));
  return rows;
}

export function coverageSummary(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  return [s.name, coverageStatus(s, t), ...healthFacts(vm, s, t).map(r => r.label + " " + r.value)].join(" · ");
}

export function programDrop(s: StoryStateRecord, t: BmTranslator) {
  const d = s.series?.drop;
  return d ? t("places.programDrop", { loss: money(d.lossMonthly), from: money(d.from), to: money(d.to) })
    : t("places.noMonthlyDrop");
}

export function programFacts(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator): string[] {
  const { benefit, raise: { range: { from } } } = vm;
  if (benefit === "medicaid") return [coverageSummary(vm, s, t)];
  const { bands, peakAnnual, peakPay, extraPeakAnnual } = s.series!;
  const atPay = s.points.find(p => p.earnings === from)!;
  const selected = t("places.atSelected", { amount: money(perMonth(benefitAnnual(atPay, benefit))), pay: money(from) });
  const ranges = t("places.payBands", { bands: bandWords(bands, s.axisTop, t) });
  const peak = t("places.monthlyPeak", { amount: money(perMonth(peakAnnual)), pay: money(peakPay) });
  switch (benefit) {
    case "childcare": {
      const bill = atPay.childcareBill ?? 0;
      return [bill ? t("places.childcareSelected", { pay: money(from), bill: money(perMonth(bill)),
        share: Math.round(100 * s.help.covered[s.points.indexOf(atPay)]),
        cost: money(perMonth(bill - atPay.programs.childcare)) }) : selected, ranges, peak, programDrop(s, t)];
    }
    case "snap": return [selected, ranges, ...(s.snapLimit ? [t("places.snapScreen", { pct: s.snapLimit })] : []),
      ...(s.snapBroad ? [t("places.snapBroad")] : []), programDrop(s, t)];
    case "aca": return [selected, ranges, peak, extraPeakAnnual > 0
      ? t("places.extraPremium", { amount: money(perMonth(extraPeakAnnual)) }) : t("places.noExtraPremium"),
      ...healthFacts(vm, s, t).filter(r => r.bands.length && (r.kind === "gaps" || r.kind === "basic"))
        .map(r => r.label + " " + r.value)];
    case "credits": return [t("places.yearlyPeak", { amount: money(peakAnnual), monthly: money(perMonth(peakAnnual)), pay: money(peakPay) }),
      extraPeakAnnual > 0 ? t("places.extraRefund", { amount: money(extraPeakAnnual) }) : t("places.patternFederal"),
      t("places.selectedRefund", { pay: money(from), amount: money(benefitAnnual(atPay, benefit)) })];
    case "all": return [];
  }
}

export function exampleWords(vm: StoryViewModel, { role, state: s }: AnchorStateExample, t: BmTranslator) {
  const state = s.name;
  const range = (bands: PayBand[]) => bandWords(bands, s.axisTop, t);
  switch (role) {
    case "patternBasic": return t("places.exampleBasic", { state, plan: t("profile.bhp." + s.code), range: range(s.coverage.basic) });
    case "patternGap": return t("places.exampleGap", { state, range: range(s.coverage.gaps) });
    case "patternKids": return t("places.exampleKids", { state, pay: money(lastPay(s.coverage.kids)!) });
    case "patternExpansion":
    case "patternNoExpansion": return t("places.exampleAdult", { state, range: range(s.coverage.adults) });
    case "patternLowLimit":
    case "patternMidLimit":
    case "patternHighLimit": return t("places.exampleSnap", { state, pct: s.snapLimit!, pay: money(lastPay(s.series!.bands)!) });
    case "patternStateHelp": return t("places.exampleExtra", { state, amount: money(perMonth(s.series!.extraPeakAnnual)) });
    case "patternExtraCredits": return t("places.exampleStateTax", { state, amount: money(s.series!.extraPeakAnnual) });
    case "patternRestarts":
    case "patternLast": return t("places.exampleBands", { state, range: range(s.series!.bands) });
    case "patternFederal":
    case "patternEarlyPeak":
    case "patternLatePeak": return t("places.exampleTax", { state, amount: money(s.series!.peakAnnual), pay: money(s.series!.peakPay) });
    case "patternLargeDrop":
    case "patternSmallDrop": {
      if (vm.benefit === "snap") return state + " · " + programDrop(s, t);
      const d = s.biggestDrop;
      return d.lossMonthly ? t("places.exampleLoss", { state, amount: money(d.lossMonthly), pay: money(d.toAnnual) })
        : t("places.noDrop", { state });
    }
    default: return t("places.tileMonthly", { state, amount: money(s.rankValue!), pay: money(vm.raise.range.to) });
  }
}

export function programNote(vm: StoryViewModel, t: BmTranslator) {
  if (vm.benefit !== "aca") return programAssumptions(vm, t);
  return t("places.extraStates", { count: STATE_PREMIUM_ASSISTANCE.length,
    states: listOfItems(STATE_PREMIUM_ASSISTANCE.map(s => s.state)) }) + " " + programAssumptions(vm, t);
}

export function renderCoverage(vm: StoryViewModel, t: BmTranslator) {
  const top = Math.max(...vm.shown.map(s => s.axisTop));
  return `<section class="bm-card"><header class="bm-card__header"><h2 class="bm-card__title">${esc(t("places.coverageTitle"))}</h2>
    <p class="bm-card__note">${esc(t("places.coverageScale", { top: money(top) }))}</p></header>
    <div class="bm-card__body"><div class="bm-grid">${each(vm.shown, s => `<div class="bm-stack">
      <h3>${esc(s.name)}</h3><strong>${esc(coverageStatus(s, t))}</strong>
      ${each(healthFacts(vm, s, t), ({ label, bands, value, tone }) => `<div class="places-coverage-row">
        <span>${esc(label)}</span><strong>${esc(value)}</strong>
        <span class="places-bar-track" aria-hidden="true">${each(bands, b => `<span class="places-bar-seg" style="background:var(--bm-${tone});left:${onScale(b.from, top)}%;width:${onScale(b.through - b.from, top)}%"></span>`)}</span></div>`)}
      <p class="bm-caption">${esc(s.where)}</p></div>`)}</div>
      <p>${esc(programAssumptions(vm, t))}</p></div></section>`;
}

export function rankTitle(vm: StoryViewModel, t: BmTranslator) {
  return vm.benefit === "snap" ? t("places.snapRank", { pay: money(vm.raise.range.from) }) :
    t(`places.${vm.benefit}Rank`);
}

export function rankDetail(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  const pay = vm.raise.range.from;
  const p = s.points.find(p => p.earnings === pay)!;
  switch (vm.benefit) {
    case "medicaid": return coverageStatus(s, t) + (s.coverage.basic.length ? " · " + t("profile.bhp." + s.code) : "");
    case "childcare": return t("places.shareAndAmount", { share: Math.round(100 * s.help.covered[s.points.indexOf(p)]),
      amount: money(perMonth(p.programs.childcare)), pay: money(pay) });
    case "snap": return t("places.snapEnd", { pay: lastPay(s.series!.bands) === null ? t("places.none") : money(lastPay(s.series!.bands)!),
      loss: money(s.series!.drop?.lossMonthly ?? 0) });
    case "aca": return t("places.atSelected", { pay: money(pay), amount: money(perMonth(benefitAnnual(p, "aca"))) });
    case "credits": return t("places.average", { amount: money(perMonth(s.series!.peakAnnual)), pay: money(s.series!.peakPay) });
    case "all": return "";
  }
}

export function rankAmount(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  const value = s.rankValue;
  return value === null ? t("places.none") : money(value) + (vm.benefit === "childcare" && value === s.axisTop ? "+" : "");
}

export function renderRanking(vm: StoryViewModel, t: BmTranslator) {
  const { benefit, raise: { range: { from } } } = vm;
  const kids = benefit === "medicaid" && hasKids(vm);
  const empty = benefit === "snap" && !vm.ranked[0].rankValue;
  const max = Math.max(1, ...vm.ranked.map(s => Math.max(s.rankValue ?? 0, kids ? lastPay(s.coverage.kids) ?? 0 : 0)));
  const pays = Array.from({ length: Math.floor(vm.chartAxisTop / 10000) - 1 }, (_, i) => (i + 1) * 10000);
  const bar = (value: number | null, tone: string) => `<span class="places-rank-track" aria-hidden="true">
    <span class="places-rank-fill ${tone}" style="width:${onScale(value ?? 0, max)}%"></span></span>`;
  const controls = benefit === "medicaid" || benefit === "credits" ? "" :
    `<label class="bm-field">${esc(t("places.yearly"))}<select class="bm-field__input" id="raise-from">
      ${each(pays, pay => `<option value="${pay}"${when(pay === from, " selected")}>${esc(money(pay))}</option>`)}</select></label>`;
  return `<section class="bm-card" id="raise"><header class="bm-card__header"><h2 class="bm-card__title">${esc(rankTitle(vm, t))}</h2>
    ${controls}<p class="bm-card__note">${esc(t(kids ? "places.medicaidRankKids" : `places.${benefit}RankNote`))}</p></header>
    <div class="bm-card__body">${when(empty, `<p class="bm-notice">${esc(t("places.snapEmpty"))}</p>`)}<div id="raise-bars" class="places-ranks">${each(vm.ranked, s => {
      const childPay = lastPay(s.coverage.kids);
      return `<button type="button" class="places-rank" data-state="${s.code}" data-value="${s.rankValue ?? ""}">
        <span><strong>${esc(s.name)}${when(vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap", "*")}</strong>
        <span class="places-rank-note">${esc(rankDetail(vm, s, t))}</span></span>
        <span>${bar(s.rankValue, benefit === "medicaid" && !s.coverage.expanded ? "places-non-expansion" : "")}${when(kids, bar(childPay, "places-kids"))}</span>
        <span class="places-rank-numbers">${when(kids, esc(t("places.adultShort")) + " ")}<strong>${esc(rankAmount(vm, s, t))}</strong>
        ${when(kids, `<span>${esc(t("places.childShort"))} ${esc(childPay === null ? t("places.none") : money(childPay))}</span>`)}</span>
      </button>`;
    })}</div>${when(vm.nationalCounts.entryGapCount, `<p class="bm-caption">${esc(t("places.entryGapFootnote"))}</p>`)}
    <button class="bm-button" id="save-raise" type="button">${esc(t("places.saveRaise"))}</button></div></section>`;
}
