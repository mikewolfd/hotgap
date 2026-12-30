import { archetypeById, archetypeSpousePay, STATE_PREMIUM_ASSISTANCE } from "@hotgap/core";
import { listOf, listOfItems, money, tickMoney } from "../../lib/format.js";
import {
  benefitAnnual, careAtPay, inBand, lastPay, perMonth, type AnchorStateExample, type BmTranslator, type PayBand, type PlacesBenefit,
  type StoryStateRecord, type StoryViewModel,
} from "../model/index.js";
import { each, esc, onScale, when } from "../shared/html.js";
import { coverageShape } from "./tiles.js";

export const benefitName = (benefit: PlacesBenefit, t: BmTranslator) => t(`places.${benefit}Label`);
export const hasKids = (vm: StoryViewModel) => archetypeById(vm.familyId).childAges.length > 0;
export const shortPay = (n: number) => tickMoney(n, "year");

export function programAssumptions(vm: StoryViewModel, t: BmTranslator) {
  const spousePay = archetypeSpousePay(archetypeById(vm.familyId));
  const states = vm.shown.length ? vm.shown : vm.allStates;
  const basic = (vm.benefit === "medicaid" || vm.benefit === "aca") && states.some(s => s.coverage.basic.length);
  return [spousePay && t("places.secondPay", { pay: money(spousePay) }),
    t(`places.${vm.benefit}Method`), basic && t("places.bhpMethod")].filter(Boolean).join(" ");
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

/** A zero Marketplace credit can mean the adult already has public coverage. */
export function publicPlanAt(s: StoryStateRecord, pay: number, t: BmTranslator) {
  const { adults, basic } = s.coverage;
  if (inBand(basic, pay)) return t("profile.bhp." + s.code);
  return inBand(adults, pay) ? t("places.adultMedicaid") : "";
}

function premiumAt(s: StoryStateRecord, p: StoryStateRecord["points"][number], t: BmTranslator) {
  const credit = benefitAnnual(p, "aca");
  const pay = money(p.earnings);
  if (credit === 0) {
    if (inBand(s.coverage.gaps, p.earnings)) return t("places.acaGap", { pay });
    const plan = publicPlanAt(s, p.earnings, t);
    if (plan) return t("places.acaCovered", { plan, pay });
  }
  return t("places.acaPremium", { pay, credit: money(perMonth(credit)), cost: money(perMonth(p.medicalOOP)) });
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
      const { cost, capMode, marketBill } = careAtPay(s.code, atPay, archetypeSpousePay(archetypeById(vm.familyId)));
      return [bill ? t("places.childcareSelected", { pay: money(from), bill: money(perMonth(bill)),
        share: Math.round(100 * s.help.covered[s.points.indexOf(atPay)]),
        cost: money(cost), capMode, marketBill: money(marketBill) }) : selected, ranges, peak, programDrop(s, t)];
    }
    case "snap": return [selected, ranges, ...(s.snapLimit ? [t("places.snapScreen", { pct: s.snapLimit })] : []),
      ...(s.snapBroad ? [t("places.snapBroad")] : []), programDrop(s, t)];
    case "aca": return [premiumAt(s, atPay, t), ranges, peak, extraPeakAnnual > 0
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
    case "patternRestarts":
    case "patternLast": return t("places.exampleBands", { state, range: range(s.series!.bands) });
    case "patternFederal":
    case "patternTaxPeak": return t("places.exampleTax", { state, amount: money(s.series!.peakAnnual), pay: money(s.series!.peakPay) });
    case "patternTaxLast": {
      const pay = lastPay(s.series!.bands)!;
      const p = s.points.find(p => p.earnings === pay)!;
      return t("places.exampleTaxLast", { state, amount: money(benefitAnnual(p, "credits")), pay: money(pay) });
    }
    case "patternTaxDrop": {
      const { from, to } = s.series!.drop!;
      const annualAt = (pay: number) => benefitAnnual(s.points.find(p => p.earnings === pay)!, "credits");
      return t("places.exampleTaxDrop", { state, amount: money(annualAt(from) - annualAt(to)), from: money(from), to: money(to) });
    }
    case "patternLargeDrop":
    case "patternSmallDrop": {
      if (vm.benefit === "snap") {
        const drop = s.series!.drop!;
        return t("places.exampleSnapDrop", { state, amount: money(drop.lossMonthly), from: money(drop.from), to: money(drop.to) });
      }
      const d = s.biggestDrop;
      return d.lossMonthly ? t("places.exampleLoss", { state, amount: money(d.lossMonthly), pay: money(d.toAnnual) })
        : t("places.noDrop", { state });
    }
    default: return t("places.exampleMonthly", { state, amount: money(s.rankValue!), pay: money(vm.raise.range.to) });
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
    case "aca": return premiumAt(s, p, t);
    case "credits": return t("places.average", { amount: money(perMonth(s.series!.peakAnnual)), pay: money(s.series!.peakPay) });
    case "all": return "";
  }
}

export function rankAmounts(vm: StoryViewModel, s: StoryStateRecord, t: BmTranslator) {
  const annual = (n: number | null) => n === null ? t("places.none") :
    t("places.rankYear", { amount: money(n) + (n === s.axisTop ? "+" : "") });
  if (vm.benefit === "medicaid") {
    const { adults, basic, kids } = s.coverage;
    const amounts = [t("places.adultShort") + " " + annual(lastPay(adults))];
    if (basic.length) amounts.push(t("places.basicShort") + " " + annual(lastPay(basic)));
    if (hasKids(vm)) amounts.push(t("places.childShort") + " " + annual(lastPay(kids)));
    return amounts;
  }
  if (vm.benefit === "childcare") return [annual(s.help.lastAnnual)];
  const key = vm.benefit === "credits" ? "places.rankPeakYear" : vm.benefit === "aca" ? "places.rankPeakMonth" : "places.rankMonth";
  return [t(key, { amount: money(s.rankValue!) })];
}

export function rankMax(vm: StoryViewModel) {
  return Math.max(1, ...vm.ranked.map(s => vm.benefit === "medicaid"
    ? Math.max(s.rankValue ?? 0, lastPay(s.coverage.kids) ?? 0, lastPay(s.coverage.gaps) ?? 0)
    : s.rankValue ?? 0));
}

export function renderRanking(vm: StoryViewModel, t: BmTranslator) {
  const { benefit, raise: { range: { from } } } = vm;
  const kids = benefit === "medicaid" && hasKids(vm);
  const empty = benefit === "snap" && !vm.ranked[0].rankValue;
  const max = rankMax(vm);
  const pays = Array.from({ length: Math.floor(vm.chartAxisTop / 10000) - 1 }, (_, i) => (i + 1) * 10000);
  const bar = (s: StoryStateRecord) => benefit === "medicaid"
    ? `<svg class="places-rank-coverage" aria-hidden="true" viewBox="0 0 150 100" preserveAspectRatio="none">${coverageShape(s.coverage, max, kids)}</svg>`
    : `<span class="places-rank-track" aria-hidden="true"><span class="places-rank-fill" style="width:${onScale(s.rankValue ?? 0, max)}%"></span></span>`;
  const controls = benefit === "medicaid" || benefit === "credits" ? "" :
    `<label class="bm-field">${esc(t("places.yearly"))}<select class="bm-field__input" id="raise-from">
      ${each(pays, pay => `<option value="${pay}"${when(pay === from, " selected")}>${esc(money(pay))}</option>`)}</select></label>`;
  return `<section class="bm-card" id="raise"><header class="bm-card__header"><h2 class="bm-card__title">${esc(rankTitle(vm, t))}</h2>
    ${controls}<p class="bm-card__note">${esc(t(kids ? "places.medicaidRankKids" : `places.${benefit}RankNote`))}</p></header>
    <div class="bm-card__body">${when(empty, `<p class="bm-notice">${esc(t("places.snapEmpty"))}</p>`)}<div class="bm-frame"><div id="raise-bars" class="places-ranks">${each(vm.ranked, s => {
      return `<button type="button" class="places-rank" data-state="${s.code}" data-value="${s.rankValue ?? ""}">
        <span><strong>${esc(s.name)}${when(vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap", "*")}</strong>
        <span class="places-rank-note">${esc(rankDetail(vm, s, t))}</span></span>
        ${bar(s)}
        <span class="places-rank-numbers">${each(rankAmounts(vm, s, t), value => `<strong>${esc(value)}</strong>`)}</span>
      </button>`;
    })}</div></div>${when(vm.nationalCounts.entryGapCount, `<p class="bm-caption">${esc(t("places.entryGapFootnote"))}</p>`)}
    <button class="bm-button" id="save-raise" type="button">${esc(t("places.saveRaise"))}</button></div></section>`;
}
