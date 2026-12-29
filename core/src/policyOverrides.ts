import { YEAR, type HouseholdAnswers } from "./types.js";

export type PolicyOverrides = Record<string, Record<string, number | string[]>>;
const PERIOD = "2026-01-01.2026-12-31";
export const BHP_EXPANDED_STATES = "gov.hhs.basic_health_program.eligibility.expanded_income_limit_states";

export const POLICY_OVERRIDE_SOURCES = {
  NY: {
    source: "https://www.cms.gov/files/document/1332-ny-termination-approval-letter.pdf",
    issueReport: "docs/upstream/2026-09-14-policyengine-issues.md#issue-2--new-yorks-basic-health-program-ceiling-is-held-at-250-fpl-for-all-of-2026-cms-terminated-the-1332-waiver-effective-2026-07-01",
  },
} as const;

/** Apply the post-July 2026 Basic Health Program ceiling only in New York. */
export function policyOverridesFor(a: HouseholdAnswers): PolicyOverrides {
  if (YEAR !== "2026") throw new Error("Revalidate PolicyEngine overrides for the new policy year");
  return a.state === "NY" ? { [BHP_EXPANDED_STATES]: { [PERIOD]: [] } } : {};
}
