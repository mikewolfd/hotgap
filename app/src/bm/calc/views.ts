import { ESI_FULL_TIME_HOURS, fromAnnual } from "@hotgap/core";
import type { ApiErrorCode, Coded, EsiSummary, PayUnit, ResolvedLocalOffice } from "@hotgap/core";
import { bmT, coreText, deferralUntil } from "../../lib/copy.js";
import { capitalize, listOf, money, quotedPrice, signedMoney, tickMoney, unitFigure } from "../../lib/format.js";
import { localProgramName } from "../../lib/names.js";
import {
  basicHealthPlanName, renderMessage, formatWeeklyHoursAtWage, weeklyHoursAtWage, effectiveHours, type BmTranslator, type CalcSurface, type ReceiptLine, type ReportingRuleItem, type TaxSubLineId, type VerdictFacts,
} from "../model/index.js";
import { card, disclosure, each, esc, explainedButton, onScale, scrollRegion, twice, when } from "../shared/html.js";
import { cutoffHours, submittedOnAxis, renderMoneyCurve } from "./chart.js";
import { renderHoursCurve } from "./hoursChart.js";

const who = (facts: VerdictFacts) => facts.surface === "citizen" ? "self" : "other";
const button = (id: string, label: string, primary = false) =>
  `<button class="bm-button${when(primary, " bm-button--primary")}" id="${esc(id)}" type="button">${esc(label)}</button>`;

export function renderPayPills(facts: VerdictFacts, t = bmT): string {
  const custom = facts.compared && !facts.compareOptions.some(o => o.active);
  return each(facts.compareOptions, ({ label, active, detail }, i) =>
    `<button type="button" class="bm-pill" id="pay-option-${i}" data-option="${i}" aria-pressed="${active}">${esc(renderMessage(label, t))}<span class="bm-pill__detail">${esc(detail)}</span></button>` +
    (i === 0 && custom ? `<button type="button" id="compare-custom" class="bm-pill" aria-pressed="true">${esc(t("levers.custom"))}</button>` : ""));
}

export function renderCompareStrip(facts: VerdictFacts, opts: { typedValue?: string; typedError?: string; unit?: PayUnit; customActive?: boolean; t?: BmTranslator } = {}): string {
  if (facts.stopped) return "";
  const { typedValue = "", typedError = "", customActive = false, t = bmT } = opts;
  const unit = facts.weeks ? "hour" : opts.unit;
  const suffix = !unit || unit === "hour" ? t("compare.perHourShort") : "/" + t("setup.units." + unit);
  const label = unit === "hour" ? t("compare.otherLabel") : t("compare.groupLabel") + " " + suffix;
  const custom = unit ? `<label class="bm-pill-input${when(customActive && !typedError, " calc-pill-input--active")}">
    <input class="bm-pill-input__input" id="other-pay" inputmode="decimal" aria-label="${esc(label)}"
      placeholder="${esc(t("compare.otherPlaceholder"))}" value="${esc(typedValue)}" aria-describedby="other-pay-error"${when(typedError, ' aria-invalid="true"')}>
    <span class="bm-pill-input__unit">${esc(suffix)}</span></label>` : "";
  return `<section class="calc-strip calc-compare" id="compare" aria-label="${esc(t("compare.label"))}">
    <div class="calc-compare__bar"><span class="bm-label" aria-hidden="true">${esc(t("compare.label"))}</span>
      <div class="bm-pill-row" id="pay-row"><div class="bm-row" id="pay-options" role="group" aria-label="${esc(t("compare.groupLabel"))}">${renderPayPills(facts, t)}${custom}</div></div>
    </div><p class="bm-error" id="other-pay-error" role="alert">${esc(typedError)}</p></section>`;
}

export function renderVerdictBand(facts: VerdictFacts, t = bmT, separateHeavyCaveats = false, extraHtml = ""): string {
  const { headline } = facts;
  const tone = { good: "bm-band--good", bad: "bm-band--bad", warn: "bm-band--warn" }[headline.tone];
  const movedKeys = separateHeavyCaveats
    ? new Set(["verdict.heavyWithOvertime", "verdict.heavyStraightTime", "verdict.heavyFixedCare"])
    : null;
  const detail = [headline.detail, ...headline.additionalDetails.filter(m => !movedKeys?.has(m.key))]
    .map(msg => renderMessage(msg, t)).join(" ");
  return `<div class="bm-band ${tone}"><div class="bm-band__body">
    <h1 class="bm-band__title">${esc(renderMessage(headline.title, t))}</h1><p>${esc(detail)}</p>${extraHtml}</div></div>`;
}

export function renderNotCountedBanner(facts: VerdictFacts, t = bmT, print = false, compact = false): string {
  if (!facts.notCountedBanner) return "";
  const help = print || compact ? "" : `<span class="calc-not-counted__help"><span>${esc(t("verdict.notCountedHelp"))}</span>
    <a href="tel:18669687842">${esc(t("stop.wipaShort"))}</a>
    <a href="https://www.shiphelp.org" rel="noopener noreferrer">${esc(t("stop.ship"))}</a>
    <a href="tel:18007721213">${esc(t("stop.ssaShort"))}</a></span>`;
  return `<div class="calc-not-counted" role="note"><p>${esc(t("verdict.notCounted"))}</p>${help}</div>`;
}

function officeLinks(office: ResolvedLocalOffice, t: BmTranslator, print = false, compact = false): string {
  const { phone, phoneLabel, phoneSource, statePortal: site } = office;
  const direct = phoneSource !== "211";
  const dc = phoneSource === "state" && phoneLabel === "DC Public Benefits Call Center";
  const label = direct ? t("reports.callOffice", { office: dc ? t("office.dcPhoneLabel") : phoneLabel }) : t("office.call211");
  if (print) return `<strong>${esc(label)}${direct ? " " + esc(phone) : ""}</strong>`;
  const digits = phone.replace(/\D/g, "");
  const number = digits.replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
  const style = compact ? "bm-button bm-button--text" : "bm-button";
  const link = `<a class="${style}" href="tel:${digits}">${esc(label)}${direct ? " " + esc(number) : ""}</a>`;
  return link + (site && /^https?:\/\//i.test(site.url)
    ? `<a class="${style}" href="${esc(site.url)}" rel="noopener noreferrer">${esc(t(dc ? "office.districtDirect" : "reports.stateWebsite", { agency: site.agencyName }))}</a>` : "");
}

// The stop decision precedes evaluation. Only the directory is needed at that point.
export function renderStopCard(facts: Pick<VerdictFacts, "stopScreen"> | { office: ResolvedLocalOffice; hasChildren?: boolean }, t = bmT): string {
  const screen = "stopScreen" in facts ? facts.stopScreen : null;
  const say = (key: "headline" | "body" | "kidsNote") => esc(screen ? renderMessage(screen[key], t) : t("stop." + key));
  const office = "office" in facts ? facts.office : facts.stopScreen.office;
  const hasChildren = "stopScreen" in facts ? facts.stopScreen.hasChildren : (facts.hasChildren ?? true);
  const wipaPhone = screen?.wipaPhone ?? "1-866-968-7842";
  const wipaUrl = screen?.wipaUrl ?? "https://choosework.ssa.gov";
  const phone = screen?.eldercarePhone ?? "1-800-677-1116";
  return `<section class="bm-card bm-card--stop"><div class="bm-card__body">
    <h1 class="bm-card__headline">${say("headline")}</h1><p>${say("body")}</p>${when(hasChildren, `<p>${say("kidsNote")}</p>`)}
    <div class="calc-stop-resources">
      <p class="bm-caption">${esc(t("stop.freeHelp"))}</p>
      <ul class="calc-stop-groups" role="list">
        <li><strong>${esc(t("stop.groupDisability"))}</strong>
          <a class="bm-button bm-button--text" href="tel:${wipaPhone.replace(/\D/g, "")}">${esc(t("stop.wipa"))}</a>
          <a class="bm-button bm-button--text" href="${esc(wipaUrl)}" rel="noopener noreferrer">${esc(t("stop.wipaWeb"))}</a></li>
        <li><strong>${esc(t("stop.groupMedicare"))}</strong>
          <a class="bm-button bm-button--text" href="${esc(screen?.shipUrl ?? "https://www.shiphelp.org")}" rel="noopener noreferrer">${esc(t("stop.ship"))}</a>
          <a class="bm-button bm-button--text" href="tel:${phone.replace(/\D/g, "")}">${esc(t("stop.eldercare"))}</a></li>
        <li><strong>${esc(t("stop.groupRetirement"))}</strong>
          <a class="bm-button bm-button--text" href="tel:18007721213">${esc(t("stop.ssaRetirement"))}</a></li>
      </ul>
    </div>
    <div class="calc-stop-local">
      <p class="bm-caption">${esc(t(hasChildren ? "stop.groupFamilyKids" : "stop.groupFamilyLocal"))}</p>
      <div class="bm-row">${officeLinks(office, t)}</div>
    </div>
    <div class="calc-stop-actions">
      ${button("change-medicare", t("stop.changeAnswer"))}
      <div class="calc-stop-actions__bypass">${button("continue-anyway", t("stop.continueAnyway"))}
        <p class="bm-caption">${esc(t("stop.continueNote"))}</p></div>
    </div>
  </div></section>`;
}

// The directory's English rules include technical language. Preserve all
// thresholds, trigger conditions and dates when presenting those sentences.
export function plainRule(text: string): string {
  return text.replace(/\u2019/g, "'")
    .replace(/federal poverty level/g, "federal poverty line")
    .replace(/SNAP, Medicaid or TANF/g, "SNAP, Medicaid, or TANF")
    .replace(/income, work or household members/g, "income, work, or household members")
    .replace(/Child care eligibility/g, "Child care help")
    .replace(/CCCAP eligibility period/g, "CCCAP period")
    .replace(/report and verify/g, "report and document")
    .replace(/may establish income eligibility/g, "may show that income is within the limit")
    .replace(/show income eligibility/g, "show that income is within the limit")
    .replace(/check our eligibility/g, "check whether we qualify")
    .replace(/my new job/g, "this pay change");
}

function neutralizeAnon(text: string): string {
  return text.replace(/asks you to report/g, "asks workers to report")
    .replace(/\bIf you were\b/g, "If a household was")
    .replace(/\byour own\b/gi, "the local")
    .replace(/\byour county\b/gi, "the county")
    .replace(/\byour next\b/gi, "the next")
    .replace(/\bYour\b/g, "The")
    .replace(/\byour\b/g, "the")
    .replace(/you need help/g, "the family needs help")
    .replace(/if you stop working or attending training/g, "if work or training stops")
    .replace(/if you stop working/g, "if work stops")
    .replace(/if you stop/gi, "if participation stops")
    .replace(/unless you already have one/g, "unless the household already has one")
    .replace(/unless you already get it/g, "unless the household already gets it")
    .replace(/\byou\b/gi, "the household");
}

function trigger(rule: ReportingRuleItem, anonymous: boolean): string {
  const parts = [plainRule(rule.triggerSummary)];
  if (rule.localizedTimingNote) parts.push(plainRule(rule.localizedTimingNote));
  if (rule.localizedNote) parts.push(plainRule(rule.localizedNote));
  const summary = parts.join(" ");
  return anonymous ? neutralizeAnon(summary) : summary;
}

function question(rule: ReportingRuleItem | undefined, anonymous: boolean, t: BmTranslator): string {
  if (!rule) return t("profile.questions.ends");
  if (!anonymous) return plainRule(rule.verbatimQuestion);
  return plainRule(rule.questionWithoutPay)
    .replace(/\b([Dd])o (I|we)\b/g, "$1oes the family")
    .replace(/\b(I|we)\b/g, "the family").replace(/\b(my|our)\b/g, "the")
    .replace(/\b([Dd])o you /g, "$1oes the office ").replace(/you received/g, "the office received")
    .replace(/\byou\b/g, "the office");
}

export function renderReports(facts: VerdictFacts, t: BmTranslator, print = false): string {
  const { reportingRules, office } = facts;
  const jobOffer = reportingRules.find(rule => rule.jobPlanOffer);
  const rules = !print && jobOffer && (facts.compared?.payDeltaMonthly ?? 0) <= 0 ? [jobOffer] : reportingRules;
  const anon = print && facts.handout.anonymous;
  const helperTone = !print && facts.surface === "helper";
  const neutralize = anon || helperTone;
  const heavy = !!facts.compared?.isHeavy;
  const schedule = facts.compared?.pick.kind === "schedule";
  const title = jobOffer ? t("guide.reports") : helperTone && facts.compared
    ? heavy || schedule
      ? t("reports.titleHeavyHelperPay", { hours: facts.compared.snapshot.hoursPerWeek, pay: schedule ? facts.compared.detail : facts.compareOptions[0].detail })
      : t("reports.titleHelperPay", { pay: facts.compared.label })
    : !print && schedule ? t("guide.reports")
    : t(heavy
      ? (!print && facts.surface === "citizen" ? "reports.titleHeavy" : "reports.titleHeavyHelper")
      : (!print && facts.surface === "citizen" ? "reports.titleRaise" : "reports.title"));
  const askKey = helperTone ? "reports.askEachHelper" : "reports.askEach";
  const snapTarget = facts.compared?.snapshot ?? facts.now;
  const spouseAnnual = snapTarget.receipt.lines.find(l => l.id === "spousePay")?.annual ?? 0;
  const modeledMonthlyPay = money(Math.round((snapTarget.annualPay + spouseAnnual) / 12));
  const renderRuleItem = (rule: ReportingRuleItem) => {
    const deadlineKey = rule.windowDays === 10 && rule.windowStarts === "month_end" ? "reports.deadlines.month10"
      : rule.program === "childcare" && rule.windowDays === 10 ? "reports.deadlines.care10"
      : rule.windowDays === 10 ? "reports.deadlines.days10"
      : rule.windowDays === 30 ? "reports.deadlines.days30"
      : rule.program === "schoolmeals" ? (rule.schoolmealsUniversal ? "reports.deadlines.schoolYearUniversal" : "reports.deadlines.schoolYear")
      : rule.program === "childcare" ? "reports.deadlines.care12mo"
      : rule.program === "wic" ? "reports.deadlines.wic"
      : rule.program === "tanf" ? "reports.deadlines.tanf"
      : "";
    const deadline = !print && deadlineKey ? `<span class="bm-table__note calc-report-deadline">${esc(t(deadlineKey))}</span>` : "";
    const name = `<strong>${esc(rule.displayName)}${deadline}</strong>`;
    const acaPrefix = rule.acaAssumedOverMedicaid && !anon
      ? t(helperTone ? "reports.acaOverMedicaidPrefixHelper" : "reports.acaOverMedicaidPrefix") + " "
      : "";
    const baseText = acaPrefix + trigger(rule, neutralize);
    const snapExtra = rule.program === "snap" && !anon && facts.meta.snap130Monthly > 0
      ? t("reports.snap130Monthly", { amount: money(facts.meta.snap130Monthly), pay: modeledMonthlyPay }) + " " : "";
    const smiExtra = rule.program === "childcare" && !anon && facts.meta.smi85Monthly && facts.meta.smi85Annual
      ? t("reports.ccdf85Smi", { monthly: money(facts.meta.smi85Monthly), annual: money(facts.meta.smi85Annual), pay: modeledMonthlyPay }) + " " : "";
    const zeroExtra = rule.checkedZero && !anon
      ? " " + t(helperTone ? "reports.checkedZeroHelper" : "reports.checkedZero") : "";
    const extraAsk = !print ? `<span class="bm-table__note">${esc(t(askKey, { question: question(rule, anon, t) }))}</span>` : "";
    return `<li class="bm-reports__item">${name}<span>${esc(snapExtra + smiExtra + baseText + zeroExtra)}${extraAsk}</span></li>`;
  };
  const isChangeRule = (rule: ReportingRuleItem) =>
    rule.program === "medicaid" || rule.program === "chip" || rule.program === "aca" || rule.program === "tanf" || rule.program === "ssi" || rule.program === "ssdi";
  const changeRules = rules.filter(isChangeRule);
  const noReportRules = rules.filter(r => !isChangeRule(r) && !!r.schoolmealsUniversal);
  const thresholdRules = rules.filter(r => !isChangeRule(r) && !r.schoolmealsUniversal);
  const list = each(rules, renderRuleItem);
  const groupCount = [changeRules, thresholdRules, noReportRules].filter(g => g.length > 0).length;
  const groupedList = !print && groupCount > 1
    ? (changeRules.length ? `<h3 class="calc-report-group">${esc(t("reports.groupChangeRules"))}</h3><ul class="bm-reports" role="list">${each(changeRules, renderRuleItem)}</ul>` : "") +
      (thresholdRules.length ? `<h3 class="calc-report-group">${esc(t("reports.groupThresholdRules"))}</h3><ul class="bm-reports" role="list">${each(thresholdRules, renderRuleItem)}</ul>` : "") +
      (noReportRules.length ? `<h3 class="calc-report-group">${esc(t("reports.groupNoReportRules"))}</h3><ul class="bm-reports" role="list">${each(noReportRules, renderRuleItem)}</ul>` : "")
    : when(list, `<ul class="bm-reports" role="list">${list}</ul>`);
  const floorNote = t("reports.federalFloorNote");
  const floor = rules.some(r => r.scope === "federal_floor") ? esc(neutralize ? neutralizeAnon(floorNote) : floorNote) : "";
  const isDc = facts.state === "DC";
  const acaRule = rules.find(r => r.program === "aca");
  const marketplaceRaw = acaRule
    ? (acaRule.displayName && !/marketplace|premium/i.test(acaRule.displayName)
      ? t(isDc ? "reports.marketplaceStateNoteDc" : "reports.marketplaceStateNote", { name: acaRule.displayName })
      : t(isDc ? "reports.marketplaceNoteDc" : "reports.marketplaceNote"))
    : "";
  const marketplace = marketplaceRaw ? esc(neutralize ? neutralizeAnon(marketplaceRaw) : marketplaceRaw) : "";
  const ask = esc(t("reports.askPrompt", { question: question(rules[0], anon, t) }));
  const countyPrograms = rules.filter(r => ["snap", "medicaid", "childcare", "tanf"].includes(r.program)).map(r => r.displayName);
  const scopeLead = !print && countyPrograms.length
    ? `<p class="bm-caption">${esc(t(isDc ? "reports.countyOfficeScopeDc" : "reports.countyOfficeScope", { programs: listOf(countyPrograms) }))}</p>` : "";
  if (print) return `<section><h2 class="bm-card__title">${esc(title)}</h2>
    ${when(list, `<ul class="bm-reports" role="list">${list}</ul>`)}
    <p>${floor}${when(floor && marketplace, " ")}${marketplace}${when(floor || marketplace, " ")}${officeLinks(office, t, true)}. ${ask}</p></section>`;
  return card(title, `<div class="bm-card__body">
    ${groupedList}${when(floor, `<p class="bm-caption">${floor}</p>`)}
    ${when(marketplace, `<p class="bm-caption">${marketplace}</p>`)}
    ${scopeLead}<div class="bm-row">${officeLinks(office, t)}</div></div>`);
}

export function renderReportingCard(facts: VerdictFacts, t = bmT): string {
  return facts.compared && (facts.compared.payDeltaMonthly > 0 || facts.reportingRules.some(r => r.jobPlanOffer))
    ? renderReports(facts, t) : "";
}

function receiptLabel(line: ReceiptLine, facts: VerdictFacts, t: BmTranslator): string {
  const { id } = line;
  const params = id === "snap" || id === "childcare" || id === "tanf"
    ? { name: facts.programs.find(p => p.programId === id)?.displayName ?? localProgramName(facts.state, id, facts.locale) }
    : undefined;
  return t("receipt.rows." + id, params);
}

const taxComponents: TaxSubLineId[] = [
  "federalIncomeTax", "employeePayrollTax", "selfEmploymentTax", "stateIncomeTax", "localAndOtherTax",
];

function change(delta: number, t: BmTranslator): string {
  if (!delta) return `<span class="bm-change">${twice("–", ", " + t("receipt.unchanged"))}</span>`;
  const tone = delta > 0 ? "bm-change--up" : "bm-change--down";
  return `<span class="bm-change ${tone}">${twice(signedMoney(delta), `, ${t("compare.label")}: ${signedMoney(delta)}`)}</span>`;
}

function planPrice(offer: EsiSummary, employerPlanMonthly: number | null) {
  return {
    cost: employerPlanMonthly != null ? quotedPrice(employerPlanMonthly) : money(offer.annualContribution / 12),
    rate: (offer.affordabilityRate * 100).toFixed(2) + "%",
  };
}

export function renderMoneyTable(facts: VerdictFacts, t = bmT, print = false): string {
  const { now, compared, pinned } = facts;
  const extraCols = [
    ...compared ? [{ col: compared, unpin: compared.isPinned ? "active" : "", activeCompare: !compared.isPinned }] : [],
    ...pinned.map((col, pinIndex) => ({ col, unpin: String(pinIndex), activeCompare: false })),
  ].sort((a, b) => a.col.snapshot.annualPay - b.col.snapshot.annualPay);
  const columns = [
    { label: t("compare.now"), detail: facts.compareOptions[0].detail, snapshot: now, unpin: "", activeCompare: false },
    ...extraCols.map(({ col, unpin, activeCompare }) => ({
      label: col.schedules ? t("receipt.couple", { who: who(facts), worker: col.schedules.worker, spouse: col.schedules.spouse }) : col.label,
      detail: col.schedules?.rate ?? col.detail, snapshot: col.snapshot, unpin, activeCompare,
    })),
  ];
  const receipts = columns.map(c => c.snapshot.receipt);
  const headers = (withUnpin: boolean) => each(columns, ({ label, detail, snapshot, unpin, activeCompare }) => {
    const chip = !print && withUnpin && unpin
      ? `<button type="button" class="bm-chip calc-unpin" id="unpin-${esc(unpin)}" data-unpin="${esc(unpin)}" aria-label="${esc(t("helper.unpinColumn", { label }))}">${esc(t("helper.pinnedTag"))} ×</button>`
      : !print && withUnpin && activeCompare && facts.surface === "helper" && pinned.length > 0
      ? `<span class="bm-chip calc-comparing-tag">${esc(t("helper.comparingTag"))}</span>` : "";
    return `<th scope="col">${esc(label)}<span class="bm-table__rate">${esc(detail)}${when(snapshot.besideDrop, " " + esc(t("receipt.afterTheDrop")))}</span>${chip}</th>`;
  });
  const table = (title: string, rows: string, withUnpin = true) => `<div class="bm-table-scroll"${scrollRegion(title)}><table class="bm-table">
    <caption class="bm-sr-only">${esc(title)}</caption><thead><tr><th scope="col">${esc(t("receipt.eachMonthCol"))}</th>${headers(withUnpin)}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
  const row = (label: string, amounts: number[], note = "", rowClass = "", suffix = "", action = "") =>
    `<tr${when(rowClass, ` class="${rowClass}"`)}><th scope="row">${esc(label)}${when(note, `<span class="bm-table__note">${esc(note)}</span>`)}${action}</th>
      ${each(amounts, (amount, i) => `<td>${esc(money(amount) + suffix)}${i ? change(amount - amounts[0], t) : ""}</td>`)}</tr>`;
  const snapIdx = now.receipt.lines.findIndex(l => l.id === "snap");
  const careIdx = now.receipt.lines.findIndex(l => l.id === "childcare");
  const snapJumpedOnCareDrop = !print && receipts.slice(1).some(r =>
    snapIdx >= 0 && careIdx >= 0 &&
    r.lines[snapIdx].monthly > now.receipt.lines[snapIdx].monthly &&
    r.lines[careIdx].monthly < now.receipt.lines[careIdx].monthly);
  const splitCashFood = !print && receipts.some(r => r.foodAidMonthly > 0);
  const hasCareLines = receipts.some(r => r.lines.some(l => (l.id === "childcare" || l.id === "childcareBill") && l.monthly !== 0));
  const hasMealsOrWic = receipts.some(r => r.lines.some(l => (l.id === "schoolmeals" || l.id === "wic") && l.monthly !== 0));
  const subsidized = facts.meta.ccdfMode !== "off";
  const capped = columns.some(c => c.snapshot.careCapMode === "capped");
  const monthlyPrice = (amount: number) => t("receipt.monthlyPrice", { amount: money(amount) });
  const prices = capped ? columns.map(c => monthlyPrice(c.snapshot.careMarketMonthly)) : [];
  const careBillNote = capped ? t(facts.state === "DC" ? "receipt.rows.childcareBillCappedDc" : "receipt.rows.childcareBillCapped", {
    who: facts.surface === "citizen" ? "self" : "other",
    cost: columns.map(c => monthlyPrice(c.snapshot.careCostMonthly)).join(" → "),
    market: prices.every(price => price === prices[0]) ? prices[0] : prices.join(" → "),
    copay: columns.every(c => c.snapshot.careCapMode === "capped") ? "yes" : "no",
  })
    : facts.provenance.childcare.tag === "entered"
    ? t(subsidized ? "receipt.rows.childcareBillEntered" : "receipt.rows.childcareBillEnteredPlain")
    : t(subsidized ? "receipt.rows.childcareBillEstimate" : "receipt.rows.childcareBillEstimatePlain");
  const medicalNote = () => {
    const paid = columns.filter(c => c.snapshot.receipt.medicalOopAssumption !== "none");
    if (!paid.length) {
      if (!facts.meta.hasEmployerCoverage || !facts.levers.offer?.usedMarketplaceBecauseUnaffordable) return "";
      const selected = facts.compared?.snapshot ?? facts.now;
      const bhp = facts.programs.find(p => p.programId === "bhp");
      const basic = !!bhp && (facts.compared
        ? (bhp.fromAnnual === 0 ? selected.annualPay >= 0 : selected.annualPay > bhp.fromAnnual) &&
          selected.annualPay < bhp.untilAnnual && !selected.jobPlan
        : !!bhp.available);
      const plan = basic && basicHealthPlanName(facts.state, t);
      const price = planPrice(facts.levers.offer, facts.levers.employerPlanMonthly);
      if (plan) return t("receipt.rows.freeBasic", { ...price, plan });
      const aca = facts.programs.find(p => p.programId === "aca");
      const hasAca = !!aca && (facts.compared
        ? (aca.segments ?? [{ fromAnnual: aca.fromAnnual, untilAnnual: aca.untilAnnual }])
          .some(s => selected.annualPay >= s.fromAnnual && selected.annualPay <= s.untilAnnual)
        : aca.status === "on");
      return hasAca ? t("receipt.rows.freeMarketplace", price) : "";
    }
    const jobs = paid.filter(c => c.snapshot.receipt.medicalOopAssumption === "employer_plan");
    if (jobs.length) {
      // The submitted schedule keeps its own quote when the comparison changes.
      const notes = jobs.map(c => t(c.snapshot.jobPlan === "quote" ? "receipt.rows.medicalOopEmployerQuoted" : "receipt.rows.medicalOopEmployer"));
      const job = notes.every(n => n === notes[0]) ? notes[0] : jobs.map((c, i) => `${c.label}: ${notes[i]}`).join(" ");
      return jobs.length === paid.length ? job : job + " " + t("receipt.rows.medicalOopMarketplace");
    }
    if (facts.meta.hasEmployerCoverage) return t("receipt.rows.medicalOopMarketplace");
    const adultOnly = paid.every(c => c.snapshot.receipt.medicalOopAssumption === "marketplace_adult_only");
    return t(adultOnly ? "receipt.rows.medicalOopAdultMarketplaceNoJobPlan" : "receipt.rows.medicalOopNoJobPlan");
  };
  const rows = each(now.receipt.lines, (line, i) => {
    if (line.isAnnualRefund) return "";
    const amounts = receipts.map(r => r.lines[i].monthly);
    const editCare = !print && line.id === "childcareBill" && !!facts.levers.care;
    if (line.onlyWhenPresent && !amounts.some(Boolean) && !editCare) return "";
    const editPlan = !print && line.id === "medicalOOP" &&
      (facts.meta.hasEmployerCoverage ? facts.meta.source === "live" : amounts.some(Boolean));
    const action = editPlan
      ? `<button type="button" class="bm-button bm-button--text calc-update-plan" id="update-plan">${esc(t(facts.meta.hasEmployerCoverage ? "levers.editPlan" : "levers.updatePlan"))}</button>`
      : editCare ? `<button type="button" class="bm-button bm-button--text calc-update-plan" id="edit-care">${esc(t("levers.editCare"))}</button>` : "";
    const note = line.id === "snap" && snapJumpedOnCareDrop ? t("receipt.snapJumpNote")
      : line.id === "medicalOOP" && !print ? medicalNote()
      : line.id === "childcareBill" && !print ? amounts.some(Boolean) ? careBillNote : ""
      : (line.noteKey ? t(line.noteKey) : "");
    return row(receiptLabel(line, facts, t), amounts, note, "", "", action);
  })
    + when(splitCashFood,
      row(t("receipt.monthlyCashRow"), receipts.map(r => r.spendableCashMonthly), t(hasCareLines ? "receipt.monthlyCashNote" : "receipt.monthlyCashNoteNoCare"), "calc-table__sub")
      + row(t(hasMealsOrWic ? "receipt.monthlyFoodRow" : "receipt.monthlyFoodRowSnap"), receipts.map(r => r.foodAidMonthly), "", "calc-table__sub"))
    + row(t("receipt.ofThatEachMonth"), receipts.map(r => r.keptEachMonthMonthly), "", "calc-table__sub")
    + row(t("receipt.onceAtTaxTime"), receipts.map(r => r.atTaxTimeAnnual), t("receipt.onceAtTaxTimeNote"), "calc-table__annual", "/" + t("setup.units.year"))
    + row(t("receipt.totalKept"), receipts.map(r => r.keptMonthly), t("receipt.totalKeptNote"), "bm-table__total");
  const footnote = (content: string) => `<p class="bm-card__footnote bm-caption">${content}</p>`;
  let detail = "";
  if (now.receipt.mode === "legacy_residual_2_145" && now.receipt.baselineBadge) {
    detail = footnote(`<span class="bm-chip bm-chip--estimate">${esc(renderMessage(now.receipt.baselineBadge, t))}</span> ${esc(t("receipt.legacyBaselineNote"))}`);
  } else {
    const tax = receipts.map(r => r.lines.find(l => l.id === "taxes")?.subLines);
    if (tax[0]?.length) {
      // The exact receipt suppresses zero-valued optional components.
      const subRows = each(taxComponents, id => row(t("receipt.taxSubLines." + id),
        tax.map(lines => lines?.find(l => l.id === id)?.monthly ?? 0)));
      const title = t("receipt.rows.taxes");
      detail = disclosure(print ? "handout-tax-breakdown" : "tax-breakdown", title, table(title, subRows, false));
    }
  }
  const hasCareCapGap = !print && subsidized && columns.some(c => c.snapshot.careCapMode === "gap");
  const ccdfRuleNote = !print && facts.meta.ccdfMode !== "off" && !facts.ccdfModelGap
    ? footnote(esc(t(facts.meta.ccdfMode === "continuing" ? "receipt.ccdfContinuingNote" : "receipt.ccdfNewNote"))) : "";
  const ccdfCapNote = hasCareCapGap ? footnote(esc(t("receipt.ccdfCapGapNote"))) : "";
  const roundingNote = !print ? footnote(esc(t("receipt.roundingNote"))) : "";
  const beside = columns.filter(c => c.snapshot.besideDrop);
  const caveat = each(beside, c => {
    const bracket = c.snapshot.besideDrop!;
    return footnote(esc(`${c.label} (${money(bracket.stepFromAnnual)} – ${money(bracket.stepToAnnual)}): ${t("receipt.afterTheDrop")}.`));
  });
  return table(t("receipt.caption"), rows) + detail + ccdfRuleNote + ccdfCapNote + roundingNote + caveat;
}

export function renderProgramBars(facts: VerdictFacts, t = bmT): string {
  if (!facts.programs.length) return "";
  const baseline = submittedOnAxis(facts);
  const hasNow = baseline >= 0 && baseline <= facts.axisTop;
  const now = onScale(baseline, facts.axisTop);
  const floor = facts.levers.spouseAnnual;
  const cmp = facts.compared ? onScale(facts.compared.snapshot.annualPay, facts.axisTop) : null;
  const rows = each(facts.programs, p => {
    const to = onScale(p.untilAnnual, facts.axisTop);
    const from = Math.min(to, onScale(p.fromAnnual, facts.axisTop));
    const hideRedundantTo = p.note.key === "programs.toPay" && !p.lastsPastAxis && p.status !== "could" && to > 0;
    // Split ranges already include the hours for each cutoff beside its label.
    const hours = p.segments?.length ? null : formatWeeklyHoursAtWage(p.weeklyHoursAtWage, facts.levers.selected.wage, t);
    const note = [hideRedundantTo ? "" : renderMessage(p.note, t), hours].filter(Boolean).join(" · ");
    const off = p.status === "off" || p.available === false, could = p.status === "could";
    const isTaxCredit = p.programId === "eitc" || p.programId === "ctc" || p.programId === "stateCredits";
    const covered = t(p.holder === "child"
      ? could ? "programs.childCoveredIfEnrolled" : "programs.childCovered"
      : could ? "programs.ifEnrolled" : "programs.covered");
    const value = off ? "–" : p.isCoverage || p.monthlyNow === null ? could && p.untilKnown === false ? "?" : covered
      : p.isPremiumCredit ? t("programs.creditAmount", { amount: money(p.monthlyNow) })
      : isTaxCredit ? t("programs.yearlyAvg", { amount: money(p.monthlyNow) })
      : could ? signedMoney(p.monthlyNow) : money(p.monthlyNow);
    const before = !p.previous ? "" : p.previous.status === "off" || p.previous.available === false
      ? t("programs.off") : p.isCoverage ? covered : money(p.previous.monthlyNow ?? 0);
    const spoken = off ? t(p.isCoverage ? "programs.notCovered" : "programs.nothingNow")
      : could && p.isCoverage ? t("programs.couldNote") : value;
    // An offer observed only at today's pay is not a known end point; omit the truncated bar so it never looks like a cliff at Now.
    const unmappedOffer = could && p.untilKnown === false;
    const end = p.lastsPastAxis ? "→" : unmappedOffer || !to ? "" : tickMoney(p.untilAnnual + floor, "year");
    const variant = could ? " bm-programs__bar--could" : off ? " bm-programs__bar--off" : "";
    const barsHtml = p.segments && p.segments.length > 1
      ? each(p.segments, seg => {
        const segTo = onScale(seg.untilAnnual, facts.axisTop);
        const segFrom = Math.min(segTo, onScale(seg.fromAnnual, facts.axisTop));
        return `<span class="bm-programs__bar${variant}" style="--to:${segTo};left:${segFrom}%;width:${+(segTo - segFrom).toFixed(2)}%"></span>`;
      })
      : `<span class="bm-programs__bar${variant}" style="--to:${to};left:${from}%;width:${+(to - from).toFixed(2)}%"></span>`;
    const trackHtml = unmappedOffer
      ? `<span class="bm-programs__track calc-programs__track--unmapped" aria-hidden="true"><span class="calc-programs__unmapped">${esc(t("programs.couldNoCutoff"))}</span></span>`
      : `<span class="bm-programs__track" aria-hidden="true">
        ${barsHtml}
        <span class="bm-programs__end${when(p.endsInDrop, " bm-programs__end--drop")}" style="--to:${to}">${esc(end)}</span>
        ${when(hasNow, `<span class="bm-programs__now" style="--x:${now}"></span>`)}${when(cmp !== null && (!hasNow || Math.abs(cmp - now) >= 1), `<span class="calc-programs__compare" style="--x:${cmp}"></span>`)}</span>`;
    const name = p.programId === "schoolmeals" ? t("receipt.rows.schoolmeals")
      : ["snap", "childcare", "tanf"].includes(p.programId) ? t("receipt.rows." + p.programId, { name: p.displayName }) : p.displayName;
    return `<li class="bm-programs__item${when(p.isCoverage && p.previous, " calc-coverage-change")}" data-program="${p.programId}">
      <span class="bm-programs__name">${esc(name)}<span class="bm-programs__note">${esc(note)}</span></span>
      ${trackHtml}
      <span class="bm-programs__value${when(off, " bm-programs__value--none")}">${twice(value, spoken)}${when(before, `<span class="calc-was">${esc(t("programs.was", { value: before }))}</span>`)}</span></li>`;
  });
  const hasCould = facts.programs.some(p => p.status === "could");
  const legend = [
    ["bm-legend__swatch--on", cmp !== null ? t("programs.legendSelected") : t("programs.legendOn", { who: who(facts) })],
    ["bm-legend__swatch--off", t("programs.legendOff")],
    ...(facts.programs.some(p => p.endsInDrop) ? [["calc-swatch-drop", t("programs.legendDrop")]] : []),
    ...(hasCould ? [["bm-legend__swatch--could", t("programs.legendCould")]] : []),
  ];
  return card(t("programs.title"), `<ul class="bm-programs" role="list">${rows}</ul>
    <p class="bm-card__footnote bm-legend" aria-hidden="true">${each(legend, ([style, text]) =>
      `<span class="bm-legend__item"><span class="bm-legend__swatch ${style}"></span>${esc(text)}</span>`)}</p>`,
    { note: (facts.levers.married ? t("programs.combined") + " " : "") +
      t(cmp !== null ? "programs.scaleNoteCompared" : "programs.scaleNote", {
        floor: tickMoney(floor, "year"), axisTop: tickMoney(facts.axisTop + floor, "year"),
      }) });
}

function renderDropItems(drops: readonly VerdictFacts["drops"][number][], facts: VerdictFacts, anonymous: boolean, t: BmTranslator): string {
  return `<ul class="bm-drops" role="list">${each(drops, d => {
    const cause = capitalize(renderMessage(d.causeText, t));
    const yearly = `${tickMoney(anonymous ? d.fromAnnual : d.householdFromAnnual, "year")}–${tickMoney(anonymous ? d.toAnnual : d.householdToAnnual, "year")}/${t("setup.units.year")}`;
    const pay = anonymous || d.toHourly === null || d.fromHourly === null ? esc(yearly)
      : `${esc(unitFigure(d.fromHourly, "hour") + "–" + unitFigure(d.toHourly, "hour") + t("compare.perHourShort"))}<span class="bm-drops__yearly">${esc(yearly)}</span>`;
    const text = anonymous ? `${cause}. ${money(d.fromAnnual)} – ${money(d.toAnnual)}: ${signedMoney(-d.lossPerMonth)}/${t("setup.units.month")}`
      : facts.levers.married ? t("drops.household", { cause, loss: money(d.lossPerMonth), from: money(d.householdFromAnnual),
        to: money(d.householdToAnnual), workerFrom: money(d.fromAnnual), workerTo: money(d.toAnnual), spouse: money(facts.levers.spouseAnnual) })
      : t("drops.itemBody", { cause, who: who(facts), loss: money(d.lossPerMonth), to: money(d.toAnnual), from: money(d.fromAnnual) });
    const hours = anonymous ? "" : cutoffHours(facts, d.toAnnual, d.weeklyHoursAtWage, t);
    const limit = d.isChildcare ? d.newFamilyLimitAnnual : null;
    const newHours = anonymous || limit === null ? "" : cutoffHours(facts, limit,
      weeklyHoursAtWage(limit, facts.levers.youWage, facts.meta.overtime), t);
    const newFamily = limit === null ? "" : [t("drops.newFamilyNote", { limit: money(limit) }), newHours].filter(Boolean).join(" ");
    const until = d.deferral && (deferralUntil(d.deferral.reason) ?? d.deferral.until);
    const badge = until ? ` <span class="bm-deferral">${esc(t("drops.deferredBadge", { until }))}</span>` : "";
    return `<li class="bm-drops__item"><span class="bm-drops__pay">${pay}${when(hours, `<span class="calc-drop-hours">${esc(hours)}</span>`)}</span><span>${esc(text)} ${esc(newFamily)}${badge}</span></li>`;
  })}</ul>`;
}

export function renderDropList(facts: VerdictFacts, opts: { aheadOnly?: boolean; anonymous?: boolean; t?: BmTranslator } = {}): string {
  const { aheadOnly, anonymous = false, t = bmT } = opts;
  if (aheadOnly) {
    return facts.handout.dropsAhead.length ? renderDropItems(facts.handout.dropsAhead, facts, anonymous, t) : "";
  }
  if (!facts.drops.length) return "";
  const ahead = facts.drops.filter(d => d.isAhead);
  const earlier = facts.drops.filter(d => !d.isAhead);
  if (anonymous || !earlier.length) return renderDropItems(facts.drops, facts, anonymous, t);
  const mainList = ahead.length
    ? renderDropItems(ahead, facts, false, t)
    : `<p class="bm-caption">${esc(t("verdict.noDropsAhead", { axisTop: money(facts.axisTop + facts.levers.spouseAnnual) }))}</p>`;
  const earlierDrawer = `<details class="bm-disclosure calc-earlier-drops" id="earlier-drops"><summary class="bm-disclosure__summary"><span class="bm-caption">${esc(t("drops.earlierTitle", { count: earlier.length }))}</span></summary><div class="bm-disclosure__body">${renderDropItems(earlier, facts, false, t)}</div></details>`;
  return mainList + earlierDrawer;
}

export function renderUnclaimedBands(facts: VerdictFacts, opts: { anonymous?: boolean; print?: boolean; compact?: boolean; t?: BmTranslator } = {}): string {
  const { anonymous, print = !!anonymous, compact = false, t = bmT } = opts;
  return each(print ? facts.handout.unclaimedIncluded : facts.unclaimed, offer => {
    const title = anonymous ? t("unclaimed.titleAnon", { program: offer.displayName }) : renderMessage(offer.title, t);
    const detailText = anonymous ? offer.untilKnown ? t("unclaimed.detailAnon", { until: money(offer.untilAnnual) }) : ""
      : compact ? t("unclaimed.detailNowShort") : renderMessage(offer.detail, t);
    const detail = !anonymous && facts.compared?.isHeavy && offer.detail.key === "unclaimed.detailNow"
      ? t("unclaimed.detailNowHeavy") : detailText;
    const toggle = !print && facts.surface === "helper" ? `<button class="bm-button calc-handout-toggle" id="toggle-${esc(offer.program)}"
      type="button" data-toggle-unclaimed="${esc(offer.program)}" aria-pressed="${offer.onHandout}">${esc(t(offer.onHandout ? "unclaimed.onHandout" : "unclaimed.addToHandout"))}</button>` : "";
    const callHelp = !print && facts.surface === "citizen"
      ? `<div class="calc-offer-links">${officeLinks(facts.office, t, false, true)}</div>` : "";
    return `<section class="bm-band bm-band--good bm-band--offer"><div class="bm-band__body">
      <h2 class="bm-band__title">${esc(title)}</h2>${when(detail, `<p>${esc(detail)}</p>`)}</div>${toggle}${callHelp}</section>`;
  });
}

function notice(title: string, body: string, t: BmTranslator, office: ResolvedLocalOffice, print = false): string {
  return `<div class="bm-notice" role="note"><h2 class="bm-card__title">${esc(title)}</h2>
    <p>${esc(body)}</p>${when(!print, `<div class="bm-row">${officeLinks(office, t, false, true)}</div>`)}</div>`;
}

export function renderWaitlistNotices(facts: VerdictFacts, t = bmT, print = false): string {
  if (print && facts.handout.anonymous && facts.waitlistedNotices.length) {
    return notice(t("unclaimed.waitlistTitle"), listOf(facts.waitlistedNotices.map(n => n.displayName)), t, facts.office, true);
  }
  const helperTone = !print && facts.surface === "helper";
  return each(facts.waitlistedNotices, n => {
    const body = renderMessage(n.reason, t);
    return notice(n.displayName, helperTone ? neutralizeAnon(body) : body, t, facts.office, print);
  });
}

export function renderCcdfGapNotice(facts: VerdictFacts, t = bmT, print = false, prominent = false): string {
  const gap = facts.ccdfModelGap;
  if (!gap) return "";
  if (print) return notice(gap.programName, renderMessage(gap.message, t), t, facts.office, true);
  const askKey = facts.surface === "helper" ? "reports.askEachHelper" : "reports.askEach";
  const ask = facts.compared ? `<p class="bm-caption">${esc(t(askKey, { question: t("programs.ccdfModelGapQuestion") }))}</p>` : "";
  if (prominent) {
    return `<div class="calc-not-counted calc-gap-banner" role="note"><p><strong>${esc(gap.programName)}:</strong> ${esc(renderMessage(gap.message, t))}</p><span class="calc-not-counted__help">${officeLinks(facts.office, t, false, true)}</span>${ask}</div>`;
  }
  return `<div class="bm-notice" role="note"><h2 class="bm-card__title">${esc(gap.programName)}</h2>
    <p>${esc(renderMessage(gap.message, t))}</p>${ask}<div class="bm-row">${officeLinks(facts.office, t)}</div></div>`;
}

export function renderHowItsMade(facts: VerdictFacts, t = bmT): string {
  const keys = [facts.stopScreen.hasChildren ? "method.kept" : "method.keptNoKids", "method.monthly", "method.taxCredits"];
  if (facts.meta.ccdfMode === "continuing" && !facts.ccdfModelGap) keys.push("method.careLimit");
  keys.push("method.gridStep", "footer.estimate");
  return each(keys, key => `<p>${esc(t(key))}</p>`);
}

export function renderShareButtons(t = bmT, surface: CalcSurface = "citizen"): string {
  const helper = surface === "helper";
  return explainedButton("copy-answers",
    t(helper ? "share.copyWithAnswersHelper" : "share.copyWithAnswers"),
    t(helper ? "share.copyWithAnswersDetailHelper" : "share.copyWithAnswersDetail")) +
    explainedButton("copy-blank", t("share.copyBlank"), t(helper ? "share.copyBlankDetailHelper" : "share.copyBlankDetail"));
}

export function renderLoadingState(t = bmT, heavy = false): string {
  return `<div class="bm-page__main calc-narrow calc-loading"><h1 class="bm-card__headline" role="status">${esc(t(heavy ? "errors.loadingHeavy" : "errors.loading"))}</h1><div class="calc-loading__bar" aria-hidden="true"></div></div>`;
}

export function renderErrorState(error: ApiErrorCode | "network" | "timeout",
  { detail, message, t = bmT }: { detail?: string; message?: Coded; t?: BmTranslator } = {}): string {
  let reason = t(error === "rate_limited" ? "errors.rateLimited" : error === "busy" ? "errors.busy" : "errors.other");
  if (error === "bad_input") {
    reason = message?.code === "place.territory" ? t("setup.errors.place") : coreText(message, detail ?? reason);
    if (/\u2014|hotgap|\b(eligibility|portal|verify|compliance|case)\b/i.test(reason)) reason = t("setup.title");
  }
  return `<div class="bm-page__main calc-narrow"><h1 class="bm-card__headline">${esc(t("errors.title"))}</h1>
    <p role="alert" class="bm-error">${esc(reason)}</p>${button("retry", t("errors.tryAgain"), true)}</div>`;
}

export interface LeverOptions {
  spousePay?: number;
  spouseHours?: number | null;
  employerCoverage?: boolean;
  planCost?: string;
  pending?: boolean;
  payBase?: number;
  spouseBase?: number;
}

function renderLevers(facts: VerdictFacts, t: BmTranslator, options: LeverOptions, overtime: string, suggestions: string) {
  const { selected, shortcut, care, youPayUnit, married, spousePayUnit, spouseAnnual, hasEmployerCoverage } = facts.levers;
  const helper = facts.surface === "helper";
  const range = (id: string, label: string, value: number, text: string, min: number, max: number, step: number) =>
    `<div class="calc-range"><label for="${id}">${esc(label)}</label><strong aria-hidden="true">${esc(text)}</strong>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" aria-valuetext="${esc(text)}"></div>`;
  const hours = (id: string, key: string, value: number) =>
    range(id, t("levers." + key), value, t("levers.hoursValue", { hours: value }), 0, Math.max(60, value), 1);
  const wage = (id: string, key: string, unit: PayUnit, amount: number, anchor: number, limit: number) => {
    const step = { hour: 0.5, week: 10, month: 50, year: 500 }[unit];
    // Anchor the step to the entered cents so a rate like $18.27 never snaps to $18.50.
    const value = +amount.toFixed(2);
    const min = +(value % step).toFixed(2);
    const max = Math.max(value, Math.min(limit, Math.max(80 * step, Math.ceil(anchor * 2 / step) * step + min)));
    const label = unit === "hour" ? t("levers." + key)
      : t(id === "lever-pay" ? "levers.payUnit" : "levers.spousePayUnit", { unit: t("setup.units." + unit) });
    return range(id, label, value, unitFigure(value, unit), min, max, step);
  };
  const spousePay = options.spousePay ?? facts.levers.spouseWage ?? (spousePayUnit === "hour" ? 0 : spouseAnnual);
  const spouseHours = options.spouseHours ?? facts.levers.spouseHours ?? 0;
  const context = married ? t("levers.combined", { amount: money(selected.householdAnnualPay) }) : "";
  const snapshot = facts.compared?.snapshot ?? facts.now;
  const receipt = snapshot.receipt;
  const meals = receipt.lines.some(l => l.id === "schoolmeals" && l.monthly > 0);
  const wic = receipt.lines.some(l => l.id === "wic" && l.monthly > 0);
  const snap = receipt.lines.some(l => l.id === "snap" && l.monthly > 0);
  const foodKey = wic || !snap ? "monthlyFoodAid" : meals ? "foodMeals" : "foodSnap";
  const pending = facts.meta.spousePreview || options.pending;
  const amount = (id: string, key: string, value: number) =>
    `<div><dt>${esc(t("levers." + key))}</dt><dd id="${id}">${esc(money(value))}</dd></div>`;
  const plan = options.employerCoverage ?? hasEmployerCoverage;
  const { offer, employerPlanMonthly, planEstimateMonthly } = facts.levers;
  const quote = options.planCost ?? String(employerPlanMonthly ?? "");
  const keepCoverage = offer && !offer.affordable && offer.usedMarketplaceBecauseUnaffordable;
  const pausedAtZero = !pending && plan && !offer?.tier && selected.hours === 0;
  const pausedBelowFullTime = !pending && plan && !offer?.tier && selected.hours > 0 && selected.hours < ESI_FULL_TIME_HOURS;
  const planPaused = pausedAtZero || pausedBelowFullTime;
  const market = localProgramName(facts.state, "aca", facts.locale);
  const bhp = basicHealthPlanName(facts.state, t);
  const coverage = bhp ? t("levers.marketOrBhp", { market, bhp }) : market;
  const usesFallback = !snapshot.adultCovered && !snapshot.inCoverageGap && (
    snapshot.receipt.medicalOopAssumption !== "none" ||
    facts.programs.some(p => (p.programId === "aca" && p.status === "on") || (p.programId === "bhp" && p.available))
  );
  const planNote = pending ? t("setup.more.planCostHint")
    : pausedAtZero ? t("levers.planPausedZero")
    : pausedBelowFullTime ? t("levers.planPausedBelowFullTime", {
      married: married ? "yes" : "no",
      usesFallback: usesFallback ? "yes" : "no",
      coverage,
    })
    : !offer?.tier ? t("setup.more.planCostHint")
    : t(offer.affordable ? "levers.affordable" : keepCoverage
      ? "levers.keepCoverage" : "levers.cheaperPlan", {
      ...planPrice(offer, employerPlanMonthly),
      price: offer.isUserQuote ? "quote" : "estimate",
      ...(keepCoverage && { threshold: money(offer.affordabilityThresholdAnnual), coverage }),
    });
  const showQuote = plan && facts.meta.source === "live";
  const familyNote = !!offer?.tier && (married || facts.stopScreen.hasChildren);
  const sampleSpousePay = facts.now.receipt.lines.find(line => line.id === "spousePay")?.annual ?? 0;
  const offline = !pending && facts.meta.source === "archetype" && (married || plan);
  const sampleNote = married ? t("levers.offlineSpouse", { amount: money(sampleSpousePay) }) : t("levers.offline");
  return `<aside class="bm-card calc-levers" id="levers" aria-labelledby="levers-title">
    <h2 id="levers-title" class="bm-card__title">${esc(t("levers.title"))}</h2>
    <div class="calc-ranges">
      ${when(youPayUnit === "hour", hours("lever-hours", helper ? "hoursHelper" : "hours", selected.hours))}
      ${wage("lever-pay", helper ? "payHelper" : "pay", youPayUnit, selected.wage,
        options.payBase ?? facts.levers.youWage, fromAnnual(facts.axisTop, youPayUnit, Math.max(1, effectiveHours(selected.hours, facts.meta.overtime))))}
      ${when(married && spousePayUnit === "hour", hours("lever-spouse-hours", "spouseHours", spouseHours))}
      ${married && spousePayUnit ? wage("lever-spouse-pay", "spousePay", spousePayUnit, spousePay, options.spouseBase ?? spousePay,
        fromAnnual(500_000, spousePayUnit, Math.max(1, spouseHours))) : ""}
    </div>
    <div class="calc-lever-body">
      <label class="bm-choice"><input class="bm-choice__input" type="checkbox" id="lever-coverage" name="hasEmployerCoverage"${when(plan, " checked")}>${esc(t(married ? "levers.eitherPlan" : "levers.plan"))}</label>
      ${when(showQuote, `<label class="bm-field${when(planPaused, " calc-field--paused")}">${esc(t("setup.more.planCost"))}
        <input class="bm-field__input" id="lever-plan-cost" inputmode="decimal" placeholder="${planEstimateMonthly}" value="${esc(quote)}" aria-describedby="lever-plan-note"></label>`)}
      <div class="calc-lever-body" id="lever-results">
      ${when(showQuote, planPaused
        ? `<p class="bm-caption calc-plan-paused" id="lever-plan-note"><span class="bm-chip bm-chip--estimate">${esc(t(pausedAtZero ? "levers.planPausedZeroTag" : "levers.planPausedTag"))}</span> ${esc(planNote)}</p>`
        : `<p class="bm-caption" id="lever-plan-note">${esc(planNote)}${when(familyNote, "<br>" + esc(t("levers.familyQuotes")))}</p>`)}
      ${care ? `<details class="calc-care" id="lever-care-details">
        <summary>${esc(t(snapshot.careCapMode === "capped" ? "levers.careMarketSummary" : "levers.careSummary", { amount: money(care.amount) }))}</summary>
        <label class="bm-field">${esc(t(care.subsidized ? "setup.childcareBillSubsidizedLabel" : "setup.childcareBillLabel"))}
          <input class="bm-field__input" id="lever-care" type="number" inputmode="decimal" min="0" step="0.01" required value="${care.amount}"></label>
        ${care.subsidized ? `<p class="bm-caption">${esc(t("setup.noCareHint"))}</p>` : ""}
        ${button("lever-apply-care", t("levers.applyCare"))}
        ${care.amount > 0 ? button("lever-zero-care", t("levers.zeroCare")) : ""}
      </details>` : ""}
      ${overtime}
      ${when(context, `<p class="calc-household-total">${esc(context)}</p>`)}
      ${when(pending, `<p class="calc-updating" role="status">${esc(t(facts.meta.spousePreview ? "levers.updating" : "levers.planPending"))}</p>`)}
      <dl class="calc-amounts">
        ${amount("lever-cash", helper ? "cashHelper" : "monthlyCashOnly", selected.monthlyCashOnly)}
        ${when(selected.monthlyFoodAid > 0, amount("lever-food", foodKey, selected.monthlyFoodAid))}
        ${amount("lever-all-in", "monthlyAllIn", selected.monthlyAllIn)}
      </dl>
      <p class="bm-caption">${esc(t("levers.credits"))}</p>
      ${when(facts.compared?.snapshot.besideDrop ?? (!facts.compared && facts.now.besideDrop), `<p class="bm-caption">${esc(t("levers.bracket"))}</p>`)}
      ${when(offline, `<p class="bm-caption calc-offline">${esc(sampleNote)}</p>`)}
      <div class="calc-lever-actions">
        ${shortcut && !pending ? button("lever-best", t("levers.tryHours", { hours: shortcut.hours, amount: money(shortcut.delta), comparing: facts.compared ? "yes" : "no" }), true) : ""}
        ${button("lever-reset", t(helper ? "levers.resetHelper" : "levers.reset"))}
      </div>
      ${suggestions}
    </div></div></aside>`;
}

function renderGuide(facts: VerdictFacts, reports: string, programs: string, t: BmTranslator) {
  const sections = [
    ["result-top", "guide.answer"], ...(programs ? [["programs", "programs.title"]] : []),
    ...(reports ? [["reports", "guide.reports"]] : []), ["money", "receipt.titleSelf"],
    ...(facts.hours ? [["hours", "guide.hours"]] : []), ["drops", "guide.drops"],
  ];
  return `<nav id="guide" class="calc-guide" aria-label="${esc(t("guide.title"))}">
    ${each(sections, ([id, key], i) => `<a href="#${id}"${when(!i, ' aria-current="location"')}>${esc(t(key))}</a>`)}</nav>`;
}

export function renderCalculatorMain(facts: VerdictFacts, t = bmT, options: LeverOptions = {}): string {
  if (facts.stopped) return `<div class="bm-page__main calc-narrow">${renderStopCard(facts, t)}</div>`;
  const helper = facts.surface === "helper";
  const heavyOvertime = !!(facts.compared && (facts.compared.isHeavy || facts.compared.pick.kind === "schedule") &&
    facts.compared.snapshot.hoursPerWeek > 40);
  let chart = renderMoneyCurve(facts, { t });
  const reporting = renderReportingCard(facts, t);
  const offers = renderUnclaimedBands(facts, { t });
  const waitlists = renderWaitlistNotices(facts, t), gap = renderCcdfGapNotice(facts, t);
  const table = renderMoneyTable(facts, t), drops = renderDropList(facts, { t });
  const hoursPanel = facts.weeks ? disclosure("hours", t("hours.title"), renderHoursCurve(facts, t)) : "";
  const panels = [
    ["made", t("method.title"), renderHowItsMade(facts, t) + (helper ? "" : waitlists)],
    ["share", t("share.title"), renderShareButtons(t, facts.surface)],
  ];
  const extras = each(panels, ([id, title, body]) => disclosure(id, title, body));
  const avoidsPoint = facts.weeks?.avoidsDropHours != null
    ? facts.weeks.points.find(p => p.hours === facts.weeks!.avoidsDropHours) ?? null
    : null;
  const heavySafe = facts.compared?.isHeavy && facts.weeks
    ? (() => {
      const below = facts.weeks.points.filter(p => p.hours < facts.compared!.snapshot.hoursPerWeek);
      if (!below.length) return null;
      const best = below.reduce((a, b) => b.keepsMonthly > a.keepsMonthly ? b : a);
      return best.keepsMonthly - facts.compared!.snapshot.receipt.keptMonthly >= 150 ? best : null;
    })()
    : null;
  const escapePoint = facts.compared?.isHeavy ? heavySafe : avoidsPoint;
  const escapePay = facts.compared?.isHeavy ? facts.compareOptions[0].detail
    : facts.compared?.pick.kind === "schedule" ? facts.compared.detail : facts.compared?.label ?? "";
  const compareUpper = facts.compared?.snapshot.besideDrop?.stepToAnnual ?? facts.compared?.snapshot.annualPay ?? 0;
  const crossesChildcareDrop = !!facts.compared && facts.drops.some(d => d.isAhead && d.isChildcare && d.toAnnual <= compareUpper);
  const gapHitsChildcare = !!facts.ccdfModelGap?.enrolled && crossesChildcareDrop;
  const askKey = facts.surface === "helper" ? "reports.askEachHelper" : "reports.askEach";
  const gapAdvice = !helper && gapHitsChildcare ? facts.headline.additionalDetails.map(msg => `<p>${esc(renderMessage(msg, t))}</p>`).join("") : "";
  const answerFacts = gapAdvice ? { ...facts, headline: { ...facts.headline, additionalDetails: [] } } : facts;
  const mergedGapFooter = gapHitsChildcare
    ? `${gapAdvice}<span class="calc-not-counted__help calc-gap-verdict-help">${officeLinks(facts.office, t, false, true)}</span><p class="bm-caption">${esc(t(askKey, { question: t("programs.ccdfModelGapQuestion") }))}</p>`
    : "";
  const verdict = renderNotCountedBanner(facts, t) + renderVerdictBand(answerFacts, t, heavyOvertime, helper ? mergedGapFooter : "");
  const heavyBetter = facts.compared?.isHeavy ? facts.weeks?.heavyBetterPoint ?? null : null;
  const hasFixedCare = (facts.now.receipt.lines.find(l => l.id === "childcareBill")?.annual ?? 0) !== 0;
  const recoverIdx = facts.compareOptions.findIndex(o => o.label.key === "compare.keepsMoreAgain" && !o.active);
  const recoverOpt = recoverIdx >= 0 ? facts.compareOptions[recoverIdx] : null;
  const crossedFirstDrop = facts.compared ? facts.drops.find(d => d.isAhead && d.toAnnual <= compareUpper) ?? null : null;
  const dropsInRecovery = recoverOpt && crossedFirstDrop && facts.compareRecoveryAnnual
    ? facts.drops.filter(d => d.isAhead && d.lossPerMonth >= 100 && d.toAnnual >= crossedFirstDrop.toAnnual && d.toAnnual <= facts.compareRecoveryAnnual!)
    : [];
  const recoverActionText = recoverOpt
    ? dropsInRecovery.length > 1
      ? t("verdict.pastDropActionMulti", {
        hours: facts.now.hoursPerWeek, pay: recoverOpt.detail, count: dropsInRecovery.length,
        from: tickMoney(dropsInRecovery[0].householdFromAnnual, "year"),
        to: tickMoney(dropsInRecovery[dropsInRecovery.length - 1].householdToAnnual, "year"),
      })
      : t("verdict.pastDropAction", { hours: facts.now.hoursPerWeek, pay: recoverOpt.detail })
    : "";
  const recoverClause = recoverOpt
    ? `<span class="calc-escape-strip__recover">${esc(recoverActionText)} <button type="button" class="bm-button bm-button--text calc-jump-hours" id="jump-recover" data-option="${recoverIdx}">${esc(t("verdict.pastDropButton", { pay: recoverOpt.detail }))}</button></span>`
    : "";
  const escapeStrip = !gapHitsChildcare && facts.compared && facts.headline.tone === "bad" && escapePoint &&
    (escapePoint.keepsMonthly >= facts.now.receipt.keptMonthly ||
      escapePoint.keepsMonthly - facts.compared.snapshot.receipt.keptMonthly >= 150)
    ? `<div class="calc-escape-strip" role="note"><span>${esc(t("verdict.hoursEscape", {
        who: who(facts), hours: escapePoint.hours, pay: escapePay, kept: money(escapePoint.keepsMonthly),
        nowKept: money(facts.compared.snapshot.receipt.keptMonthly), nowHours: facts.compared.snapshot.hoursPerWeek,
      }))}</span> <button type="button" class="bm-button bm-button--text calc-jump-hours" id="jump-hours">${esc(t("verdict.hoursEscapeAction"))}</button>${recoverClause}</div>`
    : !gapHitsChildcare && facts.compared?.isHeavy && heavyBetter
    ? `<div class="calc-escape-strip calc-escape-strip--calm" role="note"><span>${esc(t("verdict.hoursEscapeHeavyBetter", {
        hours: heavyBetter.hours, kept: money(heavyBetter.keepsMonthly),
        nowKept: money(facts.compared.snapshot.receipt.keptMonthly), nowHours: facts.compared.snapshot.hoursPerWeek,
        hasCare: hasFixedCare ? "yes" : "no",
      }))}</span> <button type="button" class="bm-button bm-button--text calc-jump-hours" id="jump-hours">${esc(t("verdict.hoursEscapeAction"))}</button></div>`
    : !gapHitsChildcare && facts.compared?.isHeavy && facts.compared.combinedDeltaMonthly < 0 && facts.weeks
    ? `<div class="calc-escape-strip" role="note"><span>${esc(t("verdict.hoursEscapePlateau"))}</span> <button type="button" class="bm-button bm-button--text calc-jump-hours" id="jump-hours">${esc(t("verdict.hoursEscapeAction"))}</button></div>` : "";
  const heavyCareCaveat = facts.headline.additionalDetails.find(m => m.key === "verdict.heavyFixedCare");
  const heavyOvertimeBar = heavyOvertime
    ? `<div class="calc-overtime-bar"><label class="bm-choice"><input class="bm-choice__input" id="verdict-overtime" data-overtime-toggle="1" type="checkbox"${when(facts.meta.overtime, " checked")}>${esc(t("setup.overtimeLabel"))}</label>${when(heavyCareCaveat, `<p class="bm-caption">${esc(heavyCareCaveat ? renderMessage(heavyCareCaveat, t) : "")}</p>`)}</div>` : "";
  const newApplicantCliffNote = facts.meta.ccdfMode === "new_applicant" && !facts.ccdfModelGap && facts.compared &&
    facts.headline.tone === "bad" && crossesChildcareDrop
    ? `<div class="bm-notice calc-care-switch" role="note"><p>${esc(t("verdict.newApplicantCareNote"))}</p><button type="button" class="bm-button" id="enable-ccdf-enrolled">${esc(t("verdict.switchContinuingCare"))}</button></div>`
    : facts.ccdfModelGap && !facts.ccdfModelGap.enrolled && crossesChildcareDrop
    ? `<div class="bm-notice" role="note"><p>${esc(t("verdict.newApplicantGapCareNote", { state: String(facts.ccdfModelGap.message.params?.state ?? facts.state), who: who(facts) }))}</p></div>` : "";
  const levers = renderLevers(facts, t, options, heavyOvertimeBar, helper ? "" : mergedGapFooter + newApplicantCliffNote + escapeStrip);
  const provisional = facts.meta.spousePreview || options.pending
    ? `<p class="calc-estimating">${esc(t("levers.estimating"))}</p>` : "";
  const bars = renderProgramBars(facts, t);
  const programs = bars ? `<section id="programs" tabindex="-1">${provisional}${bars}</section>` : "";
  const reports = reporting || offers ? `<section class="bm-stack" id="reports" tabindex="-1">${offers}${reporting}</section>` : "";
  if (!helper) {
    const warning = !gapHitsChildcare && facts.ccdfModelGap
      ? `<div class="bm-notice" role="note"><p>${esc(renderMessage(facts.ccdfModelGap.message, t))}</p></div>` : "";
    const words = (html: string) => html.replace(/<[^>]*>/g, " ").match(/\S+/g)?.length ?? 0;
    let answer = verdict;
    if ((!facts.compared && facts.ccdfModelGap) || words(answer + warning + chart) > 120) {
      answer = renderNotCountedBanner(facts, t, false, true) + renderVerdictBand(answerFacts, t, heavyOvertime);
      chart = renderMoneyCurve(facts, { t, compact: true });
      if (words(answer + warning + chart) > 120) chart = renderMoneyCurve(facts, { t, compact: true, hideNote: true });
    }
    const moneyBody = table + (warning ? gap : "");
    const dropsBody = drops || `<p>${esc(t("verdict.noDropsAhead", { axisTop: money(facts.axisTop + facts.levers.spouseAnnual) }))}</p>`;
    return `<div class="bm-page__main calc-workspace">
      ${renderGuide(facts, reports, programs, t)}
      <div id="result-top" tabindex="-1" class="bm-stack">${answer}${warning}<div id="chart">${provisional}${chart}</div></div>
      ${levers}
      <div class="bm-stack calc-sections">${programs}${reports}
        <div>${disclosure("money", t("receipt.titleSelf"), moneyBody, { open: !!facts.compared })}
          ${hoursPanel}${disclosure("drops", t("drops.title"), dropsBody)}</div>
        <div>${extras}</div></div>
    </div>`;
  }
  const canPin = facts.compared && !facts.compared.isPinned && facts.pinned.length < 2;
  const pinFullNote = !canPin && facts.compared && !facts.compared.isPinned && facts.pinned.length >= 2
    ? `<span class="bm-caption">${esc(t("helper.pinLimit"))}</span>` : "";
  const actionsHtml = (canPin ? button("pin", t("helper.pinButton", { label: facts.compared!.label })) : "")
    + pinFullNote
    + (facts.pinned.length || facts.compared?.isPinned ? button("clear-pins", t("helper.clearPins")) : "");
  const printBar = `<section class="bm-row calc-print-bar calc-no-print"><h2 class="bm-sr-only">${esc(t("helper.printHandout"))}</h2>
      ${button("print", t("helper.printHandout"), true)}
      <label class="bm-choice"><input class="bm-choice__input" type="checkbox" id="anonymous"${when(facts.handout.anonymous, " checked")}>${esc(t("helper.anonymousToggle"))}</label>
    </section>`;
  return `<div class="bm-page__main calc-columns">
    <div id="result-top" class="bm-stack">${verdict}${newApplicantCliffNote}${escapeStrip}${printBar}</div>
    <div class="bm-stack calc-helper-main"><div id="chart">${provisional}${chart}</div></div>
    ${levers}
    ${card(t("receipt.titleHelper"), table, { actionsHtml, className: "calc-money-card" })}
    <div class="bm-stack calc-helper-secondary">${programs}${gapHitsChildcare ? "" : gap}
      ${drops ? card(t("drops.title"), `<div class="bm-card__body">${drops}</div>`) : ""}${waitlists}</div>
    <div class="bm-stack calc-helper-end">${reports}<div>${hoursPanel}${extras}</div></div></div>`;
}
