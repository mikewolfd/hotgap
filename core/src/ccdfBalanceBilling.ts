import { readData } from "./data.js";

export type CcdfBalanceBillingEntry = {
  effectiveFrom: string;
  sourceNote?: string;
} & (
  | { policy: "prohibited"; urbanCode: 1; peCopayVariable: string }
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
const copayVariables: Readonly<Record<string, string>> = {
  CO: "co_ccap_capped_parent_fee",
  DC: "dc_ccsp_copay",
  MA: "ma_ccfa_total_copay",
  ME: "me_ccap_parent_fee",
  NE: "ne_child_care_subsidy_family_fee",
  NM: "nm_ccap_copay",
  OH: "oh_ccap_copay",
  OK: "ok_ccs_copay",
  RI: "ri_ccap_copay",
  WA: "wa_wccc_copay",
  WV: "wv_ccap_copay",
};

export const CCDF_BALANCE_BILLING_BARRED_STATES = Object.freeze(Object.keys(copayVariables));

export function ccdfCopayVariable(state: string): string | null {
  return copayVariables[state.toUpperCase()] ?? null;
}

export function ccdfBarsBalanceBilling(state: string): boolean {
  return ccdfCopayVariable(state) !== null;
}
