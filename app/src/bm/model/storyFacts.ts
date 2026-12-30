import {
  answersFor, archetypeById, archetypeSpousePay, childCoverageAt, ccdfContinuingSupport, countyName, evaluateCurve,
  heldByAdults, loadStateFile, NON_EXPANSION_STATES, PROGRAM_END_MIN, readData, STATE_NAMES, stateDefaultsProvenance,
  type StateUnclaimedRules,
  type StateFileJson, type TaxBreakdown,
} from "@hotgap/core";
import { IntlMessageFormat } from "intl-messageformat";
import en from "../../i18n/en.json" with { type: "json" };
import { lastIndexMatching, money, renderMessage } from "./index.js";
import { leadingChange, secondaryDropChange } from "./facts.js";
import { buildReceipt, creditsOf, monthlyDelta, perMonth, totalCredits } from "./receipt.js";
import { buildPlacesHref, DEFAULT_STORY_RAISE, placesBenefit, validRaise } from "./url.js";
export { DEFAULT_STORY_RAISE } from "./url.js";
import type { CurvePoint, SummaryJson } from "@hotgap/core";
import type { BmMessage, BmTranslator } from "./index.js";
import type { PlacesBenefit, PlacesRaiseRange } from "./url.js";

export const STORY_COMPARE_PAY = 60_000;
export const ABOUT_THE_SAME_MONTHLY = 50;

export type CareHelpEnding = "lasts" | "stops" | "fades";

export interface EvaluatedStateCurve {
  code: string;
  name: string;
  countyName: string;
  countyFips: string;
  carePriceArea: "county" | "state" | "nation";
  axisTop: number;
  step: number;
  points: readonly CurvePoint[];
  newFamilyLimitAnnual: number | null;
  ccdfModelStatus: "dual_threshold" | "single_limit" | "entry_only_model_gap";
}

export interface StateHelpSummary {
  covered: readonly number[];
  lastAnnual: number | null;
  ending: CareHelpEnding;
  sharpDropAnnual: number | null;
  coveredAtComparePay: number;
  cutOffSoonerAnnual: number | null;
}

export interface StateBiggestDrop {
  fromAnnual: number;
  toAnnual: number;
  lossMonthly: number;
  causeLabel: string;
  causeMessage?: BmMessage;
  secondaryCauseMessage?: BmMessage | null;
  isChildcare: boolean;
}

export interface PayBand { from: number; through: number }

export interface HealthCoverage {
  expanded: boolean;
  adults: PayBand[];
  kids: PayBand[];
  basic: PayBand[];
  gaps: PayBand[];
}

export type MoneyBenefit = Exclude<PlacesBenefit, "medicaid">;

export interface BenefitSeries {
  annual: number[];
  bands: PayBand[];
  peakAnnual: number;
  peakPay: number;
  drop: { from: number; to: number; lossMonthly: number } | null;
  extraPeakAnnual: number;
}

export interface StoryStateRecord {
  code: string;
  name: string;
  where: string;
  countyName: string;
  axisTop: number;
  help: StateHelpSummary;
  coverage: HealthCoverage;
  series: BenefitSeries | null;
  snapLimit: number | null;
  snapBroad: boolean;
  rankValue: number | null;
  biggestDrop: StateBiggestDrop;
  ccdfModelStatus: EvaluatedStateCurve["ccdfModelStatus"];
  points: readonly CurvePoint[];
}

export interface AnchorStateExample {
  role: "most_lasts" | "most_stops" | "soonest_stops" | "fades" | Extract<keyof typeof en.bm.places, `pattern${string}`>;
  state: StoryStateRecord;
  label: BmMessage;
}

export interface RaiseDotRow {
  code: string;
  name: string;
  beforeMonthly: number;
  afterMonthly: number;
  shareOfExtraDollar: number;
  isLoss: boolean;
}

export interface MoreOnFewerCentsPair {
  better: RaiseDotRow;
  steepest: RaiseDotRow;
}

export interface StoryViewModel {
  mode: "country" | "single" | "pair";
  familyId: string;
  benefit: PlacesBenefit;
  countsCare: boolean;
  ranked: readonly StoryStateRecord[];
  shown: readonly StoryStateRecord[];
  chartAxisTop: number;
  finding: {
    title: BmMessage;
    detail: BmMessage;
    aheadCode: string | null;
    behindCode: string | null;
    leadMonthly: number;
  };
  allStates: readonly StoryStateRecord[];
  anchors: readonly AnchorStateExample[];
  nationalCounts: {
    totalJurisdictions: number;
    modeledJurisdictions: number;
    entryGapCount: number;
    mostlyCoveredAtComparePay: number;
    partlyCoveredAtComparePay: number;
    endedByComparePay: number;
    stopsAllAtOnce: number;
    biggestDropFromCare: number;
    cutOffSoonerCount: number;
    over1000DropCount: number;
  };
  raise: {
    range: PlacesRaiseRange;
    typicalShare: number;
    rows: readonly RaiseDotRow[];
    lessCount: number;
    moreOnFewerCents: MoreOnFewerCentsPair | null;
    title: BmMessage;
    detail: BmMessage;
  };
  pairNotes: {
    whyAheadCare: BmMessage | null;
    changesOverAt: { fromAnnual: number; leaderName: string; message: BmMessage } | null;
  } | null;
  steps: readonly (StateBiggestDrop & { stateCode: string; stateName: string })[];
  provenance: {
    rulesDate: string;
    modelVersion: string | null;
    canonicalHref: string;
    citationText: string;
  };
}

/** The compact pipeline file contains totals, not the program and coverage series. */
export interface EvaluatedCurveFile {
  state: string;
  year: string;
  archetypes: Record<string, {
    axisStart?: number; axisTop: number; step: number; netIncome: number[]; taxes?: (TaxBreakdown | null)[];
  }>;
}

export function evaluatedStateCurve(code: string, familyId: string, options: {
  file?: StateFileJson; evaluated?: EvaluatedCurveFile; name?: string; newFamilyLimitAnnual?: number | null;
} = {}): EvaluatedStateCurve {
  const file = options.file ?? loadStateFile(code);
  const evaluated = options.evaluated ?? readData<EvaluatedCurveFile>(`curves/${code}.json`);
  const row = evaluated?.archetypes[familyId], raw = file?.archetypes[familyId];
  if (!file || file.state !== code || !raw || !evaluated || evaluated.state !== code || file.year !== evaluated.year || !row) {
    throw new Error(`Missing matching curve for ${code} ${familyId}`);
  }
  const a = answersFor(code, archetypeById(familyId));
  const points = evaluateCurve(a, { year: file.year, currentEarnings: 0, points: raw.points }, "archetype").curve.points;
  if (points.length !== row.netIncome.length || points[points.length - 1].earnings !== row.axisTop || row.step <= 0 ||
      points.some((p, i) => p.earnings !== (row.axisStart ?? 0) + i * row.step || !Number.isFinite(p.netIncome) || p.netIncome !== row.netIncome[i])) {
    throw new Error(`Evaluated curve mismatch for ${code} ${familyId}`);
  }
  const county = a.countyFips && countyName(a.countyFips);
  if (!county || !a.countyFips) throw new Error(`Missing county for ${code}`);
  const basis = stateDefaultsProvenance(code).childcare.preschool;
  return {
    code, name: options.name ?? STATE_NAMES[code], countyName: county, countyFips: a.countyFips,
    carePriceArea: basis.startsWith("county") ? "county" : basis.startsWith("state") ? "state" : "nation",
    axisTop: row.axisTop, step: row.step, points, newFamilyLimitAnnual: options.newFamilyLimitAnnual ?? null,
    ccdfModelStatus: ccdfContinuingSupport(code).status,
  };
}

export function formatOfADollar(share: number): string {
  const cents = Math.round(Math.abs(share) * 100);
  if (share < 0 && cents === 0) return `−${Math.max(0.1, +(Math.abs(share) * 100).toFixed(1)).toFixed(1)}¢`;
  const sign = share < 0 && cents ? "−" : "";
  return sign + (cents >= 100 ? "$" + (cents / 100).toFixed(2) : cents + "¢");
}

const pointAt = (s: Pick<StoryStateRecord, "points">, pay: number) => {
  const { points } = s;
  const p = points[(pay - points[0].earnings) / (points[1].earnings - points[0].earnings)];
  if (!p || p.earnings !== pay) throw new RangeError(`Pay ${pay} is outside the evaluated grid`);
  return p;
};
const monthly = (s: StoryStateRecord, pay: number) => perMonth(pointAt(s, pay).netIncome);

export function stateDrops(curve: EvaluatedStateCurve, familyId: string, t?: BmTranslator): StateBiggestDrop[] {
  const { code, points } = curve;
  const income = answersFor(code, archetypeById(familyId));
  const receipt = (p: CurvePoint) => buildReceipt(p, income, { point0: points[0] });
  const result: StateBiggestDrop[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (a.netIncome <= b.netIncome) continue;
    const ra = receipt(a), rb = receipt(b);
    const change = leadingChange(ra, rb, code, true, "en", t);
    const secondary = change ? secondaryDropChange(ra, rb, code, change.id, change.lineId, "en", t) : null;
    const primaryLabel = change ? renderMessage(change.message, t) : "";
    const secondaryLabel = secondary ? renderMessage(secondary, t) : "";
    result.push({ fromAnnual: a.earnings, toAnnual: b.earnings, lossMonthly: monthlyDelta(b.netIncome, a.netIncome),
      isChildcare: change?.id === "childcare", causeMessage: change?.message, secondaryCauseMessage: secondary,
      causeLabel: secondaryLabel ? `${primaryLabel} + ${secondaryLabel}` : primaryLabel });
  }
  return result;
}

// Keep the English model usable without a browser, including command-line callers.
// The same catalog keys drive the localized page, citations and pictures.
const formats = new Map<string, IntlMessageFormat>();
function formatted(key: string, template: string, params: Record<string, string | number>): BmMessage {
  let format = formats.get(key);
  if (!format) {
    format = new IntlMessageFormat(template, "en-US");
    formats.set(key, format);
  }
  return { key: "places." + key, params, fallback: String(format.format(params)) };
}
function message(key: keyof typeof en.bm.places, params: Record<string, string | number> = {}): BmMessage {
  return formatted(key, String(en.bm.places[key]), params);
}

/** Consecutive observed pay points. A later restart must never fill a gap. */
export function payBands(points: readonly CurvePoint[], present: (p: CurvePoint, index: number) => boolean): PayBand[] {
  const result: PayBand[] = [];
  let band: PayBand | undefined;
  points.forEach((p, i) => {
    if (!present(p, i)) { band = undefined; return; }
    if (!band) {
      band = { from: p.earnings, through: p.earnings };
      result.push(band);
    }
    band.through = p.earnings;
  });
  return result;
}

export const lastPay = (bands: readonly PayBand[]) => bands.at(-1)?.through ?? null;

/** Rank adults by the last observed pay with either kind of public coverage. */
export function adultCoverageLimit(coverage: HealthCoverage): number | null {
  const medicaid = lastPay(coverage.adults), basic = lastPay(coverage.basic);
  return medicaid === null ? basic : basic === null ? medicaid : Math.max(medicaid, basic);
}

export const inBand = (bands: readonly PayBand[], pay: number) =>
  bands.some(b => b.from <= pay && pay <= b.through);

function coverageFor({ code, points }: EvaluatedStateCurve): HealthCoverage {
  const adult = (p: CurvePoint) => heldByAdults(p, "medicaid") > PROGRAM_END_MIN;
  // Match the full brief's inferred Basic Health Program band. Zero premium
  // alone is insufficient, especially in states with a coverage gap.
  const basic = ["DC", "MN", "NY", "OR"].includes(code) ? payBands(points, p =>
    !adult(p) && p.programs.aca <= PROGRAM_END_MIN && p.medicalOOP <= PROGRAM_END_MIN && !p.coverageGap) : [];
  return { expanded: !NON_EXPANSION_STATES.has(code), adults: payBands(points, adult),
    kids: payBands(points, p => childCoverageAt(p) > PROGRAM_END_MIN), basic,
    gaps: payBands(points, p => p.coverageGap) };
}

export function benefitAnnual(p: CurvePoint, benefit: MoneyBenefit): number {
  switch (benefit) {
    case "all": return p.netIncome;
    case "childcare": return p.programs.childcare ?? 0;
    case "snap": return p.programs.snap ?? 0;
    case "aca": return (p.programs.aca ?? 0) + (p.statePremiumAssistance ?? 0);
    case "credits": return totalCredits(creditsOf(p));
  }
}

function seriesFor(points: readonly CurvePoint[], benefit: MoneyBenefit): BenefitSeries {
  const annual = points.map(p => benefitAnnual(p, benefit));
  const peakAnnual = Math.max(...annual);
  let drop: BenefitSeries["drop"] = null;
  for (let i = 1; i < points.length; i++) {
    const lossMonthly = monthlyDelta(annual[i], annual[i - 1]);
    if (lossMonthly > (drop?.lossMonthly ?? 0)) drop = { from: points[i - 1].earnings, to: points[i].earnings, lossMonthly };
  }
  const extraPeakAnnual = benefit === "aca" ? Math.max(...points.map(p => p.statePremiumAssistance ?? 0))
    : benefit === "credits" ? Math.max(...points.map(p => {
      const { state, local } = creditsOf(p);
      return state + local;
    })) : 0;
  return { annual, bands: payBands(points, (_, i) => annual[i] > 0), peakAnnual,
    peakPay: points[annual.indexOf(peakAnnual)].earnings, drop, extraPeakAnnual };
}

function record(curve: EvaluatedStateCurve, drops: StateBiggestDrop[], benefit: PlacesBenefit, range: PlacesRaiseRange,
  snapRules: StateUnclaimedRules | undefined): StoryStateRecord {
  const { code, name, countyName, axisTop, ccdfModelStatus, points, newFamilyLimitAnnual: limit } = curve;
  const covered = points.map(p => p.childcareBill ? Math.max(0, Math.min(1, (p.programs.childcare ?? 0) / p.childcareBill)) : 0);
  const last = lastIndexMatching(covered, share => share > 0);
  const lastAnnual = last < 0 ? null : points[last].earnings;
  let maxDropShare = 0, maxDropAnnual = 0;
  for (let i = 1; i < points.length; i++) {
    const prevCc = points[i - 1].programs.childcare ?? 0;
    const cc = points[i].programs.childcare ?? 0;
    if (points[i].earnings > 20000 && cc < prevCc) {
      const d = covered[i - 1] - covered[i];
      if (d > maxDropShare) { maxDropShare = d; maxDropAnnual = points[i].earnings; }
    }
  }
  const ending: CareHelpEnding = lastAnnual === axisTop ? "lasts" : last < 0 || maxDropShare < 0.1 ? "fades" : "stops";
  const sharpDropAnnual = ending === "stops" && maxDropAnnual > 0 && maxDropAnnual <= lastAnnual! ? maxDropAnnual : null;
  const coveredAtComparePay = covered[points.indexOf(pointAt(curve, STORY_COMPARE_PAY))];
  const biggestDrop = drops.reduce<StateBiggestDrop>((best, d) => d.lossMonthly > best.lossMonthly ? d : best,
    { fromAnnual: 0, toAnnual: 0, lossMonthly: 0, causeLabel: "", isChildcare: false });
  const coverage = coverageFor(curve);
  const series = benefit === "medicaid" ? null : seriesFor(points, benefit);
  const snapLimit = snapRules ? Math.max(snapRules.snapGrossLimitPctFpl, snapRules.snapEarnedLimitPctFpl ?? 0,
    points.some(p => p.childcareBill) ? snapRules.snapCareLimitPctFpl ?? 0 : 0) : null;
  const rankValue = benefit === "medicaid" ? adultCoverageLimit(coverage)
    : benefit === "childcare" ? lastAnnual
    : benefit === "credits" ? Math.round(series!.peakAnnual)
    : benefit === "aca" ? perMonth(series!.peakAnnual)
    : perMonth(benefitAnnual(pointAt(curve, benefit === "all" ? range.to : range.from), benefit));
  return { code, name, countyName, axisTop, points, ccdfModelStatus, biggestDrop, coverage, series, snapLimit, snapBroad: !!snapRules?.snapBbce, rankValue,
    where: code === "DC" ? name : `${countyName}, ${name}`,
    help: { covered, lastAnnual, ending, sharpDropAnnual, coveredAtComparePay,
      cutOffSoonerAnnual: limit !== null && lastAnnual !== null && limit <= lastAnnual ? limit : null } };
}

function careExamples(states: StoryStateRecord[]): AnchorStateExample[] {
  const anchors: AnchorStateExample[] = [];
  const total = (s: StoryStateRecord) => s.help.covered.reduce((sum, v) => sum + v, 0);
  const most = (a: StoryStateRecord, b: StoryStateRecord) => total(b) - total(a);
  const earliest = (a: StoryStateRecord, b: StoryStateRecord) => (a.help.lastAnnual ?? Infinity) - (b.help.lastAnnual ?? Infinity);
  function pick(role: AnchorStateExample["role"], key: keyof typeof en.bm.places.anchorRoles,
    preferred: CareHelpEnding, compare: typeof most, alternate: (s: StoryStateRecord) => boolean) {
    const available = states.filter(s => !anchors.some(a => a.state.code === s.code));
    const preferredStates = available.filter(s => s.help.ending === preferred);
    const state = (preferredStates.length ? preferredStates : available.filter(alternate)).sort(compare)[0];
    if (state) anchors.push({ role, state, label: { key: "places.anchorRoles." + key, fallback: en.bm.places.anchorRoles[key] } });
  }
  pick("most_lasts", "mostLasts", "lasts", most, () => true);
  pick("most_stops", "mostStops", "stops", most, () => false);
  pick("soonest_stops", "soonestStops", "stops", earliest, () => false);
  // A curve still paying at the top also has no sudden stop on this axis.
  pick("fades", "fades", "fades", (a, b) => most(b, a), s => s.help.ending === "lasts");
  return anchors;
}

function examples(states: StoryStateRecord[], benefit: PlacesBenefit): AnchorStateExample[] {
  if (benefit === "childcare") return careExamples(states);
  const result: AnchorStateExample[] = [];
  type Score = (s: StoryStateRecord) => number | null;
  function pick(role: Extract<AnchorStateExample["role"], `pattern${string}`>, score: Score) {
    if (result.length === 4) return;
    const state = states.filter(s => !result.some(a => a.state === s) && score(s) !== null)
      .sort((a, b) => score(b)! - score(a)!)[0];
    if (state) result.push({ state, role, label: message(role) });
  }
  const kids = (s: StoryStateRecord) => lastPay(s.coverage.kids);
  const final = (s: StoryStateRecord) => lastPay(s.series!.bands) ?? 0;
  if (benefit === "medicaid") {
    pick("patternBasic", s => lastPay(s.coverage.basic));
    pick("patternExpansion", s => s.coverage.expanded && !s.coverage.basic.length ? -(kids(s) ?? 0) : null);
    pick("patternGap", s => s.coverage.gaps.length ? s.coverage.gaps[0].through - s.coverage.gaps[0].from : null);
    pick("patternKids", kids);
    pick("patternNoExpansion", s => !s.coverage.expanded && !s.coverage.gaps.length ? lastPay(s.coverage.adults) : null);
  } else if (benefit === "all") {
    pick("patternHighest", s => s.rankValue);
    pick("patternLowest", s => -s.rankValue!);
    pick("patternLargeDrop", s => s.biggestDrop.lossMonthly);
    pick("patternSmallDrop", s => -s.biggestDrop.lossMonthly);
  } else if (benefit === "snap") {
    pick("patternLowLimit", s => s.snapLimit === 130 ? -final(s) : null);
    pick("patternMidLimit", s => s.snapLimit && s.snapLimit > 130 && s.snapLimit < 200 ? final(s) : null);
    pick("patternHighLimit", s => s.snapLimit === 200 ? final(s) : null);
    pick("patternLargeDrop", s => s.series!.drop?.lossMonthly ?? 0);
  } else if (benefit === "aca") {
    pick("patternStateHelp", s => s.series!.extraPeakAnnual || null);
    pick("patternGap", s => s.coverage.gaps.length ? s.series!.peakAnnual : null);
    pick("patternBasic", s => lastPay(s.coverage.basic));
    pick("patternRestarts", s => s.series!.bands.length > 1 ? s.series!.peakAnnual : null);
  } else {
    pick("patternTaxPeak", s => s.series!.peakAnnual);
    pick("patternFederal", s => s.series!.extraPeakAnnual ? null : -s.series!.peakAnnual);
    pick("patternTaxDrop", s => s.series!.drop?.lossMonthly ?? null);
    pick("patternTaxLast", final);
  }
  if (benefit !== "medicaid" && result.length < 4) pick("patternLast", final);
  return result;
}

function raisePlot(states: StoryStateRecord[], range: PlacesRaiseRange): StoryViewModel["raise"] {
  const { from, to } = range;
  const rows = states.map(s => {
    const a = pointAt(s, from), b = pointAt(s, to);
    const beforeMonthly = perMonth(a.netIncome), afterMonthly = perMonth(b.netIncome);
    return { code: s.code, name: s.name, beforeMonthly, afterMonthly, isLoss: afterMonthly < beforeMonthly,
      shareOfExtraDollar: (b.netIncome - a.netIncome) / (to - from) };
  }).sort((a, b) => b.afterMonthly - a.afterMonthly || b.beforeMonthly - a.beforeMonthly);
  const noCare = states.every(s => s.help.lastAnnual === null);
  const gapCodes = noCare ? new Set<string>() : new Set(states.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code));
  const modeledRows = gapCodes.size > 0 && rows.length > gapCodes.size ? rows.filter(r => !gapCodes.has(r.code)) : rows;
  const shares = modeledRows.map(r => r.shareOfExtraDollar).sort((a, b) => a - b);
  const typicalShare = shares[Math.floor(shares.length / 2)];
  const steepest = modeledRows.reduce((x, y) => x.shareOfExtraDollar >= y.shareOfExtraDollar ? x : y);
  const better = modeledRows.filter(r => r.shareOfExtraDollar < steepest.shareOfExtraDollar &&
    r.beforeMonthly > steepest.beforeMonthly && r.afterMonthly > steepest.afterMonthly)
    .sort((a, b) => a.shareOfExtraDollar - b.shareOfExtraDollar)[0];
  const lessCount = rows.filter(r => r.isLoss).length;
  const modeledCount = modeledRows.length;
  const modeledLessCount = modeledRows.filter(r => r.isLoss).length;
  const gapLessCount = rows.filter(r => r.isLoss && gapCodes.has(r.code)).length;
  return { rows, range, typicalShare, lessCount, moreOnFewerCents: better ? { better, steepest } : null,
    title: message("raiseTitle", { from: money(from), to: money(to) }),
    detail: message("raiseDetail", { count: modeledLessCount, total: modeledCount,
      gapLoss: gapLessCount, gaps: gapCodes.size, dir: typicalShare < 0 ? "loss" : "gain",
      share: formatOfADollar(Math.abs(typicalShare)) }) };
}

export function endingWords(s: StoryStateRecord): BmMessage {
  const { ending, lastAnnual, sharpDropAnnual } = s.help;
  if (lastAnnual === null) return message("noneCounted");
  const words = (key: keyof typeof en.bm.places.endingWords, params: Record<string, string>) =>
    formatted("endingWords." + key, en.bm.places.endingWords[key], params);
  if (ending === "lasts") return words("lasts", { axisTop: money(s.axisTop) });
  const ends = money(lastAnnual);
  return ending === "stops" && sharpDropAnnual !== null
    ? words("dropsThenEnds", { ends, drop: money(sharpDropAnnual) }) : words(ending, { ends });
}

function pairFacts(shown: StoryStateRecord[], chartAxisTop: number, pay: number, spousePay: number, t?: BmTranslator) {
  const [a, b] = [...shown].sort((a, b) => monthly(b, pay) - monthly(a, pay));
  const apart = monthly(a, pay) - monthly(b, pay);
  const lead = apart < ABOUT_THE_SAME_MONTHLY ? 0 : apart;
  const expense = (s: StoryStateRecord) => {
    const p = pointAt(s, pay);
    return perMonth((p.childcareBill ?? 0) - (p.programs.childcare ?? 0));
  };
  const whyAheadCare = lead > 0 && expense(b) - expense(a) >= lead / 2;
  const shared = a.points.filter(p => p.earnings <= chartAxisTop);
  const last = lastIndexMatching(shared, p => monthly(a, p.earnings) >= monthly(b, p.earnings));
  const fromAnnual = shared[last + 1]?.earnings;
  const changesOverAt = lead && fromAnnual ? {
    fromAnnual, leaderName: b.name, message: message("crossing", { state: b.name, from: money(fromAnnual), to: money(chartAxisTop) }),
  } : null;
  const noCarePair = shown.some(s => s.help.lastAnnual === null);
  const pointA = pointAt(a, pay), pointB = pointAt(b, pay);
  const billA = perMonth(pointA.childcareBill ?? 0), billB = perMonth(pointB.childcareBill ?? 0);
  const careA = perMonth(pointA.programs.childcare ?? 0), careB = perMonth(pointB.programs.childcare ?? 0);
  const grossMonthly = (pay + spousePay) / 12;
  const capGapA = careA > 0 && expense(a) > grossMonthly * 0.1;
  const capGapB = careB > 0 && expense(b) > grossMonthly * 0.1;
  const hasTaxesA = a.points.some(p => p.taxes != null);
  const noStateIncomeTaxA = hasTaxesA && a.points.every(p => (p.taxes?.stateIncomeTax ?? 0) === 0);
  const stateTaxB = pointB.taxes?.stateIncomeTax ?? null;
  const noTaxLeader = noStateIncomeTaxA && stateTaxB !== null && stateTaxB > 0;
  const tax = noTaxLeader ? message("pairNoStateIncomeTax", { state: a.name }) : null;
  const gapState = a.coverage.gaps.length ? a : b, other = gapState === a ? b : a;
  const end = lastPay(other.coverage.adults);
  const k = (pay: number) => `$${Math.round(pay / 1000)}k`;
  const gapSpan = gapState.coverage.gaps.map(({ from, through }) => from === through ? k(from) : k(from) + "–" + k(through)).join(", ");
  const gap = gapSpan && !other.coverage.gaps.length && end !== null
    ? message("pairCoverageGap", { gapState: gapState.name, gapSpan, expState: other.name, medEnd: k(end) }) : null;
  const detail = (translate?: BmTranslator) => {
    const common = { first: a.name, second: b.name, gapNote: gap ? renderMessage(gap, translate) : "" };
    const monthlyA = money(monthly(a, pay)), monthlyB = money(monthly(b, pay));
    if (noCarePair) return message("pairMonthly", { ...common, a: monthlyA, b: monthlyB });
    const firstEnd = renderMessage(endingWords(a), translate), secondEnd = renderMessage(endingWords(b), translate);
    return whyAheadCare ? message("pairCareMarketAndEnds", {
      ...common, monthlyA, monthlyB, a: money(expense(a)), b: money(expense(b)), billA: money(billA), billB: money(billB),
      capGapA: capGapA ? "yes" : "no", capGapB: capGapB ? "yes" : "no", firstEnd, secondEnd,
      taxNote: tax ? renderMessage(tax, translate) : "",
    }) : message("pairEnds", { ...common, monthlyA, monthlyB, a: firstEnd, b: secondEnd });
  };
  const finding: StoryViewModel["finding"] = {
    aheadCode: lead ? a.code : null, behindCode: lead ? b.code : null, leadMonthly: lead,
    title: message(lead ? (noCarePair ? "pairLeadNoCare" : "pairLead") : "pairSame",
      { pay: money(pay), first: a.name, second: b.name, ...(lead ? { amount: money(lead) } : {}) }),
    detail: { ...detail(), params: detail(t).params },
  };
  return { finding, pairNotes: { whyAheadCare: null, changesOverAt } };
}

function programFinding(benefit: Exclude<PlacesBenefit, "all">, shown: StoryStateRecord[],
  counts: StoryViewModel["nationalCounts"], states: StoryStateRecord[], from: number, t?: BmTranslator): StoryViewModel["finding"] {
  const [first, second] = shown;
  const name = message(`${benefit}Label`);
  let title: BmMessage, detail: BmMessage;
  if (first) {
    const pair = { count: shown.length, first: first.name, second: second?.name ?? "" };
    title = message("programTitle", { ...pair, program: name.fallback });
    title.params!.program = renderMessage(name, t);
    const amount = (s?: StoryStateRecord) => {
      if (!s) return "";
      const n = benefit === "snap" ? lastPay(s.series!.bands)
        : benefit === "medicaid" ? lastPay(s.coverage.adults)
        : benefit === "childcare" ? perMonth(pointAt(s, from).programs.childcare) : s.rankValue;
      return n === null ? renderMessage(message("none"), t) : money(n);
    };
    detail = message(`${benefit}Local`, { ...pair, a: amount(first), b: amount(second),
      ...(benefit === "childcare" ? { pay: money(from) } : {}) });
  } else if (benefit === "medicaid") {
    const other = states.filter(s => !s.coverage.expanded);
    const noGap = other.filter(s => !s.coverage.gaps.length).map(s => s.name);
    const gaps = other.length - noGap.length;
    const names = noGap.length === 2 ? message("twoStates", { first: noGap[0], second: noGap[1] }) : null;
    title = message("medicaidTitle", { gaps });
    detail = message("medicaidNational", { expanded: states.length - other.length, total: states.length,
      other: other.length, gaps, count: noGap.length, names: names?.fallback ?? noGap.join(", ") });
    if (names) detail.params!.names = renderMessage(names, t);
  } else {
    const values = states.map(s => s.rankValue ?? 0);
    if (benefit === "childcare") {
      title = message("childcareTitle", { stops: counts.stopsAllAtOnce, total: counts.modeledJurisdictions });
    } else if (benefit === "snap") {
      title = message("snapTitle", { pay: money(from), count: values.filter(n => n > 0).length, total: states.length });
    } else {
      title = message(`${benefit}Title`, { low: money(Math.min(...values)), high: money(Math.max(...values)) });
    }
    detail = message(`${benefit}Detail`);
  }
  return { title, detail, leadMonthly: 0, aheadCode: null, behindCode: null };
}

export function buildStoryViewModel(input: {
  curves: readonly EvaluatedStateCurve[]; selectedCodes: readonly string[]; familyId: string; raise?: PlacesRaiseRange;
  view?: "overview" | "profile"; benefit?: PlacesBenefit;
  summaryMeta: Pick<SummaryJson, "generated" | "year" | "model">; canonicalHref: string; t?: BmTranslator;
}): StoryViewModel {
  const { curves, selectedCodes, familyId, summaryMeta, t } = input;
  if (curves.length === 0) throw new RangeError("A story needs at least one evaluated curve");
  const benefit = input.view === "profile" ? "all" : placesBenefit(input.benefit, familyId);
  const countsCare = (benefit === "all" || benefit === "childcare") && placesBenefit("childcare", familyId) === "childcare";
  const range = input.raise && validRaise(input.raise) && curves.every(s => s.axisTop >= input.raise!.to)
    ? input.raise : DEFAULT_STORY_RAISE;
  const snapRules = benefit === "snap" ? readData<{ states: Record<string, StateUnclaimedRules> }>("unclaimed-rules.json")?.states : undefined;
  const drops = new Map(curves.map(s => [s.code, benefit === "all" ? stateDrops(s, familyId, t) : []]));
  const allStates = curves.map(c => record(c, drops.get(c.code)!, benefit, range, snapRules?.[c.code]))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  const secondRank = (s: StoryStateRecord) => benefit === "medicaid" ? lastPay(s.coverage.kids) ?? -1
    : benefit === "snap" ? lastPay(s.series!.bands) ?? -1 : 0;
  const ranked = [...allStates].sort((a, b) => (b.rankValue ?? -1) - (a.rankValue ?? -1) || secondRank(b) - secondRank(a));
  const shown = [...new Set(selectedCodes)].flatMap(code => allStates.filter(s => s.code === code)).slice(0, 2);
  const mode = shown.length === 2 ? "pair" : shown.length === 1 ? "single" : "country";
  const chartAxisTop = Math.min(...(shown.length ? shown : allStates).map(s => s.axisTop));
  const modeledStates = !countsCare ? allStates : allStates.filter(s => s.ccdfModelStatus !== "entry_only_model_gap");
  const entryGapCount = allStates.length - modeledStates.length;
  const count = (test: (s: StoryStateRecord) => boolean) => modeledStates.filter(test).length;
  const nationalCounts = {
    totalJurisdictions: allStates.length,
    modeledJurisdictions: modeledStates.length,
    entryGapCount,
    mostlyCoveredAtComparePay: count(s => s.help.coveredAtComparePay > 0.5),
    partlyCoveredAtComparePay: count(s => s.help.coveredAtComparePay > 0 && s.help.coveredAtComparePay <= 0.5),
    endedByComparePay: count(s => s.help.lastAnnual !== null && s.help.lastAnnual < STORY_COMPARE_PAY),
    stopsAllAtOnce: count(s => s.help.ending === "stops"),
    biggestDropFromCare: count(s => s.biggestDrop.isChildcare), cutOffSoonerCount: countsCare ? allStates.filter(s => s.help.cutOffSoonerAnnual !== null).length : 0,
    over1000DropCount: count(s => s.biggestDrop.lossMonthly > 1000),
  };
  const program = benefit === "all" ? null : programFinding(benefit, shown, nationalCounts, allStates, range.from, t);
  const raise = program ? { range, rows: [], typicalShare: 0, lessCount: 0, moreOnFewerCents: null,
    title: program.title, detail: program.detail } : raisePlot(allStates, range);
  const steps = shown.flatMap(s => {
    const selected = mode === "pair" ? [s.biggestDrop].filter(d => d.lossMonthly > 0)
      : drops.get(s.code)!.filter(d => pointAt(s, d.fromAnnual).netIncome - pointAt(s, d.toAnnual).netIncome >= 1000);
    return selected.map(d => ({ ...d, stateCode: s.code, stateName: s.name }));
  });
  const shape = archetypeById(familyId);
  const spousePay = archetypeSpousePay(shape);
  const pair = mode === "pair" && benefit === "all" ? pairFacts(shown, chartAxisTop, range.to, spousePay, t) : null;
  const s = shown[0], pay = money(range.to);
  const singleCost = s && countsCare ? (() => {
    const pt = pointAt(s, range.to);
    const oop = perMonth((pt.childcareBill ?? 0) - (pt.programs.childcare ?? 0));
    return pt.programs.childcare > 0 && oop > ((range.to + spousePay) / 12) * 0.1 ? oop : 0;
  })() : 0;
  const finding: StoryViewModel["finding"] = program ?? pair?.finding ?? {
    leadMonthly: 0, aheadCode: null, behindCode: null,
    title: s ? message("singleTitle", { state: s.name }) : message("countryTitle", { pay,
      low: money(ranked.at(-1)!.rankValue!), high: money(ranked[0].rankValue!) }),
    detail: s ? message(singleCost ? "singleDetailCareCap" : "singleDetail", {
      pay, amount: money(monthly(s, range.to)), place: s.where, ...(singleCost ? { care: money(singleCost) } : {}),
    }) : shape.subsidy === false ? message("countryWithoutCare") : message("countryDetail", {
      count: nationalCounts.biggestDropFromCare, total: nationalCounts.modeledJurisdictions }),
  };
  // Standalone English model summaries include the care finding after the combined result.
  if (benefit === "all" && mode === "country" && countsCare) {
    finding.title.fallback += ". " + message("childcareTitle", { stops: nationalCounts.stopsAllAtOnce,
      total: nationalCounts.modeledJurisdictions }).fallback;
  }
  const rulesDate = summaryMeta.generated.slice(0, 10), modelVersion = summaryMeta.model?.version ?? null;
  const supplied = new URL(input.canonicalHref, "https://example.invalid");
  const path = buildPlacesHref({ states: shown.map(s => s.code), family: familyId, benefit: input.benefit ?? "all", raise: range, view: input.view ?? "overview" }, supplied.searchParams);
  const canonicalHref = /^https?:\/\//.test(input.canonicalHref) ? supplied.origin + path : path;
  const adults = shape.married ? message(shape.spouseWorks ? "bothWork" : "oneWorks").fallback : en.bm.setup.oneAdult;
  const children = message("children", { n: shape.childAges.length, ages: shape.childAges.join(", ") }).fallback;
  const rules = message("modelCitation", { year: summaryMeta.year, date: rulesDate, version: modelVersion ? " " + modelVersion : "" });
  const family = adults + ", " + children;
  const citationText = [en.bm.brand.name + ".", finding.title.fallback, (shape.subsidy === false ? message("withoutCare", { family }).fallback : family) + ".",
    countsCare && message("careAssumption").fallback, rules.fallback, canonicalHref].filter(Boolean).join(" ");
  return { mode, familyId, benefit, countsCare, shown, chartAxisTop, allStates, ranked, anchors: mode === "country" ? examples(modeledStates, benefit) : [], nationalCounts, raise,
    steps, finding, pairNotes: pair?.pairNotes ?? null, provenance: { rulesDate, modelVersion, canonicalHref, citationText } };
}
