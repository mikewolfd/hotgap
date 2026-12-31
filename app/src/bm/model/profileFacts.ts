import {
  archetypeById, archetypeSpousePay, ccdfBarsBalanceBilling, childCoverageAt, evidenceBadge, fpl2026, fullTimeEarningsAt, heldByAdults,
  householdSize, hoursPerWeekAt, minWageFor, povertyRoad, PROGRAM_END_MIN, stateEmpiricalFor,
  type CurvePoint, type EmpiricalDatum, type ReachSummaryCell,
} from "@hotgap/core";
import en from "../../i18n/en.json" with { type: "json" };
import { english, lastIndexMatching, money } from "./index.js";
import { careAtPay, creditsOf, marketTuition, monthlyDelta, perMonth, totalCredits } from "./receipt.js";
import { formatOfADollar, stateDrops, type StateBiggestDrop } from "./storyFacts.js";
import type { EvidenceStatus, StateEmpiricalRecord } from "@hotgap/core";
import type { BmMessage, BmTranslator } from "./index.js";
import type { EvaluatedStateCurve } from "./storyFacts.js";

export type ProfileQuestionId =
  | "enough_to_live_on"
  | "what_help_adds"
  | "better_off_with_more_pay"
  | "how_help_ends"
  | "who_actually_gets_it"
  | "how_many_families_touched"
  | "who_can_change_and_cost";

export type ProfileHelpKind = "care" | "food" | "credits" | "cash";

export interface ProfileSourceCitation {
  label: string;
  url: string;
  vintage?: string;
}

export interface ProfileBarRow {
  label: string;
  sublabel?: string;
  status?: EvidenceStatus;
  badgeText?: ProfileQuestionCard["badgeText"];
  segments: readonly (readonly [number, number, "care" | "food" | "credits" | "cash" | "good" | "drop" | "muted" | "ink"])[];
  marker?: number;
  amountText: string;
  strong?: boolean;
}

export interface ProfileCallout {
  title: BmMessage;
  label: string;
  amountText: string;
  sublabel?: string;
  countText?: string;
  countVintage?: string;
}

export interface ProfileQuestionCard {
  id: ProfileQuestionId;
  question: BmMessage;
  status: EvidenceStatus;
  badgeKey?: "known" | "partial" | "notYet" | "sampleTooSmall";
  badgeText: "We know" | "Partly" | "Not yet" | "Sample too small";
  answer: BmMessage | null;
  answerDetail?: BmMessage | null;
  phaseItems?: readonly BmMessage[];
  phaseHasMarketplace?: boolean;
  rows: readonly ProfileBarRow[];
  callout?: ProfileCallout | null;
  notes: readonly BmMessage[];
  missingNotes: readonly BmMessage[];
  whyNamed: BmMessage | null;
  citations: readonly ProfileSourceCitation[];
  wide: boolean;
}

export interface StateProfileViewModel {
  code: string;
  stateName: string;
  countyName: string;
  familyId: string;
  familySize: number;
  hasKids: boolean;
  spousePay: number;
  reach: ReachSummaryCell | null;
  fplAnnual: number;
  lineAnnual: number;
  twiceAnnual: number;
  axisTop: number;
  monthlyRent: number;
  hasCareCapGap: boolean;
  careNote: BmMessage | null;
  hasBhp: boolean;
  abawdNote: BmMessage | null;
  ccdfModelStatus: EvaluatedStateCurve["ccdfModelStatus"];

  lead: {
    kind: "drop" | "later" | "climb";
    title: BmMessage;
    summary: BmMessage;
    why: BmMessage | null;
    whySecondary?: BmMessage | null;
    careHoursNote?: BmMessage | null;
  };

  figure: {
    keptSeries: readonly { annualPay: number; monthly: number }[];
    stackedHelp: readonly { kind: ProfileHelpKind; series: readonly { annualPay: number; bottom: number; top: number }[] }[];
    coverageRanges: readonly { label: string; fromAnnual: number; toAnnual: number; lastsPastAxis: boolean }[];
    acaGaps: readonly { fromAnnual: number; toAnnual: number; startsAnnual: number; returned: boolean; exitKind: "single" | "partial" | "more" | "all" }[];
    marks: readonly { index: number; toAnnual: number; lossMonthly: number; causeText: string }[];
  };

  questions: readonly [
    ProfileQuestionCard,
    ProfileQuestionCard,
    ProfileQuestionCard,
    ProfileQuestionCard,
    ProfileQuestionCard,
    ProfileQuestionCard,
    ProfileQuestionCard,
  ];

  provenance: {
    rulesDate: string;
    modelVersion: string | null;
    reachVintage: string | null;
  };
}

const kinds: ProfileHelpKind[] = ["care", "food", "credits", "cash"];
function helpLabel(kind: ProfileHelpKind, t?: BmTranslator) {
  return t?.("profile." + kind) ?? {
    care: "Child care help", food: "Food help", credits: "Refundable tax credits", cash: "Other cash help",
  }[kind];
}

function help(p: CurvePoint, kind: ProfileHelpKind): number {
  const b = p.programs;
  switch (kind) {
    case "care": return b.childcare ?? 0;
    case "food": return (b.snap ?? 0) + (b.schoolmeals ?? 0) + (b.wic ?? 0);
    case "credits": return totalCredits(creditsOf(p));
    case "cash": return (b.tanf ?? 0) + (b.housing ?? 0) + (b.ssi ?? 0) + (b.headstart ?? 0) + (b.liheap ?? 0) + (p.otherBenefits ?? 0);
  }
}

const questions = [
  ["enough_to_live_on", "enough", "Is it enough to live on?"],
  ["what_help_adds", "adds", "What does the help add?"],
  ["better_off_with_more_pay", "climb", "Does more pay leave them better off?"],
  ["how_help_ends", "ends", "How does the help end?"],
  ["who_actually_gets_it", "reach", "Who actually gets it?"],
  ["how_many_families_touched", "affected", "How many families does this touch?"],
  ["who_can_change_and_cost", "who", "Who sets these rules?"],
] as const;

function card(index: number, status: EvidenceStatus, rows: ProfileBarRow[], details: Partial<ProfileQuestionCard> = {}): ProfileQuestionCard {
  const [id, key, fallback] = questions[index];
  return {
    id, question: { key: "profile.questions." + key, fallback }, status, badgeText: evidenceBadge(status),
    answer: null, rows, notes: [], missingNotes: [], whyNamed: null, citations: [], wide: index >= 4, ...details,
  };
}

type Tone = ProfileBarRow["segments"][number][2];
const textRow = (label: string, amountText: string, sublabel?: string): ProfileBarRow =>
  ({ label, amountText, segments: [], sublabel });
const bar = (value: number, maximum: number, tone: Tone): ProfileBarRow["segments"] =>
  value && maximum ? [[0, Math.min(100, Math.abs(value / maximum) * 100), tone]] : [];
const count = (n: number) => n.toLocaleString("en-US");
const percent = (n: number) => +n.toFixed(1) + "%";
const missing = (key: string, fallback: string): BmMessage => ({ key: "profile." + key, fallback });

function sources(...items: (Pick<EmpiricalDatum<number>, "sourceName" | "sourceUrl" | "vintage"> | null | undefined)[]) {
  return items.flatMap(d => d?.sourceName && d.sourceUrl
    ? [{ label: d.sourceName, url: d.sourceUrl, vintage: d.vintage ?? undefined }] : []);
}

function participation(code: string, empirical: StateEmpiricalRecord | null, t?: BmTranslator): ProfileQuestionCard {
  const rows: ProfileBarRow[] = [], missingNotes: BmMessage[] = [];
  const co = code === "CO" ? empirical : null;
  function rate(key: string, fallback: string, d: EmpiricalDatum<number> | undefined, tone: Tone, extra = "") {
    const label = t?.("profile." + key) ?? fallback;
    const status = d?.status ?? "not_yet";
    const badgeText = evidenceBadge(status);
    if (d?.value == null || status === "not_yet") {
      rows.push({ ...textRow(label, badgeText), status, badgeText });
      missingNotes.push(missing(key, fallback));
    } else {
      rows.push({ label, status, badgeText, amountText: percent(d.value), segments: bar(d.value, 100, tone),
        sublabel: [d.vintage, extra].filter(Boolean).join(" · ") });
    }
  }
  rate("eitc", "Federal earned income tax credit (EITC)", empirical?.eitcParticipation, "credits", t?.("profile.claim") ?? "Share of qualifying taxpayers who claim it");
  const snap = empirical?.snapTakeUp;
  const bounds = snap?.confidenceInterval90;
  rate("snap", "Food assistance (SNAP)", snap, "food", bounds ? t?.("profile.range", { low: percent(bounds[0]), high: percent(bounds[1]) }) ?? `90% range ${bounds[0]}% to ${bounds[1]}%` : "");
  const care = co?.ccdfTakeUp;
  rate("childAssistance", "Child care assistance", care, "care", care?.childrenServed && care.incomeEligibleChildren
    ? t?.("profile.served", { served: count(care.childrenServed), eligible: count(care.incomeEligibleChildren) })
      ?? `${count(care.childrenServed)} children served out of ${count(care.incomeEligibleChildren)} meeting the income test` : "");
  const cost = co?.ccdfWaitlistCost;
  const hasWaitlistCost = cost?.value != null;
  if (co?.ccdfWaitlist.value != null && !hasWaitlistCost) rows.push(textRow(t?.("profile.waiting") ?? "Children waiting or affected by a freeze",
    count(co.ccdfWaitlist.value), co.ccdfWaitlist.vintage ?? undefined));
  const callout: ProfileCallout | null = hasWaitlistCost ? {
    title: { key: "profile.waitlistCostTitle", fallback: "Reported cost to clear existing child care waitlist" },
    label: t?.("profile.cost") ?? "Estimated cost to serve children waiting or affected by a freeze",
    amountText: money(cost.value!),
    sublabel: cost.vintage ?? undefined,
    ...(co?.ccdfWaitlist.value != null ? {
      countText: count(co.ccdfWaitlist.value),
      countVintage: co.ccdfWaitlist.vintage ?? undefined,
    } : {}),
  } : null;
  const isDc = code === "DC";
  const notes: BmMessage[] = [
    {
      key: isDc ? "profile.participationScopeDc" : "profile.participationScope",
      fallback: isDc
        ? "District-wide participation across all qualifying households (not specific to this family shape)."
        : "Statewide participation across all qualifying households (not specific to this family shape).",
    },
  ];
  if (snap?.value === 100) notes.push({ key: "profile.snapCapNote",
    fallback: "USDA caps SNAP participation estimates at 100%, so 100% does not mean every qualifying person is enrolled." });
  if (care?.value != null && care.status !== "not_yet") {
    notes.push({ key: "profile.ccdfDenomNote",
      fallback: "Child care share divides children served by all children meeting the income limit, including families who do not need paid care." });
  } else {
    notes.push({ key: "profile.ccdfBudgetCapNote",
      fallback: "Unlike SNAP and EITC, child care assistance is capped by annual budgets rather than guaranteed to every qualifying family; most qualifying families nationwide do not receive a slot." });
  }
  return card(4, rows.some(row => row.status && row.status !== "not_yet") ? "partial" : "not_yet", rows, {
    callout, notes, missingNotes, citations: sources(empirical?.eitcParticipation, snap, care, co?.ccdfWaitlist, cost),
  });
}

function reachCard(curve: EvaluatedStateCurve, familyId: string, cell: ReachSummaryCell | null,
  empirical: StateEmpiricalRecord | null, t?: BmTranslator): ProfileQuestionCard {
  const family = archetypeById(familyId);
  const married = family.married ? "yes" : "no";
  const kids = family.childAges.length;
  const shapeEn = `${family.married ? "Working-age married-couple households" : "Working-age single-adult households"}${
    kids === 0 ? " (no children under 18)" : kids === 1 ? " with 1 child under 18 (any age)" : ` with ${kids} children under 18 (any ages)`
  }`;
  const shapeEnLower = shapeEn.replace(/^Working-age/, "working-age");
  const shapeLabel = t?.("profile.householdsShape", { married, kids }) ?? shapeEn;
  const shapeLabelLower = t?.("profile.householdsShapeLower", { married, kids }) ?? shapeEnLower;
  const isDc = curve.code === "DC";
  if (!cell || cell.status === "suppressed" || cell.households === null) {
    const suppressed = cell?.status === "suppressed" || empirical?.reach.suppressedCells.includes(familyId);
    return card(5, "not_yet", [], {
      ...(suppressed ? { badgeKey: "sampleTooSmall", badgeText: "Sample too small" } : {}),
      citations: sources(cell),
      missingNotes: [suppressed ? { key: "profile.suppressedCell", params: { shape: shapeLabelLower, state: curve.name },
        fallback: `Small sample in Census records for ${shapeEnLower} in ${curve.name} (2024 ACS); kept blank rather than printing zero.` }
        : missing("census", "A Census count for this family shape.")],
    });
  }
  const rows = [textRow(shapeLabel, count(cell.households), cell.vintage ?? undefined)];
  const notes: BmMessage[] = [];
  if (cell.n !== null) {
    notes.push({ key: "profile.recordsNote", params: { count: count(cell.n) },
      fallback: `Based on ${count(cell.n)} Census survey records.` });
  }
  if (cell.medianEarnings !== null) {
    const band = cell.medianBounds90;
    rows.push(textRow(t?.("profile.median") ?? "Median annual earnings", money(cell.medianEarnings),
      band ? t?.("profile.range", { low: money(band[0]), high: money(band[1]) }) ?? `90% range ${money(band[0])} to ${money(band[1])}` : undefined));
    if (cell.medianMoe90 !== null && !band) {
      const moe = money(cell.medianMoe90);
      notes.push({ key: "profile.moeBand", params: { moe }, fallback: `90% margin of error: plus or minus ${moe}.` });
    } else if (cell.medianMoe90 === null && !band && cell.seZero) {
      notes.push({ key: "profile.seZeroNote",
        fallback: "Survey replicate variance is zero in this sample cell, so the margin of error around the median could not be measured." });
    }
  }
  const below = familyId === "single-2" ? empirical?.reach.single2Below200Fpl : null;
  if (below?.value != null && below.threshold.value !== null) {
    const span = below.sensitivityRange;
    rows.push(textRow(t?.("profile.shareBelow", { amount: money(below.threshold.value) }) ?? `Share earning below ${money(below.threshold.value)} (2× poverty line)`, percent(below.value),
      span ? t?.("profile.sensitivity", { low: percent(span[0]), high: percent(span[1]) }) ?? `Conservative survey-margin bound (from Census percentiles): ${percent(span[0])} to ${percent(span[1])}` : undefined));
  }
  const hasKids = kids > 0;
  notes.push({
    key: hasKids ? "profile.reachScopeKids" : "profile.reachScopeNoKids",
    fallback: hasKids
      ? "Counts working-age households (18–64) matching adult and child count (children of any age under 18); 2024 ACS earnings adjusted to 2026 dollars."
      : "Counts working-age households (18–64) matching adult count; 2024 ACS earnings adjusted to 2026 dollars.",
  });
  return card(5, cell.status, rows, { notes, citations: sources(cell, below?.threshold),
    missingNotes: [missing(isDc ? "affectedGapDc" : "affectedGap", isDc
      ? "Census counts show households of this shape in the District, not how many currently receive benefits or hit a drop."
      : "Census counts show households of this shape in the state, not how many currently receive benefits or hit a drop.")] });
}

const BHP_FALLBACK: Record<string, string> = en.bm.profile.bhp;

const isBhpPoint = (p: CurvePoint) =>
  heldByAdults(p, "medicaid") <= PROGRAM_END_MIN &&
  (p.programs.aca ?? 0) <= PROGRAM_END_MIN &&
  (p.medicalOOP ?? 0) <= PROGRAM_END_MIN &&
  !p.coverageGap;

const coverage = (code: string, t?: BmTranslator) => [
  { id: "adults" as const, label: t?.("profile.adults") ?? "Adults' Medicaid", has: (p: CurvePoint) => heldByAdults(p, "medicaid") > PROGRAM_END_MIN },
  ...(code in BHP_FALLBACK ? [{
    id: "bhp" as const,
    label: t?.("profile.bhp." + code) ?? BHP_FALLBACK[code],
    has: isBhpPoint,
  }] : []),
  { id: "kids" as const, label: t?.("profile.kids") ?? "Children's coverage", has: (p: CurvePoint) => childCoverageAt(p) > PROGRAM_END_MIN },
  { id: "premiums" as const, label: t?.("profile.premiums") ?? "Help with premiums", has: (p: CurvePoint) => (p.programs.aca ?? 0) > PROGRAM_END_MIN },
];

function figureFor(curve: EvaluatedStateCurve, marked: StateBiggestDrop[], childCount: number, t?: BmTranslator): StateProfileViewModel["figure"] {
  const { points, axisTop, code } = curve;
  const floor = points.map(() => 0);
  const stackedHelp = kinds.map(kind => ({
    kind, series: points.map((p, i) => {
      const bottom = floor[i];
      floor[i] += perMonth(help(p, kind));
      return { annualPay: p.earnings, bottom, top: floor[i] };
    }),
  }));
  const coverageRanges: StateProfileViewModel["figure"]["coverageRanges"][number][] = [];
  for (const { id, label, has } of coverage(code, t)) {
    const spans: { fromAnnual: number; toAnnual: number; lastsPastAxis: boolean }[] = [];
    let start: number | null = null;
    points.forEach((p, i) => {
      if (!has(p)) return;
      start ??= p.earnings;
      if (i === points.length - 1 || !has(points[i + 1])) {
        spans.push({ fromAnnual: start, toAnnual: p.earnings, lastsPastAxis: p.earnings === axisTop });
        start = null;
      }
    });
    spans.forEach((span, idx) => {
      const spanLabel = id === "premiums" && spans.length > 1
        ? (idx === 0 ? t?.("profile.adultPremiums") ?? "Help with adult Marketplace premiums (APTC)"
          : t?.("profile.familyPremiums") ?? "Help with family Marketplace premiums (APTC)")
        : label;
      coverageRanges.push({ label: spanLabel, ...span });
    });
  }
  const acaGaps: StateProfileViewModel["figure"]["acaGaps"][number][] = [];
  const adultPublic = (p: CurvePoint) => heldByAdults(p, "medicaid") > PROGRAM_END_MIN || (code in BHP_FALLBACK && isBhpPoint(p));
  const unsubsidizedGap = (p: CurvePoint) =>
    (p.programs.aca ?? 0) <= PROGRAM_END_MIN && (p.medicalOOP ?? 0) > PROGRAM_END_MIN && !adultPublic(p) && !p.coverageGap;
  const benchmark = (p: CurvePoint) => (p.programs.aca ?? 0) + (p.medicalOOP ?? 0);
  for (let i = 1; i < points.length; i++) {
    if ((points[i].programs.aca ?? 0) > PROGRAM_END_MIN && unsubsidizedGap(points[i - 1]) &&
        childCoverageAt(points[i]) < childCoverageAt(points[i - 1]) - PROGRAM_END_MIN) {
      let g = i - 1;
      while (g > 0 && unsubsidizedGap(points[g - 1])) g--;
      const returned = points.slice(0, g).some(p => (p.programs.aca ?? 0) > PROGRAM_END_MIN);
      const hadChildOnMarketBefore = points.slice(1, g + 1).some((p, k) =>
        !adultPublic(points[k]) &&
        (p.childPrograms?.chip ?? 0) <= (points[k].childPrograms?.chip ?? 0) + PROGRAM_END_MIN &&
        childCoverageAt(p) < childCoverageAt(points[k]) - PROGRAM_END_MIN &&
        benchmark(p) > benchmark(points[k]) + 500);
      const stillCovered = childCoverageAt(points[i]) > PROGRAM_END_MIN;
      const exitKind = hadChildOnMarketBefore ? "more" : childCount === 1 ? "single" : stillCovered ? "partial" : "all";
      acaGaps.push({ fromAnnual: points[g].earnings, toAnnual: points[i - 1].earnings, startsAnnual: points[i].earnings, returned, exitKind });
    }
  }
  return {
    keptSeries: points.map(p => ({ annualPay: p.earnings, monthly: perMonth(p.netIncome) })), stackedHelp, coverageRanges, acaGaps,
    marks: marked.map((d, i) => ({ index: i + 1, toAnnual: d.toAnnual, lossMonthly: d.lossMonthly, causeText: d.causeLabel })),
  };
}

function decisions(curve: EvaluatedStateCurve, _empirical: StateEmpiricalRecord | null, familyId: string, t?: BmTranslator): ProfileQuestionCard {
  const { points, code } = curve;
  const family = archetypeById(familyId);
  const hasKids = family.childAges.length > 0;
  const rows: ProfileBarRow[] = [];
  const compactK = (n: number) => `$${Math.round(n / 1000)}k`;
  function add(label: string, who: string, has: (p: CurvePoint) => boolean, gapMode: "none" | "pre" | "post" = "none",
    opts: { adultOnlyInternalGap?: boolean; nonRefundableCtcPhaseout?: string | null } = {}) {
    const first = points.findIndex(has);
    const last = lastIndexMatching(points, has);
    if (last < 0) return;
    const covGaps: { from: number; to: number }[] = [];
    if (gapMode === "pre" && first > 0) {
      let gapStart: number | null = null;
      let gapEnd: number | null = null;
      for (let i = 0; i < first; i++) {
        if (points[i].coverageGap) {
          if (gapStart === null) gapStart = points[i].earnings;
          gapEnd = points[i].earnings;
        } else if (gapStart !== null && gapEnd !== null) {
          covGaps.push({ from: gapStart, to: gapEnd });
          gapStart = gapEnd = null;
        }
      }
      if (gapStart !== null && gapEnd !== null) covGaps.push({ from: gapStart, to: gapEnd });
    } else if (gapMode === "post" && last + 1 < points.length) {
      let gapStart: number | null = null;
      let gapEnd: number | null = null;
      for (let i = last + 1; i < points.length; i++) {
        if (points[i].coverageGap) {
          if (gapStart === null) gapStart = points[i].earnings;
          gapEnd = points[i].earnings;
        } else if (gapStart !== null && gapEnd !== null) {
          covGaps.push({ from: gapStart, to: gapEnd });
          gapStart = gapEnd = null;
        }
      }
      if (gapStart !== null && gapEnd !== null) covGaps.push({ from: gapStart, to: gapEnd });
    }
    const gaps: { from: number; to: number; kidsCovered: boolean }[] = [];
    if (first >= 0 && last > first) {
      let gapStart: number | null = null;
      let gapEnd: number | null = null;
      let allKidsCovered = true;
      for (let i = first + 1; i < last; i++) {
        if (!has(points[i])) {
          if (gapStart === null) { gapStart = points[i].earnings; allKidsCovered = true; }
          gapEnd = points[i].earnings;
          if (childCoverageAt(points[i]) <= PROGRAM_END_MIN) allKidsCovered = false;
        } else if (gapStart !== null && gapEnd !== null) {
          gaps.push({ from: gapStart, to: gapEnd, kidsCovered: allKidsCovered });
          gapStart = gapEnd = null;
        }
      }
      if (gapStart !== null && gapEnd !== null) gaps.push({ from: gapStart, to: gapEnd, kidsCovered: allKidsCovered });
    }
    const fmtSpan = (g: { from: number; to: number }) => g.from === g.to ? compactK(g.from) : `${compactK(g.from)}–${compactK(g.to)}`;
    const preGapText = covGaps.map(fmtSpan).join(", ");
    const gapsText = gaps.map(fmtSpan).join(", ");
    const adultOnlyGap = !!opts.adultOnlyInternalGap && hasKids && gaps.length > 0 && gaps.every(g => g.kidsCovered);
    const nextPoint = points[last + 1];
    let value: string;
    if (nextPoint) {
      const end = money(nextPoint.earnings);
      if (opts.nonRefundableCtcPhaseout) {
        value = t?.("profile.nonRefundableCtcEnd", { end, phaseout: opts.nonRefundableCtcPhaseout })
          ?? `${end} (refundable part; non-refundable Child Tax Credit continues in taxes to ${opts.nonRefundableCtcPhaseout})`;
      } else {
        value = preGapText && gapsText
          ? (t?.("profile.coverageGapEndAlso", { end, gap: preGapText, gaps: gapsText }) ?? `${end} (coverage gap ${preGapText}; also ${gapsText})`)
          : preGapText
          ? (t?.("profile.coverageGapEnd", { end, gap: preGapText }) ?? `${end} (coverage gap ${preGapText})`)
          : gapsText
          ? (t?.(adultOnlyGap ? "profile.alsoGapAdult" : "profile.alsoGap", { end, gaps: gapsText }) ?? (adultOnlyGap ? `${end} (also ${gapsText}, adult-only plan)` : `${end} (also ${gapsText})`))
          : end;
      }
    } else {
      const top = money(curve.axisTop);
      value = preGapText && gapsText
        ? (t?.("profile.coverageGapAboveAxisAlso", { axisTop: top, gap: preGapText, gaps: gapsText }) ?? `Above ${top} (top of chart; coverage gap ${preGapText}; also ${gapsText})`)
        : preGapText
        ? (t?.("profile.coverageGapAboveAxis", { axisTop: top, gap: preGapText }) ?? `Above ${top} (top of chart; coverage gap ${preGapText})`)
        : gapsText
        ? (t?.(adultOnlyGap ? "profile.aboveAxisAlsoAdult" : "profile.aboveAxisAlso", { axisTop: top, gaps: gapsText }) ?? (adultOnlyGap ? `Above ${top} (top of chart; also ${gapsText}, adult-only plan)` : `Above ${top} (top of chart; also ${gapsText})`))
        : (t?.("profile.aboveAxis", { axisTop: top }) ?? `Above ${top} (top of chart)`);
    }
    rows.push(textRow(label, value, who));
  }
  const isDc = code === "DC";
  const lastMeals = points[points.length - 1].programs.schoolmeals ?? 0;
  const peakMeals = Math.max(0, ...points.map(p => p.programs.schoolmeals ?? 0));
  const universalFullMeals = lastMeals > 0 && lastMeals >= peakMeals * 0.9;
  const universalBreakfastOnly = lastMeals > 0 && lastMeals < peakMeals * 0.9;
  const hasStateCredits = points.some(p => (p.taxes ? p.taxes.stateRefundableCredits + p.taxes.localRefundableCredits : p.stateCredits ?? 0) > 0);
  const nonRefundableCtcPhaseout = hasKids && (points[points.length - 1].totalCtc ?? 0) > 0
    ? (family.married ? "$400k" : "$200k")
    : null;
  add(helpLabel("care", t), t?.(isDc ? "profile.dcLimits" : "profile.stateLimits") ?? (isDc ? "District rules within federal limits" : "State rules within federal limits"), p => (p.programs.childcare ?? 0) > 0);
  add(t?.("profile.foodMoney") ?? "Food money (SNAP)", t?.(isDc ? "profile.dcAgencies" : "profile.agencies") ?? (isDc ? "Congress and District agencies" : "Congress and state agencies"), p => p.programs.snap > 0);
  if (universalBreakfastOnly) {
    const lunchEndPt = points.find(p => (p.programs.schoolmeals ?? 0) <= lastMeals + 1);
    const lunchEnd = money(lunchEndPt?.earnings ?? curve.axisTop);
    const axisTop = money(curve.axisTop);
    const who = t?.(isDc ? "profile.dcLegislatures" : "profile.stateLaw") ?? (isDc ? "Congress and DC Council" : "Congress and state law");
    const val = t?.("profile.schoolMealsBreakfastOnly", { lunchEnd, axisTop })
      ?? `${lunchEnd} (free/reduced lunch; universal breakfast above ${axisTop})`;
    rows.push(textRow(t?.("receipt.rows.schoolmeals") ?? "School meals", val, who));
  } else {
    add(
      t?.("receipt.rows.schoolmeals") ?? "School meals",
      universalFullMeals
        ? (t?.(isDc ? "profile.dcLegislatures" : "profile.stateLaw") ?? (isDc ? "Congress and DC Council" : "Congress and state law"))
        : (t?.(isDc ? "profile.dcAgencies" : "profile.agencies") ?? (isDc ? "Congress and District agencies" : "Congress and state agencies")),
      p => p.programs.schoolmeals > 0,
    );
  }
  add(t?.("receipt.rows.wic") ?? "WIC", t?.(isDc ? "profile.dcAgencies" : "profile.agencies") ?? (isDc ? "Congress and District agencies" : "Congress and state agencies"), p => (p.programs.wic ?? 0) > 0);
  add(
    helpLabel("credits", t),
    !hasStateCredits
      ? (t?.("profile.federalLaw") ?? "Federal law (Congress)")
      : (t?.(isDc ? "profile.dcLegislatures" : "profile.legislature") ?? (isDc ? "Congress and DC Council" : "Congress and state legislature")),
    p => help(p, "credits") > 0,
    "none",
    { nonRefundableCtcPhaseout },
  );
  add(t?.("profile.assistance") ?? "Cash assistance", t?.(isDc ? "profile.dcFunding" : "profile.funding") ?? (isDc ? "District rules with federal funding" : "State rules with federal funding"), p => p.programs.tanf > 0);
  for (const { id, label, has } of coverage(code, t)) {
    const who = id === "premiums"
      ? (t?.("profile.federalLaw") ?? "Federal law (Congress)")
      : (t?.(isDc ? "profile.dcFederal" : "profile.federal") ?? (isDc ? "District and federal rules" : "State and federal rules"));
    add(label, who, has, id === "premiums" ? "pre" : id === "adults" ? "post" : "none", { adultOnlyInternalGap: id === "premiums" });
  }
  return card(6, "partial", rows, {
    missingNotes: [missing(isDc ? "dcCostGap" : "costGap", isDc
      ? "Estimating the fiscal cost of changing these cutoffs across the District is outside this model."
      : "Estimating the fiscal cost of changing these cutoffs statewide is outside this model.")] });
}

export function buildStateProfileViewModel(input: {
  curve: EvaluatedStateCurve; familyId: string; monthlyRent: number; empirical?: StateEmpiricalRecord | null;
  rulesMeta: { date: string; version: string | null }; t?: BmTranslator;
}): StateProfileViewModel {
  const { curve, familyId, monthlyRent, rulesMeta, t } = input;
  const { code, name, countyName, axisTop, points, step, ccdfModelStatus } = curve;
  const supplied = input.empirical === undefined ? stateEmpiricalFor(code) : input.empirical;
  const empirical = supplied?.state === code ? supplied : null;
  const reach = empirical?.reach.cells[familyId] ?? null;
  const family = archetypeById(familyId);
  const familySize = householdSize(family);
  const hasKids = family.childAges.length > 0;
  const who = hasKids ? "family" : "household";
  const whoWord = hasKids ? "this family" : "this household";
  const theWhoWord = hasKids ? "the family" : "this household";
  const spousePay = archetypeSpousePay(family);
  const fplAnnual = fpl2026(code, familySize);
  if (!points.length || !(step > 0)) throw new RangeError("A profile needs a nonempty pay range with a positive step");
  const at = (pay: number) => {
    const index = Math.round((pay - points[0].earnings) / step);
    return points[Math.max(0, Math.min(points.length - 1, index))];
  };
  const road = 2 * fplAnnual - spousePay >= points[0].earnings
    ? povertyRoad(
      { state: code, married: family.married, childAges: family.childAges, spouseAnnualEarnings: spousePay },
      points as CurvePoint[],
    )
    : null;
  const lo = road ? at(road.lo) : at(Math.max(points[0].earnings, fplAnnual - spousePay));
  const hi = road ? at(road.hi) : at(Math.max(points[0].earnings, 2 * fplAnnual - spousePay));
  const lineAnnual = lo.earnings, twiceAnnual = hi.earnings;
  const kept = (p: CurvePoint) => perMonth(p.netIncome);
  const gain = monthlyDelta(lo.netIncome, hi.netIncome), extra = monthlyDelta(lineAnnual, twiceAnnual);
  const share = hi === lo ? null : (hi.netIncome - lo.netIncome) / (twiceAnnual - lineAnnual);
  const drops = stateDrops(curve, familyId, t).filter(d => d.lossMonthly >= 100);
  const largest = (list: StateBiggestDrop[]) => [...list].sort((a, b) => b.lossMonthly - a.lossMonthly)[0];
  const onWay = largest(drops.filter(d => d.toAnnual > lineAnnual && d.toAnnual <= twiceAnnual));
  const later = largest(drops.filter(d => d.toAnnual > twiceAnnual));
  const marked = drops.length <= 4 ? drops : [onWay, later].filter(Boolean);
  const main = onWay?.lossMonthly >= 500 ? onWay : share !== null && share >= 0.2 && later?.lossMonthly >= 500 ? later : null;
  const kind = main ? main === onWay ? "drop" : "later" : "climb";
  const range = `from ${money(lineAnnual)} to ${money(twiceAnnual)} a year`;
  const change = gain ? `${money(Math.abs(gain))} ${gain < 0 ? "less" : "more"}` : "the same amount";
  const noComparison = { key: "profile.narrow", fallback: "This pay range is too narrow to compare earnings at the poverty line with twice that amount." };
  const localizedChange = gain ? t?.(gain < 0 ? "places.less" : "places.more", { amount: money(Math.abs(gain)) })
    : t?.("places.noChange");
  const rise = { from: money(lineAnnual), to: money(twiceAnnual), change: localizedChange ?? change };
  const household = `a household of ${familySize} in ${countyName}`;
  const nearPovertyLine = Math.abs(lineAnnual + spousePay - fplAnnual) <= step / 2;
  const startingPay = nearPovertyLine ? "Near the poverty line" : `At ${money(lineAnnual)} a year`;
  const start = (nearPovertyLine ? t?.("profile.near") : t?.("profile.at", { pay: money(lineAnnual) })) ?? startingPay;
  // Use the two displayed rows. The provider's bill already excludes any
  // amount it cannot charge, so the subsidy is the only help to subtract.
  const careBillIncrease = monthlyDelta(lo.childcareBill ?? 0, hi.childcareBill ?? 0);
  const careHelpDelta = monthlyDelta(help(lo, "care"), help(hi, "care"));
  // A different cap at the same hours is not a change in care hours.
  const moreCare = careBillIncrease > 0 && monthlyDelta(marketTuition(lo), marketTuition(hi)) > 0;
  const netCareIncrease = Math.max(0, careBillIncrease - Math.max(0, careHelpDelta));
  const minWage = minWageFor(code);
  const rampFromHours = minWage && lineAnnual > 0 && lineAnnual < fullTimeEarningsAt(minWage)
    ? Math.max(1, Math.min(39, Math.round(hoursPerWeekAt(lineAnnual, minWage))))
    : null;
  const wageLabel = minWage ? "$" + minWage.toFixed(2).replace(/\.00$/, "") : "";
  const fullTimeAnnual = minWage ? Math.round(fullTimeEarningsAt(minWage)) : 0;
  const topWageLabel = "$" + (twiceAnnual / 2080).toFixed(2).replace(/\.00$/, "");
  const risesAboveMin = minWage && twiceAnnual > fullTimeAnnual + 500 ? "yes" : "no";
  const lead: StateProfileViewModel["lead"] = {
    kind,
    title: main ? { key: "profile.dropLead", params: { state: name, pay: money(main.toAnnual), loss: money(main.lossMonthly), who },
      fallback: `In ${name}, a raise to ${money(main.toAnnual)} a year costs ${whoWord} ${money(main.lossMonthly)} a month.` }
      : share === null ? { key: "places.singleDetail", params: { pay: money(lineAnnual), amount: money(kept(lo)), place: name },
        fallback: `At ${money(lineAnnual)} a year, ${whoWord} keeps ${money(kept(lo))} a month in ${name}.` }
      : { key: "profile.riseLead", params: { state: name, ...rise, who },
        fallback: `In ${name}, ${whoWord} keeps ${change} each month as pay rises ${range}.` },
    summary: !main && share !== null
      ? { key: "profile.povertyClimb",
        params: { dir: Math.round(share * 100) < 0 ? "loss" : "gain", amount: formatOfADollar(Math.abs(share)), who, county: countyName, fpl: money(fplAnnual), twice: money(2 * fplAnnual) },
        fallback: `For each extra dollar of pay, ${theWhoWord} ${Math.round(share * 100) < 0 ? "loses" : "keeps"} ${formatOfADollar(Math.abs(share))} (roughly from the 2026 poverty line of ${money(fplAnnual)} to twice that, ${money(2 * fplAnnual)}, modeled for ${countyName}).` }
      : { key: "profile.poverty", params: { size: familySize, county: countyName, amount: money(fplAnnual), twice: money(2 * fplAnnual) },
        fallback: `Modeled for ${countyName}. The 2026 federal poverty line for a household of ${familySize} is ${money(fplAnnual)} a year (twice that is ${money(2 * fplAnnual)}).` },
    why: main?.causeMessage ?? (share === null ? noComparison : null),
    whySecondary: main?.secondaryCauseMessage ?? null,
    careHoursNote: !main && share !== null && moreCare && netCareIncrease >= 100
      ? (careHelpDelta < 0
        ? (rampFromHours !== null
          ? { key: "profile.heroCareHoursGrossNoteWage", params: { amount: money(careBillIncrease), fromHours: rampFromHours, state: name, wage: wageLabel, fullTimePay: money(fullTimeAnnual), topWage: topWageLabel, risesAboveMin },
            fallback: `Assumes work rises from about ${rampFromHours} to 40 hours/week at ${name}'s ${wageLabel}/hr minimum wage (to ${money(fullTimeAnnual)}/yr, adding ${money(careBillIncrease)}/mo in prorated child care costs)${risesAboveMin === "yes" ? `; then hourly pay rises to ${topWageLabel}/hr` : ""}.` }
          : { key: "profile.heroCareHoursGrossNote", params: { amount: money(careBillIncrease) },
            fallback: `Includes ${money(careBillIncrease)}/mo more in child care costs as modeled hours rise to 40 hours/week.` })
        : (rampFromHours !== null
          ? { key: "profile.heroCareHoursNoteWage", params: { amount: money(netCareIncrease), fromHours: rampFromHours, state: name, wage: wageLabel, fullTimePay: money(fullTimeAnnual), topWage: topWageLabel, risesAboveMin },
            fallback: `Assumes work rises from about ${rampFromHours} to 40 hours/week at ${name}'s ${wageLabel}/hr minimum wage (to ${money(fullTimeAnnual)}/yr, adding ${money(netCareIncrease)}/mo in prorated out-of-pocket child care)${risesAboveMin === "yes" ? `; then hourly pay rises to ${topWageLabel}/hr` : ""}.` }
          : { key: "profile.heroCareHoursNote", params: { amount: money(netCareIncrease) },
            fallback: `Includes ${money(netCareIncrease)}/mo more in out-of-pocket child care as modeled hours rise to 40 hours/week.` }))
      : null,
  };
  const samples = [...new Set([lo, at(Math.max(points[0].earnings, 1.5 * fplAnnual - spousePay)), hi])];
  const high = Math.max(1, hasKids ? monthlyRent : 0, ...samples.map(kept));
  const afterRent = kept(lo) - monthlyRent;
  const foodAtLo = perMonth(help(lo, "food")), creditsAtLo = perMonth(help(lo, "credits"));
  const cashAtLo = kept(lo) - foodAtLo - creditsAtLo;
  const cashAfterRent = afterRent - foodAtLo - creditsAtLo;
  const headlineListsBreakdown = hasKids && afterRent >= 0 && cashAfterRent < 0 && (foodAtLo > 0 || creditsAtLo > 0);
  const hasCareCapGap = hasKids && samples.some(p => careAtPay(code, p, spousePay).capMode === "gap");
  const capped = hasKids && ccdfBarsBalanceBilling(code) && points.some(p => p.programs.childcare > 0);
  const careKey = capped ? (code === "DC" ? "careCappedNoteDc" : "careCappedNote") : hasCareCapGap ? "careCapNote" : null;
  const careNote = careKey ? { key: "places." + careKey, fallback: en.bm.places[careKey] } : null;
  const enoughNotes: BmMessage[] = [];
  if (hasKids && !headlineListsBreakdown) {
    if (foodAtLo > 0 && creditsAtLo > 0) {
      enoughNotes.push({
        key: "profile.leftBreakdown", params: { food: money(foodAtLo), credits: money(creditsAtLo) },
        fallback: `Counts ${money(foodAtLo)}/mo in restricted food aid and ${money(creditsAtLo)}/mo averaged from yearly refundable tax credits.`,
      });
    } else if (foodAtLo > 0) {
      enoughNotes.push({
        key: "profile.leftBreakdownFood", params: { food: money(foodAtLo) },
        fallback: `Counts ${money(foodAtLo)}/mo in restricted food aid.`,
      });
    } else if (creditsAtLo > 0) {
      enoughNotes.push({
        key: "profile.leftBreakdownCredits", params: { credits: money(creditsAtLo) },
        fallback: `Counts ${money(creditsAtLo)}/mo averaged from yearly refundable tax credits.`,
      });
    }
  }
  if (careNote) enoughNotes.push(careNote);
  const abawdNote: BmMessage | null = !hasKids ? (() => {
    const snap0 = points[0]?.programs.snap ?? 0;
    if (snap0 === 0) {
      const startPt = points.find(p => p.earnings > 0 && p.programs.snap > 0);
      if (!startPt) return null;
      return {
        key: "profile.abawdNote",
        params: { pay: money(startPt.earnings) },
        fallback: `Reflects SNAP's work rule for adults without dependents (ABAWD: 20 hours/week or $11,310/yr federal earnings rule); without an exemption or waiver, SNAP starts at ${money(startPt.earnings)}/yr here.`,
      };
    }
    for (let i = 1; i < points.length; i++) {
      if (points[i].programs.snap - points[i - 1].programs.snap >= 1200) {
        return {
          key: "profile.abawdNoteRises",
          params: { pay: money(points[i].earnings) },
          fallback: `Reflects SNAP's work rule for adults without dependents (ABAWD: 20 hours/week or $11,310/yr federal earnings rule); without an exemption or waiver, full-year SNAP starts at ${money(points[i].earnings)}/yr here.`,
        };
      }
    }
    return null;
  })() : null;
  const enoughAnswer: BmMessage = !hasKids
    ? { key: "profile.keptNoKids",
      params: { start, kept: money(kept(lo)) },
      fallback: `${startingPay}, this household has ${money(kept(lo))} a month all-in.` }
    : headlineListsBreakdown
    ? { key: "profile.leftCashShortLead",
      params: { start, cashShort: money(-cashAfterRent), rent: money(monthlyRent) },
      fallback: `${startingPay}, monthly cash falls ${money(-cashAfterRent)} short of ${money(monthlyRent)} rent.` }
    : afterRent >= 0 && (foodAtLo > 0 || creditsAtLo > 0)
    ? { key: "profile.leftAllIn", params: { start, amount: money(afterRent), who },
      fallback: `${startingPay}, ${theWhoWord} has ${money(afterRent)} left each month after rent (including food aid and 1/12 of yearly tax credits).` }
    : { key: afterRent >= 0 ? "profile.left" : "profile.short", params: { start, amount: money(Math.abs(afterRent)), who },
      fallback: afterRent >= 0 ? `${startingPay}, ${theWhoWord} has ${money(afterRent)} left each month after rent.`
      : `${startingPay}, ${theWhoWord} falls ${money(-afterRent)} short of rent each month.` };
  const enoughAnswerDetail: BmMessage | null = !hasKids
    ? (foodAtLo > 0 && creditsAtLo > 0
      ? { key: "profile.keptNoKidsDetailBoth",
        params: { cash: money(cashAtLo), food: money(foodAtLo), credits: money(creditsAtLo) },
        fallback: `Includes ${money(cashAtLo)}/mo in cash, ${money(foodAtLo)}/mo in restricted food aid, and ${money(creditsAtLo)}/mo averaged from yearly refundable tax credits.` }
      : foodAtLo > 0
      ? { key: "profile.keptNoKidsDetailFood",
        params: { cash: money(cashAtLo), food: money(foodAtLo) },
        fallback: `Includes ${money(cashAtLo)}/mo in cash and ${money(foodAtLo)}/mo in restricted food aid.` }
      : creditsAtLo > 0
      ? { key: "profile.keptNoKidsDetailCredits",
        params: { cash: money(cashAtLo), credits: money(creditsAtLo) },
        fallback: `Includes ${money(cashAtLo)}/mo in cash and ${money(creditsAtLo)}/mo averaged from yearly refundable tax credits.` }
      : null)
    : headlineListsBreakdown
    ? ((): BmMessage => {
      const care = careAtPay(code, lo, spousePay);
      const careOopAtLo = care.capMode === "gap" ? care.cost : 0;
      const hasCareCap = careOopAtLo > 0 ? "yes" : "no";
      const careOop = money(careOopAtLo);
      return foodAtLo > 0 && creditsAtLo > 0
        ? { key: "profile.leftCashShortDetailBoth",
          params: { food: money(foodAtLo), credits: money(creditsAtLo), amount: money(afterRent), hasCareCap, careOop },
          fallback: `Counting ${money(foodAtLo)}/mo in restricted food aid and ${money(creditsAtLo)}/mo averaged from yearly tax credits leaves ${money(afterRent)} a month${careOopAtLo > 0 ? ` (after ${careOop}/mo estimated child care including any amount above the state cap)` : ""}.` }
        : foodAtLo > 0
        ? { key: "profile.leftCashShortDetailFood",
          params: { food: money(foodAtLo), amount: money(afterRent), hasCareCap, careOop },
          fallback: `Counting ${money(foodAtLo)}/mo in restricted food aid leaves ${money(afterRent)} a month${careOopAtLo > 0 ? ` (after ${careOop}/mo estimated child care including any amount above the state cap)` : ""}.` }
        : { key: "profile.leftCashShortDetailCredits",
          params: { credits: money(creditsAtLo), amount: money(afterRent), hasCareCap, careOop },
          fallback: `Counting ${money(creditsAtLo)}/mo averaged from yearly tax credits leaves ${money(afterRent)} a month${careOopAtLo > 0 ? ` (after ${careOop}/mo estimated child care including any amount above the state cap)` : ""}.` };
    })()
    : null;
  const enough = card(0, "partial", samples.map(p => {
    const keptNow = Math.max(0, kept(p));
    if (!hasKids) {
      return { label: money(p.earnings), amountText: money(kept(p)), segments: bar(keptNow, high, "good") };
    }
    const rent = Math.min(keptNow, monthlyRent);
    const segments = [...bar(rent, high, "muted")];
    if (keptNow > rent) segments.push([100 * rent / high, 100 * keptNow / high, "good"]);
    else if (keptNow < monthlyRent) segments.push([100 * keptNow / high, 100 * monthlyRent / high, "drop"]);
    const cashNow = Math.max(0, kept(p) - perMonth(help(p, "food")) - perMonth(help(p, "credits")));
    const marker = cashNow > 0 && cashNow < keptNow - 1 ? +(100 * cashNow / high).toFixed(2) : undefined;
    return { label: money(p.earnings), amountText: money(kept(p) - monthlyRent), segments, ...(marker !== undefined ? { marker } : {}) };
  }), {
    answer: enoughAnswer,
    answerDetail: enoughAnswerDetail,
    notes: enoughNotes,
    missingNotes: [missing(hasKids ? "budget" : "budgetNoCare",
      hasKids
        ? "Groceries beyond food aid, transit, utilities, and other bills come out of what's left."
        : "Rent, groceries beyond food aid, transit, utilities, and other bills all come out of these resources.")],
  });
  const breakdown = kinds.map(k => ({ k, amount: perMonth(help(lo, k)) })).filter(h => h.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = breakdown.reduce((n, h) => n + h.amount, 0);
  const hasCareHelp = breakdown.some(h => h.k === "care");
  const adds = card(1, "known", [
    ...breakdown.map(({ k, amount }) => ({
      label: k === "credits" ? (t?.("profile.creditsMonthly") ?? "Refundable tax credits (/mo avg)") : helpLabel(k, t),
      amountText: money(amount), segments: bar(amount, total, k),
    })),
    { label: t?.("profile.total") ?? "Total help", amountText: money(total), segments: bar(total, total, "ink"), strong: true },
  ], {
    answer: {
      key: hasCareHelp ? "profile.addedWithCare" : "profile.added",
      params: { start, amount: money(total) },
      fallback: hasCareHelp
        ? `${startingPay}, full enrollment adds ${money(total)} a month (including help paid toward child care).`
        : `${startingPay}, full enrollment adds ${money(total)} a month.`,
    },
    notes: [],
  });

  const changes = kinds.map(k => ({ label: helpLabel(k, t), change: monthlyDelta(help(lo, k), help(hi, k)) }));
  changes.push({ label: t?.("receipt.rows.medicalOOP") ?? "Health premiums", change: monthlyDelta(hi.medicalOOP, lo.medicalOOP) },
    { label: t?.("receipt.rows.childcareBill") ?? "Child care bill", change: -careBillIncrease });
  changes.push({ label: t?.("profile.rounding") ?? "Taxes and other", change: gain - extra - changes.reduce((sum, m) => sum + m.change, 0) });
  const climbRows = [{ label: t?.("profile.extra") ?? "Extra pay", change: extra }, ...changes.filter(m => m.change).sort((a, b) => a.change - b.change),
    { label: t?.("profile.netChange") ?? "Change in money kept", change: gain }];
  const fullTimePoint = rampFromHours !== null && moreCare
    ? points.find(p => p.earnings > lineAnnual && p.earnings < twiceAnnual && marketTuition(p) >= marketTuition(hi) - 12) ?? null
    : null;
  const fullTimeGain = fullTimePoint ? monthlyDelta(fullTimePoint.netIncome, hi.netIncome) : null;
  const fullDir = fullTimeGain === null || fullTimeGain === 0 ? "even" : fullTimeGain > 0 ? "up" : "down";
  const fullSignedEn = fullTimeGain === null ? "$0" : fullTimeGain === 0 ? "$0" : `${fullTimeGain > 0 ? "+" : "−"}${money(Math.abs(fullTimeGain))}`;
  const climbCareNote: BmMessage | null = moreCare
    ? (rampFromHours !== null
      ? {
        key: "profile.careHoursClimbNote",
        params: {
          fromHours: rampFromHours,
          bill: money(careBillIncrease),
          hasNet: careHelpDelta > 0 && netCareIncrease > 0 && netCareIncrease !== careBillIncrease ? "yes" : "no",
          net: money(netCareIncrease),
          hasFullTime: fullTimePoint !== null ? "yes" : "no",
          fullFrom: fullTimePoint ? money(fullTimePoint.earnings) : "$0",
          fullTo: money(twiceAnnual),
          fullDir,
          fullChange: money(Math.abs(fullTimeGain ?? 0)),
        },
        fallback: `Modeled work hours rise from about ${rampFromHours} to 40 hours/week here, adding ${money(careBillIncrease)}/mo in prorated child care costs${careHelpDelta > 0 && netCareIncrease > 0 && netCareIncrease !== careBillIncrease ? ` (${money(netCareIncrease)}/mo net of the child care help change)` : ""}.${fullTimePoint ? ` Once at 40 hours (${money(fullTimePoint.earnings)} to ${money(twiceAnnual)}, with full-time child care fixed), the monthly change is ${fullSignedEn}.` : ""}`,
      }
      : { key: "profile.partTimeCareNote", fallback: "Child care cost rises as modeled work hours increase toward 40 hours/week." })
    : null;
  const climb = share === null ? card(2, "not_yet", [], { answer: noComparison }) : card(2, "known", climbRows.map(({ label, change }, i) => ({
    label, segments: bar(change, extra, change < 0 ? "drop" : "good"), amountText: money(change), strong: i === climbRows.length - 1,
  })), {
    answer: { key: "profile.rise", params: { ...rise, who }, fallback: `As pay rises ${range}, ${theWhoWord} keeps ${change} each month.` },
    notes: climbCareNote ? [climbCareNote] : [],
  });
  const peak = largest(drops)?.lossMonthly ?? 1;
  const phaseItems: BmMessage[] = !drops.length ? (() => {
    const raw: { cutoff: number; order: number; plural: "yes" | "no"; lowLabel: string; lowEn: string }[] = [];
    const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
    const addPhase = (lowLabel: string, lowEn: string, plural: "yes" | "no", has: (p: CurvePoint) => boolean) => {
      const lastIdx = lastIndexMatching(points, has);
      if (lastIdx >= 0 && points[lastIdx + 1]) {
        raw.push({ cutoff: points[lastIdx + 1].earnings, order: raw.length, plural, lowLabel, lowEn });
      }
    };
    addPhase(t?.("profile.snapShort") ?? "SNAP", "SNAP", "no", p => p.programs.snap > 0);
    if (hasKids) addPhase(t?.("profile.phaseLabels.care") ?? "child care help", "child care help", "no", p => (p.programs.childcare ?? 0) > 0);
    addPhase(t?.("profile.phaseLabels.credits") ?? "refundable tax credits", "refundable tax credits", "yes", p => help(p, "credits") > 0);
    addPhase(t?.("profile.phaseLabels.adults") ?? "adults' Medicaid", "adults' Medicaid", "no", p => heldByAdults(p, "medicaid") > PROGRAM_END_MIN);
    if (code in BHP_FALLBACK) {
      const bhpLabel = t?.("profile.bhp." + code) ?? BHP_FALLBACK[code];
      addPhase(bhpLabel, BHP_FALLBACK[code], "no", isBhpPoint);
    }
    if (hasKids) addPhase(t?.("profile.phaseLabels.kids") ?? "children's coverage", "children's coverage", "no", p => childCoverageAt(p) > PROGRAM_END_MIN);
    addPhase(t?.("profile.phaseLabels.premiums") ?? "Marketplace credits", "Marketplace credits", "yes", p => (p.programs.aca ?? 0) > PROGRAM_END_MIN);
    raw.sort((a, b) => a.cutoff - b.cutoff || a.order - b.order);
    return raw.map((item, idx) => {
      const pay = money(item.cutoff);
      const program = idx === 0 ? cap(item.lowLabel) : item.lowLabel;
      const enProgram = idx === 0 ? cap(item.lowEn) : item.lowEn;
      return {
        key: "profile.phaseItem",
        params: { program, plural: item.plural, pay },
        fallback: `${enProgram} ${item.plural === "yes" ? "end" : "ends"} by ${pay}`,
      };
    });
  })() : [];
  const phaseHasMarketplace = !drops.length && points.some(p => (p.programs.aca ?? 0) > PROGRAM_END_MIN);
  const ends = card(3, "known", drops.map(d => ({
    label: money(d.toAnnual), sublabel: d.causeLabel, amountText: money(-d.lossMonthly), segments: bar(d.lossMonthly, peak, "drop"),
    strong: true,
  })), { answer: drops.length
    ? { key: "profile.drops", params: { n: drops.length, who }, fallback: `${hasKids ? "The family" : "This household"} loses at least $100 a month at ${drops.length} ${drops.length === 1 ? "point" : "points"} as pay rises.` }
    : { key: "profile.noDrops", params: { who }, fallback: `${hasKids ? "The family" : "This household"} never loses $100 or more a month in a single pay increase shown here.` },
  ...(phaseItems.length ? { phaseItems, phaseHasMarketplace } : {}) });
  const figure = figureFor(curve, marked, family.childAges.length, t);
  const hasBhp = code in BHP_FALLBACK && points.some(isBhpPoint);
  return {
    code, stateName: name, countyName, familyId, familySize, hasKids, spousePay, fplAnnual, lineAnnual, twiceAnnual, axisTop, monthlyRent, hasCareCapGap, careNote, hasBhp, abawdNote, ccdfModelStatus,
    reach, lead, figure,
    questions: [enough, adds, climb, ends, participation(code, empirical, t), reachCard(curve, familyId, reach, empirical, t), decisions(curve, empirical, familyId, t)],
    provenance: { rulesDate: rulesMeta.date, modelVersion: rulesMeta.version, reachVintage: reach?.vintage ?? null },
  };
}
