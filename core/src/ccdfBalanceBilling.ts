import { readData } from "./data.js";
import { YEAR } from "./types.js";

interface BillingVariables {
  peSubsidyVariable: string;
  peCopayVariable: string;
  peAbsorbsAboveRate?: true;
}

export const CCDF_MONTHS = Object.freeze(
  Array.from({ length: 12 }, (_, i) => `${YEAR}-${String(i + 1).padStart(2, "0")}`),
);

export type CcdfBalanceBillingEntry = {
  effectiveFrom: string;
  sourceNote?: string;
} & (
  | ({ policy: "prohibited"; urbanCode: 1 } & BillingVariables)
  | { policy: "permitted_conditional"; urbanCode: 2; peCopayVariable?: never }
  | { policy: "family_pays_difference"; urbanCode: 3; peCopayVariable?: never }
);

export interface CcdfBalanceBillingFile {
  source: string;
  sourceUrl: string;
  sourceFile: string;
  verifiedOn: string;
  peCopayVersion: string;
  states: Record<string, CcdfBalanceBillingEntry>;
}

/** Urban Institute CopayAdmin majority rule, including the state's qualifications. */
export function ccdfBalanceBillingRule(state: string): CcdfBalanceBillingEntry {
  const data = readData<CcdfBalanceBillingFile>("ccdf-balance-billing.json");
  if (!data) throw new Error("Missing data/ccdf-balance-billing.json");
  const code = state.toUpperCase();
  if (!Object.hasOwn(data.states, code)) throw new RangeError(`Unknown CCDF jurisdiction: ${state}`);
  return data.states[code];
}

// The Worker needs only the SPM unit variables. Keep the source notes in the
// lazy table and check this entire index against it in ccdfBalanceBilling.test.ts.
const billingVariables: Readonly<Record<string, BillingVariables>> = {
  CO: { peSubsidyVariable: "co_ccap_subsidy", peCopayVariable: "co_ccap_capped_parent_fee", peAbsorbsAboveRate: true },
  DC: { peSubsidyVariable: "dc_ccsp", peCopayVariable: "dc_ccsp_copay" },
  MA: { peSubsidyVariable: "ma_ccfa", peCopayVariable: "ma_ccfa_total_copay" },
  ME: { peSubsidyVariable: "me_ccap", peCopayVariable: "me_ccap_parent_fee" },
  NE: { peSubsidyVariable: "ne_child_care_subsidy", peCopayVariable: "ne_child_care_subsidy_family_fee" },
  NM: { peSubsidyVariable: "nm_ccap", peCopayVariable: "nm_ccap_copay" },
  OH: { peSubsidyVariable: "oh_ccap", peCopayVariable: "oh_ccap_copay" },
  OK: { peSubsidyVariable: "ok_ccs", peCopayVariable: "ok_ccs_copay" },
  RI: { peSubsidyVariable: "ri_ccap", peCopayVariable: "ri_ccap_copay" },
  WA: { peSubsidyVariable: "wa_wccc", peCopayVariable: "wa_wccc_copay" },
  WV: { peSubsidyVariable: "wv_ccap", peCopayVariable: "wv_ccap_copay" },
};

export const CCDF_BALANCE_BILLING_BARRED_STATES = Object.freeze(Object.keys(billingVariables));

export function ccdfBillingVariables(state: string): Readonly<BillingVariables> | null {
  const code = state.toUpperCase();
  return Object.hasOwn(billingVariables, code) ? billingVariables[code] : null;
}

export function ccdfCopayVariable(state: string): string | null {
  return ccdfBillingVariables(state)?.peCopayVariable ?? null;
}

export function ccdfBarsBalanceBilling(state: string): boolean {
  return ccdfBillingVariables(state) !== null;
}
