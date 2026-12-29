// Each assigned annual TaxUnit amount already applies the model's take-up
// test. CT, MA, MD, NJ, VT and WA use effective_takes_up_aca. CA, CO and
// both NM programs have their own takes_up_*_if_eligible flags.
export interface StatePremiumAssistance {
  state: string;
  variables: readonly string[];
  program: string;
}

export const STATE_PREMIUM_ASSISTANCE: readonly StatePremiumAssistance[] = [
  { state: "CA", variables: ["assigned_ca_premium_subsidy"], program: "California Premium Subsidy" },
  { state: "CO", variables: ["assigned_co_premium_assistance"], program: "Colorado premium assistance" },
  { state: "CT", variables: ["assigned_ct_covered_connecticut", "assigned_ct_temporary_premium_assistance"], program: "Covered Connecticut and temporary premium assistance" },
  { state: "MA", variables: ["assigned_ma_connector_care"], program: "ConnectorCare" },
  { state: "MD", variables: ["assigned_md_premium_assistance"], program: "Maryland Young Adult Premium Assistance" },
  { state: "NJ", variables: ["assigned_nj_njhps"], program: "NJ Health Plan Savings" },
  { state: "NM", variables: ["assigned_nm_premium_assistance", "assigned_nm_puente_health_premium_assistance"], program: "New Mexico Premium Assistance and Puente Health" },
  { state: "VT", variables: ["assigned_vt_premium_assistance"], program: "Vermont Premium Assistance" },
  { state: "WA", variables: ["assigned_wa_cascade_care_savings"], program: "Cascade Care Savings" },
];

export function statePremiumAssistanceFor(state: string): StatePremiumAssistance | null {
  return STATE_PREMIUM_ASSISTANCE.find((s) => s.state === state) ?? null;
}

export const UNMODELED_STATE_PREMIUM_ASSISTANCE: readonly { state: string; program: string; note: string }[] = [];
