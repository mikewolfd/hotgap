import { DEFAULT_HOURS } from "@hotgap/core";
import { bmT, intlLocale } from "../../lib/copy.js";
import { money, unitFigure } from "../../lib/format.js";
import { buildVerdictFacts, renderMessage, type BmParams, type BmTranslator, type BuildVerdictFactsInput, type ComparePick, type VerdictFacts, type WeeksPoint } from "../model/index.js";
import { each, esc, gridlines, linePath, moneyScale, onScale, plotSvg, scrollRegion, when } from "../shared/html.js";
import { chartPosition, chartTag, monthlyFigures } from "./chart.js";

type Schedule = Extract<ComparePick, { kind: "schedule" }>;

export function samePick(a: ComparePick, b: ComparePick) {
  if (a.kind === "heavy" || b.kind === "heavy") return a.kind === b.kind;
  if (a.amount !== b.amount) return false;
  if (a.kind === "schedule") return b.kind === "schedule" && a.hours === b.hours;
  return b.kind === "pay";
}

export const paidHours = (hours: number, overtime: boolean) =>
  overtime && hours > 40 ? 40 + (hours - 40) * 1.5 : hours;

/**
 * Wave 1 samples comparisons at the usual hours. Use the same annual earnings
 * to get its receipt and benefit changes, then name the actual schedule. The
 * hours chart and best-hours search must use the person's real hourly rate.
 */
function atSchedule(input: BuildVerdictFactsInput, pick: Schedule, t: BmTranslator): VerdictFacts {
  const { setup, evaluation } = input;
  const usual = setup.hoursPerWeek ?? DEFAULT_HOURS;
  const overtime = input.overtime ?? setup.overtime;
  const wage = pick.amount ?? Number(setup.payAmount);
  const hours = pick.hours;
  const annual = wage * paidHours(hours, overtime) * 52;
  const top = evaluation.curve.points[evaluation.curve.points.length - 1].earnings;
  if (setup.payUnit !== "hour" || annual > top || !Number.isFinite(annual) || wage * 52 > top) {
    return buildVerdictFacts({ ...input, pick: null });
  }
  const amount = annual / (52 * paidHours(usual, overtime));
  const f = buildVerdictFacts({ ...input, pick: { kind: "pay", amount } });
  const rate = unitFigure(wage, "hour").replace(/\.00$/, "") + t("compare.perHourShort");
  const label = t("levers.hoursValue", { hours });
  const pay = t("levers.schedule", { hours, pay: rate });
  const snapshot = { ...(f.compared?.snapshot ?? f.now), hoursPerWeek: hours, displayPay: wage };
  const { receipt, nearSideReceipt: near, besideDrop: bracket } = snapshot;
  const unchanged = !f.compared;
  f.compared = {
    paycheckDeltaMonthly: 0, spendableCashDeltaMonthly: 0, foodAidDeltaMonthly: 0, refundDeltaAnnual: 0,
    combinedDeltaMonthly: 0, payDeltaMonthly: 0, biggestNonPayChange: null, isHeavy: false, isPinned: false,
    ...f.compared, pick, label, detail: rate, snapshot,
  };
  f.compareOptions = f.compareOptions.map(option => ({ ...option, active: false }));
  const who = input.surface === "citizen" ? "self" : "other";
  const message = (key: string, params?: BmParams) => ({ key, params, fallback: t(key, params) });
  const refund = money(receipt.atTaxTimeAnnual);
  if (f.headline.title.key === "verdict.compareGapDecisionPay") {
    f.headline.title = message("verdict.compareGapDecisionHeavy", { ...f.headline.title.params, hours, pay: rate });
  } else if (bracket && near) {
    const headline = t("verdict.nowBracketHeadline", { pay, who, near: money(near.keptEachMonthMonthly), far: money(receipt.keptEachMonthMonthly) });
    const first = money(near.atTaxTimeAnnual);
    f.headline.title = message("verdict.bracketRefund", { headline, refund: first === refund ? refund : t("verdict.alternatives", { first, second: refund }) });
    f.headline.detail = message("verdict.besideDropDetail", { ...f.headline.detail.params, pay: money(annual),
      from: money(bracket.stepFromAnnual), to: money(bracket.stepToAnnual) });
  } else {
    f.headline.title = message("verdict.nowHeadline", { pay, who, monthly: money(receipt.keptEachMonthMonthly),
      hasRefund: receipt.atTaxTimeAnnual ? "yes" : "no", refund });
    if (unchanged) {
      f.headline.detail = message("levers.same");
      f.headline.additionalDetails = [];
    }
  }
  if (annual > f.now.annualPay) {
    const prefix = t("reports.payHours", { pay: rate, hours });
    f.reportingRules = f.reportingRules.map(r => ({ ...r, verbatimQuestion: prefix + " " + r.questionWithoutPay }));
  }
  // A high wage may fit the new schedule but exceed the sampled range at
  // usual hours. Anchor the hours graph to the selected week in that case.
  const rateSetup = wage * paidHours(usual, overtime) * 52 <= top ? setup : { ...setup, hoursPerWeek: Math.max(1, hours) };
  const atRate = buildVerdictFacts({ ...input, setup: rateSetup, pick: { kind: "pay", amount: wage }, pins: [] });
  f.levers.optimal = atRate.levers.optimal;
  const selected = f.levers.selected;
  selected.hours = hours;
  selected.wage = wage;
  f.weeks = f.hours = atRate.hours;
  if (f.hours) f.hours.householdCombinedAnnual = selected.householdAnnualPay;
  if (f.hours && setup.married) {
    f.hours.headline = message("hours.household", { ...f.hours.headline.params, hours, total: money(selected.householdAnnualPay) });
  }
  return f;
}

export function buildCalculatorFacts(input: BuildVerdictFactsInput, t = bmT): VerdictFacts {
  const { pins = [], pick } = input;
  const schedules = pins.filter(pin => pin.kind === "schedule");
  const base = { ...input, t, pins: pins.filter(pin => pin.kind !== "schedule") };
  const facts = pick?.kind === "schedule" ? atSchedule(base, pick, t) : buildVerdictFacts(base);
  if (input.surface === "helper") {
    // The equivalent pay used for sampling must not hide a different pin
    // that earns the same amount in the person's usual hours.
    if (pick?.kind === "schedule" && facts.pinned.length < base.pins.length) {
      facts.pinned = buildVerdictFacts({ ...base, pick: null }).pinned;
    }
    for (const pin of schedules) {
      if (pick && samePick(pin, pick) || facts.pinned.some(col => samePick(col.pick, pin))) continue;
      const col = atSchedule({ ...base, pins: [] }, pin, t).compared;
      if (col) facts.pinned = [...facts.pinned, { ...col, isPinned: true }];
    }
  }
  return facts;
}

export function renderHoursCurve(facts: VerdictFacts, t = bmT): string {
  if (!facts.weeks) return "";
  const { now, best, avoidsDropHours, bestFullTimeSafeHours, heavyHours, overtime, firstHours, lastHours, points, headline, landmarkRows } = facts.weeks;
  const lead = renderMessage(headline, t);
  const x = (hours: number) => onScale(hours - firstHours, lastHours - firstHours);
  const figures = (p: WeeksPoint) => monthlyFigures(p.nearSideMonthly, p.keepsMonthly);
  // A vertical segment at a discontinuity shows both possible answers at those hours.
  const pairs = points.flatMap(p => (p.nearSideMonthly === null ? [p.keepsMonthly] : [p.nearSideMonthly, p.keepsMonthly])
    .map(amount => [x(p.hours), amount] as const));
  const scale = moneyScale(pairs.map(([, amount]) => amount));
  const path = linePath(pairs.map(([at, amount]) => [at, scale.yOf(amount)]));
  const hoursLabel = t("setup.hoursLabel");
  const comparingWage = facts.compared && Math.abs(facts.weeks.wage - facts.now.displayPay) > 1e-6;
  const usualHours = facts.compared?.pick.kind !== "schedule" || now.hours === facts.now.hoursPerWeek;
  const nowLabel = !usualHours ? t("levers.selected") : comparingWage ? t("hours.usualHours") : t("compare.now").toLocaleLowerCase(intlLocale());
  const ticks = points.filter(p => p.hours > firstHours && p.hours < lastHours && p.hours % 10 === 0);
  const selectedHours = facts.levers.selected.hours;
  const selected = facts.compared?.pick.kind === "schedule" ? points.find(p => p.hours === selectedHours) : null;
  const landmarks = selected && !landmarkRows.includes(selected) ? [...landmarkRows, selected] : landmarkRows;
  const rows = [...landmarks.filter(p => p.hours !== now.hours), now].sort((a, b) => a.hours - b.hours);
  const at = x(now.hours), y = scale.yOf(now.keepsMonthly);
  const wageRate = "$" + facts.weeks.wage.toFixed(2).replace(/\.00$/, "") + t("compare.perHourShort");
  const tag = comparingWage
    ? `${t("hours.usualAtWage", { hours: now.hours, wage: wageRate })}: ${figures(now)}`
    : `${now.hours}h ${nowLabel}: ${figures(now)}`;
  const kept = t("receipt.totalKept");
  const caption = `${hoursLabel} · ${kept}`;
  // Place the current-hours tag below the dot when a peak sits immediately to its left so the plateau stays unobstructed.
  const placeBelow = now.nearSideMonthly !== null || (now.hours > best.hours && now.hours - best.hours <= 12 && y < 70) ||
    (avoidsDropHours !== null && now.hours > avoidsDropHours && y < 70);
  const toggle = `<label class="bm-choice calc-hours__overtime"><input class="bm-choice__input" id="hours-overtime" data-overtime-toggle="1" type="checkbox"${when(overtime, " checked")}>${esc(t("setup.overtimeLabel"))}</label>`;
  const ccdfNote = facts.meta.ccdfMode === "off" ? ""
    : " " + t(facts.ccdfModelGap ? "hours.ccdfModeEntryGap" : facts.meta.ccdfMode === "continuing" ? "hours.ccdfModeContinuing" : "hours.ccdfModeNew");
  const caveat = t(overtime ? "hours.footnoteOvertime" : "hours.footnote") + ccdfNote;
  const extraDotHours = selected?.hours ?? avoidsDropHours ?? (facts.compared?.isHeavy ? heavyHours : null);
  const extraPoint = extraDotHours && extraDotHours !== now.hours ? points.find(p => p.hours === extraDotHours) : null;
  const extraDot = extraPoint
    ? `<span class="bm-chart__dot bm-chart__dot--compared" style="${chartPosition(x(extraPoint.hours), scale.yOf(extraPoint.keepsMonthly))}"></span>` : "";
  const rowSuffix = (p: WeeksPoint) => {
    const h = p.hours;
    const base = h === now.hours ? ", " + nowLabel.toLocaleLowerCase(intlLocale())
      : h === selected?.hours ? ", " + t("levers.selected")
      : h === avoidsDropHours ? ", " + t("hours.avoidsDrop")
      : h === bestFullTimeSafeHours ? ", " + t("hours.avoidsDropFullTime")
      : h === heavyHours ? ", " + t("compare.heavyWeeks").toLocaleLowerCase(intlLocale()) : "";
    return p.nearSideMonthly !== null ? base + ", " + t("hours.atCutoff") : base;
  };
  const hasCutoffRow = rows.some(p => p.nearSideMonthly !== null);
  return `<p>${esc(lead)}</p>${toggle}<p class="bm-caption">${esc(caveat)}</p><figure class="bm-chart bm-chart--scaled">
    <figcaption class="calc-hours-key" aria-hidden="true">${esc(tag)}</figcaption>
    <div class="bm-chart__plot">${gridlines(scale, money)}
      ${plotSvg(lead + " " + tag, `<path class="bm-chart__line" d="${path}"></path>`)}
      <div aria-hidden="true">${extraDot}<span class="bm-chart__dot" style="${chartPosition(at, y)}"></span>
        ${chartTag(at, y, tag, now.nearSideMonthly !== null, placeBelow)}</div>
    </div>
    <div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
      <span class="bm-chart__tick" style="--x:0">${esc(firstHours)}h</span>
      ${each(ticks, p => `<span class="bm-chart__tick bm-chart__optional" style="--x:${x(p.hours)}">${esc(p.hours)}h</span>`)}
      ${when(lastHours > firstHours, `<span class="bm-chart__tick" style="--x:100">${esc(lastHours)}h</span>`)}
      <span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">${esc(hoursLabel)}</span>
    </div></figure>
    ${when(hasCutoffRow, `<p class="bm-caption">${esc(t("hours.cutoffNote"))}</p>`)}
    <div class="bm-table-scroll"${scrollRegion(caption)}><table class="bm-table">
      <caption class="bm-sr-only">${esc(caption)}</caption>
      <thead><tr><th scope="col">${esc(hoursLabel)}</th><th scope="col">${esc(kept)}</th></tr></thead>
      <tbody>${each(rows, p => `<tr><th scope="row">${esc(p.hours)}${esc(rowSuffix(p))}</th><td>${esc(figures(p))}</td></tr>`)}</tbody>
    </table></div>`;
}
