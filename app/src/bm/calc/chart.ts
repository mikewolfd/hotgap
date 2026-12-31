import { bmT, intlLocale } from "../../lib/copy.js";
import { capitalize, listOf, money, signedMoney, tickMoney } from "../../lib/format.js";
import { formatWeeklyHoursAtWage, weeklyHoursAtWage, renderMessage, type BmTranslator, type PointSnapshot, type VerdictFacts } from "../model/index.js";
import { dropLine, each, esc, gridlines, linePath, moneyScale, onScale, payTicks, payTickValues, plotSvg, when } from "../shared/html.js";

export interface MoneyCurveOptions {
  showPins?: boolean;
  /** The headline has just named the cause. Keep the loss and units on the plot. */
  compact?: boolean;
  /** Extreme double-warning budget fallback: omit the footer caption too. */
  hideNote?: boolean;
  t?: BmTranslator;
}

const alternatives = new Intl.ListFormat(intlLocale(), { type: "disjunction" });
export const monthlyFigures = (near: number | null, far: number) =>
  near === null ? money(far) : alternatives.format([money(near), money(far)]);

export const chartPosition = (x: number, y: number) => `--x:${x};--y:${y}`;
export function chartTag(x: number, y: number, text: string, two: boolean, forceBelow = false): string {
  const below = forceBelow || y < (two ? 55 : 24);
  return `<span class="bm-chart__tag${when(below, " bm-chart__tag--below")}" style="${chartPosition(x, y)}">${esc(text)}</span>`;
}

export function cutoffHours(facts: VerdictFacts, annual: number, atOriginalWage: number | null, t: BmTranslator): string {
  const { selected, youWage, youPayUnit } = facts.levers;
  if (youPayUnit !== "hour" || atOriginalWage === null) return "";
  const hours = selected.wage === youWage ? atOriginalWage : weeklyHoursAtWage(annual, selected.wage, facts.meta.overtime);
  return formatWeeklyHoursAtWage(hours, selected.wage, t) ?? "";
}

export function submittedOnAxis(facts: VerdictFacts): number {
  return facts.now.annualPay + facts.levers.baselineSpouseAnnual - facts.levers.spouseAnnual;
}

export function householdContext(facts: VerdictFacts, t: BmTranslator): string {
  if (!facts.levers.married) return "";
  const spouse = facts.hours?.spousePayDisplay ?? t("hours.spouseAnnual", { amount: money(facts.levers.spouseAnnual) });
  return t("levers.chartContext", { who: facts.surface === "citizen" ? "self" : "other", spouse });
}

export function renderMoneyCurve(facts: VerdictFacts, { showPins = true, compact = false, hideNote = false, t = bmT }: MoneyCurveOptions = {}): string {
  const { curveSeries, axisTop, now, compared, drops } = facts;
  const x = (pay: number) => onScale(pay, axisTop);
  const floor = showPins ? facts.levers.spouseAnnual : 0;
  const baseline = submittedOnAxis(facts);
  const inRange = baseline >= 0 && baseline <= axisTop;
  const amounts = curveSeries.map(p => p.keptMonthly);
  if (showPins && inRange) amounts.push(now.receipt.keptMonthly);
  const scale = moneyScale(amounts);
  const nowX = x(baseline), nowY = scale.yOf(now.receipt.keptMonthly);
  const thousands = (pay: number) => tickMoney(pay + floor, "year");
  const line = linePath(curveSeries.map(p => [x(p.annualPay), scale.yOf(p.keptMonthly)]));
  const next = showPins && facts.nextDrop;
  const shape = each(drops, d => dropLine(d.toAnnual, axisTop, next && d.toAnnual === next.toAnnual ? "" : " calc-drop--secondary")) + `<path class="bm-chart__line" d="${line}"></path>`;
  const pinned = compared?.snapshot ?? now;
  const figures = (p: PointSnapshot) => monthlyFigures(p.besideDrop && p.nearSideReceipt ? p.besideDrop.nearMonthly : null, p.receipt.keptMonthly);
  const title = showPins ? t("receipt.totalKept") : t("receipt.caption");
  const rate = facts.compareOptions[0].detail;
  const schedules = compared?.schedules;
  const pair = schedules ? t("levers.pair", { worker: schedules.worker, spouse: schedules.spouse }) : "";
  const description = [
    title, t("receipt.eachMonthCol"), `${money(floor)} – ${money(axisTop + floor)}/${t("setup.units.year")}`,
    showPins && `${rate}: ${figures(now)}`,
    showPins && compared && `${pair || compared.label} ${schedules?.rate ?? compared.detail}: ${figures(pinned)}`,
    drops.length && `${t("drops.title")}: ${listOf(drops.map(d => [money(d.toAnnual + floor), showPins && cutoffHours(facts, d.toAnnual, d.weeklyHoursAtWage, t)].filter(Boolean).join(", ")))}`,
  ].filter(Boolean).join(". ");

  let label = "";
  if (next) {
    const at = x(next.toAnnual);
    const showNet = next.lossPerMonth > 0;
    const shortCause = (msg: typeof next.causeText) =>
      capitalize(renderMessage(msg, t)).replace(/ a month\b/gi, "/mo").replace(/ al mes\b/gi, "/mes");
    const isEntryGap = !!facts.ccdfModelGap && next.isChildcare;
    const cause = compact && showNet && !(isEntryGap && compared) ? "" : shortCause(next.causeText);
    const secondary = !compact && next.secondaryCauseText ? shortCause(next.secondaryCauseText) : "";
    const atPay = next.fromAnnual < next.toAnnual
      ? `${thousands(next.fromAnnual)}–${thousands(next.toAnnual)}/${t("setup.units.year")}`
      : `${thousands(next.toAnnual)}/${t("setup.units.year")}`;
    const fullCause = secondary ? `${cause} + ${secondary}` : cause;
    const line1 = fullCause
      ? `${atPay} ${t(isEntryGap ? "drops.entryLimitCutoff" : "drops.cutoffWord")}: ${fullCause}`
      : isEntryGap ? `${atPay} ${t("drops.entryLimitTag")}` : atPay;
    const followCandidates = !compact
      ? drops.filter(d => d.fromAnnual >= next.toAnnual && d.toAnnual > next.toAnnual && d.toAnnual <= next.toAnnual + 5000 && d.lossPerMonth >= 200)
      : [];
    const follow = followCandidates.length
      ? followCandidates.reduce((a, b) => b.lossPerMonth > a.lossPerMonth ? b : a)
      : undefined;
    const followHours = follow && cutoffHours(facts, follow.toAnnual, follow.weeklyHoursAtWage, t);
    const followText = follow
      ? " " + esc(t("drops.followOn", { name: follow.primaryLabel, pay: thousands(follow.toAnnual), loss: signedMoney(-follow.lossPerMonth) })) +
        when(followHours, `<span class="calc-cutoff-hours"> · ${esc(followHours)}</span>`)
      : "";
    const hours = cutoffHours(facts, next.toAnnual, next.weeklyHoursAtWage, t);
    label = `<div class="bm-chart__drop-labels" aria-hidden="true">
      <p class="bm-chart__drop-label${when(at > 58, " bm-chart__drop-label--before")}" style="--x:${at}">
        ${esc(line1)}${when(hours, `<span class="calc-cutoff-hours"> · ${esc(hours)}</span>`)}${when(showNet, '<br><span class="calc-net-separator"> · </span>')}${when(showNet, esc(t("drops.netMonthly", { amount: signedMoney(-next.lossPerMonth) })) + followText)}
      </p></div>`;
  }

  let pins = "", tick = "";
  if (showPins) {
    const at = x(pinned.annualPay), y = scale.yOf(pinned.receipt.keptMonthly);
    const both = inRange && !!compared;
    const nearDrop = drops.some(d => Math.abs(x(d.toAnnual) - at) < 5);
    const pay = pair || (compared?.isHeavy || compared?.pick.kind === "schedule" ? `${pinned.hoursPerWeek}h` : compared?.label ?? rate);
    // A nearby starting point can sit above the new curve. Clear both
    // points with the label, without moving either value to make room.
    const close = both && Math.abs(at - nowX) < 20 && Math.abs(y - nowY) < 25;
    const below = (nearDrop && y < 70) || (close ? Math.min(y, nowY) : y) < (pinned.besideDrop ? 55 : 24);
    const tagY = close ? below ? Math.max(y, nowY) : Math.min(y, nowY) : y;
    pins = `<div aria-hidden="true">
      ${when(both, `<span class="bm-chart__dot" style="${chartPosition(nowX, nowY)}"></span>`)}
      <span class="bm-chart__dot${when(compared, " bm-chart__dot--compared")}" style="${chartPosition(at, y)}"></span>
      ${chartTag(at, tagY, `${pay}: ${figures(pinned)}`, !!pinned.besideDrop, below)}
    </div>`;
    if (inRange) {
      // Center the label on Now, clamped to the two ends of the axis.
      const offset = `clamp(-${nowX}cqw, -50%, calc(${+(100 - nowX).toFixed(2)}cqw - 100%))`;
      tick = `<span class="bm-chart__tick bm-chart__tick--second-line" style="--x:${nowX};translate:${offset}">${esc(thousands(baseline))} = ${esc(t("compare.now"))}</span>`;
    }
  }

  const hasFixedCare = (pinned.receipt.lines.find(l => l.id === "childcareBill")?.annual ?? 0) !== 0;
  const note = !showPins ? t("receipt.eachMonthSubtitle")
    : [facts.levers.married ? t("levers.axis", { amount: money(floor) }) : "",
      facts.meta.hasCappedCare ? t("receipt.cappedCare") : hasFixedCare ? t("receipt.fixedCare") : ""].filter(Boolean).join(" · ");
  const context = showPins ? householdContext(facts, t) : "";
  return `<figure class="bm-card bm-chart bm-chart--scaled">
    <figcaption class="bm-chart__caption"><h2 class="bm-card__title">${esc(title)}</h2>
      ${when(context, `<p class="bm-caption calc-chart-context">${esc(context)}</p>`)}</figcaption>
    ${label}<div class="bm-chart__plot">${gridlines(scale, money)}${plotSvg(description, shape)}${pins}</div>
    <div class="bm-chart__axis${when(showPins, " bm-chart__axis--two-lines")}" aria-hidden="true">
      ${payTicks(payTickValues(axisTop), axisTop, thousands)}${tick}
    </div>${when(note && (!hideNote || facts.levers.married), `<p class="bm-caption calc-chart__note">${esc(note)}</p>`)}</figure>`;
}
