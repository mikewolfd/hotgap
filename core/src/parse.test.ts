import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseMultiPointResponse, parsePEResponse, PEParseError, PERSON_LEVEL_PROGRAMS } from "./parse.js";
import { CCDF_MONTHS, ccdfBillingVariables, ccdfCopayVariable } from "./ccdfBalanceBilling.js";
import { CASH_PROGRAMS, PROGRAM_END_MIN } from "./types.js";

// Recorded from policyengine-us 2.5.0 (fixtures/README.md). The household is
// a CA single parent of a 5-year-old on a 101-point axis to $100k.
const fixture = JSON.parse(
  readFileSync(new URL("../../fixtures/pe-ca-single-1kid-101.json", import.meta.url), "utf8"),
);
const loadMa = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8"));

describe("parsePEResponse", () => {
  const maFixture = loadMa("pe-ma-married-3kids-11.json");

  it("retains Massachusetts calculation inputs from a recorded live sweep", () => {
    const points = parsePEResponse(maFixture, 11);
    expect(points[2].programs.tanf).toBe(9880);
    expect(points[2].maTafdc).toEqual({
      paymentStandard: 14280, nonFinancialEligible: true, unearnedIncome: 0,
      dependentCareDeduction: 0, clothingAllowance: 1500, infantBenefit: 0,
      duplicatedTanf: 0, engineUsedCorrectedGrant: false
    });
    expect(points[3].programs.tanf).toBe(0);
    // Inputs survive even where upstream's faulty financial test ends TANF.
    expect(points[3].maTafdc?.nonFinancialEligible).toBe(true);
  });

  it("retains the double-counted TAFDC only when told the model counts it twice", () => {
    // The same household from the public API's 1.764.6, which still carried
    // ma_tafdc inside household_state_benefits (policyengine-us #9470).
    const doubled = loadMa("pe-ma-married-3kids-11.public-1.764.6.json");
    expect(parsePEResponse(doubled, 11, { maTafdcDoubleCounted: true })[2].maTafdc?.duplicatedTanf).toBe(9880);
    // Off by default: the overlap is a floor over whatever fills
    // household_state_benefits, not a detection, so it is only taken when
    // the caller knows (client.ts probes).
    expect(parsePEResponse(doubled, 11)[2].maTafdc?.duplicatedTanf).toBe(0);
  });

  it("rejects incomplete, non-finite or malformed Massachusetts inputs", () => {
    const body = structuredClone(maFixture);
    body.result.spm_units.spm_unit.ma_tafdc_non_financial_eligible["2026"] = [true];
    expect(() => parsePEResponse(body, 11)).toThrow(PEParseError);
    body.result.spm_units.spm_unit.ma_tafdc_non_financial_eligible["2026"] = true;
    expect(parsePEResponse(body, 11)[0].maTafdc?.nonFinancialEligible).toBe(true);
    body.result.spm_units.spm_unit.ma_tafdc_payment_standard["2026"][0] = NaN;
    expect(() => parsePEResponse(body, 11)).toThrow(PEParseError);
    delete body.result.spm_units.spm_unit.ma_tafdc_countable_unearned_income;
    expect(() => parsePEResponse(body, 11)).toThrow(PEParseError);
  });

  it("produces one point per axis step with reconstructed earnings", () => {
    const points = parsePEResponse(fixture, 101);
    expect(points).toHaveLength(101);
    expect(points[0].earnings).toBe(0);
    expect(points[100].earnings).toBe(100000);
    expect(points[30].earnings).toBe(30000);
  });

  it("net income is PolicyEngine's net minus medical out-of-pocket, with the ACA subsidy left in", () => {
    const points = parsePEResponse(fixture, 101);
    const raw = fixture.result.households.household.household_net_income["2026"];
    expect(points[30].netIncome + points[30].medicalOOP).toBeCloseTo(raw[30], 6);
    expect(points[30].netIncome).toBeCloseTo(55684.94, 1);
    expect(points[31].netIncome).toBeCloseTo(33582.22, 1);
    // The premium tax credit is reported as the `aca` program, never subtracted.
    expect(points[30].programs.aca).toBeGreaterThan(6000);
    expect(points[0].programs.snap).toBeGreaterThan(0);
    expect(points[100].programs.snap).toBe(0);
  });

  it("sums person-level programs across people", () => {
    const points = parsePEResponse(fixture, 101);
    const raw = fixture.result.people;
    const youMed = raw.you.medicaid["2026"][0];
    const kidMed = raw.child1.medicaid["2026"][0];
    expect(points[0].programs.medicaid).toBeCloseTo(youMed + kidMed, 1);
  });

  it("subtracts MOOP only — the premium tax credit is not in household_net_income, so it must not be subtracted again", () => {
    const pts = parsePEResponse(fixture, 101);
    const raw = fixture.result.households.household.household_net_income["2026"];
    const moop = fixture.result.spm_units.spm_unit.spm_unit_medical_out_of_pocket_expenses["2026"];
    const ptc = fixture.result.tax_units.tax_unit.premium_tax_credit["2026"];
    const i = 50;
    expect(ptc[i]).toBeGreaterThan(1000); // only meaningful where a subsidy exists
    expect(pts[i].netIncome).toBeCloseTo(raw[i] - moop[i], 2);
  });

  it("splits person-level programs into the children's share by AGE, not by key name", () => {
    // translate.ts names the child "child1"; PolicyEngine's own web app (and
    // the July 2026 fixture) name it "your first dependent". Neither name is
    // what the split is keyed on.
    const body = JSON.parse(JSON.stringify(fixture));
    body.result.people["your first dependent"] = body.result.people.child1;
    delete body.result.people.child1;
    const points = parsePEResponse(body, 101);
    const youMed = fixture.result.people.you.medicaid["2026"][0];
    const kidMed = fixture.result.people.child1.medicaid["2026"][0];
    expect(points[0].childPrograms.medicaid).toBeCloseTo(kidMed, 1);
    expect(points[0].programs.medicaid - (points[0].childPrograms.medicaid ?? 0)).toBeCloseTo(youMed, 1);
    // Head Start belongs entirely to the child, so the household total and the
    // children's total are the same number wherever it is paid.
    const hs = points.findIndex((p) => p.programs.headstart > 0);
    expect(points[hs].childPrograms.headstart).toBeCloseTo(points[hs].programs.headstart, 6);
    expect(PERSON_LEVEL_PROGRAMS).toEqual(["medicaid", "chip", "wic", "ssi", "headstart"]);
  });

  it("reports no untracked benefits when household_benefits is absent (curves swept before it was asked for)", () => {
    const body = JSON.parse(JSON.stringify(fixture));
    delete body.result.households.household.household_benefits;
    const points = parsePEResponse(body, 101);
    expect(points.every((p) => p.otherBenefits === 0)).toBe(true);
    expect(points.every((p) => p.coverageGap === false)).toBe(true);
  });

  it("computes otherBenefits as household_benefits minus the tracked cash programs", () => {
    const tracked = parsePEResponse(fixture, 101).map((p) =>
      CASH_PROGRAMS.reduce((sum, id) => sum + (p.programs[id] ?? 0), 0),
    );
    // This household's only benefits are the tracked ones, so the recorded
    // remainder is float noise (under a fifth of a cent either way).
    expect(parsePEResponse(fixture, 101).every((p) => p.otherBenefits < 0.01)).toBe(true);
    const withBenefits = (values: number[]) => {
      const body = JSON.parse(JSON.stringify(fixture));
      body.result.households.household.household_benefits = { "2026": values };
      return parsePEResponse(body, 101);
    };
    expect(withBenefits(tracked.map((c) => c + 3000)).every((p) => Math.abs(p.otherBenefits - 3000) < 1e-6)).toBe(true);
    // Verified live 2026-09-14: for a household whose only benefits are the
    // tracked ones the two are equal to the dollar, so any negative remainder
    // is float noise and floors at 0 rather than becoming a negative benefit.
    expect(withBenefits(tracked.map((c) => c - 1e-9)).every((p) => p.otherBenefits === 0)).toBe(true);
  });

  it("computes stateCredits as the refundable credits the federal EITC and CTC do not explain", () => {
    // California's own credits (CalEITC and the Young Child Tax Credit) on
    // the recorded curve: $1,216 at $0 of earnings, a $3,239 peak, gone by
    // $40,000.
    const base = parsePEResponse(fixture, 101);
    expect(base[0].stateCredits).toBeCloseTo(1215.95, 1);
    expect(Math.max(...base.map((p) => p.stateCredits))).toBeCloseTo(3238.95, 1);
    expect(base.slice(40).every((p) => p.stateCredits === 0)).toBe(true);
    // Verified live 2026-09-15 against a Colorado single parent of three: at
    // $25,000, household_refundable_tax_credits $21,648 less eitc $7,997 and
    // refundable_ctc $3,375 is $10,276 of Colorado credits. The shape is
    // reproduced here on the committed CA fixture so the test needs no network.
    const withState = (extra: number) => {
      const body = JSON.parse(JSON.stringify(fixture));
      body.result.households.household.household_refundable_tax_credits = {
        "2026": base.map((p) => p.programs.eitc + p.programs.ctc + extra),
      };
      return parsePEResponse(body, 101);
    };
    expect(withState(10_276).every((p) => Math.abs(p.stateCredits - 10_276) < 1e-6)).toBe(true);
    // Float noise around a difference that is zero in most states floors at 0
    // rather than becoming a negative credit.
    expect(withState(-1e-9).every((p) => p.stateCredits === 0)).toBe(true);
    // A curve swept before the variable was asked for reports none.
    const body = JSON.parse(JSON.stringify(fixture));
    delete body.result.households.household.household_refundable_tax_credits;
    expect(parsePEResponse(body, 101).every((p) => p.stateCredits === 0)).toBe(true);
  });

  it("nets out premium_tax_credit_in_force (#10773) from both netIncome and stateCredits when served", () => {
    // From policyengine-us #10773 on, household_refundable_tax_credits and
    // household_net_income include premium_tax_credit_in_force (used_aca_ptc)
    // while spm_unit_medical_out_of_pocket_expenses remains net of used_aca_ptc.
    // Adding ptcInForce to both series must leave netIncome and stateCredits
    // unchanged, even where used_aca_ptc differs from the raw aca_ptc ceiling.
    const pre = parsePEResponse(fixture, 101);
    const ptc = fixture.result.tax_units.tax_unit.premium_tax_credit["2026"] as number[];
    const ptcInForce = ptc.map((v) => Math.round(v * 0.85 * 100) / 100);
    const body = structuredClone(fixture);
    body.result.tax_units.tax_unit.premium_tax_credit_in_force = { "2026": ptcInForce };
    body.result.households.household.household_net_income["2026"] =
      (fixture.result.households.household.household_net_income["2026"] as number[]).map((n, i) => n + ptcInForce[i]);
    body.result.households.household.household_refundable_tax_credits["2026"] =
      (fixture.result.households.household.household_refundable_tax_credits["2026"] as number[]).map((r, i) => r + ptcInForce[i]);
    const post = parsePEResponse(body, 101);
    expect(Math.max(...ptcInForce)).toBeGreaterThan(1000);
    for (let i = 0; i < 101; i++) {
      expect(post[i].netIncome).toBeCloseTo(pre[i].netIncome, 6);
      expect(post[i].stateCredits).toBeCloseTo(pre[i].stateCredits, 5);
      expect(post[i].programs.aca).toBeCloseTo(pre[i].programs.aca!, 6);
    }
  });

  it("keeps the whole child tax credit apart from the refundable part, and falls back to it", () => {
    // One child: the whole $2,200 credit at every point, while the refund
    // shrinks with the tax bill and is gone by $46,000.
    const pts = parsePEResponse(fixture, 101);
    expect(pts.every((p) => p.totalCtc === 2200)).toBe(true);
    expect(pts[20].programs.ctc).toBe(1700);
    expect(pts.slice(46).every((p) => p.programs.ctc === 0)).toBe(true);
    // A curve swept before `ctc` was asked for knows only the refundable series.
    const body = JSON.parse(JSON.stringify(fixture));
    delete body.result.tax_units.tax_unit.ctc;
    expect(parsePEResponse(body, 101).every((p) => p.totalCtc === p.programs.ctc)).toBe(true);
  });

  it("throws PEParseError on an error-status body", () => {
    expect(() => parsePEResponse({ status: "error", message: "nope" }, 101)).toThrow(PEParseError);
  });

  it("throws PEParseError when arrays are missing or wrong length", () => {
    expect(() => parsePEResponse({ status: "ok", result: {} }, 101)).toThrow(PEParseError);
  });

  it("broadcasts a forced-scalar program override across all points (take-up off)", () => {
    // A take-up override (e.g. head_start:0) comes back from PolicyEngine as a
    // scalar, not a per-axis array; parse must hold it constant across points.
    const body: any = JSON.parse(JSON.stringify(fixture));
    body.result.spm_units.spm_unit.spm_unit_capped_housing_subsidy = { "2026": 0 };
    const pts = parsePEResponse(body, 101);
    expect(pts).toHaveLength(101);
    expect(pts.every((p) => p.programs.housing === 0)).toBe(true);
  });

});

// Two points, and only the variables parsePEResponse insists on. The numbers
// are the live Colorado and Connecticut probes of 2026-09-15 at $25,000 and
// $45,000 (docs/upstream/evidence/childcare-co-full.json, childcare-ct-full.json).
const body = (state: string, subsidy: [number, number], benefits: [number, number]) => ({
  status: "ok",
  result: {
    axes: [[{ min: 25000, max: 45000, count: 2 }]],
    households: {
      h: {
        state_name: { "2026": state },
        household_net_income: { "2026": [45226, 45928] },
        household_benefits: { "2026": benefits },
      },
    },
    spm_units: {
      s: {
        snap: { "2026": [1553, 0] }, tanf: { "2026": [0, 0] },
        spm_unit_capped_housing_subsidy: { "2026": [0, 0] },
        free_school_meals: { "2026": [0, 0] }, reduced_price_school_meals: { "2026": [0, 0] },
        spm_unit_medical_out_of_pocket_expenses: { "2026": [0, 3169] },
        child_care_subsidies: { "2026": subsidy },
      },
    },
    tax_units: { t: { eitc: { "2026": [0, 0] }, refundable_ctc: { "2026": [0, 0] }, premium_tax_credit: { "2026": [0, 0] } } },
    people: { you: { age: { "2026": [30, 30] } }, child1: { age: { "2026": [3, 3] } } },
  },
});

describe("the state child-care subsidy", () => {
  it.each(["CO", "CT"])("counts the native subsidy once in %s and preserves an untracked benefit", (state) => {
    const [p] = parsePEResponse(body(state, [8850, 0], [1553 + 8850 + 3000, 0]), 2);
    expect(p.netIncome).toBe(45226);
    expect(p.otherBenefits).toBe(3000);
    expect(p.programs.childcare).toBe(8850);
  });

  it("is simply absent — not an error — on a curve that never asked for it", () => {
    const b = body("CT", [0, 0], [2577, 0]);
    delete (b.result.spm_units.s as Record<string, unknown>).child_care_subsidies;
    const points = parsePEResponse(b, 2);
    expect(points[0].programs.childcare).toBeUndefined();
    // …and such a body does not even need to carry a state.
    delete (b.result.households.h as Record<string, unknown>).state_name;
    expect(parsePEResponse(b, 2)[0].otherBenefits).toBe(1024);
  });

  it("preserves negative benefit and credit discrepancies", () => {
    const b = body("CT", [8850, 0], [10400, 0]);
    Object.assign(b.result.households.h, { household_refundable_tax_credits: { "2026": [500, 0] } });
    b.result.tax_units.t.eitc["2026"][0] = 1000;
    expect(parsePEResponse(b, 2)[0]).toMatchObject({ otherBenefits: -3, stateCredits: -500 });
  });
});

describe("the child-care bill (policy-data review R1)", () => {
  // The same Connecticut and Colorado bodies, now carrying the $9,600 bill as
  // the engine echoes it: the pre-subsidy input, and `childcare_expenses`,
  // which upstream computes as that less the subsidy.
  const withBill = (state: string, subsidy: [number, number], benefits: [number, number]) => {
    const b = body(state, subsidy, benefits);
    Object.assign(b.result.spm_units.s, {
      spm_unit_pre_subsidy_childcare_expenses: { "2026": 9600 },
      childcare_expenses: { "2026": [9600 - subsidy[0], 9600 - subsidy[1]] },
    });
    return b;
  };

  it.each(["DC", "MA", "ME", "NE", "NM", "OH", "OK", "RI", "WA", "WV"])(
    "accepts annual-only %s copays on older recordings until the subsidy ends", state => {
      const b = withBill(state, [4000, 0], [5553, 0]);
      const stale = state === "ME" ? 1040 : state === "RI" ? 2450 : 2100;
      Object.assign(b.result.spm_units.s, { [ccdfCopayVariable(state)!]: { "2026": [1200, stale] } });
      const [on, off] = parsePEResponse(b, 2);
      expect(on).toMatchObject({ childcareBill: 5200, balanceBillingSaved: 4400, netIncome: 45226 - 5200 });
      expect(on.childcareBill! - on.programs.childcare).toBe(1200);
      expect(off).toMatchObject({ childcareBill: 9600, netIncome: 45928 - 3169 - 9600 });
      expect(off).not.toHaveProperty("balanceBillingSaved");
    },
  );

  it("respects Colorado's lower native charge even without a copay and never subtracts it twice", () => {
    const b = withBill("CO", [4000, 4000], [5553, 4000]);
    Object.assign(b.result.spm_units.s, { childcare_expenses: { "2026": [800, 1200] } });
    expect(parsePEResponse(b, 2).map(p => p.childcareBill)).toEqual([4800, 5200]);
    Object.assign(b.result.spm_units.s, { co_ccap_capped_parent_fee: { "2026": [1200, -1] } });
    expect(parsePEResponse(b, 2).map(p => p.childcareBill)).toEqual([4800, 5200]);
  });

  it("keeps Colorado's nine private months even if a response also contains the three-month fee", () => {
    const b = withBill("CO", [7485.8, 1850.45], [9038.8, 1850.45]);
    Object.assign(b.result.spm_units.s, {
      spm_unit_pre_subsidy_childcare_expenses: { "2026": 33276 },
      childcare_expenses: { "2026": [11268, 27795] }, co_ccap_capped_parent_fee: { "2026": [11268, 2838] },
    });
    const [full, partial] = parsePEResponse(b, 2);
    expect(full.balanceBillingSaved).toBeCloseTo(14522.2);
    expect(partial.balanceBillingSaved).toBeCloseTo(3630.55);
    expect(partial.childcareBill! - partial.programs.childcare).toBeCloseTo(27795);
    expect(partial.netIncome).toBeLessThan(full.netIncome);
  });

  it("ignores penny noise but keeps a real Colorado subsidy below the annual program threshold", () => {
    const b = withBill("CO", [0.01, 50], [1553.01, 50]);
    Object.assign(b.result.spm_units.s, { childcare_expenses: { "2026": [6000, 9000] } });
    expect(parsePEResponse(b, 2).map(p => p.childcareBill)).toEqual([9600, 9050]);
  });

  it.each(["DC", "MA", "ME", "NE", "NM", "OH", "OK", "RI", "WA", "WV"])(
    "charges full price for nine private months in %s, including when an inactive copay is nonzero", state => {
      const b = withBill(state, [6000, 1500], [7553, 1500]);
      const { peSubsidyVariable: aid, peCopayVariable: fee } = ccdfBillingVariables(state)!;
      Object.assign(b.result.spm_units.s, {
        [aid]: Object.fromEntries(CCDF_MONTHS.map((m, i) => [m, [500, i < 9 ? 0 : 500]])),
        [fee]: Object.fromEntries(CCDF_MONTHS.map((m, i) => [m, [100, i < 9 ? 70 : 150]])),
      });
      const [full, partial] = parsePEResponse(b, 2);
      expect(full).toMatchObject({ childcareBill: 7200, balanceBillingSaved: 2400 });
      expect(partial).toMatchObject({ childcareBill: 9150, balanceBillingSaved: 450, netIncome: 45928 - 3169 - 9150 });
      expect(partial.childcareBill! - partial.programs.childcare).toBe(9 * 800 + 3 * 150);
    },
  );

  it("matches each monthly payment to its fee, caps fees at the remaining price, and honors a lower engine bill", () => {
    const b = withBill("DC", [60, 60], [1613, 60]);
    Object.assign(b.result.spm_units.s, {
      dc_ccsp: Object.fromEntries(CCDF_MONTHS.map((m, i) => [m, i < 3 ? 20 : 0])),
      dc_ccsp_copay: Object.fromEntries(CCDF_MONTHS.map((m, i) => [m, [-2, 100, 900][i] ?? 0])),
      childcare_expenses: { "2026": [9540, 7900] },
    });
    expect(parsePEResponse(b, 2).map(p => p.childcareBill)).toEqual([60 + 7200 + 100 + 780, 7960]);
  });

  it("rejects a missing or malformed month instead of applying an annual fee to a partial year", () => {
    const b = withBill("DC", [4000, 0], [5553, 0]);
    const fee = Object.fromEntries(CCDF_MONTHS.map(m => [m, [100, 0]]));
    Object.assign(b.result.spm_units.s, {
      dc_ccsp: Object.fromEntries(CCDF_MONTHS.map(m => [m, [400, 0]])), dc_ccsp_copay: fee,
    });
    fee["2026-09"] = [100];
    expect(() => parsePEResponse(b, 2)).toThrow(/bad series for dc_ccsp_copay/);
    delete fee["2026-09"];
    expect(() => parsePEResponse(b, 2)).toThrow(/bad value for dc_ccsp_copay/);
  });

  it("handles missing bill fields and the exact program activity boundary", () => {
    const b = withBill("DC", [PROGRAM_END_MIN, PROGRAM_END_MIN + 1], [1653, 101]);
    const spm = b.result.spm_units.s as Record<string, unknown>;
    spm.dc_ccsp_copay = { "2026": 0 };
    delete spm.childcare_expenses;
    expect(parsePEResponse(b, 2).map(p => p.childcareBill)).toEqual([9600, PROGRAM_END_MIN + 1]);
    delete spm.spm_unit_pre_subsidy_childcare_expenses;
    spm.childcare_expenses = { "2026": [9500, 9499] };
    expect(parsePEResponse(b, 2)[1]).toMatchObject({ childcareBill: 101, balanceBillingSaved: 9499 });
  });

  it.each(["VA", "CA", "TX"])("keeps full tuition in %s despite a lower reported out-of-pocket cost", state => {
    const b = withBill(state, [4000, 0], [5553, 0]);
    Object.assign(b.result.spm_units.s, { childcare_expenses: { "2026": [100, 0] }, dc_ccsp_copay: { "2026": 0 } });
    for (const p of parsePEResponse(b, 2)) {
      expect(p.childcareBill).toBe(9600);
      expect(p).not.toHaveProperty("balanceBillingSaved");
    }
  });

  it("charges the whole bill against a net income that holds the subsidy, in either kind of state", () => {
    // $8,850 of help against a $9,600 bill: the family pays $750 at $25,000
    // and the whole $9,600 at $45,000, once the subsidy has ended.
    const ct = parsePEResponse(withBill("CT", [8850, 0], [10403, 0]), 2);
    expect(ct.map((p) => p.netIncome)).toEqual([45226 - 9600, 45928 - 3169 - 9600]);
    expect(ct.map((p) => p.childcareBill)).toEqual([9600, 9600]);
    const co = parsePEResponse(withBill("CO", [8913, 0], [10466, 0]), 2);
    expect(co.map((p) => p.netIncome)).toEqual([45226 - 9600, 45928 - 3169 - 9600]);
  });

  it("is out of pocket what the engine says the family pays: the line equals net income without the subsidy less the net bill", () => {
    const [p] = parsePEResponse(withBill("CT", [8850, 0], [10403, 0]), 2);
    const withoutSubsidy = 45226 - 8850;
    expect(p.netIncome).toBe(withoutSubsidy - (9600 - 8850));
  });

  it("moves no step by the bill: the subsidy's end is the whole of the drop, as before", () => {
    const charged = parsePEResponse(withBill("CT", [8850, 0], [10403, 0]), 2);
    const uncharged = parsePEResponse(body("CT", [8850, 0], [10403, 0]), 2);
    expect(charged[1].netIncome - charged[0].netIncome).toBe(uncharged[1].netIncome - uncharged[0].netIncome);
  });

  it("reads the bill off `childcare_expenses` when the household does not claim the subsidy", () => {
    const b = body("CT", [0, 0], [2577, 0]);
    delete (b.result.spm_units.s as Record<string, unknown>).child_care_subsidies;
    Object.assign(b.result.spm_units.s, { childcare_expenses: { "2026": 9600 } });
    const points = parsePEResponse(b, 2);
    expect(points.map((p) => p.childcareBill)).toEqual([9600, 9600]);
    expect(points[0].netIncome).toBe(45226 - 9600);
  });

  it("leaves a body that says nothing of care unmarked, for evaluate.ts to charge from the answers", () => {
    const points = parsePEResponse(body("CT", [8850, 0], [10403, 0]), 2);
    expect(points[0].childcareBill).toBeUndefined();
    expect(points[0].netIncome).toBe(45226);
  });

  it("reads the recorded California fixture's own echoed bill", () => {
    const ca = parsePEResponse(JSON.parse(readFileSync(new URL("../../fixtures/pe-ca-single-1kid-101.json", import.meta.url), "utf8")), 101);
    expect(ca.every((p) => p.childcareBill !== undefined)).toBe(true);
  });
});

describe("the LIHEAP series (Plan 7)", () => {
  const body = (liheap: number[] | null) => ({
    status: "ok",
    result: {
      axes: [[{ min: 25000, max: 45000, count: 2 }]],
      households: { h: { state_name: { "2026": "MA" }, household_net_income: { "2026": [45226, 45928] }, household_benefits: { "2026": [1553, 0] } } },
      spm_units: {
        s: {
          snap: { "2026": [1553, 0] }, tanf: { "2026": [0, 0] }, spm_unit_capped_housing_subsidy: { "2026": [0, 0] },
          free_school_meals: { "2026": [0, 0] }, reduced_price_school_meals: { "2026": [0, 0] },
          spm_unit_medical_out_of_pocket_expenses: { "2026": [0, 0] },
          ...(liheap ? { ma_liheap: { "2026": liheap } } : {}),
        },
      },
      tax_units: { t: { eitc: { "2026": [0, 0] }, refundable_ctc: { "2026": [0, 0] }, premium_tax_credit: { "2026": [0, 0] } } },
      people: { you: { age: { "2026": [30, 30] } } },
    },
  });

  it("reads a served schedule as programs.liheap and adds it to net income where the model dropped it, once, out of the remainder", () => {
    const [p] = parsePEResponse(body([814, 0]), 2);
    expect(p.programs.liheap).toBe(814);
    expect(p.netIncome).toBe(45226 + 814);
    expect(p.otherBenefits).toBe(0);
  });

  it("adds nothing on a model that counts it, and is simply absent on a curve that never asked", () => {
    const [counted] = parsePEResponse(body([814, 0]), 2, { liheapCounted: true });
    expect(counted.netIncome).toBe(45226);
    expect(counted.programs.liheap).toBe(814);
    expect(parsePEResponse(body(null), 2)[0].programs.liheap).toBeUndefined();
  });
});

describe("parseMultiPointResponse", () => {
  it("matches parsePEResponse point-for-point on the CA and MA fixtures, including $0 care bills", () => {
    const toMulti = (axisBody: any, indices: number[]) => {
      const r = axisBody.result;
      const hSrc = Object.values(r.households)[0] as Record<string, Record<string, unknown>>;
      const sSrc = Object.values(r.spm_units)[0] as Record<string, Record<string, unknown>>;
      const tSrc = Object.values(r.tax_units)[0] as Record<string, Record<string, unknown>>;
      const slice = (obj: Record<string, Record<string, unknown>>, idx: number) =>
        Object.fromEntries(Object.entries(obj).filter(([k]) => k !== "members").map(([k, v]) => {
          const yr = v["2026"];
          return [k, { "2026": Array.isArray(yr) ? yr[idx] : yr }];
        }));
      const households: Record<string, unknown> = {}, spm_units: Record<string, unknown> = {}, tax_units: Record<string, unknown> = {}, people: Record<string, unknown> = {};
      indices.forEach((srcIdx, i) => {
        const members = Object.keys(r.people).map((pKey) => `p${i}_${pKey}`);
        households[`p${i}_household`] = { ...slice(hSrc, srcIdx), members };
        spm_units[`p${i}_spm_unit`] = { ...slice(sSrc, srcIdx), members };
        tax_units[`p${i}_tax_unit`] = { ...slice(tSrc, srcIdx), members };
        for (const [pKey, pVal] of Object.entries(r.people as Record<string, Record<string, Record<string, unknown>>>)) {
          people[`p${i}_${pKey}`] = slice(pVal, srcIdx);
        }
      });
      return { status: "ok", result: { households, spm_units, tax_units, people } };
    };

    const axisPts = parsePEResponse(fixture, 101);
    const idxs = [0, 1, 15, 30];
    const multiPts = parseMultiPointResponse(toMulti(fixture, idxs), idxs.map((i) => i * 1000));
    expect(multiPts).toEqual(idxs.map((i) => axisPts[i]));

    const maFixture = loadMa("pe-ma-married-3kids-11.json");
    const maAxis = parsePEResponse(maFixture, 11);
    const maMulti = parseMultiPointResponse(toMulti(maFixture, [0, 2, 3]), [0, 2, 3].map((i) => maAxis[i].earnings));
    expect(maMulti).toEqual([maAxis[0], maAxis[2], maAxis[3]]);

    expect(parseMultiPointResponse({ status: "ok", result: {} }, [])).toEqual([]);
  });
});

describe("2.294.0 receipt rows", () => {
  const y = (n: number | string) => ({ "2026": n });
  function sample() {
    const h = {
      members: ["p0_you", "p0_child"], state_name: y("AK"), household_market_income: y(3000),
      household_net_income: y(2000), household_benefits: y(99), household_tax_before_refundable_credits: y(480),
      household_state_tax_before_refundable_credits: y(55), household_refundable_state_tax_credits: y(26),
      household_refundable_local_tax_credits: y(9),
    };
    const s = {
      snap: y(0), tanf: y(0), housing_assistance: y(100), spm_unit_capped_housing_subsidy: y(110),
      free_school_meals: y(0), reduced_price_school_meals: y(0), spm_unit_medical_out_of_pocket_expenses: y(0),
    };
    const t = {
      eitc: y(0), refundable_ctc: y(0), premium_tax_credit: y(0), income_tax_before_refundable_credits: y(150),
      employee_payroll_tax: y(25), income_tax_refundable_credits_in_force: y(31), repaid_advance_ptc_in_force: y(10),
    };
    return {
      households: { p0_household: h }, spm_units: { p0_spm_unit: s },
      tax_units: { p0_tax_unit: t, p0_second: { ...t, income_tax_before_refundable_credits: y(120) } },
      people: {
        p0_you: { age: y(30), self_employment_tax: y(20), dependent_income_tax: y(0), ak_permanent_fund_dividend: y(1000) },
        p0_child: { age: y(16), self_employment_tax: y(5), dependent_income_tax: y(15), ak_permanent_fund_dividend: y(1000) },
      },
    };
  }

  it("reads scalar monthly values in independent households without a reported out-of-pocket bill", () => {
    const result = sample();
    result.households.p0_household.state_name = y("WA");
    Object.assign(result.spm_units.p0_spm_unit, {
      spm_unit_pre_subsidy_childcare_expenses: y(12000), child_care_subsidies: y(1800),
      wa_wccc: Object.fromEntries(CCDF_MONTHS.map((m, i) => [m, i < 9 ? 0 : 600])),
      wa_wccc_copay: Object.fromEntries(CCDF_MONTHS.map(m => [m, 200])),
    });
    expect(parseMultiPointResponse({ status: "ok", result }, [77000])[0])
      .toMatchObject({ childcareBill: 11400, balanceBillingSaved: 600 });
  });

  it("sums all returns and people once in axes and in batches and retains signed remainders", () => {
    const result = sample();
    const [axis] = parsePEResponse({ status: "ok", result: { ...result, axes: [[{ count: 1, min: 1000, max: 1000 }]] } }, 1);
    const [batch] = parseMultiPointResponse({ status: "ok", result }, [1000]);
    expect(batch).toEqual(axis);
    expect(axis.taxes).toEqual({
      federalIncomeTax: 285, employeePayrollTax: 50, selfEmploymentTax: 25, stateIncomeTax: 55,
      localAndOtherTax: 65, totalTaxBeforeCredits: 480, federalRefundableCredits: 62,
      stateRefundableCredits: 26, localRefundableCredits: 9, repaidAdvancePtc: 20, akPfd: 2000,
    });
    expect(axis.programs.housing).toBe(100);
    expect(axis.otherBenefits).toBe(-1);
    expect(axis.stateCredits).toBe(26);
    result.households.p0_household.household_tax_before_refundable_credits = y(410);
    expect(parseMultiPointResponse({ status: "ok", result }, [1000])[0].taxes!.localAndOtherTax).toBe(-5);
  });

  it("keeps negative legacy credit differences visible and falls back only on missing housing", () => {
    const body = structuredClone(fixture);
    const h = body.result.households.household;
    h.household_refundable_tax_credits = y(10);
    const t = body.result.tax_units.tax_unit;
    Object.assign(t, { eitc: y(13), refundable_ctc: y(0), premium_tax_credit_in_force: y(0) });
    Object.assign(body.result.spm_units.spm_unit, { housing_assistance: { "2026": null }, spm_unit_capped_housing_subsidy: y(17) });
    const [p] = parsePEResponse(body, 101);
    expect(p.taxes).toBeUndefined();
    expect(p.stateCredits).toBe(-3);
    expect(p.programs.housing).toBe(17);
  });

  it.each([
    ["CT", "assigned_ct_covered_connecticut", "assigned_ct_temporary_premium_assistance"],
    ["NM", "assigned_nm_premium_assistance", "assigned_nm_puente_health_premium_assistance"],
  ])("sums both assigned programs for %s without counting their ungated amounts", (state, first, second) => {
    const body = structuredClone(fixture);
    body.result.households.household.state_name = y(state);
    Object.assign(body.result.tax_units.tax_unit, { [first]: y(70), [second]: y(20), [first.slice(9)]: y(1000) });
    expect(parsePEResponse(body, 101)[0].statePremiumAssistance).toBe(90);
  });
});
