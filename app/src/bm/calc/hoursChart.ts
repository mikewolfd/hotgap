import { bmT, intlLocale } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { renderMessage, type VerdictFacts, type WeeksPoint } from "../model/index.js";
import { each, esc, gridlines, linePath, moneyScale, onScale, plotSvg, scrollRegion, when } from "../shared/html.js";
import { chartPosition, chartTag, monthlyFigures } from "./chart.js";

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
  const hoursLabel = t(facts.levers.married ? facts.surface === "citizen" ? "hours.yourHours" : "hours.firstHours" : "setup.hoursLabel");
  const comparingWage = facts.levers.householdChanged || facts.compared && Math.abs(facts.weeks.wage - facts.now.displayPay) > 1e-6;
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
      <thead><tr><th scope="col">${esc(hoursLabel)}</th><th scope="col">${esc(t("hours.cash"))}</th><th scope="col">${esc(kept)}</th></tr></thead>
      <tbody>${each(rows, p => `<tr><th scope="row">${esc(p.hours)}${esc(rowSuffix(p))}</th><td>${esc(money(p.monthlyCashOnly))}</td><td>${esc(figures(p))}</td></tr>`)}</tbody>
    </table></div>`;
}
