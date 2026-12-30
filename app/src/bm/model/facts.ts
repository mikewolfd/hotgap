import {
  ccdfContinuingSupport, childCoverageAt, countyName, DEFAULT_HOURS, ENTITLEMENT_TAKE_UP, evaluateUnclaimedSuppression,
  fpl2026, fromAnnual, heldByAdults, householdSize, localOfficeFor, modeledAnswers, PROGRAM_END_MIN, PROGRAM_IDS,
  programDisplayName, programRegisterPair, reportingRuleFor, SGA_ANNUAL, STATE_NAMES, toAnnual,
  type CurvePoint, type HouseholdAnswers, type PayUnit,
} from "@hotgap/core";
import { civicProgramKey, lastIndexMatching, money, renderMessage } from "./index.js";
import { buildReceipt, interpolateReceipt, monthlyDelta, perMonth, type ReceiptLine } from "./receipt.js";
import { setupCounty, setupProvenance } from "./setup.js";
import type {
  Deferral,
  HouseholdEvaluation,
  LocalOfficeResult,
  ProgramId,
  ReportingRule,
} from "@hotgap/core";
import type { BmMessage, BmTranslator } from "./index.js";
import type { ReceiptModel } from "./receipt.js";
import type { SetupProvenance, SetupState } from "./setup.js";
import type { ComparePick } from "./url.js";

export type CalcSurface = "citizen" | "helper";
export type VerdictTone = "good" | "warn" | "bad";

export interface BesideDropBracket {
  stepFromAnnual: number;
  stepToAnnual: number;
  nearMonthly: number;
  farMonthly: number;
  dropId: string;
}

export interface PointSnapshot {
  annualPay: number;
  displayPay: number;
  hoursPerWeek: number;
  receipt: ReceiptModel;
  besideDrop: BesideDropBracket | null;
  nearSideReceipt: ReceiptModel | null;
  adultCovered: boolean;
  kidsCovered: boolean;
  inCoverageGap: boolean;
}

export interface DropItem {
  id: string;
  fromAnnual: number;
  toAnnual: number;
  fromHourly: number | null;
  toHourly: number | null;
  lossPerMonth: number;
  lossAnnual: number;
  primaryPrograms: readonly ProgramId[];
  primaryLabel: string;
  causeText: BmMessage;
  isChildcare: boolean;
  deferral: Deferral | null;
  isAhead: boolean;
  newFamilyLimitAnnual: number | null;
}

export interface ProgramLadderItem {
  programId: ProgramId | "stateCredits";
  displayName: string;
  plainName: string;
  statutoryRegister: string;
  status: "on" | "off" | "could";
  isCoverage: boolean;
  isPremiumCredit?: boolean;
  monthlyNow: number | null;
  fromAnnual: number;
  untilAnnual: number;
  lastsPastAxis: boolean;
  endsInDrop: boolean;
  note: BmMessage;
}

export interface UnclaimedOffer {
  program: "snap" | "tanf" | "medicaid" | "wic";
  displayName: string;
  plainName: string;
  monthlyAmount: number;
  annualAmount: number;
  untilAnnual: number;
  /** Core only observes take-up at today's pay. Never label that pay as the cutoff. */
  untilKnown: boolean;
  onHandout: boolean;
  title: BmMessage;
  detail: BmMessage;
}

export interface WaitlistNotice {
  program: "housing" | "childcare" | "headstart";
  displayName: string;
  reason: BmMessage;
}

export interface ReportingRuleItem {
  program: string;
  displayName: string;
  scope: ReportingRule["scope"];
  windowDays: number | null;
  windowStarts: ReportingRule["windowStarts"];
  stateNote: string;
  timingNote?: string;
  localizedNote?: string;
  localizedTimingNote?: string;
  triggerSummary: string;
  citation: string;
  sourceUrl: string;
  verifiedOn: string;
  questionWithoutPay: string;
  verbatimQuestion: string;
}

export interface CompareOption {
  label: BmMessage;
  detail: string;
  pick: ComparePick | null;
  active: boolean;
}

export interface ComparedColumn {
  pick: ComparePick;
  label: string;
  detail: string;
  isHeavy: boolean;
  isPinned: boolean;
  snapshot: PointSnapshot;
  paycheckDeltaMonthly: number;
  spendableCashDeltaMonthly: number;
  foodAidDeltaMonthly: number;
  refundDeltaAnnual: number;
  combinedDeltaMonthly: number;
  payDeltaMonthly: number;
  biggestNonPayChange: BmMessage | null;
}

export interface WeeksPoint {
  hours: number;
  annualPay: number;
  keepsMonthly: number;
  nearSideMonthly: number | null;
}

export interface WeeksModel {
  wage: number;
  overtime: boolean;
  firstHours: number;
  lastHours: number;
  now: WeeksPoint;
  best: WeeksPoint;
  bestUnder40: WeeksPoint | null;
  nearlyRange: { fromHours: number; toHours: number; withinMonthly: number };
  points: readonly WeeksPoint[];
  landmarkRows: readonly WeeksPoint[];
  headline: BmMessage;
}

export interface CcdfModelGapNotice {
  state: string;
  status: "entry_only_model_gap";
  programName: string;
  message: BmMessage;
}

export interface StopScreenModel {
  headline: BmMessage;
  body: BmMessage;
  kidsNote: BmMessage;
  hasChildren: boolean;
  office: LocalOfficeResult;
  wipaPhone: "1-866-968-7842";
  wipaUrl: "https://choosework.ssa.gov";
  eldercarePhone: "1-800-677-1116";
  shipUrl: "https://www.shiphelp.org";
}

export interface VerdictHeadline {
  tone: VerdictTone;
  title: BmMessage;
  detail: BmMessage;
  /** Additional complete sentences, each translated independently. */
  additionalDetails: readonly BmMessage[];
  numbers: {
    nowPaycheckMonthly: number;
    nowRefundAnnual: number;
    nowAverageMonthly: number;
    comparedPaycheckDeltaMonthly: number | null;
    comparedRefundDeltaAnnual: number | null;
    comparedCombinedDeltaMonthly: number | null;
    bracket: BesideDropBracket | null;
  };
}

export interface VerdictFacts {
  surface: CalcSurface;
  locale: "en" | "es-US";
  stopped: boolean;
  notCountedBanner: boolean;
  stopScreen: StopScreenModel;

  axisTop: number;
  step: number;
  highestValidHourlyWage: number;

  state: string;
  countyName: string | null;
  provenance: SetupProvenance;
  meta: {
    source: HouseholdEvaluation["source"];
    rulesDate: string;
    modelVersion: string | null;
    ccdfMode: "continuing" | "new_applicant" | "off";
    overtime: boolean;
    snap130Monthly: number;
    receiptMode: ReceiptModel["mode"];
  };

  now: PointSnapshot;
  compared: ComparedColumn | null;
  pinned: readonly ComparedColumn[];
  heavyWeek: ComparedColumn | null;
  headline: VerdictHeadline;
  compareOptions: readonly CompareOption[];

  curveSeries: readonly { annualPay: number; keptMonthly: number }[];
  drops: readonly DropItem[];
  nextDrop: DropItem | null;
  recoveryPayAnnual: number | null;

  programs: readonly ProgramLadderItem[];
  unclaimed: readonly UnclaimedOffer[];
  waitlistedNotices: readonly WaitlistNotice[];
  reportingRules: readonly ReportingRuleItem[];
  office: LocalOfficeResult;
  ccdfModelGap: CcdfModelGapNotice | null;
  weeks: WeeksModel | null;

  handout: {
    anonymous: boolean;
    dropsAhead: readonly DropItem[];
    unclaimedIncluded: readonly UnclaimedOffer[];
  };
}

export interface BuildVerdictFactsInput {
  evaluation: HouseholdEvaluation;
  setup: SetupState;
  surface: CalcSurface;
  locale?: "en" | "es-US";
  pick?: ComparePick | null;
  pins?: readonly ComparePick[];
  overtime?: boolean;
  anonymousHandout?: boolean;
  excludedHandoutUnclaimed?: readonly ("snap" | "tanf" | "medicaid" | "wic")[];
  heavyEvaluation?: HouseholdEvaluation | null;
  rulesMeta?: { date: string; version: string | null };
  newFamilyLimitAnnual?: number | null;
  t?: BmTranslator;
}

const dropId = (a: number, b: number) => `drop-${a}-${b}`;
const rate = (n: number) => "$" + n.toFixed(2).replace(/\.00$/, "");
const display = (n: number, unit: PayUnit, t?: BmTranslator) => unit === "hour"
  ? rate(n) + (t?.("compare.perHourShort") ?? "/hr")
  : money(n) + "/" + (t?.("setup.units." + unit) ?? unit);
const same = (a: ComparePick, b?: ComparePick | null) =>
  a.kind === b?.kind && (a.kind === "heavy" || b.kind === "pay" && a.amount === b.amount);

function rowName(row: ReceiptLine, state: string, locale: VerdictFacts["locale"], t?: BmTranslator): string {
  if (row.programId) return programDisplayName(state, civicProgramKey(row.programId), locale);
  const labels: Partial<Record<ReceiptLine["id"], string>> = {
    taxes: "Taxes", credits: "Tax credits", otherBenefits: "Other help", medicalOOP: "Health premiums",
    childcareBill: "Child care bill", akPfd: "Alaska Permanent Fund Dividend", spousePay: "Spouse's pay",
  };
  return renderMessage({ key: "receipt.rows." + row.id, fallback: labels[row.id] ?? "Pay from work" }, t);
}

function changeText(row: ReceiptLine, after: ReceiptLine, name: string, englishName: string): BmMessage {
  const [was, now] = [Math.abs(row.monthly), Math.abs(after.monthly)];
  const plural = row.plural ? "yes" : "no";
  if (!now) {
    const verb = row.isCost ? (row.plural ? "go away" : "goes away") : (row.plural ? "end" : "ends");
    return { key: row.isCost ? "receipt.changeDesc.goesAway" : "receipt.changeDesc.ends",
      params: { name, plural }, fallback: `${englishName} ${verb}` };
  }
  const amount = money(Math.abs(now - was));
  if (!was) return { key: "receipt.changeDesc.starts", params: { name, amount, plural },
    fallback: `${englishName} of ${amount} a month ${row.plural ? "start" : "starts"}` };
  const dir = now > was ? "up" : "down";
  return { key: "receipt.changeDesc.moves", params: { name, plural, dir, amount },
    fallback: `${englishName} ${row.plural ? "go" : "goes"} ${dir} ${amount} a month` };
}

/** The largest reduction for a drop, or the largest monthly change for a comparison. */
export function leadingChange(a: ReceiptModel, b: ReceiptModel, state: string, drop: boolean,
  locale: VerdictFacts["locale"] = "en", t?: BmTranslator) {
  let best = 0, index = -1;
  a.lines.forEach((row, i) => {
    if (row.id === "pay" || (!drop && row.isAnnualRefund)) return;
    const amount = drop ? row.annual - b.lines[i].annual : Math.abs(row.monthly - b.lines[i].monthly);
    if (amount > best) { best = amount; index = i; }
  });
  if (index < 0) return null;
  const row = a.lines[index];
  const label = rowName(row, state, locale, t);
  const englishName = t || locale !== "en" ? rowName(row, state, "en") : label;
  return { id: row.programId, label, message: changeText(row, b.lines[index], label, englishName) };
}

// Offline archetypes assume take-up regardless of the household's answers.
// As in the pipeline's no-subsidy twin, remove the unreceived amount from
// both the program and total. This cannot reprice other linked benefits.
function reportedPoints(ev: HouseholdEvaluation): CurvePoint[] {
  const { answers: a, curve: { points } } = ev;
  if (ev.source !== "archetype") return points;
  const excluded = ([
    ["childcare", a.getsChildcareSubsidy], ["headstart", a.getsHeadStart], ["housing", a.getsHousing],
    ["snap", a.getsSnap], ["tanf", a.getsTanf], ["wic", a.getsWic],
  ] as const).filter(([id, receives]) => !receives && points.some(p => p.programs[id] > 0));
  if (!excluded.length && a.getsMedicaid) return points;
  return points.map(p => {
    const programs = { ...p.programs };
    let netIncome = p.netIncome;
    for (const [id] of excluded) {
      netIncome -= programs[id] ?? 0;
      programs[id] = 0;
    }
    // Medicaid is coverage. Clear both holders without subtracting its value from cash.
    let childPrograms = p.childPrograms;
    if (!a.getsMedicaid) {
      programs.medicaid = 0;
      if (childPrograms?.medicaid !== undefined) childPrograms = { ...childPrograms, medicaid: 0 };
    }
    return { ...p, netIncome, programs, childPrograms };
  });
}

/** Memoize just the grid receipts needed by the selected pays, hours, and drops. */
function samples(ev: HouseholdEvaluation, unit: PayUnit) {
  const points = reportedPoints(ev), income = modeledAnswers(ev);
  const axisTop = points[points.length - 1].earnings;
  const step = points[1].earnings - points[0].earnings;
  const receipts: ReceiptModel[] = [];
  const at = (i: number) => receipts[i] ??= buildReceipt(points[i], income, { point0: points[0] });
  function sample(pay: number, hours: number, displayPayOverride?: number): PointSnapshot {
    const annualPay = Math.max(points[0].earnings, Math.min(axisTop, pay));
    const i = Math.min(points.length - 2, Math.floor((annualPay - points[0].earnings) / step));
    const a = points[i], b = points[i + 1];
    const share = (annualPay - a.earnings) / step;
    const bracket = share > 1e-6 && share < 1 - 1e-6 && a.netIncome - b.netIncome >= step;
    const receipt = share === 0 ? at(i) : share === 1 ? at(i + 1)
      : interpolateReceipt(at(i), at(i + 1), share, bracket ? "far" : undefined);
    const nearSideReceipt = bracket ? interpolateReceipt(at(i), at(i + 1), share, "near") : null;
    const point = bracket || share === 1 ? b : a;
    return {
      annualPay, hoursPerWeek: hours, displayPay: displayPayOverride ?? fromAnnual(annualPay, unit, hours), receipt, nearSideReceipt,
      besideDrop: nearSideReceipt ? {
        stepFromAnnual: a.earnings, stepToAnnual: b.earnings, dropId: dropId(a.earnings, b.earnings),
        nearMonthly: nearSideReceipt.keptMonthly, farMonthly: receipt.keptMonthly,
      } : null,
      adultCovered: heldByAdults(point, "medicaid") > PROGRAM_END_MIN,
      kidsCovered: childCoverageAt(point) > PROGRAM_END_MIN, inCoverageGap: !!point.coverageGap,
    };
  }
  return { axisTop, step, points, sample, at };
}

function dropItems(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot, overtime: boolean): DropItem[] {
  const { evaluation: ev, setup, newFamilyLimitAnnual: limit } = input;
  const cliffs = new Map([...ev.analysis.cliffs, ...ev.deferred].map(c => [c.endEarnings, c]));
  const effHours = effectiveHours(now.hoursPerWeek, overtime);
  const hourly = (n: number) => setup.payUnit === "hour" ? fromAnnual(n, "hour", effHours) : null;
  const drops: DropItem[] = [];
  for (let i = 1; i < grid.points.length; i++) {
    const a = grid.points[i - 1], b = grid.points[i], cliff = cliffs.get(b.earnings);
    const lossAnnual = a.netIncome - b.netIncome;
    if (lossAnnual <= 0 || (lossAnnual < grid.step && !cliff?.deferral)) continue;
    const cause = leadingChange(grid.at(i - 1), grid.at(i), ev.answers.state, true, input.locale, input.t);
    const lost = cliff?.programsLost.filter(id => id === "medicaid" ? ev.answers.getsMedicaid
      : id === "chip" || (a.programs[id] ?? 0) > (b.programs[id] ?? 0)) ?? [];
    const primaryPrograms = lost.length ? lost : cause?.id ? [cause.id] : [];
    const isChildcare = cause?.id === "childcare";
    drops.push({
      id: dropId(a.earnings, b.earnings), fromAnnual: a.earnings, toAnnual: b.earnings,
      fromHourly: hourly(a.earnings), toHourly: hourly(b.earnings),
      lossAnnual, lossPerMonth: monthlyDelta(b.netIncome, a.netIncome), primaryPrograms,
      primaryLabel: cause?.label ?? "Other help", causeText: cause?.message ?? { key: "receipt.rows.otherBenefits", fallback: "Other help" },
      isChildcare, deferral: cliff?.deferral ?? null, isAhead: b.earnings > now.annualPay,
      newFamilyLimitAnnual: isChildcare && limit != null && limit < b.earnings ? limit : null,
    });
  }
  return drops;
}

function recovery(points: readonly CurvePoint[], next: DropItem | null): number | null {
  if (!next) return null;
  let peak = -Infinity;
  for (const p of points) {
    if (p.earnings < next.toAnnual) peak = Math.max(peak, p.netIncome);
    else if (p.earnings > next.toAnnual && p.netIncome >= peak) return p.earnings;
  }
  return null;
}

const effectiveHours = (worked: number, overtime: boolean): number =>
  overtime && worked > 40 ? 40 + (worked - 40) * 1.5 : worked;
const hoursAnnual = (wage: number, worked: number, overtime: boolean): number =>
  wage * effectiveHours(worked, overtime) * 52;

function comparisons(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot, recover: number | null) {
  const { setup, surface, pick, evaluation, heavyEvaluation, locale, t } = input;
  const overtime = !!(input.overtime ?? setup.overtime);
  const unit = setup.payUnit, hours = now.hoursPerWeek, wage = now.displayPay;
  const effHours = effectiveHours(hours, overtime);
  const heavyGrid = heavyEvaluation ? samples(heavyEvaluation, unit) : grid;
  function column(choice?: ComparePick | null, isPinned = false): ComparedColumn | null {
    if (!choice) return null;
    const isHeavy = choice.kind === "heavy";
    const worked = isHeavy ? setup.heavyHours : hours;
    if (!worked || (isHeavy && (unit !== "hour" || worked <= hours || worked > 80 || !Number.isInteger(worked)))) return null;
    const amount = choice.kind === "pay" ? choice.amount : wage;
    const annual = unit === "hour" ? hoursAnnual(amount, worked, overtime) : toAnnual({ amount, unit, hoursPerWeek: worked });
    const source = isHeavy ? heavyGrid : grid;
    if (!Number.isFinite(annual) || annual < 0 || annual > source.axisTop || Math.abs(annual - now.annualPay) < 1e-6) return null;
    const snapshot = source.sample(annual, worked, unit === "hour" ? amount : undefined);
    const a = now.receipt, b = snapshot.receipt;
    return {
      pick: choice, isHeavy, isPinned, snapshot,
      label: isHeavy ? renderMessage({ key: "compare.heavyWeeks", fallback: "Heavy weeks" }, t) : display(amount, unit),
      detail: isHeavy ? `${rate(wage)} × ${worked}${worked > 40 && overtime ? " (1.5×)" : ""}` : "",
      paycheckDeltaMonthly: b.keptEachMonthMonthly - a.keptEachMonthMonthly,
      spendableCashDeltaMonthly: b.spendableCashMonthly - a.spendableCashMonthly,
      foodAidDeltaMonthly: b.foodAidMonthly - a.foodAidMonthly,
      refundDeltaAnnual: b.atTaxTimeAnnual - a.atTaxTimeAnnual,
      combinedDeltaMonthly: b.keptMonthly - a.keptMonthly, payDeltaMonthly: monthlyDelta(now.annualPay, annual),
      biggestNonPayChange: leadingChange(a, b, evaluation.answers.state, false, locale, t)?.message ?? null,
    };
  }
  const heavyWeek = column({ kind: "heavy" });
  const compared = pick?.kind === "heavy" ? heavyWeek : column(pick);
  const pinned: ComparedColumn[] = [];
  if (surface === "helper") for (const pin of input.pins ?? []) {
    if (same(pin, pick) || pinned.some(p => same(p.pick, pin))) continue;
    const col = column(pin, true);
    if (col) pinned.push(col);
    if (pinned.length === 2) break;
  }
  const compareOptions: CompareOption[] = [
    { pick: null, label: { key: "compare.now", fallback: "Now" }, detail: display(wage, unit), active: !compared },
  ];
  const option = (amount: number, label: BmMessage) => {
    const choice = { kind: "pay", amount } as const;
    const annual = unit === "hour" ? hoursAnnual(amount, hours, overtime) : toAnnual({ amount, unit, hoursPerWeek: hours });
    if (annual <= grid.axisTop) {
      compareOptions.push({ label, detail: display(amount, unit), pick: choice, active: same(choice, pick) });
    }
  };
  if (unit === "hour") for (const raise of [1, 2, 5]) {
    option(+(wage + raise).toFixed(2), { key: "compare.raiseHourly", params: { amount: money(raise) }, fallback: `+${money(raise)}/hr` });
  }
  if (heavyWeek) compareOptions.push({ pick: heavyWeek.pick, label: { key: "compare.heavyWeeks", fallback: "Heavy weeks" },
    detail: heavyWeek.detail, active: pick?.kind === "heavy" });
  if (recover !== null && recover <= grid.axisTop) {
    option(Math.ceil(fromAnnual(recover, unit, effHours) * 100) / 100, { key: "compare.keepsMoreAgain", fallback: "Keeps more again" });
  }
  return { compared, heavyWeek, pinned, compareOptions };
}
function weeks(grid: ReturnType<typeof samples>, wage: number, hours: number, overtime: boolean): WeeksModel {
  const firstHours = Math.min(10, hours);
  const maxAtWage = (h: number) => hoursAnnual(wage, h, overtime) <= grid.axisTop + 1e-6;
  let lastHours = Math.min(Math.max(60, hours), 80);
  while (lastHours > firstHours && wage > 0 && !maxAtWage(lastHours)) lastHours--;
  const points = Array.from({ length: lastHours - firstHours + 1 }, (_, i) => {
    const worked = firstHours + i;
    const p = grid.sample(hoursAnnual(wage, worked, overtime), worked);
    return { hours: worked, annualPay: p.annualPay, keepsMonthly: p.receipt.keptMonthly, nearSideMonthly: p.besideDrop?.nearMonthly ?? null };
  });
  const best = points.reduce((x, y) => y.keepsMonthly > x.keepsMonthly ? y : x);
  const under40 = points.filter(p => p.hours <= 40);
  const bestUnder40 = under40.length ? under40.reduce((x, y) => y.keepsMonthly > x.keepsMonthly ? y : x) : null;
  const withinMonthly = 200;
  const near = (p: WeeksPoint) => p.keepsMonthly >= best.keepsMonthly - withinMonthly;
  let lo = points.indexOf(best), hi = lo;
  while (lo > 0 && near(points[lo - 1])) lo--;
  while (hi + 1 < points.length && near(points[hi + 1])) hi++;
  const fromHours = points[lo].hours, toHours = points[hi].hours;
  const risingToEdge = hi === points.length - 1 && best.hours === lastHours &&
    points[hi].keepsMonthly > points[lo].keepsMonthly &&
    points.slice(lo, hi + 1).every((p, idx, arr) => idx === 0 || p.keepsMonthly >= arr[idx - 1].keepsMonthly);
  const params = { wage: rate(wage), best: money(best.keepsMonthly), bestHours: best.hours };
  const headline = lo === hi || risingToEdge ? {
    key: "hours.singleBestLead", params: { ...params, first: firstHours, last: lastHours },
    fallback: `At ${params.wage} an hour, ${best.hours} hours a week keeps the most of any week from ${firstHours} to ${lastHours} hours, about ${params.best} a month.`,
  } : {
    key: "hours.flatRangeLead", params: { ...params, from: fromHours, to: toHours, within: money(withinMonthly) },
    fallback: `At ${params.wage} an hour, any week from ${fromHours} to ${toHours} hours keeps about the same, within ${money(withinMonthly)} a month. The most is ${params.best}, at ${best.hours} hours.`,
  };
  const nowPoint = points[hours - firstHours] ?? points[points.length - 1];
  const landmarks = new Set([firstHours, lastHours, fromHours, toHours, nowPoint.hours, best.hours]);
  return { wage, overtime, firstHours, lastHours, points, now: nowPoint, best, bestUnder40, headline,
    nearlyRange: { fromHours, toHours, withinMonthly }, landmarkRows: points.filter(p => landmarks.has(p.hours) || p.hours % 10 === 0) };
}

function screenContext(a: HouseholdAnswers, pay: number) {
  const ssdi = pay > SGA_ANNUAL ? 0 : a.ssdiMonthly;
  const barred = (status: HouseholdAnswers["youStatus"], years: number | null) =>
    status === "undocumented" || status === "daca" || status === "lpr" && years !== null && years < 5;
  return {
    annualIncome: pay + a.spouseAnnualEarnings + 12 * (ssdi + a.unemploymentMonthly + a.childSupportMonthly),
    fpl2026: fpl2026(a.state, householdSize(a)), hasChildren: a.childAges.length > 0,
    hasYoungChild: a.childAges.some(age => age < 5),
    isNonCitizenBar: barred(a.youStatus, a.youYearsInUs) || a.married && barred(a.spouseStatus, a.spouseYearsInUs),
  };
}

function offersFor(input: BuildVerdictFactsInput, now: PointSnapshot) {
  const { evaluation: ev, locale, surface, excludedHandoutUnclaimed: excluded } = input;
  const a = ev.answers, state = a.state;
  const context = screenContext(a, now.annualPay);
  const who = surface === "citizen" ? "self" : "other";
  const unclaimed: UnclaimedOffer[] = [];
  for (const { program, annual } of ev.unclaimed ?? []) {
    const rule = evaluateUnclaimedSuppression(state, program, context);
    const entitlement = ENTITLEMENT_TAKE_UP.find(item => item.program === program);
    if (!entitlement || a[entitlement.flag] || rule.suppress || rule.rationedWaitlist ||
        !Number.isFinite(annual) || annual <= PROGRAM_END_MIN || unclaimed.some(item => item.program === program)) continue;
    if (program === "wic" && !context.hasYoungChild || program === "tanf" && !context.hasChildren) continue;
    const pair = programRegisterPair(state, program, locale);
    const name = pair.official;
    // Core returns a single all-take-up observation, not the end of that curve.
    // This is the last confirmed pay. Do not describe it as a cutoff.
    const coverage = program === "medicaid";
    const monthlyAmount = coverage ? 0 : perMonth(annual);
    unclaimed.push({
      program, displayName: name, plainName: pair.plain, monthlyAmount, annualAmount: coverage ? 0 : annual,
      untilAnnual: now.annualPay, untilKnown: false, onHandout: !excluded?.includes(program),
      title: coverage ? { key: "unclaimed.titleAnon", params: { program: name }, fallback: `Help to ask about: ${name}` }
        : { key: "unclaimed.title", params: { who, program: name, amount: money(monthlyAmount) },
          fallback: `Help ${who === "self" ? "you" : "they"} may not be getting: ${name}, about ${money(monthlyAmount)} a month` },
      detail: { key: "unclaimed.detailNow", fallback: "Estimated at today's pay; check before or after a raise." },
    });
  }
  const waitlistedNotices: WaitlistNotice[] = [];
  function notice(program: WaitlistNotice["program"], reason: BmMessage) {
    if (!evaluateUnclaimedSuppression(state, program, context).suppress) {
      waitlistedNotices.push({ program, displayName: programDisplayName(state, program, locale), reason });
    }
  }
  if (!a.getsHousing) notice("housing", { key: "unclaimed.waitlistHousing",
    fallback: "Housing vouchers and public housing have long waiting lists in most areas. Count them only if you already have one." });
  if (!a.getsChildcareSubsidy && a.childAges.some(age => age < 13)) {
    const name = programDisplayName(state, "childcare", locale);
    notice("childcare", { key: "unclaimed.waitlistChildcare", params: { name },
      fallback: `Child care help (${name}) has waiting lists in many counties. Count it only if you already get it.` });
  }
  if (!a.getsHeadStart && context.hasYoungChild) notice("headstart", { key: "unclaimed.waitlistHeadStart",
    fallback: "Head Start slots are limited locally. Count one only if your child is enrolled." });
  return { unclaimed, waitlistedNotices };
}

function programLadder(input: BuildVerdictFactsInput, points: CurvePoint[], now: PointSnapshot, drops: DropItem[], offers: UnclaimedOffer[],
  waitlisted: WaitlistNotice[]): ProgramLadderItem[] {
  const { evaluation: ev, locale, t } = input;
  const state = ev.answers.state, axisTop = points[points.length - 1].earnings;
  const current = points[lastIndexMatching(points, p => p.earnings <= (now.besideDrop?.stepToAnnual ?? now.annualPay))];
  const gap = points.find(p => p.coverageGap);
  const programs: ProgramLadderItem[] = [];
  for (const programId of PROGRAM_IDS) {
    if (waitlisted.some(item => item.program === programId)) continue;
    const offer = offers.find(item => item.program === programId);
    const first = points.findIndex(p => (p.programs[programId] ?? 0) > PROGRAM_END_MIN);
    const last = lastIndexMatching(points, p => (p.programs[programId] ?? 0) > PROGRAM_END_MIN);
    const coverageGap = programId === "medicaid" && (now.inCoverageGap || (last < 0 && !offer && !!gap));
    if (last < 0 && !offer && !coverageGap) continue;
    const pair = programRegisterPair(state, civicProgramKey(programId), locale);
    const fromAnnual = offer || first < 0 ? 0 : points[first].earnings;
    const untilAnnual = points[last]?.earnings ?? offer?.untilAnnual ?? 0;
    const isCoverage = programId === "medicaid" || programId === "chip";
    const row = now.receipt.lines.find(l => l.programId === programId);
    const annual = row?.annual ?? current.programs[programId] ?? 0;
    const status = offer ? "could" : annual > PROGRAM_END_MIN ? "on" : "off";
    const lastsPastAxis = last === points.length - 1;
    const displayName = programId === "ctc" ? (t?.("programs.refundableCtc") ?? "Refundable Child Tax Credit") : pair.official;
    let note: BmMessage;
    if (coverageGap) {
      note = !now.inCoverageGap && gap
        ? { key: "programs.gapStarts", params: { pay: money(gap.earnings) }, fallback: `The gap in adult coverage starts at ${money(gap.earnings)} a year.` }
        : { key: "programs.notCovered", fallback: "Not covered now." };
    } else if (offer) note = { key: "programs.couldNote", fallback: "could get, not signed up" };
    else if (lastsPastAxis) note = { key: "programs.lastsPastAxis", params: { axisTop: money(axisTop) },
      fallback: `Lasts past ${money(axisTop)} a year` };
    else if (fromAnnual > 0) note = { key: "programs.rangePay", params: { from: money(fromAnnual), to: money(untilAnnual) },
      fallback: `${money(fromAnnual)} to ${money(untilAnnual)}` };
    else note = { key: "programs.toPay", params: { pay: money(untilAnnual) }, fallback: `to ${money(untilAnnual)}` };
    programs.push({ programId, displayName, plainName: pair.plain, statutoryRegister: pair.statutory,
      status, isCoverage, isPremiumCredit: programId === "aca", monthlyNow: isCoverage ? null : offer?.monthlyAmount ?? perMonth(annual),
      fromAnnual, untilAnnual, lastsPastAxis,
      endsInDrop: drops.some(d => d.fromAnnual === untilAnnual && d.primaryPrograms.includes(programId)), note });
  }
  const stateCreditOf = (p: CurvePoint) => (p.taxes ? p.taxes.stateRefundableCredits + p.taxes.localRefundableCredits : p.stateCredits ?? 0);
  const firstState = points.findIndex(p => stateCreditOf(p) > PROGRAM_END_MIN);
  const lastState = lastIndexMatching(points, p => stateCreditOf(p) > PROGRAM_END_MIN);
  if (lastState >= 0) {
    const annual = now.receipt.creditsBreakdown.state + now.receipt.creditsBreakdown.local;
    const fromAnnual = firstState >= 0 ? points[firstState].earnings : 0;
    const untilAnnual = points[lastState].earnings;
    const lastsPastAxis = lastState === points.length - 1;
    const label = t?.("programs.stateCredits") ?? "State tax credits";
    const note: BmMessage = lastsPastAxis
      ? { key: "programs.lastsPastAxis", params: { axisTop: money(axisTop) }, fallback: `Lasts past ${money(axisTop)} a year` }
      : fromAnnual > 0 ? { key: "programs.rangePay", params: { from: money(fromAnnual), to: money(untilAnnual) }, fallback: `${money(fromAnnual)} to ${money(untilAnnual)}` }
      : { key: "programs.toPay", params: { pay: money(untilAnnual) }, fallback: `to ${money(untilAnnual)}` };
    programs.push({
      programId: "stateCredits", displayName: label, plainName: label, statutoryRegister: label,
      status: annual > PROGRAM_END_MIN ? "on" : "off", isCoverage: false, monthlyNow: perMonth(annual),
      fromAnnual, untilAnnual, lastsPastAxis, endsInDrop: false, note,
    });
  }
  return programs;
}

const CHECKED_REPORT_PROGRAMS: readonly { id: ProgramId; flag: keyof HouseholdAnswers }[] = [
  { id: "snap", flag: "getsSnap" },
  { id: "medicaid", flag: "getsMedicaid" },
  { id: "childcare", flag: "getsChildcareSubsidy" },
  { id: "tanf", flag: "getsTanf" },
  { id: "wic", flag: "getsWic" },
  { id: "housing", flag: "getsHousing" },
  { id: "headstart", flag: "getsHeadStart" },
  { id: "liheap", flag: "getsEnergyAssistance" },
];

function reports(programs: ProgramLadderItem[], answers: HouseholdAnswers, compared: ComparedColumn | null,
  now: PointSnapshot, state: string, unit: PayUnit, locale: VerdictFacts["locale"], t?: BmTranslator): ReportingRuleItem[] {
  const raise = compared && compared.snapshot.annualPay > now.annualPay ? compared.snapshot : null;
  let prefix = "";
  if (raise) {
    const pay = display(raise.displayPay, unit, t);
    const hours = raise.hoursPerWeek;
    prefix = (compared?.isHeavy
      ? t?.("reports.payHours", { pay, hours }) ?? `My pay will be ${pay} for ${hours} hours a week.`
      : t?.("reports.pay", { pay }) ?? `My pay will be ${pay}.`) + " ";
  }
  const byId = new Map<ProgramId, string>();
  for (const p of programs) {
    if (p.status === "on" && p.programId !== "eitc" && p.programId !== "ctc" && p.programId !== "stateCredits") {
      byId.set(p.programId, p.displayName);
    }
  }
  // Keep every program the user checked in Step 5 even if the model shows $0 at current pay.
  for (const { id, flag } of CHECKED_REPORT_PROGRAMS) {
    if (answers[flag] === true && !byId.has(id)) {
      const existing = programs.find(p => p.programId === id);
      byId.set(id, existing?.displayName ?? programDisplayName(state, civicProgramKey(id), locale));
    }
  }
  return [...byId.entries()].map(([programId, displayName]) => {
    const rule = reportingRuleFor(state, programId);
    const scope = rule.scope === "state_verified" ? state.toLowerCase() + "." : "";
    const key = "reports.rules." + scope + programId.toLowerCase();
    const questionWithoutPay = t?.(key + ".question") ?? rule.verbatimQuestion;
    const localizedNote = rule.scope === "state_verified" ? (t?.(key + ".note") ?? rule.stateNote) : undefined;
    const localizedTimingNote = rule.timingNote ? (t?.(key + ".timingNote") ?? rule.timingNote) : undefined;
    return { program: programId, displayName, scope: rule.scope, windowDays: rule.windowDays,
      windowStarts: rule.windowStarts, stateNote: rule.stateNote, timingNote: rule.timingNote,
      localizedNote, localizedTimingNote,
      triggerSummary: t?.(key + ".summary") ?? rule.triggerSummary,
      citation: rule.citation, sourceUrl: rule.sourceUrl, verifiedOn: rule.verifiedOn,
      questionWithoutPay, verbatimQuestion: prefix + questionWithoutPay };
  });
}

function verdict(input: BuildVerdictFactsInput, now: PointSnapshot, compared: ComparedColumn | null,
  drops: DropItem[], axisTop: number): VerdictHeadline {
  const { surface, setup, t } = input, unit = setup.payUnit;
  const a = now.receipt;
  const who = surface === "citizen" ? "self" : "other";
  const subject = who === "self" ? "you" : "they";
  const target = compared?.snapshot ?? now, b = target.receipt;
  const pay = display(target.displayPay, unit);
  // Keep English narrative fallbacks independent of translated pay units and comparisons.
  const payParam = display(target.displayPay, unit, t);
  const bracket = target.besideDrop;
  const numbers = {
    nowPaycheckMonthly: a.keptEachMonthMonthly, nowRefundAnnual: a.atTaxTimeAnnual, nowAverageMonthly: a.keptMonthly,
    comparedPaycheckDeltaMonthly: compared?.paycheckDeltaMonthly ?? null, comparedRefundDeltaAnnual: compared?.refundDeltaAnnual ?? null,
    comparedCombinedDeltaMonthly: compared?.combinedDeltaMonthly ?? null, bracket,
  };
  const say = (m: BmMessage) => renderMessage(m, t);
  const asPay = (n: number, translate?: BmTranslator) => display(fromAnnual(n, unit, target.hoursPerWeek), unit, translate);
  const next = drops.find(d => d.isAhead);
  const gain = compared?.combinedDeltaMonthly ?? 0;
  const tone = bracket ? "warn" : !compared || gain > 50 ? "good" : gain < -50 ? "bad" : "warn";
  const average = money(b.keptMonthly);
  let detail: BmMessage;
  const additionalDetails: BmMessage[] = [];
  if (bracket) {
    const d = drops.find(item => item.id === bracket.dropId);
    const cause = d ? say(d.causeText) : "Help changes";
    const from = asPay(bracket.stepFromAnnual), to = asPay(bracket.stepToAnnual);
    detail = { key: "verdict.besideDropDetail", params: {
      cause, from: asPay(bracket.stepFromAnnual, t), to: asPay(bracket.stepToAnnual, t), pay: payParam,
    },
      fallback: `${d?.causeText.fallback ?? "Help changes"} somewhere between ${from} and ${to}. This page can't tell which side of that ${pay} is on.` };
  } else if (compared) {
    const dir = gain === 0 ? "even" : gain > 0 ? "up" : "down", amount = money(Math.abs(gain));
    detail = { key: "verdict.compareWithRefund", params: { dir, amount, who },
      fallback: `With the refund counted in, ${subject} come out ${gain ? `about ${amount} a month ${gain > 0 ? "ahead" : "behind"}` : "about even"}.` };
    const cashDelta = compared.spendableCashDeltaMonthly, foodDelta = compared.foodAidDeltaMonthly;
    if (Math.abs(cashDelta) >= 100 && Math.abs(foodDelta) >= 100 && Math.sign(cashDelta) !== Math.sign(foodDelta)) {
      additionalDetails.push({
        key: "verdict.cashVsFood",
        params: {
          cashDir: cashDelta > 0 ? "up" : "down", cash: money(Math.abs(cashDelta)),
          foodDir: foodDelta > 0 ? "up" : "down", food: money(Math.abs(foodDelta)),
        },
        fallback: `Monthly cash for rent and bills goes ${cashDelta > 0 ? "up" : "down"} ${money(Math.abs(cashDelta))} a month while food aid goes ${foodDelta > 0 ? "up" : "down"} ${money(Math.abs(foodDelta))} a month.`,
      });
    }
    const earned = compared.payDeltaMonthly;
    if (earned) additionalDetails.push({ key: "verdict.compareEarned",
      params: { who, amount: money(Math.abs(earned)), dir: earned > 0 ? "up" : "down" },
      fallback: `${who === "self" ? "You'd" : "They'd"} earn ${money(Math.abs(earned))} a month ${earned > 0 ? "more" : "less"}.` });
    if (compared.isHeavy && target.hoursPerWeek > 40) {
      const ot = !!(input.overtime ?? setup.overtime);
      additionalDetails.push({
        key: ot ? "verdict.heavyWithOvertime" : "verdict.heavyStraightTime",
        fallback: ot ? "Counts hours over 40 at 1.5x overtime pay." : "Counts all hours at straight-time pay (no 1.5x overtime).",
      });
    }
    const change = compared.biggestNonPayChange;
    if (change) additionalDetails.push({ key: "verdict.compareBiggestChange", params: { change: say(change) },
      fallback: `The biggest monthly change besides pay: ${change.fallback}.` });
  } else {
    detail = { key: "verdict.nowAverage", params: { average }, fallback: `That averages ${average} a month.` };
    if (next) {
      const from = asPay(next.fromAnnual), to = asPay(next.toAnnual);
      additionalDetails.push({ key: "verdict.nextDropAhead", params: {
        cause: say(next.causeText), from: asPay(next.fromAnnual, t), to: asPay(next.toAnnual, t),
      },
        fallback: `Next drop: ${from} to ${to}, when ${next.causeText.fallback}.` });
    } else {
      additionalDetails.push({ key: "verdict.noDropsAhead", params: { axisTop: money(axisTop) },
        fallback: `No drops ahead on this page, which goes up to ${money(axisTop)} a year.` });
    }
  }
  if (compared && now.besideDrop) {
    additionalDetails.push({ key: "verdict.nowBesideDropCaveat", fallback: "This counts today's pay as already past the drop it sits beside." });
  }
  const headline = (title: BmMessage): VerdictHeadline => ({ title, detail, additionalDetails, tone, numbers });
  const nearReceipt = target.nearSideReceipt;
  function withBracketRefund(base: BmMessage) {
    if (!nearReceipt || !(nearReceipt.atTaxTimeAnnual || b.atTaxTimeAnnual)) return headline(base);
    const [first, second] = [...new Set([nearReceipt.atTaxTimeAnnual, b.atTaxTimeAnnual])].map(money);
    const refund = second ? t?.("verdict.alternatives", { first, second }) ?? `${first} or ${second}` : first;
    const amounts = second ? `${first} or ${second}` : first;
    return headline({ key: "verdict.bracketRefund", params: { headline: say(base), refund },
      fallback: `${base.fallback}, plus ${amounts} at tax time` });
  }

  if (!compared) {
    const monthly = money(a.keptEachMonthMonthly), refund = money(a.atTaxTimeAnnual);
    const keeps = who === "self" ? "you keep" : "they keep";
    if (nearReceipt) {
      const near = money(nearReceipt.keptEachMonthMonthly), far = monthly;
      const fallback = `At ${pay} ${keeps} about ${near} or about ${far} a month`;
      return withBracketRefund({ key: "verdict.nowBracketHeadline", params: { pay: payParam, who, near, far }, fallback });
    }
    const hasRefund = a.atTaxTimeAnnual ? "yes" : "no";
    return headline({ key: "verdict.nowHeadline", params: { pay: payParam, who, monthly, hasRefund, refund },
      fallback: `At ${pay} ${keeps} about ${monthly} a month${a.atTaxTimeAnnual ? `, plus ${refund} at tax time` : ""}` });
  }

  const hours = target.hoursPerWeek;
  const lead: BmMessage = compared.isHeavy
    ? { key: "verdict.compareLeadHeavy", params: { who, hours, pay: payParam }, fallback: `If every week were ${hours} hours at ${pay}, ${subject}'d` }
    : { key: "verdict.compareLeadPay", params: { who, pay: payParam }, fallback: `At ${pay} ${subject}'d` };
  const baseline = display(now.displayPay, unit);
  const reference = compared.isHeavy ? `at ${now.hoursPerWeek} hours` : `at ${baseline}`;
  const than = !t ? reference : compared.isHeavy
    ? t("verdict.atHours", { hours: now.hoursPerWeek })
    : t("verdict.atPay", { pay: display(now.displayPay, unit, t) });
  const paycheckChange = compared.paycheckDeltaMonthly;
  const delta = (diff: number) => `${money(Math.abs(diff))} a month ${diff < 0 ? "less" : "more"}`;
  if (nearReceipt) {
    const nearChange = nearReceipt.keptEachMonthMonthly - a.keptEachMonthMonthly;
    const deltaParam = (n: number) => t?.("verdict.delta", { amount: money(Math.abs(n)), dir: n > 0 ? "up" : "down" }) ?? delta(n);
    if (!nearChange || !paycheckChange) {
      const change = nearChange || paycheckChange;
      const other = change ? ` or about ${delta(change)}` : "";
      return withBracketRefund({ key: "verdict.sameSide",
        params: { lead: say(lead), than, diff: change ? "yes" : "no", change: deltaParam(change) },
        fallback: `${lead.fallback} keep about the same each month as ${who === "self" ? "you do" : "they do"} ${reference}${other}` });
    }
    const fallback = `${lead.fallback} keep about ${delta(nearChange)} or about ${delta(paycheckChange)} than ${reference}`;
    return withBracketRefund({ key: "verdict.compareBracketHeadline",
      params: { lead: say(lead), near: deltaParam(nearChange), far: deltaParam(paycheckChange), than }, fallback });
  }
  const paycheck: BmMessage = paycheckChange
    ? { key: "verdict.comparePaycheckDelta", params: { amount: money(Math.abs(paycheckChange)), dir: paycheckChange > 0 ? "up" : "down", than },
      fallback: `keep about ${delta(paycheckChange)} than ${reference}` }
    : { key: "verdict.comparePaycheckSame", params: { than }, fallback: `keep about the same each month as ${reference}` };
  const refundChange = compared.refundDeltaAnnual;
  const fallback = `${lead.fallback} ${paycheck.fallback}`;
  if (!refundChange && b.atTaxTimeAnnual) {
    const refund = money(b.atTaxTimeAnnual);
    return headline({ key: "verdict.sameRefund", params: { lead: say(lead), paycheck: say(paycheck), refund },
      fallback: `${fallback}, with the same ${refund} at tax time` });
  }
  const sameDir = Math.sign(refundChange) === Math.sign(paycheckChange) ? "yes" : "no";
  const amount = money(Math.abs(refundChange)), dir = refundChange > 0 ? "up" : "down";
  const taxTime = refundChange ? { key: "verdict.compareTaxTime", params: { sameDir, amount, dir },
    fallback: `, ${sameDir === "yes" ? "and" : "but"} get a tax refund about ${amount} ${refundChange > 0 ? "bigger" : "smaller"}` } : null;
  return headline({ key: "verdict.compareHeadline",
    params: { lead: say(lead), paycheck: say(paycheck), taxTime: taxTime ? say(taxTime) : "" },
    fallback: fallback + (taxTime?.fallback ?? "") });
}

export function buildVerdictFacts(input: BuildVerdictFactsInput): VerdictFacts {
  const { evaluation: ev, setup, surface, locale = "en", rulesMeta } = input;
  const a = ev.answers, state = a.state, hours = setup.hoursPerWeek ?? DEFAULT_HOURS;
  const overtime = !!(input.overtime ?? setup.overtime);
  const grid = samples(ev, setup.payUnit), { axisTop, step, points } = grid;
  const nowWage = fromAnnual(ev.curve.currentEarnings, setup.payUnit, hours);
  const nowAnnual = setup.payUnit === "hour" && overtime && hours > 40 ? hoursAnnual(nowWage, hours, true) : ev.curve.currentEarnings;
  const now = grid.sample(nowAnnual, hours, setup.payUnit === "hour" && overtime && hours > 40 ? nowWage : undefined);
  const drops = dropItems(input, grid, now, overtime), dropsAhead = drops.filter(d => d.isAhead);
  const nextDrop = dropsAhead[0] ?? null, recoveryPayAnnual = recovery(points, nextDrop);
  const columns = comparisons(input, grid, now, recoveryPayAnnual);
  const { unclaimed, waitlistedNotices } = offersFor(input, now);
  const programs = programLadder(input, points, now, drops, unclaimed, waitlistedNotices);
  const county = setupCounty(setup, state) ?? a.countyFips;
  const office = localOfficeFor(state, county);
  const gap = a.getsChildcareSubsidy && ccdfContinuingSupport(state).status === "entry_only_model_gap";
  const ccdfModelGap: CcdfModelGapNotice | null = gap ? {
    state, status: "entry_only_model_gap", programName: programDisplayName(state, "childcare", locale),
    message: { key: "programs.ccdfModelGap", params: { state: STATE_NAMES[state] },
      fallback: `Child care help in ${STATE_NAMES[state]} uses the limit for new families here. The model doesn't yet cover continuing rules.` },
  } : null;
  const modeled = modeledAnswers(ev);
  const snap130Monthly = Math.round((fpl2026(state, householdSize(a)) * 1.3) / 12);
  const wage = columns.compared?.snapshot.displayPay ?? now.displayPay;
  return {
    surface, locale, state, stopped: setup.medicareStop === true && !setup.continueAnyway,
    notCountedBanner: setup.medicareStop === true && setup.continueAnyway,
    stopScreen: {
      headline: { key: "stop.headline", fallback: "This calculator doesn't cover Medicare, SSI or Social Security retirement" },
      body: { key: "stop.body", fallback: "Someone in the home is on Medicare, SSI or Social Security retirement. Those benefits follow different rules, so their part of the picture would be wrong." },
      kidsNote: { key: "stop.kidsNote", fallback: "Kids in the home may still get help with food, health coverage and school meals." },
      hasChildren: setup.childCount > 0,
      office, wipaPhone: "1-866-968-7842", wipaUrl: "https://choosework.ssa.gov",
      eldercarePhone: "1-800-677-1116", shipUrl: "https://www.shiphelp.org",
    },
    office, axisTop, step, highestValidHourlyWage: Math.floor(fromAnnual(axisTop, "hour", effectiveHours(hours, overtime))),
    countyName: setup.countyName ?? (county ? countyName(county) : null), provenance: setupProvenance(setup),
    meta: {
      source: ev.source,
      rulesDate: rulesMeta?.date ?? ev.curve.evaluatedAt ?? ev.curve.year,
      modelVersion: rulesMeta?.version ?? ev.curve.modelVersion ?? null,
      ccdfMode: !a.getsChildcareSubsidy || !modeled.getsChildcareSubsidy ? "off" : modeled.ccdfEnrolled ? "continuing" : "new_applicant",
      overtime, snap130Monthly,
      receiptMode: now.receipt.mode,
    },
    now, ...columns, headline: verdict(input, now, columns.compared, drops, axisTop),
    curveSeries: points.map(p => ({ annualPay: p.earnings, keptMonthly: perMonth(p.netIncome) })),
    drops, nextDrop, recoveryPayAnnual, programs, unclaimed, waitlistedNotices, ccdfModelGap,
    reportingRules: reports(programs, a, columns.compared, now, state, setup.payUnit, locale, input.t),
    weeks: setup.payUnit === "hour" ? weeks(grid, wage, hours, overtime) : null,
    handout: { anonymous: !!input.anonymousHandout, dropsAhead, unclaimedIncluded: unclaimed.filter(u => u.onHandout) },
  };
}
