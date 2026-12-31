import {
  ccdfContinuingSupport, childCoverageAt, countyName, DEFAULT_HOURS, ENTITLEMENT_TAKE_UP, ESI_FULL_TIME_HOURS, evaluateUnclaimedSuppression,
  employerCoverageAtPoint, esiSummaryAt, fpl2026, fromAnnual, heldByAdults, hoursPerWeekAt, householdSize, modeledAnswers, PROGRAM_END_MIN, PROGRAM_IDS,
  programDisplayName, programRegisterPair, reportingRuleFor, resolveLocalOffice, SGA_ANNUAL, smiLimit, STATE_NAMES,
  summarizeAdjustedCurve, toAnnual,
  type CurvePoint, type EsiSummary, type HouseholdAnswers, type PayUnit,
} from "@hotgap/core";
import en from "../../i18n/en.json" with { type: "json" };
import { civicProgramKey, inBand, lastIndexMatching, money, payBands, renderMessage } from "./index.js";
import { buildReceipt, careCapMode, interpolateReceipt, marketTuition, monthlyDelta, perMonth, type CareCapMode, type ReceiptLine } from "./receipt.js";
import { estimatedPlanMonthly, setupCounty, setupProvenance } from "./setup.js";
import type {
  Deferral,
  HouseholdEvaluation,
  UnclaimedPoint,
  ResolvedLocalOffice,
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
  jobPlan: "quote" | "estimate" | null;
  careCapMode: CareCapMode;
  careMarketMonthly: number;
  careCostMonthly: number;
}

export interface DropItem {
  id: string;
  fromAnnual: number;
  toAnnual: number;
  fromHourly: number | null;
  toHourly: number | null;
  /** The first earner's weekly hours at the two ends of the sampled drop. */
  fromWeeklyHoursAtWage: number | null;
  weeklyHoursAtWage: number | null;
  householdFromAnnual: number;
  householdToAnnual: number;
  lossPerMonth: number;
  lossAnnual: number;
  primaryPrograms: readonly ProgramId[];
  primaryLabel: string;
  causeText: BmMessage;
  secondaryCauseText?: BmMessage | null;
  isChildcare: boolean;
  deferral: Deferral | null;
  isAhead: boolean;
  newFamilyLimitAnnual: number | null;
}

export interface ProgramLadderItem {
  programId: ProgramId | "stateCredits" | "bhp";
  displayName: string;
  plainName: string;
  statutoryRegister: string;
  status: "on" | "off" | "could";
  isCoverage: boolean;
  isPremiumCredit?: boolean;
  monthlyNow: number | null;
  holder?: "adult" | "child";
  previous?: Pick<ProgramLadderItem, "status" | "monthlyNow" | "available">;
  available?: boolean;
  fromAnnual: number;
  untilAnnual: number;
  /** Last confirmed cutoff for the first earner. Null for open-ended or unobserved limits. */
  weeklyHoursAtWage: number | null;
  householdUntilAnnual: number | null;
  untilKnown?: boolean;
  segments?: readonly { fromAnnual: number; untilAnnual: number; weeklyHoursAtWage: number | null }[];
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
  /** Older replies only observed take-up at today’s pay. */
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
  checkedZero?: boolean;
  acaAssumedOverMedicaid?: boolean;
  jobPlanOffer?: boolean;
  schoolmealsUniversal?: boolean;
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
  schedules?: { worker: string; spouse: string; rate: string };
  paycheckDeltaMonthly: number;
  spendableCashDeltaMonthly: number;
  foodAidDeltaMonthly: number;
  refundDeltaAnnual: number;
  combinedDeltaMonthly: number;
  payDeltaMonthly: number;
  biggestNonPayChange: BmMessage | null;
  enrollment?: BmMessage | null;
}

export interface WeeksPoint {
  hours: number;
  annualPay: number;
  keepsMonthly: number;
  monthlyCashOnly: number;
  nearSideMonthly: number | null;
}

export interface WeeksModel {
  wage: number;
  spouseHours: number | null;
  spousePayDisplay: string | null;
  spouseAnnual: number;
  householdCombinedAnnual: number;
  overtime: boolean;
  firstHours: number;
  lastHours: number;
  now: WeeksPoint;
  best: WeeksPoint;
  bestUnder40: WeeksPoint | null;
  avoidsDropHours: number | null;
  bestFullTimeSafeHours: number | null;
  heavyHours: number | null;
  heavyBetterPoint: WeeksPoint | null;
  nearlyRange: { fromHours: number; toHours: number; withinMonthly: number };
  points: readonly WeeksPoint[];
  landmarkRows: readonly WeeksPoint[];
  headline: BmMessage;
}

interface MonthlyAmounts {
  /** Before yearly tax credits. Includes food aid, like ReceiptModel.keptEachMonthMonthly. */
  monthlySpendableCash: number;
  /** Excludes food aid. Use this amount for bills and money sent home. */
  monthlyCashOnly: number;
  monthlyFoodAid: number;
  monthlyAllIn: number;
}

export interface LeverFacts {
  /** Pay amounts are in the stated pay unit. Only hourly pay has an optimal schedule. */
  shortcut: { hours: number; wage: number; delta: number } | null;
  care: { amount: number; subsidized: boolean } | null;
  baselineSpouseAnnual: number;
  householdChanged: boolean;
  youWage: number;
  youHours: number;
  youPayUnit: PayUnit;
  married: boolean;
  spouseWage: number | null;
  spouseHours: number | null;
  spousePayUnit: PayUnit | null;
  spouseAnnual: number;
  hasEmployerCoverage: boolean;
  employerPlanMonthly: number | null;
  planEstimateMonthly: number;
  offer: EsiSummary | null;
  optimal: (MonthlyAmounts & {
    hours: number;
    wage: number;
    deltaVsCurrentMonthly: number;
    avoidsDrop: boolean;
    reason: string;
  }) | null;
  selected: MonthlyAmounts & {
    hours: number;
    wage: number;
    spouseHours: number | null;
    spouseWage: number | null;
    householdAnnualPay: number;
    annualTaxCredits: number;
  };
}

export interface CcdfModelGapNotice {
  state: string;
  status: "entry_only_model_gap";
  enrolled?: boolean;
  programName: string;
  message: BmMessage;
}

export interface StopScreenModel {
  headline: BmMessage;
  body: BmMessage;
  kidsNote: BmMessage;
  hasChildren: boolean;
  office: ResolvedLocalOffice;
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
    hasEmployerCoverage: boolean;
    spousePreview: boolean;
    hasCappedCare: boolean;
    medicalOopAssumption: ReceiptModel["medicalOopAssumption"];
    snap130Monthly: number;
    smi85Monthly: number | null;
    smi85Annual: number | null;
    receiptMode: ReceiptModel["mode"];
  };

  now: PointSnapshot;
  compared: ComparedColumn | null;
  pinned: readonly ComparedColumn[];
  heavyWeek: ComparedColumn | null;
  headline: VerdictHeadline;
  plateauHint?: BmMessage | null;
  compareOptions: readonly CompareOption[];

  curveSeries: readonly { annualPay: number; keptMonthly: number }[];
  drops: readonly DropItem[];
  nextDrop: DropItem | null;
  recoveryPayAnnual: number | null;
  compareRecoveryAnnual?: number | null;

  programs: readonly ProgramLadderItem[];
  unclaimed: readonly UnclaimedOffer[];
  waitlistedNotices: readonly WaitlistNotice[];
  reportingRules: readonly ReportingRuleItem[];
  office: ResolvedLocalOffice;
  ccdfModelGap: CcdfModelGapNotice | null;
  weeks: WeeksModel | null;
  /** Same hours chart as weeks, including the spouse and household context. */
  hours: WeeksModel | null;
  levers: LeverFacts;

  handout: {
    anonymous: boolean;
    dropsAhead: readonly DropItem[];
    unclaimedIncluded: readonly UnclaimedOffer[];
  };
}

export interface BuildVerdictFactsInput {
  /** The submitted answers and reply stay fixed while the active grid changes. */
  baseline?: { setup: SetupState; evaluation: HouseholdEvaluation };
  evaluation: HouseholdEvaluation;
  setup: SetupState;
  surface: CalcSurface;
  locale?: "en" | "es-US";
  stateName?: string;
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
export function samePick(a: ComparePick, b?: ComparePick | null): boolean {
  if (!b || a.kind !== b.kind) return false;
  if (a.kind === "heavy" || b.kind === "heavy") return true;
  return a.amount === b.amount && (a.kind !== "schedule" || b.kind === "schedule" && a.hours === b.hours);
}

/** A schedule at the first earner's wage, even above the range of the hours chart. */
export function weeklyHoursAtWage(annual: number, wage: number, overtime = false): number | null {
  if (!Number.isFinite(annual) || annual < 0 || !Number.isFinite(wage) || wage <= 0) return null;
  const hours = hoursPerWeekAt(annual, wage);
  return overtime && hours > 40 ? 40 + (hours - 40) / 1.5 : hours;
}

export function formatWeeklyHoursAtWage(hours: number | null, wage: number, t?: BmTranslator): string | null {
  if (hours === null || hours > 60 || !Number.isFinite(hours) || !Number.isFinite(wage) || wage <= 0) return null;
  const params = { hours: Math.round(hours), wage: rate(wage) };
  return t?.("hours.atWage", params) ?? `about ${params.hours} hrs/wk at ${params.wage}/hr`;
}

export { canPreviewSpouseShift } from "./setup.js";

export function isExactSpouseMatch(base: HouseholdEvaluation, targetSpouseAnnual: number, targetSpouseHours: number | null): boolean {
  return base.source === "live" && !base.spousePreview && base.answers.married &&
    base.answers.spouseAnnualEarnings === targetSpouseAnnual &&
    (base.answers.spouseHoursPerWeek ?? DEFAULT_HOURS) === (targetSpouseHours ?? DEFAULT_HOURS);
}

/** Blend numeric fields, including sparse child benefits and optional tax components. */
function blendAmounts<T extends { [K in keyof T]: number | undefined }>(a: T, b: T, share: number): T {
  const result = { ...a, ...b };
  for (const key in result) {
    const x = a[key] ?? 0, y = b[key] ?? 0;
    result[key] = (x + (y - x) * share) as T[typeof key];
  }
  return result;
}

function shiftedPoint(a: CurvePoint, b: CurvePoint, sampleAt: number, earnings: number): CurvePoint {
  if (sampleAt <= a.earnings) return { ...a, earnings };
  if (sampleAt >= b.earnings) return { ...b, earnings };
  const share = (sampleAt - a.earnings) / (b.earnings - a.earnings);
  const mix = (x: number, y: number) => x + (y - x) * share;
  const optional = (x?: number, y?: number) => x === undefined && y === undefined ? undefined : mix(x ?? 0, y ?? 0);
  return {
    ...(share < 0.5 ? a : b), earnings,
    netIncome: mix(a.netIncome, b.netIncome),
    medicalOOP: mix(a.medicalOOP, b.medicalOOP),
    childcareBill: optional(a.childcareBill, b.childcareBill),
    balanceBillingSaved: optional(a.balanceBillingSaved, b.balanceBillingSaved),
    marketIncome: optional(a.marketIncome, b.marketIncome),
    statePremiumAssistance: optional(a.statePremiumAssistance, b.statePremiumAssistance),
    otherBenefits: mix(a.otherBenefits, b.otherBenefits),
    stateCredits: mix(a.stateCredits, b.stateCredits),
    totalCtc: mix(a.totalCtc, b.totalCtc),
    programs: blendAmounts(a.programs, b.programs, share),
    childPrograms: blendAmounts(a.childPrograms ?? {}, b.childPrograms ?? {}, share),
    taxes: a.taxes && b.taxes ? blendAmounts(a.taxes, b.taxes, share) : undefined,
  };
}

/**
 * Always start from the last engine reply. The axis stays in the first earner's dollars.
 * This estimates changes in combined pay only. Hours tests and individual tax rules
 * need a new engine run, as do the offers observed only at the original income.
 */
export function projectDualEarnerEvaluation(base: HouseholdEvaluation, nextSpouseAnnual: number,
  nextSpouseHours: number | null): HouseholdEvaluation {
  if (!base.answers.married) return base;
  if (!Number.isFinite(nextSpouseAnnual) || nextSpouseAnnual < 0 || nextSpouseAnnual > 500_000 ||
      (nextSpouseHours !== null && (!Number.isInteger(nextSpouseHours) || nextSpouseHours < 0 || nextSpouseHours > 80))) {
    throw new RangeError("Invalid spouse pay or hours");
  }
  const delta = nextSpouseAnnual - base.answers.spouseAnnualEarnings;
  if (!delta && (base.answers.spouseHoursPerWeek ?? null) === nextSpouseHours) return base;
  const answers = { ...base.answers, spouseAnnualEarnings: nextSpouseAnnual, spouseHoursPerWeek: nextSpouseHours };
  // Shift the Marketplace amounts together. A saved premium from the nearer
  // sample cannot undo a blend of two different coverage choices.
  const priceOffer = delta !== 0 && !!base.esi;
  const noOffer = { ...answers, hasEmployerCoverage: false };
  const grid = priceOffer ? base.curve.points.map(p => employerCoverageAtPoint(p, noOffer)) : base.curve.points;
  // Both the grid and the requested samples are ordered, so one pass suffices.
  let i = 0;
  const points = !delta ? grid : grid.map(({ earnings }) => {
    const at = earnings + delta;
    while (i < grid.length - 2 && grid[i + 1].earnings < at) i++;
    const p = shiftedPoint(grid[i], grid[i + 1], at, earnings);
    return priceOffer ? employerCoverageAtPoint(p, answers) : p;
  });
  const preview = summarizeAdjustedCurve(answers, { ...base.curve, points }, base.source);
  return { ...preview, spousePreview: true };
}

function rowName(row: ReceiptLine, state: string, locale: VerdictFacts["locale"], t?: BmTranslator, expand = false): string {
  if (row.programId) {
    const name = programDisplayName(state, civicProgramKey(row.programId), locale);
    if (expand && (row.id === "childcare" || row.id === "tanf" || row.id === "snap")) {
      const label = { childcare: "Child care help", tanf: "Cash help", snap: "Food help" }[row.id];
      return t?.("receipt.rows." + row.id, { name }) ?? `${label} (${name})`;
    }
    return name;
  }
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
    if (!row.isCost && was > 0) {
      const amount = money(was);
      return { key: "receipt.changeDesc.endsAmount", params: { name, plural, amount },
        fallback: `${englishName} ${verb}, down ${amount} a month` };
    }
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
  locale: VerdictFacts["locale"] = "en", t?: BmTranslator, expand = false) {
  let best = 0, index = -1;
  a.lines.forEach((row, i) => {
    if (row.id === "pay" || row.id === "spousePay" || (!drop && row.isAnnualRefund)) return;
    const amount = drop ? row.annual - b.lines[i].annual : Math.abs(row.monthly - b.lines[i].monthly);
    if (amount > best) { best = amount; index = i; }
  });
  if (index < 0) return null;
  const row = a.lines[index];
  const label = rowName(row, state, locale, t, expand);
  const englishName = t || locale !== "en" ? rowName(row, state, "en", undefined, expand) : label;
  return { id: row.programId, lineId: row.id, label, message: changeText(row, b.lines[index], label, englishName) };
}

export function secondaryDropChange(a: ReceiptModel, b: ReceiptModel, state: string, primaryId: ProgramId | null | undefined,
  primaryLineId: ReceiptLine["id"] | undefined, locale: VerdictFacts["locale"] = "en", t?: BmTranslator, expand = false): BmMessage | null {
  let best = 0, index = -1;
  a.lines.forEach((row, i) => {
    if (row.id === "pay" || row.isAnnualRefund || (primaryLineId && row.id === primaryLineId) || (primaryId && row.programId === primaryId)) return;
    const amount = row.annual - b.lines[i].annual;
    if (amount >= 1200 && amount > best) { best = amount; index = i; }
  });
  if (index < 0) return null;
  const row = a.lines[index];
  const label = rowName(row, state, locale, t, expand);
  const englishName = t || locale !== "en" ? rowName(row, state, "en", undefined, expand) : label;
  return changeText(row, b.lines[index], label, englishName);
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
  // The offline curve comes with a sample bill. Replace that bill with
  // the submitted price, without estimating any new subsidy entitlement.
  const annualCare = a.monthlyChildcare === null || a.monthlyChildcare === modeledAnswers(ev).monthlyChildcare
    ? null : a.monthlyChildcare * 12;
  if (!excluded.length && a.getsMedicaid && annualCare === null) return points;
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
    const billed = p.childcareBill ?? 0;
    const privateBill = annualCare ?? marketTuition(p);
    const childcareBill = p.balanceBillingSaved && a.getsChildcareSubsidy
      ? Math.min(privateBill, billed) : privateBill;
    if (childcareBill !== billed) {
      const excessAid = Math.max(0, (programs.childcare ?? 0) - childcareBill);
      if (excessAid) programs.childcare -= excessAid;
      netIncome += billed - childcareBill - excessAid;
    }
    return { ...p, childcareBill, netIncome, programs, childPrograms, balanceBillingSaved: privateBill - childcareBill || undefined };
  });
}

/** Short enrollment name without the explanatory parenthesis in the brief. */
export function basicHealthPlanName(state: string, t?: BmTranslator) {
  const names = en.bm.profile.bhp;
  if (!Object.hasOwn(names, state)) return null;
  return (t?.("profile.bhp." + state) ?? names[state as keyof typeof names]).split(" (")[0];
}

/** Use the same pay bands and program catalog as the state profiles. The
 * second curve restores the adult cutoff when Medicaid was unchecked.
 * A zero premium alone does not identify a Basic Health Program. */
function adultCoverage(ev: HouseholdEvaluation) {
  const { answers, curve: { points }, unclaimedCurve } = ev;
  const medicaid = payBands(points, (p, i) =>
    (unclaimedCurve?.[i]?.adultMedicaid ?? heldByAdults(p, "medicaid")) > PROGRAM_END_MIN);
  const state = answers.state;
  const plan = en.bm.profile.bhp[state as keyof typeof en.bm.profile.bhp];
  if (!plan || (!medicaid.length && !answers.getsMedicaid &&
      !unclaimedCurve?.some(p => p.adultMedicaid !== undefined))) return { medicaid, basic: null };

  const from = medicaid.at(-1)?.through ?? 0;
  // Locate the underlying Marketplace boundary even when a job plan replaces
  // every paid premium or the first paid Marketplace step has <= $100 in PTC.
  const marketplace = points.findIndex(p => p.earnings > from &&
    ((p.esiReplaced?.aca ?? p.programs.aca) > PROGRAM_END_MIN || (p.esiReplaced?.medicalOOP ?? p.medicalOOP) > PROGRAM_END_MIN));
  if (marketplace < 1) return { medicaid, basic: null };
  const job = points.findIndex(p => p.earnings > from && p.esiReplaced);
  const start = job < 0 ? marketplace : Math.min(job, marketplace);
  const until = points[start].earnings;
  const covers = (pay: number) => (pay > from || !medicaid.length && pay === from) && pay < until;
  const free = points.filter(p => covers(p.earnings));
  if (!free.length || free.some(p => p.coverageGap || p.medicalOOP > PROGRAM_END_MIN || p.programs.aca > PROGRAM_END_MIN)) {
    return { medicaid, basic: null };
  }
  // The bar joins the two observed boundaries. The schedule must stay on
  // the last free sample, before the first paid Marketplace step.
  return { medicaid, basic: { plan, from, until, through: points[start - 1].earnings, covers } };
}

const isFullTimeHours = (hours: number | null) => hours === null || hours >= ESI_FULL_TIME_HOURS;

function evaluationAtHours(ev: HouseholdEvaluation, hoursPerWeek: number): HouseholdEvaluation {
  if (ev.source !== "live" || !ev.answers.hasEmployerCoverage ||
      isFullTimeHours(hoursPerWeek) === isFullTimeHours(ev.answers.hoursPerWeek)) return ev;
  const answers = { ...ev.answers, hoursPerWeek };
  return {
    ...ev,
    answers,
    curve: { ...ev.curve, points: ev.curve.points.map(p => employerCoverageAtPoint(p, answers)) },
  };
}

/** Memoize just the grid receipts needed by the selected pays, hours, and drops. */
function samples(ev: HouseholdEvaluation, unit: PayUnit) {
  const points = reportedPoints(ev), income = modeledAnswers(ev);
  const axisTop = points[points.length - 1].earnings;
  const step = points[1].earnings - points[0].earnings;
  const receipts: ReceiptModel[] = [];
  const coverage = adultCoverage(ev);
  let altCoverage: ReturnType<typeof adultCoverage> | null = null;
  function coverageFor(hours: number) {
    const shifted = evaluationAtHours(ev, hours);
    if (shifted === ev) return coverage;
    return altCoverage ??= adultCoverage(shifted);
  }
  const at = (i: number) => receipts[i] ??= buildReceipt(points[i], income, { point0: points[0] });
  // Price both sides at the selected pay and hours. Averaging the job
  // premium with a Marketplace premium would charge for a blend of plans.
  function priced(p: CurvePoint, pay: number, hours: number): CurvePoint {
    if (!income.hasEmployerCoverage || !ev.esi) return p;
    return employerCoverageAtPoint(p, { ...income, hoursPerWeek: hours }, pay);
  }
  function sample(pay: number, hours: number, displayPayOverride?: number): PointSnapshot {
    const annualPay = Math.max(points[0].earnings, Math.min(axisTop, pay));
    const i = Math.min(points.length - 2, Math.floor((annualPay - points[0].earnings) / step));
    const a = priced(points[i], annualPay, hours), b = priced(points[i + 1], annualPay, hours);
    const share = (annualPay - a.earnings) / step;
    const bracket = share > 1e-6 && share < 1 - 1e-6 && a.netIncome - b.netIncome >= step;
    const left = a === points[i] ? at(i) : buildReceipt(a, income, { point0: points[0] });
    const right = b === points[i + 1] ? at(i + 1) : buildReceipt(b, income, { point0: points[0] });
    const receipt = share === 0 ? left : share === 1 ? right
      : interpolateReceipt(left, right, share, bracket ? "far" : undefined);
    const nearSideReceipt = bracket ? interpolateReceipt(left, right, share, "near") : null;
    const point = bracket || share === 1 ? b : a;
    // Read the displayed bill and help, including pay between samples. At a
    // drop the receipt uses the far side for both amounts and the cap.
    const help = receipt.lines.find(l => l.id === "childcare")?.annual ?? 0;
    const bill = -(receipt.lines.find(l => l.id === "childcareBill")?.annual ?? 0);
    const saved = bracket ? b.balanceBillingSaved ?? 0
      : (1 - share) * (a.balanceBillingSaved ?? 0) + share * (b.balanceBillingSaved ?? 0);
    return {
      annualPay, hoursPerWeek: hours, displayPay: displayPayOverride ?? fromAnnual(annualPay, unit, hours), receipt, nearSideReceipt,
      besideDrop: nearSideReceipt ? {
        stepFromAnnual: a.earnings, stepToAnnual: b.earnings, dropId: dropId(a.earnings, b.earnings),
        nearMonthly: nearSideReceipt.keptMonthly, farMonthly: receipt.keptMonthly,
      } : null,
      adultCovered: heldByAdults(point, "medicaid") > PROGRAM_END_MIN,
      kidsCovered: childCoverageAt(point) > PROGRAM_END_MIN, inCoverageGap: !!point.coverageGap,
      jobPlan: point.esiReplaced ? (ev.esi?.isUserQuote ? "quote" : "estimate") : null,
      careCapMode: careCapMode(income.state, annualPay + income.spouseAnnualEarnings, bill, help, saved),
      careMarketMonthly: perMonth(bill + saved), careCostMonthly: perMonth(bill - help),
    };
  }
  return { axisTop, step, points, sample, at, priced, modeled: income, coverage, coverageFor };
}

function dropItems(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot, overtime: boolean): DropItem[] {
  const { evaluation: ev, setup, newFamilyLimitAnnual: limit } = input;
  const submittedPay = now.annualPay + (input.baseline?.evaluation ?? ev).answers.spouseAnnualEarnings;
  const cliffs = new Map([...ev.analysis.cliffs, ...ev.deferred].map(c => [c.endEarnings, c]));
  const effHours = effectiveHours(now.hoursPerWeek, overtime);
  const hourly = (n: number) => setup.payUnit === "hour" ? fromAnnual(n, "hour", effHours) : null;
  const wage = setup.payUnit === "hour" ? now.displayPay : 0;
  const drops: DropItem[] = [];
  for (let i = 1; i < grid.points.length; i++) {
    const a = grid.points[i - 1], b = grid.points[i], cliff = cliffs.get(b.earnings);
    const lossAnnual = a.netIncome - b.netIncome;
    if (lossAnnual <= 0 || (lossAnnual < grid.step && !cliff?.deferral)) continue;
    const cause = leadingChange(grid.at(i - 1), grid.at(i), ev.answers.state, true, input.locale, input.t, true);
    const secondaryCauseText = secondaryDropChange(grid.at(i - 1), grid.at(i), ev.answers.state, cause?.id, cause?.lineId, input.locale, input.t, true);
    const lost = cliff?.programsLost.filter(id => id === "medicaid" ? ev.answers.getsMedicaid
      : id === "chip" || (a.programs[id] ?? 0) > (b.programs[id] ?? 0)) ?? [];
    const primaryPrograms = lost.length ? lost : cause?.id ? [cause.id] : [];
    const isChildcare = cause?.id === "childcare";
    drops.push({
      id: dropId(a.earnings, b.earnings), fromAnnual: a.earnings, toAnnual: b.earnings,
      fromHourly: hourly(a.earnings), toHourly: hourly(b.earnings),
      fromWeeklyHoursAtWage: weeklyHoursAtWage(a.earnings, wage, overtime),
      weeklyHoursAtWage: weeklyHoursAtWage(b.earnings, wage, overtime),
      householdFromAnnual: a.earnings + ev.answers.spouseAnnualEarnings,
      householdToAnnual: b.earnings + ev.answers.spouseAnnualEarnings,
      lossAnnual, lossPerMonth: monthlyDelta(b.netIncome, a.netIncome), primaryPrograms,
      primaryLabel: cause?.label ?? "Other help", causeText: cause?.message ?? { key: "receipt.rows.otherBenefits", fallback: "Other help" },
      secondaryCauseText,
      isChildcare, deferral: cliff?.deferral ?? null, isAhead: b.earnings + ev.answers.spouseAnnualEarnings > submittedPay,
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

export const effectiveHours = (worked: number, overtime: boolean): number =>
  overtime && worked > 40 ? 40 + (worked - 40) * 1.5 : worked;
const hoursAnnual = (wage: number, worked: number, overtime: boolean): number =>
  wage * effectiveHours(worked, overtime) * 52;

function spouseChanged({ baseline, setup: s }: BuildVerdictFactsInput): boolean {
  const base = baseline?.setup;
  return s.married && !!base && (s.spouseAnnualEarnings !== base.spouseAnnualEarnings ||
    s.spouseHoursPerWeek !== base.spouseHoursPerWeek || Number(s.spousePayAmount) !== Number(base.spousePayAmount));
}

function householdChanged(input: BuildVerdictFactsInput): boolean {
  const base = input.baseline?.setup;
  const s = input.setup;
  return !!base && (spouseChanged(input) || s.hasEmployerCoverage !== base.hasEmployerCoverage ||
    (s.hasEmployerCoverage && s.employerPlanMonthly !== base.employerPlanMonthly) ||
    s.getsChildcareSubsidy !== base.getsChildcareSubsidy || s.ccdfEnrolled !== base.ccdfEnrolled || s.monthlyChildcare !== base.monthlyChildcare ||
    s.paysForCare !== base.paysForCare || (input.overtime ?? s.overtime) !== base.overtime);
}

function comparisons(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot,
  dropsAhead: readonly DropItem[], suppressChildcareRecover: boolean) {
  const { setup, surface, evaluation, heavyEvaluation, locale, t } = input;
  const changed = householdChanged(input);
  const unchangedPay = { kind: "pay", amount: now.displayPay } as const;
  const pick = input.pick ?? (changed ? unchangedPay : null);
  const overtime = !!(input.overtime ?? setup.overtime);
  const unit = setup.payUnit, hours = now.hoursPerWeek, wage = now.displayPay;
  const effHours = effectiveHours(hours, overtime);
  const heavyGrid = heavyEvaluation ? samples(heavyEvaluation, unit) : grid;
  function column(choice?: ComparePick | null, isPinned = false): ComparedColumn | null {
    if (!choice) return null;
    const isHeavy = choice.kind === "heavy";
    const schedule = choice.kind === "schedule";
    const worked = isHeavy ? setup.heavyHours : schedule ? choice.hours : hours;
    if (worked === null || worked < 0 || (schedule || isHeavy) && (unit !== "hour" || worked > 80 ||
        !Number.isInteger(worked) || isHeavy && worked <= hours)) return null;
    const amount = isHeavy ? wage : choice.amount ?? wage;
    const annual = unit === "hour" ? hoursAnnual(amount, worked, overtime) : toAnnual({ amount, unit, hoursPerWeek: worked });
    const source = isHeavy ? heavyGrid : grid;
    if (!Number.isFinite(annual) || annual < 0 || annual > source.axisTop ||
        !changed && !schedule && Math.abs(annual - now.annualPay) < 1e-6) return null;
    const snapshot = source.sample(annual, worked, unit === "hour" ? amount : undefined);
    const a = now.receipt, b = snapshot.receipt;
    const change = leadingChange(a, b, evaluation.answers.state, false, locale, t, true);
    const needsEnrollment = !evaluation.answers.getsMedicaid && !snapshot.jobPlan &&
      !snapshot.inCoverageGap && a.lines.some(row => row.id === "medicalOOP" && row.monthly < 0) &&
      b.lines.some(row => row.id === "medicalOOP" && row.monthly === 0) &&
      annual + evaluation.answers.spouseAnnualEarnings < now.annualPay + (input.baseline?.evaluation ?? evaluation).answers.spouseAnnualEarnings;
    const { medicaid, basic } = source.coverageFor(worked);
    const name = basic?.covers(annual)
      ? basicHealthPlanName(evaluation.answers.state, t)
      : inBand(medicaid, annual) ? programDisplayName(evaluation.answers.state, "medicaid", locale) : null;
    const enrollment = !needsEnrollment ? null : name
      ? { key: "verdict.enroll", params: { name }, fallback: `Health premiums drop to $0 if you enroll in ${name}` }
      : { key: "verdict.checkPlan", fallback: "Ask which health plan you need to enroll in for $0 premiums." };
    const joint = spouseChanged(input);
    const workerRate = unit === "hour" ? display(amount, unit, t) : "";
    const spouseRate = joint && setup.spousePayUnit === "hour" ? display(Number(setup.spousePayAmount), "hour", t) : "";
    return {
      pick: choice, isHeavy, isPinned, snapshot,
      schedules: joint ? {
        worker: unit === "hour" ? `${worked}h` : display(amount, unit, t),
        spouse: setup.spousePayUnit === "hour" ? `${setup.spouseHoursPerWeek ?? DEFAULT_HOURS}h`
          : display(Number(setup.spousePayAmount), setup.spousePayUnit, t),
        rate: workerRate && spouseRate && workerRate !== spouseRate
          ? t?.("levers.pair", { worker: workerRate, spouse: spouseRate }) ?? `${workerRate} + ${spouseRate}`
          : workerRate || spouseRate,
      } : undefined,
      label: schedule ? t?.("levers.hoursValue", { hours: worked }) ?? `${worked} hrs/wk`
        : changed && !input.pick ? t?.("levers.custom") ?? "Custom"
        : isHeavy ? renderMessage({ key: "compare.heavyWeeks", fallback: "Heavy weeks" }, t) : display(amount, unit, t),
      detail: schedule ? display(amount, unit, t) : isHeavy ? `${worked}h${worked > 40 && overtime ? " (1.5×)" : ""}` : "",
      paycheckDeltaMonthly: b.keptEachMonthMonthly - a.keptEachMonthMonthly,
      spendableCashDeltaMonthly: b.spendableCashMonthly - a.spendableCashMonthly,
      foodAidDeltaMonthly: b.foodAidMonthly - a.foodAidMonthly,
      refundDeltaAnnual: b.atTaxTimeAnnual - a.atTaxTimeAnnual,
      combinedDeltaMonthly: b.keptMonthly - a.keptMonthly,
      payDeltaMonthly: perMonth(annual + evaluation.answers.spouseAnnualEarnings - now.annualPay -
        (input.baseline?.evaluation ?? evaluation).answers.spouseAnnualEarnings),
      biggestNonPayChange: change?.lineId === "medicalOOP" && enrollment ? enrollment : change?.message ?? null,
      enrollment,
    };
  }
  const heavyWeek = column({ kind: "heavy" });
  const compared = (pick?.kind === "heavy" ? heavyWeek : column(pick)) ?? (changed ? column(unchangedPay) : null);
  const pinned: ComparedColumn[] = [];
  if (surface === "helper") for (const pin of input.pins ?? []) {
    if (samePick(pin, pick) || pinned.some(p => samePick(p.pick, pin))) continue;
    const col = column(pin, true);
    if (col) pinned.push(col);
    if (pinned.length === 2) break;
  }
  const compareOptions: CompareOption[] = [
    { pick: null, label: { key: "compare.now", fallback: "Now" }, detail: display(wage, unit, t), active: !compared },
  ];
  const option = (amount: number, label: BmMessage) => {
    const choice = { kind: "pay", amount } as const;
    const annual = unit === "hour" ? hoursAnnual(amount, hours, overtime) : toAnnual({ amount, unit, hoursPerWeek: hours });
    if (annual <= grid.axisTop) {
      compareOptions.push({ label, detail: display(amount, unit, t), pick: choice, active: !changed && samePick(choice, pick) });
    }
  };
  if (unit === "hour") for (const raise of [1, 2, 5]) {
    option(+(wage + raise).toFixed(2), { key: "compare.raiseHourly", params: { amount: money(raise) }, fallback: `+${money(raise)}/hr` });
  }
  if (heavyWeek) compareOptions.push({ pick: heavyWeek.pick, label: { key: "compare.heavyWeeks", fallback: "Heavy weeks" },
    detail: heavyWeek.detail, active: !changed && pick?.kind === "heavy" });
  const compareUpper = compared?.snapshot.besideDrop?.stepToAnnual ?? compared?.snapshot.annualPay ?? 0;
  const crossedDrops = compared ? dropsAhead.filter(d => d.toAnnual <= compareUpper) : [];
  const crossedDrop = crossedDrops.length
    ? crossedDrops.reduce((a, b) => b.lossAnnual > a.lossAnnual ? b : a)
    : null;
  const crossedRecover = crossedDrop && !(suppressChildcareRecover && crossedDrop.isChildcare)
    ? recovery(grid.points, crossedDrop)
    : null;
  if (crossedRecover !== null && crossedRecover <= grid.axisTop) {
    const recoverPay = Math.ceil(fromAnnual(crossedRecover, unit, effHours) * 100) / 100;
    const recoverChoice = { kind: "pay", amount: recoverPay } as const;
    if (compared && (compared.combinedDeltaMonthly < 0 || samePick(recoverChoice, pick))) {
      option(recoverPay, { key: "compare.keepsMoreAgain", fallback: "Past the drop" });
    }
  }
  return { compared, heavyWeek, pinned, compareOptions, compareRecoveryAnnual: crossedRecover };
}
function weeks(grid: ReturnType<typeof samples>, wage: number, hours: number, overtime: boolean, heavyHours: number | null, hasCareBill: boolean, nowAnnualPay = 0) {
  const firstHours = Math.min(10, hours);
  const maxAtWage = (h: number) => hoursAnnual(wage, h, overtime) <= grid.axisTop + 1e-6;
  let lastHours = Math.min(Math.max(60, hours), 80);
  while (lastHours > firstHours && wage > 0 && !maxAtWage(lastHours)) lastHours--;
  const points = Array.from({ length: lastHours - firstHours + 1 }, (_, i) => {
    const worked = firstHours + i;
    const p = grid.sample(hoursAnnual(wage, worked, overtime), worked);
    return { hours: worked, annualPay: p.annualPay, monthlyCashOnly: p.receipt.spendableCashMonthly, keepsMonthly: p.receipt.keptMonthly, nearSideMonthly: p.besideDrop?.nearMonthly ?? null };
  });
  const best = points.reduce((x, y) => y.keepsMonthly > x.keepsMonthly ? y : x);
  const under40 = points.filter(p => p.hours <= 40);
  const bestUnder40 = under40.length ? under40.reduce((x, y) => y.keepsMonthly > x.keepsMonthly ? y : x) : null;
  const nowPoint = points[hours - firstHours] ?? points[points.length - 1];
  // Prefer the best full-time (>=30h) hour count earning at least today's annual pay that avoids the crossed drop
  // rather than suggesting a part-time pay cut below current earnings to chase a lower threshold.
  const fullTimeKeepPay = points.filter(p => p.hours >= 30 && p.hours < nowPoint.hours && p.hours <= 40 && p.annualPay >= nowAnnualPay - 1e-6);
  const bestFullTimeKeep = fullTimeKeepPay.length
    ? fullTimeKeepPay.reduce((x, y) => y.keepsMonthly > x.keepsMonthly ? y : x)
    : null;
  const avoidsDrop = bestFullTimeKeep && bestFullTimeKeep.keepsMonthly - nowPoint.keepsMonthly >= 150
    ? bestFullTimeKeep
    : bestUnder40 && nowPoint.hours > bestUnder40.hours && bestUnder40.keepsMonthly - nowPoint.keepsMonthly >= 150
    ? bestUnder40 : null;
  const withinMonthly = 50;
  const near = (p: WeeksPoint) => p.keepsMonthly >= best.keepsMonthly - withinMonthly;
  let lo = points.indexOf(best), hi = lo;
  while (lo > 0 && near(points[lo - 1])) lo--;
  while (hi + 1 < points.length && near(points[hi + 1])) hi++;
  const fromHours = points[lo].hours, toHours = points[hi].hours;
  const risingToEdge = hi === points.length - 1 && best.hours === lastHours &&
    points[hi].keepsMonthly > points[lo].keepsMonthly &&
    points.slice(lo, hi + 1).every((p, idx, arr) => idx === 0 || p.keepsMonthly >= arr[idx - 1].keepsMonthly);
  const nowIdx = Math.max(0, points.indexOf(nowPoint));
  const hasDropAhead = points.slice(nowIdx + 1).some((p, i) => points[nowIdx + i].keepsMonthly - p.keepsMonthly >= 100);
  const atCap = best.hours > 40 ? (best.hours === lastHours && !hasDropAhead ? "capClear" : "over40") : "normal";
  const internalDropIdx = points.findIndex((p, i) => i > 0 && points[i - 1].keepsMonthly - p.keepsMonthly >= 150);
  const internalDropHours = internalDropIdx > 0 ? points[internalDropIdx - 1].hours : null;
  const recoverPoint = avoidsDrop
    ? points.find(p => p.hours > nowPoint.hours && p.keepsMonthly > avoidsDrop.keepsMonthly) ?? null
    : null;
  const hasCare = hasCareBill ? "yes" : "no";
  const atTop = best.hours === lastHours ? "yes" : "no";
  const params = { wage: rate(wage), best: money(best.keepsMonthly), bestHours: best.hours };
  const headline: BmMessage = avoidsDrop
    ? best.keepsMonthly <= avoidsDrop.keepsMonthly ? {
      key: "hours.cliffAvoidBestLead",
      params: { wage: params.wage, avoidHours: avoidsDrop.hours, avoidKept: money(avoidsDrop.keepsMonthly) },
      fallback: `At ${params.wage}/hr, working ${avoidsDrop.hours} hours keeps the most without hitting the drop: about ${money(avoidsDrop.keepsMonthly)} a month.`,
    } : !recoverPoint ? {
      key: "hours.cliffAvoidNoRecoverLead",
      params: { wage: params.wage, avoidHours: avoidsDrop.hours, avoidKept: money(avoidsDrop.keepsMonthly), fromHours: nowPoint.hours, last: lastHours, hasRange: nowPoint.hours < lastHours ? "yes" : "no", best: params.best, bestHours: best.hours },
      fallback: `At ${params.wage}/hr, working ${avoidsDrop.hours} hours averages about ${money(avoidsDrop.keepsMonthly)} a month all-in without hitting the drop (${nowPoint.hours < lastHours ? `more than ${nowPoint.hours} to ${lastHours} hours` : `more than ${nowPoint.hours} hours`}; the highest shown is ${params.best} at ${best.hours} hours).`,
    } : recoverPoint.hours > nowPoint.hours + 1 ? {
      key: "hours.cliffAvoidLead",
      params: { wage: params.wage, avoidHours: avoidsDrop.hours, avoidKept: money(avoidsDrop.keepsMonthly), fromHours: nowPoint.hours, toHours: recoverPoint.hours - 1, recoverHours: recoverPoint.hours, straight: overtime ? "no" : "yes" },
      fallback: `At ${params.wage}/hr, working ${avoidsDrop.hours} hours averages about ${money(avoidsDrop.keepsMonthly)} a month all-in without hitting the drop (more than ${nowPoint.hours} to ${recoverPoint.hours - 1} hours; reaching higher takes ${recoverPoint.hours}+ hours${overtime ? "" : " at straight-time pay"}).`,
    } : {
      key: "hours.cliffAvoidNoCareLead",
      params: { wage: params.wage, avoidHours: avoidsDrop.hours, avoidKept: money(avoidsDrop.keepsMonthly), recoverHours: recoverPoint.hours, straight: overtime ? "no" : "yes" },
      fallback: `At ${params.wage}/hr, working ${avoidsDrop.hours} hours averages about ${money(avoidsDrop.keepsMonthly)} a month all-in without hitting the drop (reaching higher takes ${recoverPoint.hours}+ hours${overtime ? "" : " at straight-time pay"}).`,
    }
    : (lo === hi || risingToEdge) && atCap === "over40" && internalDropHours !== null ? {
      key: "hours.singleBestDropLead",
      params: { ...params, dropHours: internalDropHours, atTop },
      fallback: `At ${params.wage}/hr, a drop hits right past ${internalDropHours} hours; all-in reaches about ${params.best} at ${best.hours} hours${best.hours === lastHours ? " (the top of this chart)" : ""}.`,
    }
    : lo === hi || risingToEdge ? {
    key: "hours.singleBestLead", params: { ...params, first: firstHours, last: lastHours, atCap },
    fallback: atCap === "capClear"
      ? `At ${params.wage}/hr, the monthly average including benefits and yearly tax credits rises through ${lastHours} hours with no drop ahead (about ${params.best} a month at ${best.hours} hours).`
      : atCap === "over40"
      ? `At ${params.wage}/hr, the highest monthly average from ${firstHours} to ${lastHours} hours is about ${params.best} a month at ${best.hours} hours.`
      : `At ${params.wage}/hr, working ${best.hours} hours a week leaves the most from ${firstHours} to ${lastHours} hours: about ${params.best} a month.`,
  } : {
    key: "hours.flatRangeLead", params: { ...params, from: fromHours, to: toHours, within: money(withinMonthly) },
    fallback: `At ${params.wage}/hr, working ${fromHours} to ${toHours} hours leaves about the same, within ${money(withinMonthly)} a month. The most is ${params.best}, at ${best.hours} hours.`,
  };
  const validHeavy = heavyHours && heavyHours >= firstHours && heavyHours <= lastHours ? heavyHours : null;
  const heavySafePoint = validHeavy ? (() => {
    const heavyPt = points.find(p => p.hours === validHeavy);
    const below = points.filter(p => p.hours < validHeavy);
    if (!heavyPt || !below.length) return null;
    const peak = below.reduce((a, b) => b.keepsMonthly > a.keepsMonthly ? b : a);
    return peak.keepsMonthly - heavyPt.keepsMonthly >= 150 ? peak : null;
  })() : null;
  const heavyBetterPoint = validHeavy ? (() => {
    const heavyPt = points.find(p => p.hours === validHeavy);
    const between = points.filter(p => p.hours > nowPoint.hours && p.hours < validHeavy);
    if (!heavyPt || !between.length) return null;
    const peak = between.reduce((a, b) => b.keepsMonthly > a.keepsMonthly ? b : a);
    return peak.keepsMonthly - heavyPt.keepsMonthly >= 5 ? peak : null;
  })() : null;
  const fullTimeSafe = avoidsDrop && avoidsDrop.hours < 30
    ? points.filter(p => p.hours >= 30 && p.hours < nowPoint.hours && p.keepsMonthly - nowPoint.keepsMonthly >= 150)
    : [];
  const bestFullTimeSafe = fullTimeSafe.length ? fullTimeSafe[fullTimeSafe.length - 1] : null;
  const landmarks = new Set([firstHours, lastHours, ...(!risingToEdge ? [fromHours, toHours] : []), nowPoint.hours, best.hours,
    ...(avoidsDrop ? [avoidsDrop.hours] : []), ...(bestFullTimeSafe ? [bestFullTimeSafe.hours] : []),
    ...(heavySafePoint ? [heavySafePoint.hours] : []), ...(heavyBetterPoint ? [heavyBetterPoint.hours] : []),
    ...(internalDropHours ? [internalDropHours] : []), ...(validHeavy ? [validHeavy] : [])]);
  return { wage, overtime, firstHours, lastHours, points, now: nowPoint, best, bestUnder40,
    avoidsDropHours: avoidsDrop?.hours ?? null, bestFullTimeSafeHours: bestFullTimeSafe?.hours ?? null,
    heavyHours: validHeavy, heavyBetterPoint, headline,
    nearlyRange: { fromHours, toHours, withinMonthly }, landmarkRows: points.filter(p => landmarks.has(p.hours) || p.hours % 10 === 0) };
}

function monthlyAmounts(r: ReceiptModel): MonthlyAmounts {
  return {
    monthlySpendableCash: r.keptEachMonthMonthly, monthlyCashOnly: r.spendableCashMonthly,
    monthlyFoodAid: r.foodAidMonthly, monthlyAllIn: r.keptMonthly,
  };
}

function scheduleFacts(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot,
  selected: PointSnapshot, drops: readonly DropItem[]): { hours: WeeksModel | null; levers: LeverFacts } {
  const { setup, evaluation: { answers }, surface, t } = input;
  const { married, spousePayUnit } = setup;
  const spouseAnnual = married ? answers.spouseAnnualEarnings : 0;
  // Older replies omitted hours. A new reply with null explicitly uses the default.
  const reportedHours = answers.spouseHoursPerWeek === undefined && setup.userEnteredSpouseHours
    ? setup.spouseHoursPerWeek : answers.spouseHoursPerWeek;
  const assumedHours = spouseAnnual > 0 && spousePayUnit === "hour" ? DEFAULT_HOURS : null;
  const spouseHours = married ? reportedHours ?? assumedHours : null;
  const spouseWage = spousePayUnit === "hour" && spouseHours && spouseAnnual > 0
    ? Number(fromAnnual(spouseAnnual, "hour", spouseHours).toFixed(2)) : null;
  const householdAnnualPay = selected.annualPay + spouseAnnual;
  const offer = input.evaluation.source === "live"
    ? esiSummaryAt({ ...answers, hoursPerWeek: selected.hoursPerWeek }, grid.points, selected.annualPay) : null;
  const levers: LeverFacts = {
    shortcut: null,
    care: answers.childAges.some(age => age < 13) || answers.monthlyChildcare ? {
      amount: answers.monthlyChildcare ?? 0, subsidized: answers.getsChildcareSubsidy,
    } : null,
    baselineSpouseAnnual: input.baseline?.evaluation.answers.spouseAnnualEarnings ?? spouseAnnual,
    householdChanged: householdChanged(input),
    youWage: now.displayPay, youHours: now.hoursPerWeek, youPayUnit: setup.payUnit, married,
    spouseWage, spouseHours, spouseAnnual, spousePayUnit: married ? spousePayUnit : null,
    hasEmployerCoverage: answers.hasEmployerCoverage, employerPlanMonthly: setup.employerPlanMonthly,
    offer, planEstimateMonthly: estimatedPlanMonthly(setup, offer?.tier),
    selected: {
      hours: selected.hoursPerWeek, wage: selected.displayPay, spouseHours, spouseWage, householdAnnualPay,
      ...monthlyAmounts(selected.receipt), annualTaxCredits: selected.receipt.atTaxTimeAnnual,
    },
    optimal: null,
  };
  if (setup.payUnit !== "hour") return { hours: null, levers };
  const wage = selected.displayPay;
  const chart = weeks(grid, wage, now.hoursPerWeek, input.overtime ?? setup.overtime, setup.heavyHours,
    grid.points.some(p => (p.childcareBill ?? 0) > 0), now.annualPay);
  if (wage > 0) {
    // A shortcut must avoid a real loss at the very next hour. The highest
    // value at the right edge of the chart is never a recommendation.
    const peaks = chart.points.filter((p, i, all) => {
      const next = all[i + 1];
      return i > 0 && next && p.hours <= 40 && p.nearSideMonthly === null &&
        p.keepsMonthly > now.receipt.keptMonthly && p.keepsMonthly >= all[i - 1].keepsMonthly &&
        p.keepsMonthly > next.keepsMonthly && drops.some(d => p.annualPay <= d.fromAnnual && d.fromAnnual < next.annualPay);
    });
    const peak = peaks.sort((a, b) => b.keepsMonthly - a.keepsMonthly)[0];
    if (peak && !(setup.ccdfEnrolled && ccdfContinuingSupport(answers.state).status === "entry_only_model_gap")) {
      levers.shortcut = { hours: peak.hours, wage, delta: peak.keepsMonthly - now.receipt.keptMonthly };
      if (!chart.landmarkRows.includes(peak)) chart.landmarkRows.push(peak);
    }
    const best = chart.best;
    const receipt = grid.sample(best.annualPay, best.hours).receipt;
    const next = chart.points[best.hours - chart.firstHours + 1];
    const avoidsDrop = !!next && drops.some(d => best.annualPay <= d.fromAnnual && d.fromAnnual < next.annualPay);
    const reason = avoidsDrop
      ? t?.("levers.avoidsDrop") ?? "Highest household monthly average among the hours shown, before a drop in benefits."
      : t?.("levers.best") ?? "Highest household monthly average among the hours shown.";
    levers.optimal = {
      hours: best.hours, wage, ...monthlyAmounts(receipt), avoidsDrop, reason,
      deltaVsCurrentMonthly: receipt.keptMonthly - now.receipt.keptMonthly,
    };
  }
  const hours: WeeksModel = {
    ...chart, spouseHours, spousePayDisplay: null, spouseAnnual, householdCombinedAnnual: householdAnnualPay,
  };
  if (married) {
    const estimated = reportedHours == null;
    const spouse: BmMessage = spouseWage !== null && spouseHours !== null ? {
      key: "hours.spouseHourly", params: { hours: spouseHours, wage: rate(spouseWage), estimated: estimated ? "yes" : "no" },
      fallback: `${spouseHours} hrs/wk at ${rate(spouseWage)}/hr${estimated ? " (assumed hours)" : ""}`,
    } : { key: "hours.spouseAnnual", params: { amount: money(spouseAnnual) }, fallback: `${money(spouseAnnual)}/yr` };
    hours.spousePayDisplay = renderMessage(spouse, t);
    const who = surface === "citizen" ? "self" : "other";
    const total = money(householdAnnualPay);
    const subject = who === "self" ? "Your hours" : "The first earner's hours";
    const samplePay = money(grid.modeled.spouseAnnualEarnings);
    const offline: BmMessage | null = input.evaluation.source === "archetype" ? {
      key: "hours.offlineSpouse", params: { amount: samplePay },
      fallback: `Offline benefit estimates use a sample household with ${samplePay}/yr in spouse pay. They can't account for changes in the spouse's hours.`,
    } : null;
    const summary = (translate?: BmTranslator) =>
      (offline ? renderMessage(offline, translate) + " " : "") + renderMessage(chart.headline, translate);
    hours.headline = {
      key: "hours.household",
      params: { who, spouse: hours.spousePayDisplay, hours: selected.hoursPerWeek, total, summary: summary(t) },
      fallback: `${subject} (with ${who === "self" ? "your" : "their"} spouse at ${spouse.fallback}). At ${selected.hoursPerWeek} hours a week, combined household pay is ${total}/yr before taxes. ${summary()}`,
    };
  }
  return { hours, levers };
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

type UnclaimedKey = Exclude<keyof UnclaimedPoint, "earnings">;

/** Interpolate dollars at actual pay. Coverage switches on whole samples. */
function unclaimedAt(curve: readonly UnclaimedPoint[], key: UnclaimedKey, pay: number): number {
  const i = lastIndexMatching(curve, p => p.earnings <= pay);
  const a = curve[i], b = curve[i + 1];
  const value = a?.[key] ?? 0;
  if (!a || !b || key === "adultMedicaid" || key === "childMedicaid" || key === "chip") return value;
  return value + ((b[key] ?? 0) - value) * (pay - a.earnings) / (b.earnings - a.earnings);
}

function healthOffer(input: BuildVerdictFactsInput, now: PointSnapshot, grid: ReturnType<typeof samples>,
  suppressAdult: boolean, reported: number) {
  const { evaluation: ev, locale, t } = input;
  const { answers: a, unclaimedCurve: curve = [] } = ev;
  const name = programDisplayName(a.state, "medicaid", locale);
  const pay = now.annualPay;
  const { medicaid, basic } = grid.coverage;
  // Older replies carry only the household total, without ages or a second curve.
  if (!curve.length) return !suppressAdult && Number.isFinite(reported) && reported > PROGRAM_END_MIN ? { name } : null;
  if (!suppressAdult && inBand(medicaid, pay)) return { name };
  const plan = !suppressAdult && basic?.covers(pay) && !now.jobPlan ? basicHealthPlanName(a.state, t) : null;
  const childMedicaid = unclaimedAt(curve, "childMedicaid", pay) > PROGRAM_END_MIN;
  const children = a.childAges.length > 0 && (childMedicaid || unclaimedAt(curve, "chip", pay) > PROGRAM_END_MIN);
  if (!children) return plan ? { name: plan, basicOnly: basic } : null;
  const childName = childMedicaid ? name : programDisplayName(a.state, "chip", locale);
  const kids = t?.("programs.childrenSuffix", { name: childName }) ?? `${childName} (children)`;
  return { name: plan
    ? t?.("unclaimed.childrenAndAdults", { kids, plan }) ?? `${kids} and ${plan} (adults)`
    : kids };
}

function offersFor(input: BuildVerdictFactsInput, now: PointSnapshot, healthGrid: ReturnType<typeof samples>) {
  const { evaluation: ev, locale, surface, excludedHandoutUnclaimed: excluded } = input;
  const a = ev.answers, state = a.state;
  const context = screenContext(a, now.annualPay);
  const who = surface === "citizen" ? "self" : "other";
  const unclaimed: UnclaimedOffer[] = [];
  const curve = ev.unclaimedCurve ?? [];
  const candidates = new Map(ev.unclaimed?.map(item => [item.program, item.annual]));
  // The all-take-up response can omit Medicaid when only the basic plan or CHIP applies.
  if (curve.length && !a.getsMedicaid && !candidates.has("medicaid")) candidates.set("medicaid", 0);
  for (const [program, reported] of candidates) {
    const rule = evaluateUnclaimedSuppression(state, program, context);
    const entitlement = ENTITLEMENT_TAKE_UP.find(item => item.program === program);
    const coverage = program === "medicaid";
    if (!entitlement || a[entitlement.flag] || rule.rationedWaitlist || (!coverage && rule.suppress)) continue;
    if (program === "wic" && !context.hasYoungChild || program === "tanf" && !context.hasChildren) continue;
    // A screen for an adult coverage gap must not hide a child's measured coverage.
    const health = coverage ? healthOffer(input, now, healthGrid, rule.suppress, reported) : null;
    const annual = coverage ? 0 : curve.length ? unclaimedAt(curve, program, now.annualPay) : reported;
    if (coverage ? !health : !Number.isFinite(annual) || annual <= PROGRAM_END_MIN) continue;
    const pair = programRegisterPair(state, program, locale);
    const name = health?.name ?? pair.official;
    const last = lastIndexMatching(curve, p => (coverage
      ? (p.adultMedicaid ?? 0) + (p.childMedicaid ?? 0) + (p.chip ?? 0) : p[program] ?? 0) > PROGRAM_END_MIN);
    const basicOnly = health?.basicOnly;
    const monthlyAmount = perMonth(annual);
    unclaimed.push({
      program, displayName: name, plainName: pair.plain, monthlyAmount, annualAmount: annual,
      untilAnnual: basicOnly ? basicOnly.until : curve[last]?.earnings ?? now.annualPay,
      untilKnown: !!basicOnly || last >= 0 && last < curve.length - 1, onHandout: !excluded?.includes(program),
      title: coverage ? { key: "unclaimed.titleCoverage", params: { who, program: name },
          fallback: `Help ${who === "self" ? "you" : "the household"} may qualify for: ${name}` }
        : { key: "unclaimed.title", params: { who, program: name, amount: money(monthlyAmount) },
          fallback: `Help ${who === "self" ? "you" : "the household"} may qualify for: ${name} (about ${money(monthlyAmount)}/mo)` },
      detail: program === "wic" && surface === "helper"
        ? { key: "unclaimed.detailNowWicHelper", fallback: "At today's pay; getting SNAP, Medicaid, or TANF can already meet WIC's income limit." }
        : { key: "unclaimed.detailNow", fallback: "At today's pay; check before or after a raise." },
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

function splitRangeNote(segments: NonNullable<ProgramLadderItem["segments"]>, adultThenFamily: boolean,
  payLabel: (annual: number) => string, wage: number, t?: BmTranslator): BmMessage {
  const descriptions = (translate?: BmTranslator) => segments.map((segment, i) => {
    const from = payLabel(segment.fromAnnual), to = payLabel(segment.untilAnnual);
    const range = translate?.("programs.rangePay", { from, to }) ?? `${from} to ${to}`;
    const label = !adultThenFamily ? range : i === 0
      ? translate?.("programs.adultRange", { range }) ?? `${range} (adult)`
      : translate?.("programs.familyRange", { range }) ?? `${range} (family)`;
    return [label, formatWeeklyHoursAtWage(segment.weeklyHoursAtWage, wage, translate)].filter(Boolean).join(" · ");
  });
  const [first, ...rest] = descriptions(t);
  const second = rest.reduce((a, b) => t?.("programs.splitRangePay", { first: a, second: b }) ?? `${a}, then ${b}`);
  return { key: "programs.splitRangePay", params: { first, second }, fallback: descriptions().join(", then ") };
}

function programLadder(input: BuildVerdictFactsInput, grid: ReturnType<typeof samples>, now: PointSnapshot, drops: DropItem[], offers: UnclaimedOffer[],
  waitlisted: WaitlistNotice[]): ProgramLadderItem[] {
  const { evaluation: ev, locale, t } = input;
  const { points } = grid;
  const payLabel = (n: number) => money(n + ev.answers.spouseAnnualEarnings);
  const state = ev.answers.state, axisTop = points[points.length - 1].earnings;
  const wage = input.setup.payUnit === "hour" ? now.displayPay : 0;
  const cutoff = (annual: number, known: boolean) => ({
    weeklyHoursAtWage: known ? weeklyHoursAtWage(annual, wage, input.overtime ?? input.setup.overtime) : null,
    householdUntilAnnual: known ? annual + ev.answers.spouseAnnualEarnings : null,
  });
  // Use the receipt's side of a drop. Coverage is discrete, monetary rows
  // interpolate between the same two points as the monthly receipt.
  const pay = now.besideDrop?.stepToAnnual ?? now.annualPay;
  const i = lastIndexMatching(points, p => p.earnings <= pay);
  const current = grid.priced(points[i], pay, now.hoursPerWeek);
  const next = grid.priced(points[i + 1] ?? points[i], pay, now.hoursPerWeek);
  const share = (pay - current.earnings) / grid.step;
  const mix = (a = 0, b = 0) => a + (b - a) * share;
  const gap = points.find(p => p.coverageGap);
  const medicaidOfficial = programRegisterPair(state, "medicaid", locale).official;
  const programs: ProgramLadderItem[] = [];
  for (const programId of PROGRAM_IDS) {
    if (waitlisted.some(item => item.program === programId)) continue;
    const offer = offers.find(item => item.program === programId);
    const isCoverage = programId === "medicaid" || programId === "chip";
    const isOn = (val: number) => isCoverage ? val > PROGRAM_END_MIN : perMonth(val) > 0;
    const pair = programRegisterPair(state, civicProgramKey(programId), locale);
    const chipMatchesMedicaid = programId === "chip" && pair.official === medicaidOfficial;
    const noteFor = (fromAnnual: number, untilAnnual: number, lastsPastAxis: boolean, coverageGap: boolean, hasOffer: boolean): BmMessage => {
      if (coverageGap) {
        return !now.inCoverageGap && gap
          ? { key: "programs.gapStarts", params: { pay: payLabel(gap.earnings) }, fallback: `The gap in adult coverage starts at ${payLabel(gap.earnings)} a year.` }
          : { key: "programs.notCovered", fallback: "Not covered now." };
      }
      if (hasOffer) return { key: "programs.couldNote", fallback: "could get, not signed up" };
      if (lastsPastAxis) return { key: "programs.lastsPastAxis", params: { axisTop: payLabel(axisTop) }, fallback: `Lasts past ${payLabel(axisTop)} a year` };
      if (fromAnnual > 0) return { key: "programs.rangePay", params: { from: payLabel(fromAnnual), to: payLabel(untilAnnual) }, fallback: `${payLabel(fromAnnual)} to ${payLabel(untilAnnual)}` };
      return { key: "programs.toPay", params: { pay: payLabel(untilAnnual) }, fallback: `to ${payLabel(untilAnnual)}` };
    };
    const curve = ev.unclaimedCurve;
    if (curve?.length && (offer || isCoverage && !ev.answers.getsMedicaid || programId === "wic" && !ev.answers.getsWic)) {
      const add = (key: UnclaimedKey, holder?: "adult" | "child") => {
        const first = curve.findIndex(p => isOn(p[key] ?? 0));
        const last = lastIndexMatching(curve, p => isOn(p[key] ?? 0));
        if (first < 0) return;
        const fromAnnual = curve[first].earnings, untilAnnual = curve[last].earnings;
        const lastsPastAxis = last === curve.length - 1;
        const label = holder && programId === "medicaid"
          ? t?.(holder === "adult" ? "programs.adultsSuffix" : "programs.childrenSuffix", { name: pair.official })
            ?? `${pair.official} (${holder === "adult" ? "adults" : "children"})`
          : chipMatchesMedicaid
          ? t?.("programs.childrenChipSuffix", { name: pair.official }) ?? `${pair.official} (children, CHIP)`
          : pair.official;
        const annual = unclaimedAt(curve, key, now.annualPay);
        const available = key === "adultMedicaid" ? inBand(grid.coverage.medicaid, now.annualPay) : isOn(annual);
        programs.push({ programId, holder, displayName: label, plainName: pair.plain, statutoryRegister: pair.statutory,
          status: "could", available, isCoverage, monthlyNow: isCoverage ? null : perMonth(annual),
          fromAnnual, untilAnnual, untilKnown: true, lastsPastAxis, ...cutoff(untilAnnual, !lastsPastAxis),
          endsInDrop: false, note: noteFor(fromAnnual, untilAnnual, lastsPastAxis, false, false) });
      };
      if (programId === "medicaid") { add("adultMedicaid", "adult"); add("childMedicaid", "child"); }
      else if (programId === "chip") add("chip", "child");
      else if (programId === "wic" || programId === "snap" || programId === "tanf") add(programId);
      continue;
    }
    // Split adult vs. children's Medicaid when a household with kids has distinct cutoffs so caseworkers see adult coverage loss clearly.
    if (programId === "medicaid" && ev.answers.childAges.length > 0 && !offer) {
      const adultFirst = points.findIndex(p => heldByAdults(p, "medicaid") > PROGRAM_END_MIN);
      const adultLast = lastIndexMatching(points, p => heldByAdults(p, "medicaid") > PROGRAM_END_MIN);
      const childFirst = points.findIndex(p => (p.childPrograms?.medicaid ?? 0) > PROGRAM_END_MIN);
      const childLast = lastIndexMatching(points, p => (p.childPrograms?.medicaid ?? 0) > PROGRAM_END_MIN);
      if (adultLast !== childLast && (adultLast >= 0 || childLast >= 0)) {
        const pushSplit = (suffixKey: "programs.adultsSuffix" | "programs.childrenSuffix", suffixFallback: string,
          firstIdx: number, lastIdx: number, activeNow: boolean, isGap: boolean) => {
          if (lastIdx < 0 && !isGap) return;
          const fromAnnual = firstIdx < 0 ? 0 : points[firstIdx].earnings;
          const untilAnnual = points[lastIdx]?.earnings ?? 0;
          const lastsPastAxis = lastIdx === points.length - 1;
          const label = t ? t(suffixKey, { name: pair.official }) : `${pair.official} (${suffixFallback})`;
          programs.push({
            programId: "medicaid", holder: suffixKey === "programs.adultsSuffix" ? "adult" : "child", displayName: label, plainName: pair.plain, statutoryRegister: pair.statutory,
            status: activeNow ? "on" : "off", isCoverage: true, isPremiumCredit: false, monthlyNow: null,
            fromAnnual, untilAnnual, lastsPastAxis, ...cutoff(untilAnnual, lastIdx >= 0 && !lastsPastAxis),
            endsInDrop: drops.some(d => d.fromAnnual === untilAnnual && d.primaryPrograms.includes("medicaid")),
            note: noteFor(fromAnnual, untilAnnual, lastsPastAxis, isGap, false),
          });
        };
        const adultGap = now.inCoverageGap || (adultLast < 0 && !!gap);
        pushSplit("programs.adultsSuffix", "adults", adultFirst, adultLast, heldByAdults(current, "medicaid") > PROGRAM_END_MIN, adultGap);
        pushSplit("programs.childrenSuffix", "children", childFirst, childLast, (current.childPrograms?.medicaid ?? 0) > PROGRAM_END_MIN, false);
        continue;
      }
    }
    const isAca = programId === "aca";
    const acaOn = (val: number) => val > PROGRAM_END_MIN;
    const active = (val: number) => isAca ? acaOn(val) : isOn(val);
    const first = points.findIndex(p => active(p.programs[programId] ?? 0));
    const last = lastIndexMatching(points, p => active(p.programs[programId] ?? 0));
    const coverageGap = programId === "medicaid" && (now.inCoverageGap || (last < 0 && !offer && !!gap));
    if (last < 0 && !offer && !coverageGap) continue;
    const segments: { fromAnnual: number; untilAnnual: number; weeklyHoursAtWage: number | null }[] = [];
    if (isAca && !offer) {
      let start: number | null = null;
      points.forEach((p, idx) => {
        if (!acaOn(p.programs.aca ?? 0)) return;
        start ??= p.earnings;
        if (idx === points.length - 1 || !acaOn(points[idx + 1].programs.aca ?? 0)) {
          segments.push({ fromAnnual: start, untilAnnual: p.earnings,
            weeklyHoursAtWage: cutoff(p.earnings, idx < points.length - 1).weeklyHoursAtWage });
          start = null;
        }
      });
    }
    const fromAnnual = offer || first < 0 ? 0 : points[first].earnings;
    const untilAnnual = points[last]?.earnings ?? offer?.untilAnnual ?? 0;
    const row = now.receipt.lines.find(l => l.programId === programId);
    const annual = row?.annual ?? (isCoverage ? current.programs[programId] ?? 0
      : mix(current.programs[programId], next.programs[programId]));
    const status = offer ? "could" : active(annual) ? "on" : "off";
    const lastsPastAxis = last === points.length - 1;
    const displayName = programId === "ctc" ? (t?.("programs.refundableCtc") ?? "Refundable Child Tax Credit")
      : chipMatchesMedicaid ? (t?.("programs.childrenChipSuffix", { name: pair.official }) ?? `${pair.official} (children, CHIP)`)
      : pair.official;
    const acaAdultThenFamily = isAca && segments.length > 1 && ev.answers.childAges.length > 0 && (() => {
      const pFirst = points.find(p => p.earnings === segments[0].fromAnnual);
      const pSecond = points.find(p => p.earnings === segments[segments.length - 1].fromAnnual);
      return !!pFirst && !!pSecond && childCoverageAt(pFirst) > PROGRAM_END_MIN && childCoverageAt(pSecond) <= PROGRAM_END_MIN;
    })();
    const multiNote = segments.length > 1 ? splitRangeNote(segments, acaAdultThenFamily, payLabel, wage, t) : null;
    const ctcContinuesNote: BmMessage | null = programId === "ctc" && !lastsPastAxis && !offer && (points[points.length - 1].totalCtc ?? 0) > 0
      ? (() => {
        const phaseout = ev.answers.married ? "$400k" : "$200k";
        const range = fromAnnual > 0
          ? (t?.("programs.rangePay", { from: payLabel(fromAnnual), to: payLabel(untilAnnual) }) ?? `${payLabel(fromAnnual)} to ${payLabel(untilAnnual)}`)
          : (t?.("programs.toPay", { pay: payLabel(untilAnnual) }) ?? `to ${payLabel(untilAnnual)}`);
        const rangeEn = fromAnnual > 0 ? `${payLabel(fromAnnual)} to ${payLabel(untilAnnual)}` : `to ${payLabel(untilAnnual)}`;
        return {
          key: "programs.ctcNonRefundableNote",
          params: { range, phaseout },
          fallback: `${rangeEn} (non-refundable CTC continues in Taxes to ${phaseout})`,
        };
      })()
      : null;
    programs.push({ programId, holder: programId === "chip" ? "child" : undefined, displayName, plainName: pair.plain, statutoryRegister: pair.statutory,
      status, isCoverage, isPremiumCredit: isAca, monthlyNow: isCoverage ? null : offer?.monthlyAmount ?? perMonth(annual),
      fromAnnual, untilAnnual, untilKnown: offer ? offer.untilKnown : true, ...(segments.length > 1 ? { segments } : {}), lastsPastAxis,
      ...cutoff(untilAnnual, !offer && last >= 0 && !lastsPastAxis),
      endsInDrop: drops.some(d => d.fromAnnual === untilAnnual && d.primaryPrograms.includes(programId)),
      note: multiNote ?? ctcContinuesNote ?? noteFor(fromAnnual, untilAnnual, lastsPastAxis, coverageGap, !!offer) });
  }
  const basic = grid.coverage.basic;
  if (basic) {
    const name = t?.("profile.bhp." + state) ?? basic.plan;
    const available = basic.covers(now.annualPay) && !now.jobPlan;
    const from = payLabel(basic.from), to = payLabel(basic.until);
    const adults = programs.findIndex(p => p.programId === "medicaid" && p.holder !== "child");
    programs.splice(adults + 1, 0, {
      programId: "bhp", holder: "adult", displayName: name, plainName: name, statutoryRegister: name,
      status: !ev.answers.getsMedicaid ? "could" : available ? "on" : "off", available,
      isCoverage: true, monthlyNow: null, fromAnnual: basic.from, untilAnnual: basic.until, untilKnown: true,
      householdUntilAnnual: basic.until + ev.answers.spouseAnnualEarnings,
      weeklyHoursAtWage: weeklyHoursAtWage(basic.through, wage, input.overtime ?? input.setup.overtime),
      lastsPastAxis: false, endsInDrop: drops.some(d => d.toAnnual === basic.until),
      note: { key: "programs.rangePay", params: { from, to }, fallback: `${from} to ${to}` },
    });
  }
  const stateCreditOf = (p: CurvePoint) => (p.taxes ? p.taxes.stateRefundableCredits + p.taxes.localRefundableCredits : p.stateCredits ?? 0);
  const firstState = points.findIndex(p => perMonth(stateCreditOf(p)) > 0);
  const lastState = lastIndexMatching(points, p => perMonth(stateCreditOf(p)) > 0);
  if (lastState >= 0) {
    const annual = now.receipt.creditsBreakdown.state + now.receipt.creditsBreakdown.local;
    const fromAnnual = firstState >= 0 ? points[firstState].earnings : 0;
    const untilAnnual = points[lastState].earnings;
    const lastsPastAxis = lastState === points.length - 1;
    const label = t?.("programs.stateCredits") ?? "State tax credits";
    const note: BmMessage = lastsPastAxis
      ? { key: "programs.lastsPastAxis", params: { axisTop: payLabel(axisTop) }, fallback: `Lasts past ${payLabel(axisTop)} a year` }
      : fromAnnual > 0 ? { key: "programs.rangePay", params: { from: payLabel(fromAnnual), to: payLabel(untilAnnual) }, fallback: `${payLabel(fromAnnual)} to ${payLabel(untilAnnual)}` }
      : { key: "programs.toPay", params: { pay: payLabel(untilAnnual) }, fallback: `to ${payLabel(untilAnnual)}` };
    programs.push({
      programId: "stateCredits", displayName: label, plainName: label, statutoryRegister: label,
      status: perMonth(annual) > 0 ? "on" : "off", isCoverage: false, monthlyNow: perMonth(annual),
      fromAnnual, untilAnnual, lastsPastAxis, ...cutoff(untilAnnual, !lastsPastAxis), endsInDrop: false, note,
    });
  }
  // Allocate the one-dollar rounding remainder only when these components
  // account for the federal, state and local refund in the receipt.
  const credits = programs.filter(p => ["eitc", "ctc", "stateCredits"].includes(p.programId) && p.status === "on");
  const remainder = perMonth(now.receipt.atTaxTimeAnnual) - credits.reduce((n, p) => n + p.monthlyNow!, 0);
  if (credits.length && Math.abs(remainder) === 1) {
    const largest = credits.reduce((a, b) => a.monthlyNow! >= b.monthlyNow! ? a : b);
    largest.monthlyNow! += remainder;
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

const UNIVERSAL_BREAKFAST_ONLY_STATES = new Set(["AR", "DC", "DE", "PA"]);

function reports(programs: ProgramLadderItem[], selectedPrograms: ProgramLadderItem[], points: readonly CurvePoint[],
  answers: HouseholdAnswers, compared: ComparedColumn | null, now: PointSnapshot, levers: LeverFacts,
  locale: VerdictFacts["locale"], t?: BmTranslator): ReportingRuleItem[] {
  const { youPayUnit: unit, selected: { householdAnnualPay } } = levers;
  const { state } = answers;
  const raise = compared && compared.payDeltaMonthly > 0 ? compared.snapshot : null;
  let prefix = "";
  if (raise) {
    const pay = display(raise.displayPay, unit, t);
    const hours = raise.hoursPerWeek;
    prefix = (compared?.isHeavy || compared?.pick.kind === "schedule"
      ? t?.("reports.payHours", { pay, hours }) ?? `My pay will be ${pay} for ${hours} hours a week.`
      : t?.("reports.pay", { pay }) ?? `My pay will be ${pay}.`) + " ";
    if (answers.married) {
      const amount = money(householdAnnualPay);
      prefix += (t?.("reports.combined", { amount }) ?? `Together, my spouse and I will earn ${amount} a year.`) + " ";
    }
  }
  const byId = new Map<ProgramId, string>();
  for (const p of programs) {
    if (p.status === "on" && p.programId !== "bhp" && p.programId !== "eitc" && p.programId !== "ctc" && p.programId !== "stateCredits") {
      const name = p.programId === "medicaid" ? programDisplayName(state, civicProgramKey("medicaid"), locale) : p.displayName;
      byId.set(p.programId, name);
    }
  }
  const marketplace = selectedPrograms.find(p => p.programId === "aca" && p.status === "on");
  const newOffer = byId.has("aca") && !answers.hasEmployerCoverage && levers.hasEmployerCoverage;
  if (marketplace) byId.set("aca", marketplace.displayName);
  // Keep every program the user checked in Step 5 even if the model shows $0 at current pay.
  const checkedZeroIds = new Set<ProgramId>();
  for (const { id, flag } of CHECKED_REPORT_PROGRAMS) {
    if (answers[flag] === true && !byId.has(id)) {
      const existing = id === "medicaid" ? null : programs.find(p => p.programId === id);
      byId.set(id, existing?.displayName ?? programDisplayName(state, civicProgramKey(id), locale));
      if (id !== "medicaid") {
        const nowVal = now.receipt.lines.find(l => l.programId === id)?.monthly ?? 0;
        const cmpVal = compared?.snapshot.receipt.lines.find(l => l.programId === id)?.monthly ?? 0;
        if (nowVal === 0 && cmpVal === 0) checkedZeroIds.add(id);
      }
    }
  }
  const lastMeals = points[points.length - 1]?.programs.schoolmeals ?? 0;
  const peakMeals = Math.max(0, ...points.map(p => p.programs.schoolmeals ?? 0));
  const fullUniversalMeals = !UNIVERSAL_BREAKFAST_ONLY_STATES.has(state) && lastMeals > 0 && lastMeals >= peakMeals * 0.9;
  return [...byId.entries()].map(([programId, displayName]) => {
    const rule = reportingRuleFor(state, programId);
    const universalMeals = programId === "schoolmeals" && fullUniversalMeals;
    const scope = rule.scope === "state_verified" ? state.toLowerCase() + "." : "";
    const key = universalMeals ? "reports.rules.schoolmealsUniversal" : "reports.rules." + scope + programId.toLowerCase();
    const jobPlanOffer = programId === "aca" && newOffer;
    const questionWithoutPay = jobPlanOffer
      ? t?.("reports.jobPlanQuestion") ?? "How do I report a job health plan offer? When should I stop advance tax credits and end Marketplace coverage if I switch?"
      : t?.(key + ".question") ?? (universalMeals
        ? "Are school meals free for all students at our school, and is a household income form still needed for fee waivers?"
        : rule.verbatimQuestion);
    const localizedNote = !universalMeals && rule.scope === "state_verified" ? (t?.(key + ".note") ?? rule.stateNote) : undefined;
    const localizedTimingNote = !universalMeals && rule.timingNote ? (t?.(key + ".timingNote") ?? rule.timingNote) : undefined;
    return { program: programId, displayName, scope: rule.scope, windowDays: rule.windowDays,
      windowStarts: rule.windowStarts, stateNote: rule.stateNote, timingNote: rule.timingNote,
      localizedNote, localizedTimingNote,
      jobPlanOffer,
      triggerSummary: jobPlanOffer
        ? t?.("reports.jobPlanSummary") ?? "Report the offer promptly. Confirm when the new plan starts before ending Marketplace coverage."
        : t?.(key + ".summary") ?? (universalMeals
          ? "Meals stay free at participating public schools here regardless of income. Schools may still ask for a household income form for fee waivers or school funding."
          : rule.triggerSummary),
      citation: rule.citation, sourceUrl: rule.sourceUrl, verifiedOn: rule.verifiedOn,
      questionWithoutPay, verbatimQuestion: prefix + questionWithoutPay,
      checkedZero: checkedZeroIds.has(programId),
      acaAssumedOverMedicaid: programId === "aca" && !jobPlanOffer && answers.getsMedicaid === true && !now.adultCovered,
      schoolmealsUniversal: universalMeals };
  });
}

function verdict(input: BuildVerdictFactsInput, now: PointSnapshot, compared: ComparedColumn | null,
  drops: DropItem[], axisTop: number, nextDropOverride?: DropItem | null,
  opts: { gapHitsChildcare?: boolean; enrolledGap?: boolean; plateauHint?: boolean; notCounted?: boolean } = {}): VerdictHeadline {
  const { surface, setup, t } = input, unit = setup.payUnit;
  const a = now.receipt;
  const who = surface === "citizen" ? "self" : "other";
  const subject = who === "self" ? "you" : "they";
  const changed = householdChanged(input);
  const custom = setup.married || changed || compared?.pick.kind === "schedule";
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
  const asPay = (n: number, translate?: BmTranslator) => display(fromAnnual(n, unit, target.hoursPerWeek || now.hoursPerWeek), unit, translate);
  const next = nextDropOverride ?? drops.find(d => d.isAhead);
  const gain = compared?.combinedDeltaMonthly ?? 0;
  const gapHits = !!opts.gapHitsChildcare;
  const rawTone = bracket || gapHits ? "warn" : !compared || gain > 50 ? "good" : gain < -50 ? "bad" : "warn";
  const tone: VerdictTone = opts.notCounted && rawTone === "good" ? "warn" : rawTone;
  const average = money(b.keptMonthly);
  let detail: BmMessage;
  const additionalDetails: BmMessage[] = [];
  const stateCode = input.evaluation.answers.state;
  const spanishGapNames: Record<string, string> = { NC: "Carolina del Norte", WV: "Virginia Occidental" };
  const stateLabel = input.stateName
    ?? (input.locale === "es-US" ? spanishGapNames[stateCode] : undefined)
    ?? STATE_NAMES[stateCode] ?? stateCode;
  if (bracket) {
    const d = drops.find(item => item.id === bracket.dropId);
    const cause = d ? say(d.causeText) : "Help changes";
    const from = asPay(bracket.stepFromAnnual), to = asPay(bracket.stepToAnnual);
    detail = { key: "verdict.besideDropDetail", params: {
      cause, from: asPay(bracket.stepFromAnnual, t), to: asPay(bracket.stepToAnnual, t), pay: payParam,
    },
      fallback: `${d?.causeText.fallback ?? "Help changes"} between ${from} and ${to}. This page can't tell which side ${pay} is on.` };
  } else if (compared && gapHits) {
    const careIdx = now.receipt.lines.findIndex(l => l.id === "childcare");
    const careNow = careIdx >= 0 ? now.receipt.lines[careIdx].monthly : 0;
    const careAfter = careIdx >= 0 ? compared.snapshot.receipt.lines[careIdx].monthly : 0;
    const careLoss = Math.max(0, careNow - careAfter);
    const careName = programDisplayName(stateCode, "childcare", input.locale ?? "en");
    const careNameEn = programDisplayName(stateCode, "childcare", "en");
    const snapIdx = now.receipt.lines.findIndex(l => l.id === "snap");
    const snapDelta = snapIdx >= 0 ? compared.snapshot.receipt.lines[snapIdx].monthly - now.receipt.lines[snapIdx].monthly : 0;
    const snapName = programDisplayName(stateCode, "snap", input.locale ?? "en");
    const snapNameEn = programDisplayName(stateCode, "snap", "en");
    const dir = gain === 0 ? "even" : gain > 0 ? "up" : "down";
    const paycheckDir = compared.paycheckDeltaMonthly === 0 ? "even" : compared.paycheckDeltaMonthly > 0 ? "up" : "down";
    const refundDir = compared.refundDeltaAnnual === 0 ? "even" : compared.refundDeltaAnnual > 0 ? "up" : "down";
    detail = {
      key: "verdict.compareGapDecisionDetail",
      params: {
        state: stateLabel, care: careName, careLoss: money(careLoss), who,
        dir, amount: money(Math.abs(gain)),
        paycheckDir, paycheck: money(Math.abs(compared.paycheckDeltaMonthly)),
        refundDir, refund: money(Math.abs(compared.refundDeltaAnnual)),
      },
      fallback: `This model only has ${STATE_NAMES[stateCode] ?? stateCode}'s entry limit for new applicants. Under that lower limit, losing today's ${careNameEn} (${money(careLoss)}/mo) along with other benefit shifts leaves ${subject} ${gain < 0 ? `about ${money(Math.abs(gain))}/mo behind all-in` : gain > 0 ? `about ${money(gain)}/mo ahead all-in` : "about even all-in"} (${compared.paycheckDeltaMonthly < 0 ? `${money(Math.abs(compared.paycheckDeltaMonthly))} less each month` : compared.paycheckDeltaMonthly > 0 ? `${money(compared.paycheckDeltaMonthly)} more each month` : "about the same each month"}${compared.refundDeltaAnnual !== 0 ? `, ${money(Math.abs(compared.refundDeltaAnnual))} ${compared.refundDeltaAnnual < 0 ? "less" : "more"} in yearly refundable tax credits` : ""}).`,
    };
    const snapStillDrops = snapDelta <= -100;
    const creditsStillDrop = compared.refundDeltaAnnual <= -500;
    if (snapStillDrops && creditsStillDrop) {
      additionalDetails.push({
        key: "verdict.gapStillDropsBoth",
        params: { who, snap: snapName },
        fallback: `Enrolled families can earn more; if continuing child care covers this pay, ${who === "self" ? "you avoid" : "they avoid"} that sudden cutoff, though copays, ${snapNameEn}, and yearly refundable tax credits still shift here.`,
      });
    } else if (snapStillDrops) {
      additionalDetails.push({
        key: "verdict.gapStillDropsSnap",
        params: { who, snap: snapName },
        fallback: `Enrolled families can earn more; if continuing child care covers this pay, ${who === "self" ? "you avoid" : "they avoid"} that sudden cutoff, though copays and ${snapNameEn} still shift here.`,
      });
    } else if (creditsStillDrop) {
      additionalDetails.push({
        key: "verdict.gapStillDropsCredits",
        params: { who },
        fallback: `Enrolled families can earn more; if continuing child care covers this pay, ${who === "self" ? "you avoid" : "they avoid"} that sudden cutoff, though copays and yearly refundable tax credits still shift here.`,
      });
    } else {
      additionalDetails.push({
        key: "verdict.gapStillDropsCare",
        params: { who },
        fallback: `Enrolled families can earn more; if continuing child care covers this pay, ${who === "self" ? "you avoid" : "they avoid"} that sudden cutoff, though copays can still rise with pay.`,
      });
    }
    if (compared.isHeavy && target.hoursPerWeek > 40) {
      const ot = !!(input.overtime ?? setup.overtime);
      additionalDetails.push({
        key: ot ? "verdict.heavyWithOvertime" : "verdict.heavyStraightTime",
        fallback: ot ? "Counts hours over 40 at 1.5× overtime pay." : "Counts all hours at straight-time pay (no 1.5× overtime).",
      });
    }
    if (compared.isHeavy && (now.receipt.lines.find(l => l.id === "childcareBill")?.annual ?? 0) !== 0) {
      additionalDetails.push({
        key: "verdict.heavyFixedCare", params: { who },
        fallback: `Assumes ${who === "self" ? "your" : "their"} child care bill stays fixed for extra hours; occasional heavy weeks reduce yearly tax credits less, though one heavy month can still cross a monthly reporting limit.`,
      });
    }
  } else if (compared) {
    const dir = gain === 0 ? "even" : gain > 0 ? "up" : "down", amount = money(Math.abs(gain));
    const unchangedRefund = compared.refundDeltaAnnual === 0 && Math.abs(gain - compared.paycheckDeltaMonthly) <= 1;
    const earned = compared.payDeltaMonthly;
    const lowKeepRaise = !unchangedRefund && earned > 0 && gain > 0 && (gain / earned) < 0.25;
    if (custom) {
      const signed = (n: number) => (n > 0 ? "+" : "") + money(n);
      const cash = signed(compared.spendableCashDeltaMonthly), gross = signed(earned);
      const direction = gain > 0 ? "ahead" : gain < 0 ? "behind" : "even";
      const total = gain ? `${amount}/mo ${gain > 0 ? "more" : "less"} all-in` : "No change all-in";
      detail = !changed && target.annualPay === now.annualPay
        ? { key: "levers.same", fallback: "This schedule gives the same yearly pay as the original answers." }
        : { key: "verdict.householdDelta", params: { amount, dir: direction, cash, gross, samePay: earned ? "no" : "yes" },
          fallback: `${total} · ${cash}/mo cash · ${earned ? gross + "/mo gross pay" : "same gross pay"}.` };
    } else if (unchangedRefund) {
      detail = { key: "verdict.compareNoRefundChange", fallback: "Yearly tax credits don't change here." };
    } else if (lowKeepRaise) {
      const pct = (gain / earned) * 100;
      const cents = pct < 0.5 ? "<1¢" : `${Math.round(pct)}¢`;
      detail = { key: "verdict.compareWithRefundCents",
        params: { who, amount, earned: money(earned), cents },
        fallback: `With yearly tax credits counted in, ${subject} keep about ${amount} of ${money(earned)} in extra monthly pay (${cents} per extra dollar all-in).` };
    } else {
      detail = { key: "verdict.compareWithRefund", params: { dir, amount, who },
        fallback: `With yearly tax credits counted in, ${subject} come out ${gain ? `about ${amount} a month ${gain > 0 ? "ahead" : "behind"}` : "about even"}.` };
    }
    const cashDelta = compared.spendableCashDeltaMonthly, foodDelta = compared.foodAidDeltaMonthly;
    const showCashVsFood = !custom && Math.abs(cashDelta) >= 100 && Math.abs(foodDelta) >= 100 && Math.sign(cashDelta) !== Math.sign(foodDelta);
    const careIdx = now.receipt.lines.findIndex(l => l.id === "childcare");
    const careDropped = careIdx >= 0 && compared.snapshot.receipt.lines[careIdx].monthly < now.receipt.lines[careIdx].monthly - 50;
    const change = compared.biggestNonPayChange;
    const snapIdx = now.receipt.lines.findIndex(l => l.id === "snap");
    const snapDelta = snapIdx >= 0 ? compared.snapshot.receipt.lines[snapIdx].monthly - now.receipt.lines[snapIdx].monthly : 0;
    const snapDuplicatesFood = showCashVsFood && change?.params?.name !== undefined &&
      snapDelta !== 0 && snapDelta === foodDelta && Math.abs(snapDelta) === Math.abs(foodDelta) &&
      (now.receipt.lines[snapIdx]?.programId === "snap" &&
        leadingChange(now.receipt, compared.snapshot.receipt, input.evaluation.answers.state, false, input.locale, t)?.id === "snap");
    if (change && !snapDuplicatesFood) additionalDetails.push({ key: "verdict.compareBiggestChange", params: { change: say(change) },
      fallback: `Biggest monthly change from today besides pay: ${change.fallback}.` });
    if (showCashVsFood) {
      const snapJump = cashDelta < 0 && foodDelta > 0 && careDropped;
      additionalDetails.push({
        key: snapJump ? "verdict.cashVsFoodSnapDeduction" : "verdict.cashVsFood",
        params: snapJump
          ? { cash: money(Math.abs(cashDelta)), food: money(Math.abs(foodDelta)) }
          : {
            cashDir: cashDelta > 0 ? "up" : "down", cash: money(Math.abs(cashDelta)),
            foodDir: foodDelta > 0 ? "up" : "down", food: money(Math.abs(foodDelta)),
          },
        fallback: snapJump
          ? `Monthly cash for rent and bills goes down ${money(Math.abs(cashDelta))} while food help goes up ${money(Math.abs(foodDelta))} (higher out-of-pocket child care counts as a SNAP deduction).`
          : `Monthly cash for rent and bills goes ${cashDelta > 0 ? "up" : "down"} ${money(Math.abs(cashDelta))} while food help goes ${foodDelta > 0 ? "up" : "down"} ${money(Math.abs(foodDelta))}.`,
      });
    }
    if (!custom && earned && !lowKeepRaise) additionalDetails.push({ key: "verdict.compareEarned",
      params: { who, amount: money(Math.abs(earned)), dir: earned > 0 ? "up" : "down" },
      fallback: `${who === "self" ? "You'd" : "They'd"} earn ${money(Math.abs(earned))} a month ${earned > 0 ? "more" : "less"}.` });
    if (compared.isHeavy && target.hoursPerWeek > 40) {
      const ot = !!(input.overtime ?? setup.overtime);
      additionalDetails.push({
        key: ot ? "verdict.heavyWithOvertime" : "verdict.heavyStraightTime",
        fallback: ot ? "Counts hours over 40 at 1.5× overtime pay." : "Counts all hours at straight-time pay (no 1.5× overtime).",
      });
    }
    if (compared.isHeavy && (now.receipt.lines.find(l => l.id === "childcareBill")?.annual ?? 0) !== 0) {
      additionalDetails.push({
        key: "verdict.heavyFixedCare", params: { who },
        fallback: `Assumes ${who === "self" ? "your" : "their"} child care bill stays fixed for extra hours; occasional heavy weeks reduce yearly tax credits less, though one heavy month can still cross a monthly reporting limit.`,
      });
    }
  } else {
    const careBillNow = Math.abs(a.lines.find(l => l.id === "childcareBill")?.monthly ?? 0);
    const careHelpNow = a.lines.find(l => l.id === "childcare")?.monthly ?? 0;
    const netCareNow = Math.max(0, careBillNow - careHelpNow);
    const careCap = !opts.enrolledGap && !setup.userEnteredChildcare && now.careCapMode === "gap";
    const careCapFlag = careCap ? "yes" : "no";
    const careNoteEn = careCap ? "estimated child care including any amount above the state cap" : "child care";
    detail = a.foodAidMonthly > 0
      ? netCareNow > 0
        ? { key: "verdict.nowAverageSplitCare",
          params: { cash: money(a.spendableCashMonthly), care: money(netCareNow), careCap: careCapFlag, food: money(a.foodAidMonthly), average },
          fallback: `${money(a.spendableCashMonthly)} cash (after ${money(netCareNow)} ${careNoteEn}) + ${money(a.foodAidMonthly)} food aid (${average}/mo all-in).` }
        : { key: "verdict.nowAverageSplit",
          params: { cash: money(a.spendableCashMonthly), food: money(a.foodAidMonthly), average },
          fallback: `${money(a.spendableCashMonthly)} cash + ${money(a.foodAidMonthly)} food aid (${average}/mo all-in).` }
      : netCareNow > 0
        ? { key: "verdict.nowAverageCare", params: { average, care: money(netCareNow), careCap: careCapFlag },
          fallback: `All-in monthly average: ${average} (after ${money(netCareNow)}/mo ${careNoteEn}).` }
        : { key: "verdict.nowAverage", params: { average }, fallback: `All-in monthly average: ${average}.` };
    if (opts.plateauHint) {
      additionalDetails.push({
        key: "verdict.nowPlateauHint",
        fallback: "Raises up to +$5/hr add little all-in; tap +$2 or +$5/hr.",
      });
    }
    if (next) {
      const stripUnit = (s: string, suffix: string) => s.endsWith(suffix) ? s.slice(0, -suffix.length) : s;
      const hrSuffix = t?.("compare.perHourShort") ?? "/hr";
      const fromRaw = asPay(next.fromAnnual), to = asPay(next.toAnnual);
      const from = unit === "hour" ? stripUnit(fromRaw, "/hr") : fromRaw;
      const fromLocRaw = asPay(next.fromAnnual, t), toLoc = asPay(next.toAnnual, t);
      const fromLoc = unit === "hour" ? stripUnit(fromLocRaw, hrSuffix) : fromLocRaw;
      const compactCause = (text: string) => text
        .replace(/ ends, down /gi, " −\u2060")
        .replace(/ end, down /gi, " −\u2060")
        .replace(/ se acaba, baja /gi, " −\u2060")
        .replace(/ se acaban, bajan /gi, " −\u2060")
        .replace(/ a month\b/gi, "/mo")
        .replace(/ al mes\b/gi, "/mes");
      const primary = compactCause(say(next.causeText));
      const secondary = next.secondaryCauseText ? compactCause(say(next.secondaryCauseText)) : "";
      const fullCause = secondary ? `${primary} + ${secondary}` : primary;
      const fullCauseFallback = next.secondaryCauseText
        ? `${compactCause(next.causeText.fallback)} + ${compactCause(next.secondaryCauseText.fallback)}`
        : compactCause(next.causeText.fallback);
      if (opts.enrolledGap && next.isChildcare) {
        additionalDetails.push({ key: "verdict.nextDropAheadGap", params: {
          cause: fullCause, from: fromLoc, to: toLoc,
        },
          fallback: `Next drop (entry limit): ${from}–${to} (${fullCauseFallback}).` });
      } else {
        additionalDetails.push({ key: "verdict.nextDropAhead", params: {
          cause: fullCause, from: fromLoc, to: toLoc,
        },
          fallback: `Next drop: ${from}–${to} (${fullCauseFallback}).` });
      }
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
      fallback: `${base.fallback}, plus ${amounts} in yearly tax credits` });
  }

  if (!compared) {
    const monthly = money(a.keptEachMonthMonthly), refund = money(a.atTaxTimeAnnual);
    const keeps = who === "self" ? "you keep" : "they keep";
    if (nearReceipt) {
      const near = money(nearReceipt.keptEachMonthMonthly), far = monthly;
      const fallback = `At ${pay}, ${keeps} about ${near} or about ${far} a month`;
      return withBracketRefund({ key: "verdict.nowBracketHeadline", params: { pay: payParam, who, near, far }, fallback });
    }
    const hasRefund = a.atTaxTimeAnnual ? "yes" : "no";
    return headline({ key: "verdict.nowHeadline", params: { pay: payParam, who, monthly, hasRefund, refund },
      fallback: `At ${pay}, ${keeps} about ${monthly} a month${a.atTaxTimeAnnual ? `, plus ${refund} in yearly tax credits` : ""}` });
  }

  const hours = target.hoursPerWeek;
  if (compared.enrollment && (bracket || gapHits || compared.biggestNonPayChange !== compared.enrollment)) additionalDetails.push(compared.enrollment);
  if (gapHits && !nearReceipt) {
    return headline(compared.isHeavy
      ? { key: "verdict.compareGapDecisionHeavy", params: { state: stateLabel, hours, pay: payParam },
        fallback: `Check ${STATE_NAMES[stateCode] ?? stateCode}'s continuing child care limit before deciding on ${hours}h weeks (${pay})` }
      : { key: "verdict.compareGapDecisionPay", params: { state: stateLabel, pay: payParam },
        fallback: `Check ${STATE_NAMES[stateCode] ?? stateCode}'s continuing child care limit before deciding on ${pay}` });
  }
  if (!gapHits && custom) {
    const base = input.baseline?.setup;
    if (base && setup.hasEmployerCoverage !== base.hasEmployerCoverage) {
      additionalDetails.push(setup.hasEmployerCoverage
        ? { key: "verdict.planOn", fallback: "With a job health plan offer." }
        : { key: "verdict.planOff", fallback: "Without a job health plan offer." });
    }
    const amount = (n: number, other?: number, translate?: BmTranslator) => other !== undefined && n !== other
      ? translate?.("verdict.alternatives", { first: money(other), second: money(n) }) ?? `${money(other)} or ${money(n)}` : money(n);
    const monthly = amount(b.keptEachMonthMonthly, nearReceipt?.keptEachMonthMonthly, t);
    const refund = amount(b.atTaxTimeAnnual, nearReceipt?.atTaxTimeAnnual, t);
    const hasRefund = b.atTaxTimeAnnual || nearReceipt?.atTaxTimeAnnual ? "yes" : "no";
    const enMonthly = amount(b.keptEachMonthMonthly, nearReceipt?.keptEachMonthMonthly);
    const enRefund = amount(b.atTaxTimeAnnual, nearReceipt?.atTaxTimeAnnual);
    const conclusion = `about ${enMonthly} a month${hasRefund === "yes" ? `, plus ${enRefund} in yearly tax credits` : ""}`;
    if (setup.married) {
      const worker = unit === "hour" ? `${hours}h` : payParam;
      const spouse = (translate?: BmTranslator) => setup.spousePayUnit === "hour"
        ? `${setup.spouseHoursPerWeek ?? DEFAULT_HOURS}h` : display(Number(setup.spousePayAmount), setup.spousePayUnit, translate);
      return headline({ key: "verdict.coupleSchedule", params: { who, worker, spouse: spouse(t), monthly, hasRefund, refund },
        fallback: `${who === "self" ? "You" : "First earner"} ${unit === "hour" ? worker : pay} + spouse ${spouse()}: ${conclusion}` });
    }
    const enSchedule = unit === "hour" ? `${hours} hrs/wk at ${pay}` : pay;
    const schedule = unit === "hour" ? t?.("levers.schedule", { hours, pay: payParam }) ?? enSchedule : payParam;
    return headline({ key: "verdict.nowHeadline", params: { pay: schedule, who, monthly, hasRefund, refund },
      fallback: `At ${enSchedule}, ${subject} keep ${conclusion}` });
  }
  const lead: BmMessage = compared.isHeavy
    ? gapHits
      ? { key: "verdict.compareLeadHeavyGap", params: { state: stateLabel, who, hours, pay: payParam },
        fallback: `Under ${stateLabel}'s entry limit, at ${hours} hours a week (${pay}) ${subject}'d` }
      : { key: "verdict.compareLeadHeavy", params: { who, hours, pay: payParam }, fallback: `If every week were ${hours} hours at ${pay}, ${subject}'d` }
    : gapHits
      ? { key: "verdict.compareLeadPayGap", params: { state: stateLabel, who, pay: payParam },
        fallback: `Under ${stateLabel}'s entry limit, at ${pay} ${subject}'d` }
      : { key: "verdict.compareLeadPay", params: { who, pay: payParam }, fallback: `At ${pay}, ${subject}'d` };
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
      fallback: `${fallback}, with the same ${refund} in yearly refundable tax credits` });
  }
  const sameDir = Math.sign(refundChange) === Math.sign(paycheckChange) ? "yes" : "no";
  const amount = money(Math.abs(refundChange)), dir = refundChange > 0 ? "up" : "down";
  const taxTime = refundChange ? { key: "verdict.compareTaxTime", params: { sameDir, amount, dir },
    fallback: `, ${sameDir === "yes" ? "and" : "but"} get about ${amount} ${refundChange > 0 ? "more" : "less"} in yearly refundable tax credits` } : null;
  return headline({ key: "verdict.compareHeadline",
    params: { lead: say(lead), paycheck: say(paycheck), taxTime: taxTime ? say(taxTime) : "" },
    fallback: fallback + (taxTime?.fallback ?? "") });
}

export function buildVerdictFacts(input: BuildVerdictFactsInput): VerdictFacts {
  const { evaluation: ev, setup, surface, locale = "en", rulesMeta } = input;
  const a = ev.answers, state = a.state, hours = setup.hoursPerWeek ?? DEFAULT_HOURS;
  const overtime = !!(input.overtime ?? setup.overtime);
  const grid = samples(ev, setup.payUnit), { axisTop, step, points } = grid;
  const base = input.baseline?.evaluation ?? ev;
  const baselineGrid = base === ev ? grid : samples(base, setup.payUnit);
  const baseOvertime = input.baseline?.setup.overtime ?? overtime;
  const nowWage = fromAnnual(base.curve.currentEarnings, setup.payUnit, hours);
  const nowAnnual = setup.payUnit === "hour" && baseOvertime && hours > 40 ? hoursAnnual(nowWage, hours, true) : base.curve.currentEarnings;
  const now = baselineGrid.sample(nowAnnual, hours, nowWage);
  const drops = dropItems(input, grid, now, overtime), dropsAhead = drops.filter(d => d.isAhead);
  const firstAhead = dropsAhead[0] ?? null;
  // Combine immediately adjacent drop steps (within $3,000, e.g., NC FNS + Subsidized Child Care at $54k–$55k)
  // so the headline and chart callout reflect the full visible plunge rather than a small first sliver.
  const nextDrop = (() => {
    if (!firstAhead) return null;
    const cluster: DropItem[] = [firstAhead];
    for (const d of dropsAhead.slice(1)) {
      const prev = cluster[cluster.length - 1];
      if (d.fromAnnual <= prev.toAnnual && d.toAnnual <= firstAhead.toAnnual + 3000) cluster.push(d);
      else break;
    }
    if (cluster.length <= 1) return firstAhead;
    const last = cluster[cluster.length - 1];
    const startIdx = points.findIndex(p => p.earnings === firstAhead.fromAnnual);
    const endIdx = points.findIndex(p => p.earnings === last.toAnnual);
    if (startIdx < 0 || endIdx < 0 || points[endIdx].netIncome >= points[startIdx].netIncome) return firstAhead;
    const dominant = cluster.reduce((a, b) => b.lossAnnual > a.lossAnnual ? b : a);
    const cause = leadingChange(grid.at(startIdx), grid.at(endIdx), state, true, locale, input.t, true);
    const secondaryCauseText = secondaryDropChange(grid.at(startIdx), grid.at(endIdx), state, cause?.id, cause?.lineId, locale, input.t, true);
    const lossAnnual = points[startIdx].netIncome - points[endIdx].netIncome;
    return {
      ...dominant,
      fromAnnual: firstAhead.fromAnnual,
      toAnnual: last.toAnnual,
      fromHourly: firstAhead.fromHourly,
      toHourly: last.toHourly,
      fromWeeklyHoursAtWage: firstAhead.fromWeeklyHoursAtWage,
      weeklyHoursAtWage: last.weeklyHoursAtWage,
      householdFromAnnual: firstAhead.householdFromAnnual,
      householdToAnnual: last.householdToAnnual,
      lossAnnual,
      lossPerMonth: monthlyDelta(points[endIdx].netIncome, points[startIdx].netIncome),
      primaryPrograms: [...new Set(cluster.flatMap(d => d.primaryPrograms))],
      primaryLabel: cause?.label ?? dominant.primaryLabel,
      causeText: cause?.message ?? dominant.causeText,
      secondaryCauseText,
      isChildcare: cause?.id === "childcare" || dominant.isChildcare,
    };
  })();
  const gap = a.getsChildcareSubsidy && ccdfContinuingSupport(state).status === "entry_only_model_gap";
  const spanishGapNames: Record<string, string> = { NC: "Carolina del Norte", WV: "Virginia Occidental" };
  const localizedState = input.stateName
    ?? (locale === "es-US" ? spanishGapNames[state] : undefined)
    ?? STATE_NAMES[state] ?? state;
  const ccdfModelGap: CcdfModelGapNotice | null = gap ? {
    state, status: "entry_only_model_gap", enrolled: setup.ccdfEnrolled,
    programName: programDisplayName(state, "childcare", locale),
    message: { key: "programs.ccdfModelGap", params: { state: localizedState },
      fallback: `Shown at ${STATE_NAMES[state]}'s entry limit; enrolled families can earn more.` },
  } : null;
  const enrolledGap = !!ccdfModelGap && setup.ccdfEnrolled;
  const recoveryPayAnnual = enrolledGap && nextDrop?.isChildcare ? null : recovery(points, nextDrop);
  const columns = comparisons(input, grid, now, dropsAhead, enrolledGap);
  const compareUpper = columns.compared?.snapshot.besideDrop?.stepToAnnual ?? columns.compared?.snapshot.annualPay ?? 0;
  const gapHitsChildcare = enrolledGap && !!columns.compared &&
    dropsAhead.some(d => d.isChildcare && d.toAnnual <= compareUpper);
  const plateauHint = !columns.compared && !ccdfModelGap && setup.payUnit === "hour" &&
    !!nextDrop && nextDrop.fromAnnual - now.annualPay > 15_000 &&
    now.annualPay + 10_000 <= axisTop &&
    (grid.sample(now.annualPay + 10_000, hours).receipt.keptMonthly - now.receipt.keptMonthly) / (10_000 / 12) < 0.15;
  // Contact cards explicitly describe today's pay. Keep their screening
  // and amounts tied to the submission, even during a provisional refresh.
  const submitted = { ...input, setup: input.baseline?.setup ?? setup, evaluation: base, overtime: baseOvertime };
  // A new job offer can rule out a basic plan even at unchanged pay.
  const planChanged = a.hasEmployerCoverage !== base.answers.hasEmployerCoverage ||
    a.employerPlanMonthly !== base.answers.employerPlanMonthly;
  const { unclaimed, waitlistedNotices } = offersFor(submitted,
    planChanged ? grid.sample(now.annualPay, hours) : now, planChanged ? grid : baselineGrid);
  const selected = columns.compared?.snapshot ?? now;
  const selectedEv = evaluationAtHours(ev, selected.hoursPerWeek);
  const selectedGrid = selectedEv === ev ? grid : samples(selectedEv, setup.payUnit);
  const programs = programLadder(selectedEv === ev ? input : { ...input, evaluation: selectedEv },
    selectedGrid, selected, drops, unclaimed, waitlistedNotices);
  let submittedPrograms = programs;
  if (columns.compared) {
    submittedPrograms = programLadder(submitted, baselineGrid, now, drops, unclaimed, waitlistedNotices);
    for (const row of programs) {
      const before = submittedPrograms.find(p => p.programId === row.programId && p.holder === row.holder);
      if (before && (before.status !== row.status || before.monthlyNow !== row.monthlyNow || before.available !== row.available)) {
        row.previous = { status: before.status, monthlyNow: before.monthlyNow, available: before.available };
      }
    }
  }
  const county = setupCounty(setup, state) ?? a.countyFips;
  const office = resolveLocalOffice(state, county);
  const { modeled } = grid;
  const snap130Monthly = Math.round((fpl2026(state, householdSize(a)) * 1.3) / 12);
  let smi85Annual: number | null = null;
  try { smi85Annual = Math.round(smiLimit(state, householdSize(a), 85)); } catch { smi85Annual = null; }
  const smi85Monthly = smi85Annual !== null ? Math.round(smi85Annual / 12) : null;
  const schedule = scheduleFacts(input, grid, now, columns.compared?.snapshot ?? now, drops);
  const hasStopBenefit = setup.medicareStop === true || a.ssdiMonthly > 0;
  const headline = verdict(input, now, columns.compared, drops, axisTop + a.spouseAnnualEarnings, nextDrop,
    { gapHitsChildcare, enrolledGap, plateauHint, notCounted: hasStopBenefit && setup.continueAnyway });
  const shortcut = schedule.levers.shortcut;
  if (!columns.compared && !enrolledGap && !now.besideDrop && shortcut && shortcut.hours < hours) {
    const amount = money(shortcut.delta);
    headline.additionalDetails = [{ key: "verdict.nearby", params: { hours: shortcut.hours, amount },
      fallback: `At ${shortcut.hours} hrs/wk, avoiding a drop adds ${amount}/mo all-in.` }];
  }
  const coverage = (rows: ProgramLadderItem[]) => rows.find(p =>
    (p.holder === "child" || p.programId === "medicaid" && !p.holder) && p.status === "on");
  const from = coverage(submittedPrograms), to = coverage(programs);
  if (from && to && from.programId !== to.programId) {
    const enMed = programDisplayName(state, "medicaid", "en");
    const handoffEn = (row: ProgramLadderItem) => {
      const name = programDisplayName(state, row.programId, "en");
      if (row.programId === "chip" && name === enMed) return `${name} (children, CHIP)`;
      if (row.programId === "medicaid" && row.holder === "child") return `${name} (children)`;
      return name;
    };
    headline.additionalDetails = [...headline.additionalDetails, { key: "verdict.handoff",
      params: { from: from.displayName, to: to.displayName }, fallback: `Child coverage changes from ${handoffEn(from)} to ${handoffEn(to)}.` }];
  }
  return {
    surface, locale, state, stopped: hasStopBenefit && !setup.continueAnyway,
    notCountedBanner: hasStopBenefit && setup.continueAnyway,
    stopScreen: {
      headline: { key: "stop.headline", fallback: "This calculator doesn't cover Medicare, SSI, SSDI, or Social Security retirement" },
      body: { key: "stop.body", fallback: "Someone in the home is on Medicare, SSI, SSDI, or Social Security retirement. Those benefits follow different rules, so their part of the picture would be wrong." },
      kidsNote: { key: "stop.kidsNote", fallback: "Kids in the home may still get help with food, health coverage, and school meals." },
      hasChildren: setup.childCount > 0,
      office, wipaPhone: "1-866-968-7842", wipaUrl: "https://choosework.ssa.gov",
      eldercarePhone: "1-800-677-1116", shipUrl: "https://www.shiphelp.org",
    },
    office, axisTop, step, highestValidHourlyWage: Math.floor(fromAnnual(axisTop, "hour", effectiveHours(hours, overtime))),
    countyName: setup.countyName ?? (county ? countyName(county) : null), provenance: setupProvenance(setup, undefined, surface),
    meta: {
      source: ev.source,
      rulesDate: rulesMeta?.date ?? ev.curve.evaluatedAt ?? ev.curve.year,
      modelVersion: rulesMeta?.version ?? ev.curve.modelVersion ?? null,
      ccdfMode: !a.getsChildcareSubsidy || !modeled.getsChildcareSubsidy ? "off"
        : (ev.source === "archetype" || modeled.ccdfEnrolled) ? "continuing" : "new_applicant",
      overtime, hasEmployerCoverage: a.hasEmployerCoverage, snap130Monthly, smi85Monthly, smi85Annual,
      hasCappedCare: points.some(p => (p.balanceBillingSaved ?? 0) > 0),
      spousePreview: !!ev.spousePreview, medicalOopAssumption: now.receipt.medicalOopAssumption,
      receiptMode: now.receipt.mode,
    },
    now, ...columns, headline,
    plateauHint: plateauHint ? {
      key: "verdict.nowPlateauHint",
      fallback: "Raises up to +$5/hr add little all-in; tap +$2 or +$5/hr.",
    } : null,
    curveSeries: points.map(p => ({ annualPay: p.earnings, keptMonthly: perMonth(p.netIncome) })),
    drops, nextDrop, recoveryPayAnnual, programs, unclaimed, waitlistedNotices, ccdfModelGap,
    reportingRules: reports(submittedPrograms, programs, baselineGrid.points, base.answers, columns.compared, now,
      schedule.levers, locale, input.t),
    ...schedule, weeks: schedule.hours,
    handout: { anonymous: !!input.anonymousHandout, dropsAhead, unclaimedIncluded: unclaimed.filter(u => u.onHandout) },
  };
}
