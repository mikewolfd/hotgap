import {
  answersFor, archetypeById, reachAtEarnings, type StateMetrics, type SummaryJson, type UnmodeledProgram,
} from "@hotgap/core";
import { bmT, limitWords } from "../../lib/copy.js";
import { correctionRows, sourceWord } from "../../lib/corrections.js";
import { careHousehold, incompleteFor, unmodeledName } from "../../lib/coverage.js";
import { listOf, modelLine } from "../../lib/format.js";
import { programName, stateName } from "../../lib/names.js";
import { buildReceipt, creditsOf, lastPay, perMonth, STORY_COMPARE_PAY, type PayBand, type StoryStateRecord, type StoryViewModel } from "../model/index.js";
import { familyLabel, scopeAssumptions } from "./storyViews.js";
import { benefitName } from "./benefitViews.js";

// Published column positions are stable. New measures belong at the end.
export const CSV_HEADER = [
  "state", "state_name", "archetype_id", "archetype",
  "biggest_one_step_loss", "biggest_loss_at", "biggest_loss_programs", "danger_zone_width", "leap", "safe_exit", "cliff_count", "deferred_cliff_count",
  "leap_is_lower_bound", "no_cliff_found", "comparable", "figures", "unmodeled_programs", "corrections_applied", "childcare_subsidy_footing", "liheap_limit", "liheap_served_share",
  "county_name", "county_fips", "rent_vintage", "county_vintage", "childcare_price_vintage",
  "policy_year", "sweep_generated", "model_label", "model_endpoint", "model_version", "source",
  "keep_rate_cents", "road_lo", "road_hi", "road_cliff_count", "road_worst_drop", "road_worst_at", "road_worst_programs",
  "road_worst_position", "biggest_loss_position", "safe_exit_position", "families_below_road_top",
  "keep_rate_to_line_cents", "net_at_road_lo", "net_at_road_hi",
  "keep_rate_wide_cents", "road_wide_hi", "deepest_fall",
] as const;

export interface SweepCsvRow {
  st: string;
  m: StateMetrics;
  comparable: boolean;
  incomplete: readonly UnmodeledProgram[];
  positions: { roadWorst: number | null; biggestLoss: number | null; safeExit: number | null; roadHi: number | null };
}

export function csvField(v: unknown): string {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function csv(header: readonly string[], rows: unknown[][]): string {
  return "\uFEFF" + [header.join(","), ...rows.map(row => row.map(csvField).join(","))].join("\r\n") + "\r\n";
}

export function isoLocalDay(iso: string): string {
  // A rules date is already a calendar day. Only timestamps need conversion.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
  const at = (type: string) => parts.find(p => p.type === type)!.value;
  return `${at("year")}-${at("month")}-${at("day")}`;
}

export function sweepCsvFilename(archetypeLabel: string, generatedIso: string): string {
  const slug = archetypeLabel.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `benefits-meter-${slug}-${isoLocalDay(generatedIso)}.csv`;
}

export function storyCsvFilename(vm: StoryViewModel): string {
  const places = vm.shown.map(s => s.name).join(" and ") || "every state";
  return sweepCsvFilename(vm.benefit === "all" ? places : places + "-" + vm.benefit, vm.provenance.rulesDate);
}

const provenance = ["family_id", "family", "assumes", "rules_date", "model", "model_version", "ccdf_model_status", "source", "benefit", "benefit_name"];
function stamp(vm: StoryViewModel, state: StoryStateRecord) {
  const { rulesDate, modelVersion } = vm.provenance;
  return [vm.familyId, familyLabel(vm.familyId), scopeAssumptions(vm, bmT, state), rulesDate,
    "PolicyEngine US", modelVersion, vm.countsCare ? state.ccdfModelStatus : null,
    "The Benefits Meter / PolicyEngine", vm.benefit, benefitName(vm.benefit, bmT)];
}

function creditColumns(p: Parameters<typeof creditsOf>[0]) {
  const { federal, state, local } = creditsOf(p);
  return [federal, state, local].map(Math.round);
}

// Keep existing all-program columns stable. Filtered downloads carry only
// the selected measure, its pay basis and the assumptions for that measure.
function benefitCsv(vm: StoryViewModel, country: boolean) {
  const { benefit, raise: { range: { from } } } = vm;
  if (benefit === "all") throw new RangeError("Use the full receipt for combined income");
  const fields = ["state", "county", "state_code"];
  const metadata = provenance.filter(key => key !== "ccdf_model_status" || vm.countsCare);
  const ranges = (bands: PayBand[]) => bands.map(b => b.from + "-" + b.through).join(" | ");
  const health = ["adult_medicaid", "child_medicaid_or_chip", "basic_health_program", "adult_coverage_gap"];
  const componentFields = {
    childcare: ["child_care_bill_a_month", "share_of_bill_covered"],
    snap: ["gross_screen_pct_federal_poverty_line", "broad_based_categorical_rules"],
    aca: ["federal_premium_help_a_month", "state_premium_help_a_month", "adult_coverage_gap"],
    credits: ["federal_refundable_yearly", "state_refundable_yearly", "local_refundable_yearly"],
  };
  const summaryFields = ["first_pay_with_help", "last_pay_with_help", "pay_bands_with_help", "highest_pay_tested",
    "peak_yearly", "peak_monthly_average", "first_pay_at_peak", "biggest_monthly_drop", "drop_from_pay", "drop_to_pay"];
  const measures = benefit === "medicaid"
    ? ["medicaid_expansion", ...health.map(id => country ? id + "_pay_bands" : id)]
    : [benefit + "_yearly", benefit + "_monthly_average", ...componentFields[benefit],
      ...(country ? [...summaryFields, ...(benefit === "childcare" ? ["help_ends_at", "how_help_ends"] : []),
        ...(benefit === "aca" ? ["state_premium_help_peak_monthly", "adult_gap_pay_bands"] : [])] : [])];
  const header = [...fields, ...(!country || benefit !== "medicaid" ? ["yearly_pay"] : []), ...measures, ...metadata];
  const rows = (country ? vm.allStates : vm.shown).flatMap(s => {
    const { adults, kids, basic, gaps, expanded } = s.coverage;
    const groups = [adults, kids, basic, gaps];
    const source = stamp(vm, s).filter((_, i) => metadata.includes(provenance[i]));
    const prefix = [s.name, s.countyName, s.code];
    if (country && benefit === "medicaid") return [[...prefix, expanded, ...groups.map(ranges), ...source]];
    return s.points.flatMap((p, i) => {
      if (country && p.earnings !== from) return [];
      const within = (bands: PayBand[]) => bands.some(b => b.from <= p.earnings && p.earnings <= b.through);
      if (benefit === "medicaid") return [[...prefix, p.earnings, expanded, ...groups.map(within), ...source]];
      const { annual, bands, peakAnnual, peakPay, drop, extraPeakAnnual } = s.series!;
      const parts = benefit === "childcare" ? [perMonth(p.childcareBill ?? 0), p.childcareBill ? s.help.covered[i] : null]
        : benefit === "snap" ? [s.snapLimit, s.snapLimit === null ? null : s.snapBroad]
        : benefit === "aca" ? [perMonth(p.programs.aca), perMonth(p.statePremiumAssistance ?? 0), p.coverageGap]
        : creditColumns(p);
      const summary = country ? [bands[0]?.from, lastPay(bands), ranges(bands), s.axisTop, Math.round(peakAnnual),
        perMonth(peakAnnual), peakAnnual ? peakPay : null, drop?.lossMonthly, drop?.from, drop?.to,
        ...(benefit === "childcare" ? [s.help.endsAnnual, s.help.ending] : []),
        ...(benefit === "aca" ? [perMonth(extraPeakAnnual), ranges(gaps)] : [])] : [];
      return [[...prefix, p.earnings, Math.round(annual[i]), perMonth(annual[i]), ...parts, ...summary, ...source]];
    });
  });
  return csv(header, rows);
}

export function storyCountryCsv(vm: StoryViewModel): string {
  if (vm.benefit !== "all") return benefitCsv(vm, true);
  const { range: { from, to }, rows } = vm.raise;
  const raised = new Map(rows.map(r => [r.code, r]));
  return csv([
    "state", "county", "state_code", "child_care_bill_a_month", `share_of_bill_covered_at_${STORY_COMPARE_PAY}`,
    "help_ends_at_yearly_pay", "help_ends_for_a_new_family_at", "how_help_ends", "highest_yearly_pay",
    `kept_a_month_at_${from}`, `kept_a_month_at_${to}`, `share_kept_of_each_extra_dollar_from_${from}_to_${to}`,
    "biggest_drop_a_month", "from_yearly_pay", "to_yearly_pay", "what_happens", ...provenance,
  ], vm.allStates.map(state => {
    const { help, biggestDrop: drop } = state;
    const raise = raised.get(state.code)!;
    const bill = state.points.find(p => p.earnings === STORY_COMPARE_PAY)?.childcareBill;
    const noCare = help.endsAnnual === 0;
    return [state.name, state.countyName, state.code, bill == null ? null : perMonth(bill), bill ? help.coveredAtComparePay : null,
      noCare ? null : help.endsAnnual, help.cutOffSoonerAnnual, noCare ? "none" : help.ending, state.axisTop,
      raise.beforeMonthly, raise.afterMonthly, raise.shareOfExtraDollar,
      drop.lossMonthly || null, drop.lossMonthly ? drop.fromAnnual : null, drop.toAnnual || null, drop.causeLabel, ...stamp(vm, state)];
  }));
}

export function storyStateCsv(vm: StoryViewModel): string {
  if (vm.benefit !== "all") return benefitCsv(vm, false);
  // The receipt owns signs, refunds, spouse pay and the older model's residual tax calculation.
  const family = archetypeById(vm.familyId);
  const rows = vm.shown.flatMap(state => {
    const income = answersFor(state.code, family);
    const source = stamp(vm, state);
    return state.points.map(point => {
      const receipt = buildReceipt(point, income, { point0: state.points[0] });
      return { state, point, receipt, source };
    });
  });
  const columns = rows[0].receipt.lines.map(line => line.id.replace(/[A-Z]+/g, s => "_" + s.toLowerCase()) + "_a_month");
  return csv(["state", "county", "yearly_pay", "kept_a_month", ...columns, "state_code", "tax_basis", ...provenance],
    rows.map(({ state, point, receipt, source }) => [state.name, state.countyName, point.earnings, receipt.keptMonthly,
      ...receipt.lines.map(line => line.monthly), state.code, receipt.mode, ...source]));
}

export function sweepRows(summary: SummaryJson, familyId: string, codes: readonly string[]): SweepCsvRow[] {
  const family = archetypeById(familyId);
  return codes.map(st => {
    const m = summary.states[st][familyId];
    const income = answersFor(st, family);
    const care = careHousehold(income);
    if (family.subsidy === false) care.paysForCare = false;
    const incomplete = incompleteFor(summary.coverage?.[st], care);
    const at = (pay: number | null) => reachAtEarnings(income, pay);
    return { st, m, comparable: !incomplete.length && m.keepRate != null, incomplete, positions: {
      roadWorst: at(m.roadWorst?.at ?? null), biggestLoss: m.biggestLossPosition,
      safeExit: at(m.safeExit), roadHi: at(m.roadHi),
    } };
  });
}

export function sweepCsvFor(summary: SummaryJson, archetypeId: string, archetypeLabel: string, rows: readonly SweepCsvRow[]): string {
  const position = (n: number | null) => n == null ? null : Math.round(n * 10) / 10;
  const cents = (n: number | null | undefined) => n == null ? null : Math.round(n * 100);
  return csv(CSV_HEADER, rows.map(({ st, m, comparable, incomplete, positions }) => {
    const cov = summary.coverage?.[st], v = cov?.vintages;
    const none = m.cliffCount === 0;
    const missing = incomplete.map(unmodeledName);
    const applied = correctionRows(cov?.corrections).map(c => {
      const source = c.source?.startsWith("added by ") ? "added by The Benefits Meter" : c.source ? sourceWord(c.source) : "applied";
      return `${c.program}: ${source}`;
    });
    return [
      st, stateName(st), archetypeId, archetypeLabel,
      none ? null : m.biggestLoss, none ? null : m.biggestLossAt, none ? "" : m.biggestLossPrograms.map(programName).join("; "),
      none ? null : m.dangerWidth, none ? null : m.leap, none ? null : m.safeExit,
      m.cliffCount, m.deferredCliffCount, m.leapIsLowerBound, none, comparable,
      missing.length ? `floor: ${listOf(missing)} not modelled` : "complete", missing.join("; "), applied.join("; "),
      cov ? (cov.corrections.childcareSubsidy.source === "in net income" ? "in PolicyEngine's net income" : "added by The Benefits Meter") : null,
      cov?.liheap ? limitWords(cov.liheap.limit) : null, cov?.liheap?.servedShare,
      v?.county.name, v?.county.fips, v?.rent.vintage, v?.county.vintage, v?.childcare.preschool,
      summary.year, summary.generated, modelLine(summary.model), summary.model?.endpoint, summary.model?.version, "The Benefits Meter/PolicyEngine",
      cents(m.keepRate), m.roadLo, m.roadHi, m.roadCliffCount, m.roadWorst?.drop, m.roadWorst?.at, m.roadWorst?.programs.map(programName).join("; "),
      position(positions.roadWorst), position(none ? null : positions.biggestLoss), position(none ? null : positions.safeExit), position(positions.roadHi),
      cents(m.keepRateToLine), m.netAtRoadLo, m.netAtRoadHi, cents(m.keepRateWide), m.roadWideHi, m.deepestFall,
    ];
  }));
}
