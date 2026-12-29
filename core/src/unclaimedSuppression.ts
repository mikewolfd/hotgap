import { readData } from "./data.js";

export interface StateUnclaimedRules {
  snapBbce: boolean;
  snapGrossLimitPctFpl: number;
  snapAssetTestWaived: boolean;
  snapEarnedLimitPctFpl?: number;
  snapCareLimitPctFpl?: number;
  medicaidExpansion: boolean;
  adultMedicaidLimitPctFpl: number | null;
  parentMedicaidLimitPctFpl: number;
  /** Annualized, household-size-specific ceilings keyed by the annual poverty guideline. */
  parentAnnualLimitByFpl?: Record<number, number>;
  housingRationed: true;
  childcareRationed: true;
  ccdfModelStatus: "entry_only_model_gap" | "no_known_entry_gap";
  sourceUrl: string;
  verifiedOn: string;
}

interface UnclaimedContext {
  annualIncome: number;
  /** Annual dollar guideline for this household, before applying any percentage. */
  fpl2026: number;
  hasChildren: boolean;
  hasYoungChild: boolean;
  /** An established bar for the adult being screened, not simply noncitizenship. */
  isNonCitizenBar?: boolean;
}

interface Suppression {
  suppress: boolean;
  rationedWaitlist: boolean;
  reason: string | null;
}

function lookup(state: string): StateUnclaimedRules | undefined {
  const data = readData<{ states: Record<string, StateUnclaimedRules> }>("unclaimed-rules.json");
  return data?.states[state.trim().toUpperCase()];
}

export function unclaimedRulesFor(state: string): StateUnclaimedRules {
  const rules = lookup(state);
  if (!rules) throw new RangeError("Unknown state: " + state);
  return rules;
}

/**
 * Screen possible prompts, never decide eligibility. A rationed program may
 * be named, but callers must exclude it from any assured dollar total.
 * Medicaid here is the adult prompt only. Children have separate pathways.
 */
export function evaluateUnclaimedSuppression(
  state: string, program: string, context: UnclaimedContext,
): Suppression {
  const { annualIncome, fpl2026, hasChildren, hasYoungChild, isNonCitizenBar } = context;
  const children = hasChildren || hasYoungChild;
  const show = { suppress: false, rationedWaitlist: false, reason: null };
  const hide = (reason: string): Suppression => ({ suppress: true, rationedWaitlist: false, reason });

  // Keep the waitlist warning even when the caller only knows the program.
  if (program === "housing") {
    return {
      suppress: false, rationedWaitlist: lookup(state)?.housingRationed ?? true,
      reason: "Housing vouchers may have a waiting list. Ask the local housing agency about openings.",
    };
  }
  if (program === "childcare") {
    return {
      suppress: !children, rationedWaitlist: lookup(state)?.childcareRationed ?? true,
      reason: children
        ? "Child care funds may be limited. Ask about openings and the waiting list."
        : "No children were reported.",
    };
  }
  if (program !== "snap" && program !== "medicaid") return show;
  if (isNonCitizenBar && (program === "medicaid" || !children)) {
    return hide("An eligibility restriction applies to this adult. Other family members may still qualify.");
  }
  if (!Number.isFinite(annualIncome) || !Number.isFinite(fpl2026) || fpl2026 <= 0) return show;

  const rules = unclaimedRulesFor(state);
  const above = (percent: number) => annualIncome * 100 > fpl2026 * percent;
  if (program === "snap") {
    const limit = Math.max(rules.snapGrossLimitPctFpl, rules.snapEarnedLimitPctFpl ?? 0, rules.snapCareLimitPctFpl ?? 0);
    return above(limit)
      ? hide(`Income is above the usual SNAP gross limit of ${limit}% of the federal poverty level. Exceptions may apply.`)
      : show;
  }
  // Target non-expansion coverage gaps so we preserve MAGI deductions, Medicaid Buy-In and pregnancy pathways.
  if (rules.medicaidExpansion) return show;
  const adult = rules.adultMedicaidLimitPctFpl;
  if (adult !== null && !above(adult)) return show;
  if (children) {
    const ceiling = rules.parentAnnualLimitByFpl?.[fpl2026];
    if (ceiling !== undefined ? annualIncome <= ceiling : !above(rules.parentMedicaidLimitPctFpl)) return show;
  }
  if (state.trim().toUpperCase() === "GA" && !above(100)) {
    return hide("Ask about Georgia Pathways to Coverage. Eligibility also depends on qualifying activities.");
  }
  return hide("This state has not expanded Medicaid. Ask about other ways to qualify for adult coverage.");
}
