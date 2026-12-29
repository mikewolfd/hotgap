import { describe, expect, it } from "vitest";
import {
  CASH_PROGRAMS, YEAR, answersFor, archetypeById, buildCurvePayload, buildMultiPointCurvePayload,
  evaluateCurve, parseMultiPointResponse, parsePEResponse, peHeaders, peUrl, requestPE, type HouseholdAnswers,
} from "../core/src/index.js";

const call = (payload: unknown) => requestPE(payload, { timeoutMs: 150_000 }) as Promise<any>;
const household = (state: string, id = "single-2", changes: Partial<HouseholdAnswers> = {}) =>
  ({ ...answersFor(state, archetypeById(id)), ...changes });
function sweep(a: HouseholdAnswers, min: number, max = min + 1000, month?: string) {
  const payload = buildCurvePayload(a, {
    statePremiumAssistance: true,
    ...(month ? { options: { childcare_steady_state_month: month } } : {}),
  });
  const h = payload.household as any;
  Object.assign(h.axes[0][0], { min, max, count: 2 });
  return { payload, h };
}

const cases = [
  { state: "CO", min: 38000, max: 55000 },
  { state: "CA", id: "married-2", min: 50000, changes: { spouseAnnualEarnings: 25000 } },
  { state: "TX", id: "single-0", min: 40000, changes: { selfEmployed: true } },
  { state: "AK", min: 0, max: 30000 },
  { state: "MA", min: 15000, changes: { youDisabled: true, ssdiMonthly: 600, unemploymentMonthly: 300, childSupportMonthly: 250 } },
  { state: "NY", min: 38000, changes: { countyFips: "36061" } },
  { state: "MD", min: 55000, changes: { countyFips: "24031" } },
];

describe.skipIf(process.env.RUN_CONTRACT !== "1")("PolicyEngine 2.294.0", () => {
  it.each(cases)("balances the raw and displayed $state receipts to a cent", async ({ state, id, min, max, changes }) => {
    const a = household(state, id, changes);
    const { payload } = sweep(a, min, max);
    const body = await call(payload);
    const raw = body.result.households.household;
    const unit = body.result.tax_units.tax_unit;
    const points = parsePEResponse(body, 2);
    const evaluated = evaluateCurve(a, { year: YEAR, currentEarnings: min, points }, "live").curve.points;
    const errors = points.map((p, i) => {
      const t = p.taxes!;
      const tax = t.federalIncomeTax + t.employeePayrollTax + t.selfEmploymentTax + t.stateIncomeTax + t.localAndOtherTax;
      const credits = t.federalRefundableCredits + t.stateRefundableCredits + t.localRefundableCredits;
      const advances = unit.premium_tax_credit_in_force[YEAR][i] + t.repaidAdvancePtc;
      expect(Math.abs(tax - t.totalTaxBeforeCredits)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(credits + advances - raw.household_refundable_tax_credits[YEAR][i])).toBeLessThanOrEqual(0.01);
      const rawNet = p.marketIncome! + raw.household_benefits[YEAR][i] + credits + advances - tax;
      expect(Math.abs(rawNet - raw.household_net_income[YEAR][i])).toBeLessThanOrEqual(0.01);
      // The marketplace credit already reduced medical expenses. Cash benefits
      // exclude coverage valuations and credits counted in the tax rows above.
      function receiptError(point: typeof p, steadyIncome: number) {
        const cash = CASH_PROGRAMS.reduce((sum, name) => sum + (point.programs[name] ?? 0), point.otherBenefits);
        const receipt = point.marketIncome! + steadyIncome + cash + credits - tax - point.medicalOOP - (point.childcareBill ?? 0);
        return Math.abs(receipt - point.netIncome);
      }
      if (state === "AK") {
        const dividends = Object.values<any>(body.result.people).map((person) => person.ak_permanent_fund_dividend[YEAR][i]);
        expect(dividends).toHaveLength(3);
        expect(dividends.every((n) => n > 0)).toBe(true);
        expect(t.akPfd).toBe(dividends.reduce((x, y) => x + y));
        expect(p.marketIncome).toBeCloseTo(p.earnings + t.akPfd!, 2);
      }
      if (state === "CA") expect(p.marketIncome).toBe(p.earnings + 25000);
      if (state === "TX") expect(t.selfEmploymentTax).toBeGreaterThan(0);
      if (state === "NY" || state === "MD") {
        expect(unit.local_income_tax_before_refundable_credits[YEAR][i]).toBeGreaterThan(0);
        expect(t.localAndOtherTax).toBeGreaterThan(0);
      }
      if (state === "NY") expect(t.localRefundableCredits).toBeGreaterThan(0);
      // Evaluation separates these two stable income streams from other benefits.
      const steadyIncome = 12 * (a.childSupportMonthly + a.unemploymentMonthly);
      return Math.max(receiptError(p, 0), receiptError(evaluated[i], steadyIncome));
    });
    console.info(state, "maximum raw or evaluated receipt error in dollars", Math.max(...errors));
    expect(Math.max(...errors)).toBeLessThanOrEqual(0.01);
  }, 180_000);

  it("charges dependent tax once and offsets the advance premium repayment once", async () => {
    const { payload, h } = sweep(household("TX", "single-2", { monthlyChildcare: 1600 }), 80000);
    const original = await call(payload);
    const [before] = parsePEResponse(original, 2);
    h.people.child1.dependent_income_tax = { [YEAR]: 135 };
    h.tax_units.tax_unit.excess_advance_ptc_repayment = { [YEAR]: 360 };
    const adjusted = await call(payload);
    const [after] = parsePEResponse(adjusted, 2);
    const rawNet = (body: typeof original) => body.result.households.household.household_net_income[YEAR][0];
    expect(rawNet(adjusted) - rawNet(original)).toBeCloseTo(-135, 2);
    expect(after.medicalOOP - before.medicalOOP).toBeCloseTo(-360, 2);
    expect(after.taxes!.federalIncomeTax - before.taxes!.federalIncomeTax).toBeCloseTo(495, 2);
    expect(after.taxes!.totalTaxBeforeCredits - before.taxes!.totalTaxBeforeCredits).toBeCloseTo(495, 2);
    expect(after.taxes!.repaidAdvancePtc).toBe(360);
    expect(after.netIncome - before.netIncome).toBeCloseTo(-135, 2);
  }, 320_000);

  it("tapers a Denver voucher at 30% in both response formats", async () => {
    const a = household("CO", "single-2", { countyFips: "08031", getsHousing: true, monthlyRent: 1800,
      monthlyChildcare: null, getsChildcareSubsidy: false });
    const earnings = [30000, 50000];
    const axis = parsePEResponse(await call(sweep(a, 30000, 50000).payload), 2);
    const batch = parseMultiPointResponse(await call(buildMultiPointCurvePayload(a, earnings.map((pay) => ({ earnings: pay })))), earnings);
    for (const points of [axis, batch]) {
      const [low, high] = points.map((p) => p.programs.housing);
      expect(low).toBeCloseTo(11016, 2);
      expect(high).toBeCloseTo(5016, 2);
      expect((high - low) / 20000).toBeCloseTo(-0.30, 6);
      expect(points[0].taxes!.employeePayrollTax).toBeGreaterThan(0);
    }
  }, 320_000);

  it("maps 09110 to Hartford and uses a different rating area and silver benchmark from Fairfield", async () => {
    async function benchmark(countyFips: string) {
      const { payload, h } = sweep(household("CT", "single-2", { countyFips }), 55000);
      h.households.household.slcsp_rating_area = { [YEAR]: null };
      h.tax_units.tax_unit.slcsp = { "2026-12": null };
      const { result } = await call(payload);
      return { county: h.households.household.county_fips[YEAR],
        area: result.households.household.slcsp_rating_area[YEAR][0],
        premium: result.tax_units.tax_unit.slcsp["2026-12"][0] };
    }
    const hartford = await benchmark("09110");
    const fairfield = await benchmark("09001");
    console.info({ hartford, fairfield });
    expect(hartford.county).toBe("09003");
    expect(fairfield.county).toBe("09001");
    expect(hartford.area).not.toBe(fairfield.area);
    expect(hartford.premium).toBeGreaterThan(0);
    expect(fairfield.premium).toBeGreaterThan(0);
    expect(hartford.premium).not.toBe(fairfield.premium);
  }, 320_000);

  it.each([
    ["CO", 70000, "co_ccap_subsidy"], ["UT", 60000, "ut_ccap"], ["DE", 70000, "de_poc"],
    ["CT", 85000, "ct_c4k"], ["SC", 60000, "sc_ccap"],
  ] as const)("%s pays continuing care above the entry limit", async (state, earnings, program) => {
    for (const ccdfEnrolled of [false, true]) {
      const a = household(state, "single-2", { monthlyChildcare: 1600, getsChildcareSubsidy: true, ccdfEnrolled });
      const { payload, h } = sweep(a, earnings, earnings + 1000, "2026-12");
      h.spm_units.spm_unit[program] = { "2026-12": null };
      const body = await call(payload);
      const amount = parsePEResponse(body, 2)[0].programs.childcare;
      expect(amount).toBeCloseTo(12 * body.result.spm_units.spm_unit[program]["2026-12"][0], 2);
      if (ccdfEnrolled) expect(amount).toBeGreaterThan(0);
      else expect(amount).toBe(0);
    }
  }, 320_000);

  it("replaces the annual sum only on opt-in and carries it into benefits, care expenses and net income", async () => {
    const { payload, h } = sweep(household("UT", "single-2", {
      monthlyChildcare: 1600, getsChildcareSubsidy: true, ccdfEnrolled: true,
    }), 110000);
    // Force the underlying monthly payment, leaving annual aggregates to the model.
    h.spm_units.spm_unit.ut_ccap = Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
      [`2026-${String(i + 1).padStart(2, "0")}`, i < 7 ? 250 : 400]));
    let withoutCare: number | undefined;
    for (const [month, dollars] of [[null, 3750], ["2026-07", 3000], ["2026-12", 4800]] as const) {
      const { result } = await call(month ? { ...payload, options: { childcare_steady_state_month: month } } : payload);
      const spm = result.spm_units.spm_unit;
      const hh = result.households.household;
      expect(spm.child_care_subsidies[YEAR][0]).toBe(dollars);
      expect(spm.childcare_expenses[YEAR][0]).toBe(19200 - dollars);
      expect(hh.household_benefits[YEAR][0]).toBe(dollars);
      withoutCare ??= hh.household_net_income[YEAR][0] - dollars;
      expect(hh.household_net_income[YEAR][0]).toBeCloseTo(withoutCare + dollars, 2);
    }
  }, 480_000);

  it("rejects an invalid steady-state month with HTTP 400", async () => {
    const res = await fetch(peUrl(), { method: "POST", headers: peHeaders(),
      body: JSON.stringify(sweep(household("UT"), 60000, 61000, "2026-13").payload) });
    expect(res.status).toBe(400);
    expect((await res.json() as { message: string }).message).toContain("YYYY-MM");
  });
});
