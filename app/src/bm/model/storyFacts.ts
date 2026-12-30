import {
  answersFor, archetypeById, archetypeSpousePay, CASH_PROGRAMS, ccdfContinuingSupport, countyName, evaluateCurve,
  heldByAdults, loadStateFile, PROGRAM_END_MIN, readData, STATE_NAMES, stateDefaults, stateDefaultsProvenance,
  type StateFileJson, type TaxBreakdown,
} from "@hotgap/core";
import { lastIndexMatching, money, renderMessage } from "./index.js";
import { leadingChange, secondaryDropChange } from "./facts.js";
import { buildReceipt, creditsOf, monthlyDelta, perMonth, totalCredits } from "./receipt.js";
import { buildPlacesHref, DEFAULT_STORY_RAISE, validRaise } from "./url.js";
export { DEFAULT_STORY_RAISE } from "./url.js";
import type { CurvePoint, SummaryJson } from "@hotgap/core";
import type { BmMessage, BmTranslator } from "./index.js";
import type { PlacesRaiseRange } from "./url.js";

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
  endsAnnual: number | null;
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

export interface StoryStateRecord {
  code: string;
  name: string;
  where: string;
  countyName: string;
  axisTop: number;
  help: StateHelpSummary;
  biggestDrop: StateBiggestDrop;
  ccdfModelStatus: EvaluatedStateCurve["ccdfModelStatus"];
  points: readonly CurvePoint[];
}

export interface AnchorStateExample {
  role: "most_lasts" | "most_stops" | "soonest_stops" | "fades";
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

function record(curve: EvaluatedStateCurve, drops: StateBiggestDrop[]): StoryStateRecord {
  const { code, name, countyName, axisTop, ccdfModelStatus, points, newFamilyLimitAnnual: limit } = curve;
  const covered = points.map(p => p.childcareBill ? Math.max(0, Math.min(1, (p.programs.childcare ?? 0) / p.childcareBill)) : 0);
  const last = lastIndexMatching(covered, share => share > 0);
  const endsAnnual = points[last + 1]?.earnings ?? null;
  let maxDropShare = 0, maxDropAnnual = 0;
  for (let i = 1; i < points.length; i++) {
    const prevCc = points[i - 1].programs.childcare ?? 0;
    const cc = points[i].programs.childcare ?? 0;
    if (points[i].earnings > 20000 && cc < prevCc) {
      const d = covered[i - 1] - covered[i];
      if (d > maxDropShare) { maxDropShare = d; maxDropAnnual = points[i].earnings; }
    }
  }
  const ending: CareHelpEnding = endsAnnual === null ? "lasts" : last < 0 || maxDropShare < 0.1 ? "fades" : "stops";
  const sharpDropAnnual = ending === "stops" && maxDropAnnual > 0 && maxDropAnnual < endsAnnual! ? maxDropAnnual : null;
  const coveredAtComparePay = covered[points.indexOf(pointAt(curve, STORY_COMPARE_PAY))];
  const biggestDrop = drops.reduce<StateBiggestDrop>((best, d) => d.lossMonthly > best.lossMonthly ? d : best,
    { fromAnnual: 0, toAnnual: 0, lossMonthly: 0, causeLabel: "", isChildcare: false });
  return { code, name, countyName, axisTop, points, ccdfModelStatus, biggestDrop,
    where: code === "DC" ? name : `${countyName}, ${name}`,
    help: { covered, endsAnnual, ending, sharpDropAnnual, coveredAtComparePay,
      cutOffSoonerAnnual: limit !== null && limit < (endsAnnual ?? Infinity) ? limit : null } };
}

// A family with no modeled child care has no care cutoff to illustrate.
// Use the amount and duration of all money help, excluding coverage values.
function cashExamples(states: StoryStateRecord[]): AnchorStateExample[] {
  const profiles = states.map(state => {
    const help = state.points.map(p => CASH_PROGRAMS.reduce((sum, id) => sum + (p.programs[id] ?? 0),
      (p.otherBenefits ?? 0) + totalCredits(creditsOf(p))));
    const last = lastIndexMatching(help, n => n > 100);
    const first = help.findIndex((n, i) => i > 0 && help[i - 1] - n >= 1000);
    return { state, first, last, total: help.reduce((sum, n) => sum + n, 0), finalStep: help[last] ?? 0 };
  });
  const items: AnchorStateExample[] = [];
  function select(role: AnchorStateExample["role"], key: string, fallback: string,
    candidates: typeof profiles, compare: (a: typeof profiles[number], b: typeof profiles[number]) => number) {
    const chosen = candidates.filter(p => !items.some(item => item.state === p.state)).sort(compare)[0];
    if (chosen) items.push({ role, state: chosen.state, label: { key: "places.anchorRoles." + key, fallback } });
  }
  const sudden = profiles.filter(p => p.first > 0);
  select("most_lasts", "mostLasts", "A lot of help, and it lasts", profiles, (a, b) => b.total - a.total);
  select("most_stops", "mostStops", "A lot of help, then a sudden stop", sudden, (a, b) => b.total - a.total);
  select("soonest_stops", "soonestStops", "A sudden stop, early on", sudden, (a, b) => a.first - b.first);
  select("fades", "fades", "No sudden stop", profiles.filter(p => p.last >= 0 && p.finalStep < 1000),
    (a, b) => a.finalStep - b.finalStep);
  return items;
}

function examples(states: StoryStateRecord[]): AnchorStateExample[] {
  if (states.every(s => s.help.endsAnnual === 0)) return cashExamples(states);
  const anchors: AnchorStateExample[] = [];
  const total = (s: StoryStateRecord) => s.help.covered.reduce((sum, v) => sum + v, 0);
  const most = (a: StoryStateRecord, b: StoryStateRecord) => total(b) - total(a);
  const earliest = (a: StoryStateRecord, b: StoryStateRecord) => (a.help.endsAnnual ?? Infinity) - (b.help.endsAnnual ?? Infinity);
  function pick(role: AnchorStateExample["role"], key: string, fallback: string,
    preferred: CareHelpEnding, compare: typeof most, alternate: (s: StoryStateRecord) => boolean) {
    const available = states.filter(s => !anchors.some(a => a.state.code === s.code));
    const preferredStates = available.filter(s => s.help.ending === preferred);
    const state = (preferredStates.length ? preferredStates : available.filter(alternate)).sort(compare)[0];
    if (state) anchors.push({ role, state, label: { key: "places.anchorRoles." + key, fallback } });
  }
  pick("most_lasts", "mostLasts", "A lot of help, and it lasts", "lasts", most, () => true);
  pick("most_stops", "mostStops", "A lot of help, then a sudden stop", "stops", most, () => false);
  pick("soonest_stops", "soonestStops", "A sudden stop, early on", "stops", earliest, () => false);
  // A curve still paying at the top also has no sudden stop on this axis.
  pick("fades", "fades", "No sudden stop", "fades", (a, b) => most(b, a), s => s.help.ending === "lasts");
  return anchors;
}

function raisePlot(states: StoryStateRecord[], range: PlacesRaiseRange): StoryViewModel["raise"] {
  const { from, to } = range;
  const rows = states.map(s => {
    const a = pointAt(s, from), b = pointAt(s, to);
    const beforeMonthly = perMonth(a.netIncome), afterMonthly = perMonth(b.netIncome);
    return { code: s.code, name: s.name, beforeMonthly, afterMonthly, isLoss: afterMonthly < beforeMonthly,
      shareOfExtraDollar: (b.netIncome - a.netIncome) / (to - from) };
  }).sort((a, b) => b.afterMonthly - a.afterMonthly || b.beforeMonthly - a.beforeMonthly);
  const noCare = states.every(s => s.help.endsAnnual === 0);
  const gapCodes = noCare ? new Set<string>() : new Set(states.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code));
  const modeledRows = gapCodes.size > 0 && rows.length > gapCodes.size ? rows.filter(r => !gapCodes.has(r.code)) : rows;
  const shares = modeledRows.map(r => r.shareOfExtraDollar).sort((a, b) => a - b);
  const typicalShare = shares[Math.floor(shares.length / 2)];
  const steepest = modeledRows.reduce((x, y) => x.shareOfExtraDollar >= y.shareOfExtraDollar ? x : y);
  const rentOf = (code: string) => { try { return stateDefaults(code).monthlyRent; } catch { return 0; } };
  const steepRent = rentOf(steepest.code);
  const better = modeledRows.filter(r => r.shareOfExtraDollar < steepest.shareOfExtraDollar &&
    r.beforeMonthly > steepest.beforeMonthly && r.afterMonthly > steepest.afterMonthly &&
    r.beforeMonthly - rentOf(r.code) > steepest.beforeMonthly - steepRent &&
    r.afterMonthly - rentOf(r.code) > steepest.afterMonthly - steepRent)
    .sort((a, b) => a.shareOfExtraDollar - b.shareOfExtraDollar)[0];
  const lessCount = rows.filter(r => r.isLoss).length;
  const modeledCount = modeledRows.length;
  const modeledLessCount = modeledRows.filter(r => r.isLoss).length;
  const gapLessCount = rows.filter(r => r.isLoss && gapCodes.has(r.code)).length;
  return { rows, range, typicalShare, lessCount, moreOnFewerCents: better ? { better, steepest } : null,
    title: { key: "places.raiseTitle", params: { from: money(from), to: money(to), dir: Math.round(typicalShare * 100) < 0 ? "loss" : "gain", share: formatOfADollar(Math.abs(typicalShare)), total: modeledCount, gaps: gapCodes.size },
      fallback: `Pay rises from ${money(from)} to ${money(to)} a year. In the typical place${gapCodes.size ? ` (of ${modeledCount} at continuing limits)` : ""}, the family ${Math.round(typicalShare * 100) < 0 ? "loses" : "keeps"} ${formatOfADollar(Math.abs(typicalShare))} per extra dollar.` },
    detail: { key: "places.raiseDetail", params: { count: gapCodes.size ? modeledLessCount : lessCount, total: gapCodes.size ? modeledCount : rows.length, gapLoss: gapLessCount, gaps: gapCodes.size },
      fallback: gapCodes.size > 0
        ? `Before rent, the family has less money each month after the raise in ${modeledLessCount} of ${modeledCount} places at continuing limits${gapLessCount ? ` (plus ${gapLessCount} at entry limits)` : ""}.`
        : `Before rent, the family has less money each month after the raise in ${lessCount} of ${rows.length} places.` } };
}

function endingWords(s: StoryStateRecord): BmMessage {
  const { ending, endsAnnual, sharpDropAnnual } = s.help;
  if (ending === "lasts") return { key: "places.endingWords.lasts", params: { axisTop: money(s.axisTop) },
    fallback: `lasts past ${money(s.axisTop)} a year` };
  const ends = money(endsAnnual ?? 0);
  if (ending === "stops" && sharpDropAnnual !== null) {
    const drop = money(sharpDropAnnual);
    return { key: "places.endingWords.dropsThenEnds", params: { drop, ends },
      fallback: `drops sharply at ${drop} and ends by ${ends} a year` };
  }
  return ending === "stops" ? { key: "places.endingWords.stops", params: { ends }, fallback: `stops at ${ends} a year, all at once` }
    : { key: "places.endingWords.fades", params: { ends }, fallback: `fades out by ${ends} a year` };
}

function pairFacts(shown: StoryStateRecord[], chartAxisTop: number, spousePay = 0, t?: BmTranslator) {
  const pay = STORY_COMPARE_PAY;
  const [a, b] = [...shown].sort((a, b) => monthly(b, pay) - monthly(a, pay));
  const apart = monthly(a, pay) - monthly(b, pay);
  const lead = apart < ABOUT_THE_SAME_MONTHLY ? 0 : apart;
  const expense = (s: StoryStateRecord) => {
    const p = pointAt(s, pay);
    return perMonth((p.childcareBill ?? 0) - (p.programs.childcare ?? 0));
  };
  const whyAheadCare = lead && expense(b) - expense(a) >= lead / 2
    ? { key: "places.pairCare", params: { pay: money(pay), first: a.name, second: b.name, a: money(expense(a)), b: money(expense(b)) },
      fallback: `At ${money(pay)} a year, the family pays ${money(expense(a))} a month for child care in ${a.name} and ${money(expense(b))} in ${b.name} after help.` }
    : null;
  const shared = a.points.filter(p => p.earnings <= chartAxisTop);
  const last = lastIndexMatching(shared, p => monthly(a, p.earnings) >= monthly(b, p.earnings));
  const fromAnnual = shared[last + 1]?.earnings;
  const changesOverAt = lead && fromAnnual ? {
    fromAnnual, leaderName: b.name, message: { key: "places.crossing", params: { state: b.name, from: money(fromAnnual), to: money(chartAxisTop) },
      fallback: `The family keeps more in ${b.name} at yearly pay from ${money(fromAnnual)} through ${money(chartAxisTop)}.` },
  } : null;
  const noCarePair = shown.some(s => s.help.endsAnnual === 0);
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
  const taxNoteEn = noTaxLeader ? ` ${a.name} also has no state income tax.` : "";
  const taxNote = noTaxLeader ? (t?.("places.pairNoStateIncomeTax", { state: a.name }) ?? taxNoteEn) : "";
  const covGapSpan = (s: StoryStateRecord) => {
    const first = s.points.find(p => p.coverageGap);
    if (!first) return null;
    const lastIdx = lastIndexMatching(s.points, p => !!p.coverageGap);
    const last = s.points[lastIdx];
    const k = (n: number) => `$${Math.round(n / 1000)}k`;
    return first.earnings === last.earnings ? k(first.earnings) : `${k(first.earnings)}–${k(last.earnings)}`;
  };
  const gapSpanA = covGapSpan(a), gapSpanB = covGapSpan(b);
  const gapInfo = (gapSpanA && !gapSpanB) || (gapSpanB && !gapSpanA)
    ? (() => {
      const gapState = gapSpanA ? a : b;
      const expState = gapSpanA ? b : a;
      const gapSpan = gapSpanA ?? gapSpanB!;
      const lastMedIdx = lastIndexMatching(expState.points, p => heldByAdults(p, "medicaid") > PROGRAM_END_MIN);
      const medEnd = lastMedIdx >= 0 ? `$${Math.round(expState.points[lastMedIdx].earnings / 1000)}k` : null;
      if (!medEnd) return null;
      return { gapState: gapState.name, gapSpan, expState: expState.name, medEnd };
    })()
    : null;
  const gapNoteEn = gapInfo
    ? ` ${gapInfo.gapState} has an adult health-coverage gap (${gapInfo.gapSpan}), while ${gapInfo.expState} covers adults on Medicaid to ${gapInfo.medEnd}.`
    : "";
  const gapNote = gapInfo ? (t?.("places.pairCoverageGap", gapInfo) ?? gapNoteEn) : "";
  const finding: StoryViewModel["finding"] = {
    aheadCode: lead ? a.code : null, behindCode: lead ? b.code : null, leadMonthly: lead,
    title: { key: lead ? (noCarePair ? "places.pairLeadNoCare" : "places.pairLead") : "places.pairSame",
      params: { pay: money(pay), first: a.name, second: b.name, ...(lead ? { amount: money(lead) } : {}) },
      fallback: lead
        ? `At ${money(pay)} a year, this family keeps ${money(lead)} more each month in ${a.name} than in ${b.name} (before rent${noCarePair ? "" : ", with child care help"}).`
        : `Before rent, this family keeps about the same each month in ${a.name} and ${b.name} at ${money(pay)} a year.` },
    detail: noCarePair
      ? { key: "places.pairMonthly", params: { first: a.name, second: b.name, a: money(monthly(a, pay)), b: money(monthly(b, pay)), gapNote },
      fallback: `The family keeps ${money(monthly(a, pay))} a month in ${a.name} and ${money(monthly(b, pay))} in ${b.name}.${gapNoteEn}` }
      : whyAheadCare
      ? { key: "places.pairCareMarketAndEnds",
        params: {
          first: a.name, second: b.name, monthlyA: money(monthly(a, pay)), monthlyB: money(monthly(b, pay)),
          a: money(expense(a)), b: money(expense(b)),
          billA: money(billA), billB: money(billB), capGapA: capGapA ? "yes" : "no", capGapB: capGapB ? "yes" : "no",
          taxNote, gapNote,
          firstEnd: renderMessage(endingWords(a), t), secondEnd: renderMessage(endingWords(b), t),
        },
        fallback: `${money(monthly(a, pay))}/mo in ${a.name} vs. ${money(monthly(b, pay))}/mo in ${b.name}. Child care after help is modeled at ${money(expense(a))}/mo in ${a.name} (of ${money(billA)} market rate${capGapA ? "; includes market-vs-cap gaps that participating providers cannot bill where rules bar balance-billing" : ""}) and ${money(expense(b))}/mo in ${b.name} (of ${money(billB)} market rate${capGapB ? "; includes market-vs-cap gaps that participating providers cannot bill where rules bar balance-billing" : ""}). Help ${endingWords(a).fallback} in ${a.name}; it ${endingWords(b).fallback} in ${b.name}.${taxNoteEn}${gapNoteEn}` }
      : { key: "places.pairEnds", params: { first: a.name, second: b.name, monthlyA: money(monthly(a, pay)), monthlyB: money(monthly(b, pay)), a: renderMessage(endingWords(a), t), b: renderMessage(endingWords(b), t), gapNote },
      fallback: `${money(monthly(a, pay))}/mo in ${a.name} vs. ${money(monthly(b, pay))}/mo in ${b.name}. In ${a.name}, child care help ${endingWords(a).fallback}. In ${b.name}, it ${endingWords(b).fallback}.${gapNoteEn}` },
  };
  return { finding, pairNotes: { whyAheadCare: null, changesOverAt } };
}

export function buildStoryViewModel(input: {
  curves: readonly EvaluatedStateCurve[]; selectedCodes: readonly string[]; familyId: string; raise?: PlacesRaiseRange;
  view?: "overview" | "profile";
  summaryMeta: Pick<SummaryJson, "generated" | "year" | "model">; canonicalHref: string; t?: BmTranslator;
}): StoryViewModel {
  const { curves, selectedCodes, familyId, summaryMeta, t } = input;
  if (curves.length === 0) throw new RangeError("A story needs at least one evaluated curve");
  const drops = new Map(curves.map(s => [s.code, stateDrops(s, familyId, t)]));
  const allStates = curves.map(c => record(c, drops.get(c.code)!)).sort((a, b) => a.name.localeCompare(b.name, "en"));
  const shown = [...new Set(selectedCodes)].flatMap(code => allStates.filter(s => s.code === code)).slice(0, 2);
  const mode = shown.length === 2 ? "pair" : shown.length === 1 ? "single" : "country";
  const chartAxisTop = Math.min(...(shown.length ? shown : allStates).map(s => s.axisTop));
  const noCare = allStates.every(s => s.help.endsAnnual === 0);
  const modeledStates = noCare ? allStates : allStates.filter(s => s.ccdfModelStatus !== "entry_only_model_gap");
  const entryGapCount = allStates.length - modeledStates.length;
  const count = (test: (s: StoryStateRecord) => boolean) => modeledStates.filter(test).length;
  const nationalCounts = {
    totalJurisdictions: allStates.length,
    modeledJurisdictions: modeledStates.length,
    entryGapCount,
    mostlyCoveredAtComparePay: count(s => s.help.coveredAtComparePay > 0.5),
    partlyCoveredAtComparePay: count(s => s.help.coveredAtComparePay > 0 && s.help.coveredAtComparePay <= 0.5),
    endedByComparePay: count(s => s.help.endsAnnual !== null && s.help.endsAnnual > 0 && s.help.endsAnnual <= STORY_COMPARE_PAY),
    stopsAllAtOnce: count(s => s.help.ending === "stops"),
    biggestDropFromCare: count(s => s.biggestDrop.isChildcare), cutOffSoonerCount: allStates.filter(s => s.help.cutOffSoonerAnnual !== null).length,
    over1000DropCount: count(s => s.biggestDrop.lossMonthly > 1000),
  };
  const raise = raisePlot(allStates, input.raise && validRaise(input.raise) && allStates.every(s => s.axisTop >= input.raise!.to)
    ? input.raise : DEFAULT_STORY_RAISE);
  const steps = shown.flatMap(s => {
    const selected = mode === "pair" ? [s.biggestDrop].filter(d => d.lossMonthly > 0)
      : drops.get(s.code)!.filter(d => pointAt(s, d.fromAnnual).netIncome - pointAt(s, d.toAnnual).netIncome >= 1000);
    return selected.map(d => ({ ...d, stateCode: s.code, stateName: s.name }));
  });
  const spousePay = archetypeSpousePay(archetypeById(familyId));
  const pair = mode === "pair" ? pairFacts(shown, chartAxisTop, spousePay, t) : null;
  const s = shown[0], pay = money(STORY_COMPARE_PAY);
  const singleCapOop = s && !noCare ? (() => {
    const pt = pointAt(s, STORY_COMPARE_PAY);
    const bill = perMonth(pt.childcareBill ?? 0);
    const care = perMonth(pt.programs.childcare ?? 0);
    const oop = perMonth((pt.childcareBill ?? 0) - (pt.programs.childcare ?? 0));
    return bill > 0 && care > 0 && oop > ((STORY_COMPARE_PAY + spousePay) / 12) * 0.1 ? oop : 0;
  })() : 0;
  const finding: StoryViewModel["finding"] = pair?.finding ?? {
    leadMonthly: 0, aheadCode: null, behindCode: null,
    title: noCare ? raise.title : s ? { key: "places.singleTitle", params: { state: s.name, ending: renderMessage(endingWords(s), t) },
      fallback: `In ${s.name}, child care help ${endingWords(s).fallback}.` }
      : { key: "places.countryTitle", params: { stops: nationalCounts.stopsAllAtOnce, total: nationalCounts.modeledJurisdictions },
      fallback: `In ${nationalCounts.stopsAllAtOnce} of ${nationalCounts.modeledJurisdictions} places, child care help ends in a sharp drop as pay rises.` },
    detail: s ? (singleCapOop > 0
      ? { key: "places.singleDetailCareCap", params: { pay, amount: money(monthly(s, STORY_COMPARE_PAY)), place: s.where, care: money(singleCapOop) },
        fallback: `At ${pay} a year, this family keeps ${money(monthly(s, STORY_COMPARE_PAY))} a month in ${s.where} (after ${money(singleCapOop)}/mo modeled child care; copay may be less).` }
      : { key: "places.singleDetail", params: { pay, amount: money(monthly(s, STORY_COMPARE_PAY)), place: s.where },
        fallback: `At ${pay} a year, this family keeps ${money(monthly(s, STORY_COMPARE_PAY))} a month in ${s.where}.` })
      : noCare ? raise.detail : { key: "places.countryDetail", params: { bigDropCount: nationalCounts.over1000DropCount, statesCount: Math.max(0, nationalCounts.modeledJurisdictions - (modeledStates.some(st => st.code === "DC") ? 1 : 0)), total: nationalCounts.modeledJurisdictions, gaps: entryGapCount },
      fallback: `${nationalCounts.over1000DropCount ? `In ${nationalCounts.over1000DropCount} of those ${nationalCounts.modeledJurisdictions}, a $1,000 yearly raise can cost over $1,000 a month. ` : ""}${entryGapCount ? `Covers ${Math.max(0, nationalCounts.modeledJurisdictions - (modeledStates.some(st => st.code === "DC") ? 1 : 0))} states and DC at continuing limits for already-enrolled families; NC* and WV* are shown at lower entry limits for new applicants. ` : ""}Many counties have waiting lists.` },
  };
  const rulesDate = summaryMeta.generated.slice(0, 10), modelVersion = summaryMeta.model?.version ?? null;
  const supplied = new URL(input.canonicalHref, "https://example.invalid");
  const path = buildPlacesHref({ states: shown.map(s => s.code), family: familyId, raise: raise.range, view: input.view ?? "overview" }, supplied.searchParams);
  const canonicalHref = /^https?:\/\//.test(input.canonicalHref) ? supplied.origin + path : path;
  const shape = archetypeById(familyId);
  const household = `${shape.married ? "Two adults" : "One adult"}${shape.childAges.length ? ` with children aged ${shape.childAges.join(", ")}` : " without children"}`;
  const assumed = noCare ? "No child care subsidy counted" : "Child care subsidy modeled under the published baseline";
  const citationText = `The Benefits Meter. ${finding.title.fallback} ${household}. ${assumed}. ${summaryMeta.year} rules as of ${rulesDate}. PolicyEngine US${modelVersion ? " " + modelVersion : ""}. ${canonicalHref}`;
  return { mode, familyId, shown, chartAxisTop, allStates, anchors: examples(allStates), nationalCounts, raise,
    steps, finding, pairNotes: pair?.pairNotes ?? null, provenance: { rulesDate, modelVersion, canonicalHref, citationText } };
}
