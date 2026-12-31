// Read-only check of the switch from 12 subsidized months to October-December.
// Run with node --env-file=.env --import tsx scripts/probe-ccdf-months.mts
import assert from "node:assert/strict";
import {
  answersFor, archetypeById, buildCurvePayload, ccdfBillingVariables, CCDF_MONTHS,
  modelVersion, parsePEResponse, requestPE,
} from "../core/src/index.js";

const version = await modelVersion();
assert.equal(version, "2.299.4");
console.log("policyengine-us", version);
const probes = [
  // State, first partial-year pay, rounded annual family cost, provider write-off
  ["CO", 100000, 27795, 3631], ["WA", 77000, 24012, 0], ["MA", 119000, 31252, 1634],
  ["ME", 124000, 21013, 0], ["NE", 60000, 20949, 483], ["OK", 68000, 14697, 2763],
  ["OH", 97000, 35742, 1096],
] as const;
type Variables = Record<string, Record<string, number[] | null>>;

for (const [state, pay, expectedCost, expectedSaved] of probes) {
  const family = state === "OH" ? "single-3" : "single-2";
  const answers = { ...answersFor(state, archetypeById(family)), ccdfEnrolled: true };
  const payload = buildCurvePayload(answers, { statePremiumAssistance: true });
  const h = payload.household as { axes: object[][]; spm_units: { spm_unit: Variables } };
  Object.assign(h.axes[0][0], { min: pay - 1000, max: pay, count: 2 });
  const { peSubsidyVariable: aid, peCopayVariable: fee } = ccdfBillingVariables(state)!;
  if (state === "CO") {
    // Diagnostics only. The production request uses Colorado's native expenses.
    for (const key of [aid, fee]) h.spm_units.spm_unit[key] = Object.fromEntries(CCDF_MONTHS.map(m => [m, null]));
  }
  const body = await requestPE(payload, { timeoutMs: 90000 }) as { result: { spm_units: { spm_unit: Variables } } };
  const spm = body.result.spm_units.spm_unit;
  const [before, after] = parsePEResponse(body, 2);
  for (const [i, point] of [before, after].entries()) {
    const active = CCDF_MONTHS.filter(m => spm[aid][m]![i] > 0.01);
    assert.deepEqual(active, CCDF_MONTHS.slice(i ? 9 : 0), state);
    const price = answers.monthlyChildcare!;
    const privateCost = (12 - active.length) * price;
    const fees = active.reduce((sum, m) => sum + Math.min(price - spm[aid][m]![i], spm[fee][m]![i]), 0);
    const paid = point.childcareBill! - point.programs.childcare;
    assert.ok(Math.abs(paid - privateCost - fees) < 0.01, `${state} at ${point.earnings}: ${paid} vs ${privateCost + fees}`);
  }
  const oop = after.childcareBill! - after.programs.childcare;
  const saved = after.balanceBillingSaved ?? 0;
  assert.equal(Math.round(oop), expectedCost, state);
  assert.equal(Math.round(saved), expectedSaved, state);
  const delta = after.netIncome - before.netIncome;
  assert.ok(delta < 0, `${state}: unexpected net gain ${delta}`);
  console.log(state, family, pay, { annualOop: oop.toFixed(2), saved: saved.toFixed(2), annualNetChange: delta.toFixed(2) });
}
