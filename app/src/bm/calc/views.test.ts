import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { reapplyEmployerCoverage, evaluateOffline, readData, STATE_CODES, type HouseholdFlags, type ReportingRule } from "@hotgap/core";
import { bind, bmT, loadCatalog } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { buildVerdictFacts, renderMessage, setupFromFlags, validateSetup,
  type BuildVerdictFactsInput, type VerdictFacts } from "../model/index.js";
import { esc, moneyScale, onScale } from "../shared/html.js";
import { renderMoneyCurve } from "./chart.js";
import { renderHandout } from "./handout.js";
import { renderSetupSection } from "./setupView.js";
import {
  plainRule, renderCalculatorMain, renderCcdfGapNotice, renderCompareStrip, renderDropList, renderErrorState,
  renderLoadingState, renderMoneyTable, renderProgramBars, renderReportingCard, renderReports, renderShareButtons, renderUnclaimedBands,
  renderVerdictBand, renderWaitlistNotices,
} from "./views.js";

it("keeps translated reporting keys tied to every published rule and question", () => {
  type Rules = Record<string, ReportingRule>;
  const data = readData<{ federal: Rules; states: Record<string, Rules> }>("reporting-rules.json")!;
  const checkRules = (rules: Rules, prefix = "") => {
    for (const [program, rule] of Object.entries(rules)) {
      const key = "reports.rules." + (prefix + program).toLowerCase();
      expect(bmT(key + ".summary")).toBe(plainRule(rule.triggerSummary));
      expect(bmT(key + ".question")).toBe(plainRule(rule.verbatimQuestion));
    }
  };
  checkRules(data.federal);
  for (const [state, rules] of Object.entries(data.states)) checkRules(rules, state + ".");
});

function example(flags: HouseholdFlags = {}, opts: Partial<BuildVerdictFactsInput> = {}) {
  const setup = setupFromFlags({ state: "CO", kids: "3,7", pay: "18.27", hours: "40", "heavy-hours": "50",
    "childcare-subsidy": true, "ccdf-enrolled": true, "no-wic": true, ...flags });
  const v = validateSetup(setup);
  if (!v.ok) throw Error(JSON.stringify(v.errors));
  const evaluation = evaluateOffline(v.answers)!;
  evaluation.unclaimed = [{ program: "wic", annual: 1212 }];
  const facts = buildVerdictFacts({ setup, surface: "citizen", evaluation, t: bmT, ...opts });
  return { facts, setup, evaluation };
}

it.each(["CO", "DC"])("explains the capped provider bill in %s and restores private tuition without help", state => {
  const { setup, evaluation } = example({ state, pay: "40000", unit: "year" });
  const points = evaluation.curve.points.map(p => ({
    ...p, childcareBill: 13200, balanceBillingSaved: 10800, programs: { ...p.programs, childcare: 12000 },
  }));
  const facts = (takesAid: boolean) => buildVerdictFacts({
    setup: { ...setup, getsChildcareSubsidy: takesAid }, surface: "citizen", t: bmT,
    evaluation: { ...evaluation, answers: { ...evaluation.answers, monthlyChildcare: null, getsChildcareSubsidy: takesAid },
      curve: { ...evaluation.curve, points } },
  });
  const on = facts(true), off = facts(false);
  const cap = bmT(state === "DC" ? "receipt.rows.childcareBillCappedDc" : "receipt.rows.childcareBillCapped",
    { who: "self", cost: "$100/mo", market: "$2,000/mo", copay: "yes" });
  expect(renderMoneyTable(on)).toContain(cap);
  expect(renderMoneyCurve(on)).toContain(bmT("receipt.cappedCare"));
  expect(renderMoneyCurve(off)).toContain(bmT("receipt.fixedCare"));
  expect(renderMoneyTable(on)).not.toContain(bmT("receipt.ccdfCapGapNote"));
  expect(renderMoneyTable(off)).not.toContain(cap);
  expect(off.now.receipt.lines.find(l => l.id === "childcareBill")!.annual).toBe(-24000);
  expect(on.now.receipt.netIncomeAnnual - off.now.receipt.netIncomeAnnual).toBe(22800);
});

it("shows the above-cap note only for a subsidized bill in a state that allows the charge", () => {
  for (const state of ["CO", "DC", "TX"]) {
    const { setup, evaluation } = example({ state, pay: "40000", unit: "year" });
    const points = evaluation.curve.points.map(p => ({ ...p, childcareBill: 24000, balanceBillingSaved: undefined,
      programs: { ...p.programs, childcare: 10800 } }));
    const facts = buildVerdictFacts({ setup, surface: "citizen", t: bmT,
      evaluation: { ...evaluation, answers: { ...evaluation.answers, monthlyChildcare: null }, curve: { ...evaluation.curve, points } } });
    expect(renderMoneyTable(facts).includes(bmT("receipt.ccdfCapGapNote")), state).toBe(state === "TX");
    expect(renderVerdictBand(facts).includes("above the state cap"), state).toBe(state === "TX");
  }
});

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
// Keep each outer summary, but remove its closed body, including nested tax details.
function fold(html: string): string {
  let withoutBodies = html;
  while (withoutBodies.includes("<details")) {
    const start = withoutBodies.lastIndexOf("<details");
    const end = withoutBodies.indexOf("</details>", start);
    if (end < 0) throw Error("Unclosed disclosure");
    const summary = withoutBodies.slice(start, end).match(/<summary[\s\S]*?<\/summary>/)![0];
    withoutBodies = withoutBodies.slice(0, start) + summary + withoutBodies.slice(end + "</details>".length);
  }
  return text(withoutBodies.replace(/<span class="bm-sr-only">[^<]*<\/span>/g, ""));
}

const css = readFileSync(new URL("../../../../design/system/benefits-meter.css", import.meta.url), "utf8");
const definitions = css.replace(/\/\*[\s\S]*?\*\//g, "");
const shipped = new Set([...definitions.matchAll(/\.(bm-[\w-]+)/g)].map(m => m[1]));
const forbidden = /\u2014|hotgap|\b(eligibility|portal|verify|compliance|case)\b/i;
function check(html: string) {
  expect(html).not.toMatch(/href="[^"]*(\/places|#story)|class="[^"]*\bhg[-]|>211<\/a>/i);
  expect(text(html)).not.toMatch(forbidden);
  const used = [...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
  expect(used.filter(name => name.startsWith("bm-") && !shipped.has(name))).toEqual([]);
}

function firstAnswer(html: string) {
  const first = html.split('id="result-top"')[1].split('<aside')[0];
  expect(first).toContain("bm-chart__plot");
  return fold(first.slice(first.indexOf(">") + 1));
}

it("keeps the first citizen answer under 120 words, then shows program bars and offers", () => {
  const { facts } = example();
  expect(facts.unclaimed).toHaveLength(1);
  for (const unclaimed of [facts.unclaimed, []]) {
    const html = renderCalculatorMain({ ...facts, unclaimed });
    const visible = fold(html);
    expect(visible).toContain("Share this");
    expect(visible).toContain("Where the money goes");
    expect(visible).not.toContain("Copy blank link");
    expect(visible).not.toContain("waiting lists");
    const answer = firstAnswer(html);
    expect(answer.split(/\s+/).length, answer).toBeLessThanOrEqual(120);
    expect(visible).toContain("Where each program ends");
    expect(html).toContain('<section id="programs"');
    expect(html).toContain('class="bm-programs__bar');
    if (unclaimed.length) expect(visible).toContain("Help you may qualify for");
    expect(html).toContain('id="lever-care-details"');
    const detailsCount = html.match(/<details (?![^>]*id="lever-care-details")/g)?.length ?? 0;
    expect(detailsCount).toBeGreaterThanOrEqual(5);
    expect(detailsCount).toBeLessThanOrEqual(7);
    expect(html).not.toContain("bm-reports");
    expect(html.match(/<h1 /g)).toHaveLength(1);
    check(html);
  }
  // NC Now keeps entry-limit notice above chart, chart (entry limit) tag, WIC offer, and word joiner on minus sign within 120 words.
  const ncNow = example({ state: "NC", zip: "27601", "ccdf-enrolled": true, "no-wic": true, "no-tanf": true }).facts;
  const ncHtml = renderCalculatorMain(ncNow);
  const ncVisible = fold(ncHtml);
  expect(firstAnswer(ncHtml).split(/\s+/).length, ncVisible).toBeLessThanOrEqual(120);
  expect(ncVisible).toContain("Help you may qualify for");
  expect(ncVisible).toContain("All-in includes 1/12 of yearly tax credits");
  expect(ncHtml).toContain("−\u2060$");
  expect(ncHtml).toContain("(entry limit)");
  expect(ncHtml.indexOf('class="bm-notice"')).toBeLessThan(ncHtml.indexOf('<figure class="bm-card bm-chart'));
  expect(renderCalculatorMain(example({ state: "NC", zip: "27601", "ccdf-enrolled": true }, { pick: { kind: "pay", amount: 27 } }).facts)).toContain("cutoff (entry limit):");
  // Real cliffs surface Past the drop inside the action strip with aligned lower bound; enrolled NC gap merges into one decision-led amber card.
  const ncNewCliff = renderCalculatorMain(example({ state: "NC", zip: "27601", "ccdf-enrolled": false, "no-wic": true, "no-tanf": true }, { pick: { kind: "pay", amount: 27 } }).facts);
  expect(ncNewCliff).toContain('id="jump-recover"');
  expect(ncNewCliff).toContain("($53k–$55k)");
  expect(ncNewCliff).toContain("Already receiving child care help?");
  const ncEnrolledCliff = renderCalculatorMain(example({ state: "NC", zip: "27601", "ccdf-enrolled": true, "no-wic": true, "no-tanf": true }, { pick: { kind: "pay", amount: 27 } }).facts);
  expect(ncEnrolledCliff).not.toContain('id="jump-recover"');
  expect(ncEnrolledCliff).toContain("Check North Carolina's continuing child care limit before deciding on $27/hr");
  expect(ncEnrolledCliff).not.toContain("calc-gap-banner");
  expect(ncEnrolledCliff).toContain("calc-gap-verdict-help");
  // Universal school meals states (e.g. CO) move school meals to "No income report needed" and clarify participating public schools.
  const coRaise = renderCalculatorMain(example({ state: "CO" }, { pick: { kind: "pay", amount: 20.27 } }).facts);
  expect(coRaise).toContain("No income report needed");
  expect(coRaise).toContain("Free in participating public schools");
  expect(coRaise).toContain("Meals stay free at participating public schools here regardless of income.");
  expect(coRaise).toContain("Federal FY2026 85% state median income table");
  expect(coRaise).not.toContain("Will our meal benefits last through this school year");
  const coHigh = example({ state: "CO", pay: "55", "childcare-subsidy": false, "no-snap": true, "no-medicaid": true, "no-tanf": true }, { surface: "helper", pick: { kind: "pay", amount: 60 }, anonymousHandout: true });
  const coAnonHandout = renderHandout(coHigh.facts, coHigh.setup);
  expect(coAnonHandout).toContain("Are school meals free for all students at the school, and is a household income form still needed for fee waivers?");
  expect(coAnonHandout).not.toContain("and Does the office");
  // Non-universal state (e.g. TX) keeps standard school-meals reporting prompt.
  const txRaise = renderCalculatorMain(example({ state: "TX" }, { pick: { kind: "pay", amount: 20.27 } }).facts);
  expect(txRaise).toContain("Usually no mid-year report");
  expect(txRaise).toContain("Will our meal benefits last through this school year");
  // Helper program bars hide the unused striped "Could get" legend swatch when no unmapped offer exists.
  const helperNoUnclaimed = renderCalculatorMain(example({ state: "CO", "no-wic": false, "no-tanf": false }, { surface: "helper" }).facts);
  expect(helperNoUnclaimed).not.toContain("Could get, not signed up");
  // Hours summary states straight-time pay and active child care limit mode.
  const coCliff = renderCalculatorMain(example({ state: "CO", "ccdf-enrolled": true }, { pick: { kind: "pay", amount: 25 } }).facts);
  expect(coCliff).toContain("at straight-time pay");
  expect(coCliff).toContain("continuing-enrollment child care limits");
});

// Isolate the two adult coverage boundaries. The employer branch removes
// Marketplace credits, while children's coverage continues past both limits.
function healthExample(spouse = 25, plan = false, enrolled = false, state = "DC", rate = "17") {
  const { setup, evaluation } = example({ state, married: true, kids: "3", pay: "17", hours: "40",
    "spouse-pay": rate, "spouse-hours": String(spouse), "employer-coverage": plan, "no-medicaid": !enrolled });
  const cutoff = spouse === 25 ? 15000 : 6000, marketplace = spouse === 25 ? 33000 : 24000;
  evaluation.source = "live";
  evaluation.curve.points = evaluation.curve.points.map(p => {
    const annual = p.earnings;
    const medicaid = annual <= cutoff ? 20000 : 0;
    const aca = !plan && annual >= marketplace && annual < 85000 ? 6000 : 0;
    const netIncome = spouse === 25 ? 2722 * 12 + annual - 35360 : (plan ? 2539 : 2775) * 12 + annual - 28288;
    return { ...p, netIncome, medicalOOP: plan || annual >= marketplace ? 4800 : 0, coverageGap: false,
      programs: { ...p.programs, aca, medicaid: enrolled ? medicaid + 6000 : 0, chip: 0 },
      childPrograms: { medicaid: enrolled ? 6000 : 0 } };
  });
  if (!enrolled) evaluation.unclaimedCurve = evaluation.curve.points.map(({ earnings }) => ({
    earnings, adultMedicaid: earnings <= cutoff ? 20000 : 0, childMedicaid: 6000,
  }));
  return { setup, evaluation, surface: "citizen" as const, t: bmT };
}

it.each(["citizen", "helper"] as const)("names the actual adult plan above and below DC Medicaid for %s", surface => {
  const input = { ...healthExample(), surface };
  const compare = (hours: number) => buildVerdictFacts({ ...input, pick: { kind: "schedule", hours } });
  const f = compare(32);
  expect(f.levers.selected.householdAnnualPay).toBe(50388);
  const bars = renderProgramBars(f);
  expect(bars).toContain("Healthy DC Plan (Basic Health Program)");
  expect(bars).toContain("covered if enrolled");
  expect(bars).toContain("$37,100 to $55,100 · about 36 hrs/wk at $17/hr");
  expect(f.programs.find(p => p.programId === "bhp")).toMatchObject({
    fromAnnual: 15000, untilAnnual: 33000, householdUntilAnnual: 55100, status: "could", available: true,
  });
  expect(renderVerdictBand(f)).toContain("Health premiums drop to $0 if you enroll in Healthy DC Plan");
  expect(renderVerdictBand(f)).not.toContain("enroll in DC Medicaid");
  expect(renderVerdictBand(compare(16))).toContain("enroll in DC Medicaid");
  expect(compare(38).compared?.enrollment).toBeNull();
  const covered = buildVerdictFacts({ ...healthExample(25, false, true), surface, pick: { kind: "schedule", hours: 32 } });
  expect(covered.programs.find(p => p.programId === "bhp")?.status).toBe("on");
  expect(covered.compared?.enrollment).toBeNull();
});

it.each([["NY", "Essential Plan"], ["MN", "MinnesotaCare"], ["OR", "OHP Bridge"]])("uses the state profile name and excludes gaps in %s", (state, name) => {
  const input = healthExample(25, false, false, state);
  const f = buildVerdictFacts({ ...input, pick: { kind: "schedule", hours: 32 } });
  expect(f.compared?.enrollment?.params?.name).toBe(name);
  expect(renderProgramBars(f)).toContain(name + " (Basic Health Program)");
  input.evaluation.curve.points[20].coverageGap = true;
  expect(buildVerdictFacts(input).programs.some(p => p.programId === "bhp")).toBe(false);
});

it.each([false, true])("plots frozen pay and all-in totals, with both schedules and plan offer %s", plan => {
  const baseline = healthExample();
  const f = buildVerdictFacts({ ...healthExample(35, plan), baseline, pick: { kind: "schedule", hours: 32 } });
  const chart = renderMoneyCurve(f);
  const x = onScale(57460 - 30940, f.axisTop);
  const scale = moneyScale(f.curveSeries.map(p => p.keptMonthly));
  expect(chart).toContain(`class="bm-chart__dot" style="--x:${x};--y:${scale.yOf(2722)}"`);
  expect(chart).toContain(`bm-chart__tick--second-line" style="--x:${x};`);
  expect(chart).toContain("$57k = Now");
  expect(chart).toContain(`32h + 35h: ${plan ? "$2,539" : "$2,775"}`);
  expect(renderMoneyTable(f)).toContain('You 32h + spouse 35h<span class="bm-table__rate">$17/hr');
  const contact = renderReportingCard(f);
  expect(contact).toContain("DC Health Link");
  if (plan) {
    expect(f.programs.some(p => p.programId === "bhp")).toBe(false);
    expect(contact).toContain("report a job health plan offer");
    expect(contact).toContain("stop advance tax credits and end Marketplace coverage");
    expect(contact).not.toContain("update my expected income");
  } else expect(contact).toContain("update my expected income");
});

it("distinguishes two hourly rates when only the spouse's pay changes", () => {
  const f = buildVerdictFacts({ ...healthExample(25, false, false, "DC", "18"), baseline: healthExample() });
  expect(renderMoneyCurve(f)).toContain("40h + 25h:");
  expect(renderMoneyTable(f)).toContain('You 40h + spouse 25h<span class="bm-table__rate">$17/hr + $18/hr');
});

it("shows the job offer script for a plan-only change, and no Marketplace script when neither schedule uses credits", () => {
  const baseline = healthExample();
  const planOnly = buildVerdictFacts({ ...healthExample(25, true), baseline });
  expect(renderReportingCard(planOnly)).toContain("report a job health plan offer");
  const noMarketplace = healthExample(25, true);
  const f = buildVerdictFacts({ ...noMarketplace, baseline: noMarketplace, pick: { kind: "pay", amount: 18 } });
  expect(f.reportingRules.some(r => r.program === "aca")).toBe(false);
  expect(renderReportingCard(f)).not.toContain("DC Health Link");
});

it("preserves every headline sentence, receipt total, loss and reporting deadline for the same raise", () => {
  const input = { pick: { kind: "pay", amount: 20.27 } } as const;
  const { facts: citizen, setup, evaluation } = example({}, input);
  const helper = buildVerdictFacts({ ...input, evaluation, setup, t: bmT, surface: "helper" });
  expect(citizen.headline.numbers).toEqual(helper.headline.numbers);
  expect(citizen.headline.additionalDetails.length).toBeGreaterThan(0);
  expect(citizen.drops.some(d => d.isAhead)).toBe(true);
  expect(citizen.reportingRules.some(r => r.windowDays === 10)).toBe(true);
  for (const f of [citizen, helper]) {
    const screen = renderCalculatorMain(f), paper = renderHandout(f, setup);
    if (f.surface === "citizen") {
      // Both contact cards and reporting rules follow the program bars.
      expect(screen.indexOf("bm-reports")).toBeLessThan(screen.indexOf('id="money"'));
      expect(screen).toContain(bmT("reports.titleRaise"));
    }
    for (const html of [screen, paper]) {
      check(html);
      if (html === screen || f.surface === "citizen") expect(html).toContain(renderVerdictBand(f));
      if (html === screen || f.surface === "citizen") {
        for (const msg of f.headline.additionalDetails) expect(html).toContain(esc(renderMessage(msg, bmT)));
      }
      for (const { receipt } of [citizen.now, citizen.compared!.snapshot]) {
        for (const n of [receipt.keptMonthly, receipt.keptEachMonthMonthly, receipt.atTaxTimeAnnual]) {
          expect(html).toContain(`<td>${money(n)}`);
        }
      }
      for (const d of citizen.handout.dropsAhead) expect(html).toContain(money(d.lossPerMonth));
      expect(html).toContain(esc(citizen.reportingRules[0].verbatimQuestion));
      expect(html).toContain("10th of the following month");
      expect(html).toContain("within 10 calendar days");
      expect(html).toContain("El Paso County Department");
      expect(html).toContain("Where state deadlines are not listed, federal baseline rules are shown;");
      if (html === screen && f.surface === "helper") expect(html).toContain("ask the local office to confirm.");
      else expect(html).toContain(bmT("reports.federalFloorNote"));
    }
    expect(screen).toContain('href="tel:7196360000"');
    expect(screen.includes('id="print"')).toBe(f.surface === "helper");
    expect(screen.includes("calc-columns")).toBe(f.surface === "helper");
  }
});

it("keeps both warnings visible inside the budget at the North Carolina child care cutoff", () => {
  const probe = example({ state: "NC" }).facts;
  const drop = probe.drops.find(d => d.toAnnual > 20000) ?? probe.drops[0];
  const midHourly = (((drop.fromAnnual + drop.toAnnual) / 2) / 2080).toFixed(2);
  const { facts } = example({ state: "NC", pay: midHourly, "medicare-stop": true, "continue-anyway": true });
  const visible = firstAnswer(renderCalculatorMain(facts));
  expect(facts.headline.numbers.bracket).not.toBeNull();
  expect(visible).toContain(bmT("verdict.notCounted"));
  expect(visible).toContain(renderMessage(facts.ccdfModelGap!.message, bmT));
  expect(visible).toContain(money(facts.nextDrop!.lossPerMonth));
  expect(visible.split(/\s+/).length).toBeLessThanOrEqual(120);
});

it("gives the helper up to two pinned columns, names heavy weeks and marks a bracket as after the drop", () => {
  const probe = example().facts;
  const drop = probe.drops.find(d => d.toAnnual > probe.now.annualPay) ?? probe.drops[0];
  const midHourly = Number((((drop.fromAnnual + drop.toAnnual) / 2) / 2080).toFixed(2));
  const opts = { surface: "helper", pick: { kind: "pay", amount: midHourly },
    pins: [{ kind: "heavy" }, { kind: "pay", amount: 24 }] } as const;
  const { facts } = example({}, opts);
  expect(facts.compared?.snapshot.besideDrop).toBeTruthy();
  expect(facts.pinned).toHaveLength(2);
  const html = renderCalculatorMain(facts);
  expect(html).toContain("after the drop");
  expect(html).toContain(`${money(drop.fromAnnual)} – ${money(drop.toAnnual)}`);
  expect(html).toContain("Heavy weeks");
  expect(html).toContain('id="clear-pins"');
  expect(html).not.toContain('id="pin"');
  expect(renderMoneyTable(facts).split("</table>")[0].match(/<th scope="col">/g)).toHaveLength(5);
  expect(renderCalculatorMain({ ...facts, pinned: [] })).toContain('id="pin"');
  const strip = renderCompareStrip(facts, { typedValue: '"><bad>', typedError: "Too <high>" });
  expect(strip).toContain('aria-invalid="true"');
  expect(strip).toContain("Too &lt;high&gt;");
  expect(strip).not.toContain("<bad>");
  expect(strip).toContain("Heavy weeks");
  check(strip);
  expect(renderReportingCard(example({}, { pick: { kind: "pay", amount: 10 } }).facts)).toBe("");
});

it("keeps typed comparisons in the household's pay unit when there is no hours chart", () => {
  for (const [unit, pay] of [["week", "720"], ["month", "3200"], ["year", "38000"]] as const) {
    const { facts } = example({ pay, unit });
    const strip = renderCompareStrip(facts, { unit });
    expect(strip).toContain('id="other-pay"');
    expect(strip).toContain("/" + unit);
    expect(strip).not.toContain("/hr");
    expect(renderCalculatorMain(facts)).not.toContain('id="hours"');
  }
});

it("shows five tax rows for exact receipts, including components omitted at zero, and only a badge on legacy data", () => {
  const { evaluation, setup } = example();
  const legacyPoints = evaluation.curve.points.map(({ taxes: _t, ...rest }) => rest);
  const legacyFacts = buildVerdictFacts({
    setup, surface: "citizen", t: bmT,
    evaluation: { ...evaluation, curve: { ...evaluation.curve, points: legacyPoints } },
  });
  const legacy = renderMoneyTable(legacyFacts);
  expect(legacy).toContain('class="bm-chip bm-chip--estimate">new-applicant 2026 baseline');
  expect(legacy).toContain(bmT("receipt.legacyBaselineNote"));
  expect(legacy).not.toContain("tax-breakdown");
  const points = evaluation.curve.points.map(p => ({ ...p, taxes: {
    totalTaxBeforeCredits: 6240, federalIncomeTax: 1200, employeePayrollTax: 2400, selfEmploymentTax: 0,
    stateIncomeTax: 2160, localAndOtherTax: 480, repaidAdvancePtc: 0, federalRefundableCredits: 1200,
    stateRefundableCredits: 0, localRefundableCredits: 0,
  } }));
  const input = { setup, pick: { kind: "pay", amount: 22 }, t: bmT,
    evaluation: { ...evaluation, source: "live", curve: { ...evaluation.curve, points } } } as const;
  const live = buildVerdictFacts({ ...input, surface: "helper" });
  const citizen = buildVerdictFacts({ ...input, surface: "citizen" });
  const html = renderMoneyTable(live);
  expect(html).not.toContain("baseline");
  const tax = html.split('<details class="bm-disclosure" id="tax-breakdown">')[1];
  expect(tax.match(/<th scope="row"/g)).toHaveLength(5);
  expect(tax).toMatch(/Self-employment tax<\/th>\s*<td>\$0<\/td>/);
  for (const line of live.now.receipt.lines.find(l => l.id === "taxes")!.subLines!) {
    expect(tax).toContain(bmT(line.labelKey));
    expect(tax).toContain(`<td>${money(line.monthly)}`);
  }
  for (const f of [citizen, live]) {
    const screen = renderCalculatorMain(f), handout = renderHandout(f, setup);
    check(screen + handout);
    expect(screen).toContain(renderMoneyTable(f));
    if (f.surface === "citizen") expect(handout).toContain(renderVerdictBand(f));
    expect(screen).toContain(tax);
    expect(handout).toContain("Local and other tax");
  }
});

it("stops on Medicare, routes a missing county number to a descriptive 211 link, includes WIPA, and omits kidsNote when childless", () => {
  for (const surface of ["citizen", "helper"] as const) {
    const { facts } = example({ state: "WV", "medicare-stop": true }, { surface });
    const html = renderCalculatorMain(facts);
    expect(html).toContain("bm-card--stop");
    expect(html).toContain("1-866-968-7842");
    expect(html).toContain("https://choosework.ssa.gov");
    expect(html).toContain("1-800-677-1116");
    expect(html).toContain("https://www.shiphelp.org");
    expect(html).toContain(bmT("stop.kidsNote"));
    expect(html).toContain('href="tel:211">Call 211');
    expect(html).toContain(facts.office.statePortal!.agencyName);
    expect(html).not.toMatch(/bm-chart|bm-band|bm-table/);
    expect(renderCompareStrip(facts)).toBe("");
    check(html);
    const childless = example({ state: "WV", kids: undefined, "medicare-stop": true }, { surface }).facts;
    expect(renderCalculatorMain(childless)).not.toContain(bmT("stop.kidsNote"));
    const bypass = example({ "medicare-stop": true, "continue-anyway": true }, { surface }).facts;
    expect(renderCalculatorMain(bypass)).toContain('class="calc-not-counted" role="note"');
  }
});

it("shows waitlists without amounts, entry-limit notices only where applicable, and every deferred loss", () => {
  for (const state of ["NC", "WV", "CO"]) {
    const { facts } = example({ state });
    expect(renderCcdfGapNotice(facts).includes("entry limit")).toBe(state !== "CO");
    const off = example({ state, "childcare-subsidy": false }).facts;
    expect(renderCcdfGapNotice(off)).toBe("");
    const notices = renderWaitlistNotices(off);
    expect(notices.match(/class="bm-notice"/g)).toHaveLength(3);
    expect(notices).not.toContain("$");
    expect(renderUnclaimedBands(off)).not.toMatch(/Housing|Head Start|child care/i);
    check(notices);
  }
  const { facts } = example();
  const d = facts.drops[0];
  const drops = renderDropList({ ...facts, drops: [{ ...d, isChildcare: true, newFamilyLimitAnnual: 34000,
    deferral: { reason: "head_start_program_year", until: "renewal", complete: true } }] });
  expect(drops).toContain('class="bm-deferral">Wait: the end of the next Head Start');
  expect(drops).toContain("$34,000");
  expect(drops).toContain(money(d.lossPerMonth));
});

it("keeps both sharing decisions explicit, handles failure types and escapes untrusted copy", () => {
  const share = renderShareButtons();
  for (const key of ["copyWithAnswers", "copyWithAnswersDetail", "copyBlank", "copyBlankDetail"]) expect(share).toContain(bmT("share." + key));
  expect(renderLoadingState()).toContain('role="status"');
  for (const code of ["network", "timeout", "upstream_timeout", "upstream_error", "internal", "rate_limited", "busy"] as const) {
    const html = renderErrorState(code);
    expect(html).toContain('id="retry"');
    expect(html).toContain(bmT(code === "rate_limited" ? "errors.rateLimited" : code === "busy" ? "errors.busy" : "errors.other"));
  }
  expect(renderErrorState("bad_input", { detail: "<b>oops</b>" })).toContain("&lt;b&gt;oops&lt;/b&gt;");
  check(renderErrorState("bad_input", { message: { code: "place.territory" } }));
  check(renderErrorState("bad_input", { detail: "Verify eligibility in the portal" }));
});

it.each(STATE_CODES)("uses only shipped classes and clean copy in %s disclosures, labels and printouts", state => {
  const today = renderCalculatorMain(example({ state }).facts);
  const visible = firstAnswer(today);
  expect(visible.split(/\s+/).length, state + " " + visible).toBeLessThanOrEqual(120);
  expect(today).toContain("Help you may qualify for");
  if (state === "NC" || state === "WV") expect(visible).toContain("entry limit");
  const { setup, facts } = example({ state }, { surface: "helper", pick: { kind: "pay", amount: 20.27 } });
  check(renderCalculatorMain(facts) + renderHandout(facts, setup) + renderCompareStrip(facts));
  check(renderSetupSection({ setup, provenance: facts.provenance, stateOptions: [] }));
  const anon: VerdictFacts = { ...facts, handout: { ...facts.handout, anonymous: true } };
  check(renderHandout(anon, setup));
});

it("uses the Spanish catalog in the calculator, handout and chart", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  const { facts, setup } = example({ state: "CA" }, { t: es, locale: "es-US", pick: { kind: "heavy" } });
  const translated = renderCalculatorMain(facts, es);
  expect(translated).toContain(es("share.copyBlank"));
  expect(translated).toContain(esc(renderMessage(facts.headline.title, es)));
  check(translated + renderHandout(facts, setup, es));
  expect(renderMoneyCurve(facts, { t: es })).toContain(es("compare.now"));
});

it("limits browser APIs, styles and imports to their owners and uses token colors in print too", () => {
  const dir = new URL(".", import.meta.url);
  for (const file of readdirSync(dir).filter(n => n.endsWith(".ts") || n === "page.css")) {
    const source = readFileSync(new URL(file, dir), "utf8");
    if (!file.endsWith(".test.ts")) {
      // Include conditional classes and the browser-only shell. Ignore CSS
      // variables, data attributes and the host element's ID.
      const names = [...source.matchAll(/(?<![\w-])(bm-[\w-]+)/g)].map(m => m[1]);
      expect(names.filter(n => n !== "bm-app" && !shipped.has(n)), file).toEqual([]);
      expect(source).not.toMatch(/\.(?:findLastIndex|toSorted)\(/);
    }
    for (const [, path] of source.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"'\s;]+)["']/g)) {
      if (file.endsWith(".test.ts") && /^(vitest|node:fs)$/.test(path)) continue;
      if (file === "main.ts" && ["@hotgap/design-system/styles.css", "./page.css"].includes(path)) continue;
      expect(path, file).toMatch(/^(?:@hotgap\/core|\.\.\/(?:shared\/html|model\/index)\.js|\.\.\/\.\.\/(?:editor\/api|lib\/(?:copy|dom|format|names|nav|lang|footer|scroll|summary|civicData))\.js|\.\/\w+\.js)$/);
    }
    if (file === "main.ts" || file === "page.css" || file.endsWith(".test.ts")) continue;
    expect(source).not.toMatch(/\b(document|window|location|fetch)\s*[.(]|\bimport\s*["'][^"']*\.css/);
  }
  const style = readFileSync(new URL("page.css", dir), "utf8");
  expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|white-space:\s*nowrap/i);
  expect(style).toMatch(/@media \(min-height: 500px\)[^{]*\{[^}]*position: sticky/);
  for (const [, token] of style.matchAll(/var\((--[\w-]+)/g)) expect(css).toContain(token + ":");
  for (const selector of ["[data-bm-no-print]", ".calc-no-print", "button", ".bm-skip-link", ".calc-toast",
    ".calc-household", ".calc-setup", ".calc-strip"]) expect(style.split("@media print")[1]).toContain(selector);
});

it("labels the market price separately and puts each family's own monthly cost in column order", async () => {
  const { setup, evaluation } = example({ pay: "40000", unit: "year" });
  evaluation.source = "live";
  evaluation.answers.monthlyChildcare = 2773;
  evaluation.curve.points = evaluation.curve.points.map(p => {
    const help = p.earnings < 50000 ? 16632 : p.earnings < 80000 ? 14532 : 0;
    const bill = help ? 18756 : 33276;
    return { ...p, netIncome: p.earnings - bill + help, childcareBill: bill, balanceBillingSaved: 33276 - bill,
      programs: { ...p.programs, childcare: help } };
  });
  const at = (amount: number, surface: "citizen" | "helper" = "citizen", t = bmT) =>
    buildVerdictFacts({ setup, evaluation, t, surface, pick: { kind: "pay", amount } });
  const compared = at(60000);
  expect(renderMoneyTable(compared)).toContain("Your copay is $177/mo → $352/mo. If help ends, the full market rate ($2,773/mo) applies.");
  expect(renderCalculatorMain(compared)).toContain("Edit child care · $2,773/mo market rate");
  expect(renderMoneyTable(at(90000))).toContain("You pay $177/mo → $2,773/mo.");
  expect(renderMoneyCurve(at(90000))).toContain(bmT("receipt.cappedCare"));
  expect(renderMoneyTable(at(60000, "helper"))).toContain("Their copay is $177/mo → $352/mo.");
  expect(renderMoneyTable(at(90000, "helper"))).toContain("They pay $177/mo → $2,773/mo.");
  const es = bind((await loadCatalog("es-US")).bm);
  expect(renderMoneyTable(at(60000, "helper", es), es)).toContain("mientras dure la ayuda. Su copago es de");
  expect(renderMoneyTable(at(90000, "helper", es), es)).toContain("Pagan ");
});

it("keeps each Marketplace range next to its own hours, even if the other endpoint is above 60 hours", () => {
  const { facts } = example({ pay: "27", hours: "40" });
  const aca = facts.programs.find(p => p.programId === "aca")!;
  expect(aca.segments).toHaveLength(2);
  const bars = text(renderProgramBars(facts));
  expect(bars).toMatch(/\$66,000 \(adult\) · about 47 hrs\/wk at \$27\/hr, then .*\$106,000 \(family\)/);
  expect(bars).not.toContain("$106,000 (family) · about 47");
  const both = example({ pay: "40", hours: "40" }).facts;
  expect(text(renderProgramBars(both))).toMatch(/\$66,000 \(adult\) · about 32 hrs\/wk at \$40\/hr, then .*\$106,000 \(family\) · about 51 hrs\/wk at \$40\/hr/);
});

it("names adult and child offers at today's pay, including a basic plan without a Medicaid offer", async () => {
  const input = healthExample();
  const ev = input.evaluation;
  ev.curve.currentEarnings = 28288;
  ev.answers.annualEarnings = 28288;
  ev.unclaimed = [{ program: "medicaid", annual: 6000 }];
  const offer = (facts: VerdictFacts) => facts.unclaimed.find(u => u.program === "medicaid")?.displayName;
  const english = buildVerdictFacts(input);
  expect(offer(english)).toBe("DC Medicaid (children) and Healthy DC Plan (adults)");
  expect(renderProgramBars(english)).toContain("child covered if enrolled");
  const es = bind((await loadCatalog("es-US")).bm);
  const spanish = buildVerdictFacts({ ...input, t: es, locale: "es-US" });
  expect(offer(spanish)).toBe("DC Medicaid (menores) y Healthy DC Plan (adultos)");
  expect(renderProgramBars(spanish, es)).toContain("menor con cobertura si se inscribe");
  const at = (pay: number) => buildVerdictFacts({ ...input, evaluation: { ...ev, curve: { ...ev.curve, currentEarnings: pay } } });
  expect(offer(at(15000))).toBe("DC Medicaid");
  const transition = at(15001);
  expect(offer(transition)).toBe("DC Medicaid (children) and Healthy DC Plan (adults)");
  expect(transition.programs.find(p => p.programId === "medicaid" && p.holder === "adult")?.available).toBe(false);
  expect(transition.programs.find(p => p.programId === "bhp")?.available).toBe(true);
  expect(offer(at(36000))).toBe("DC Medicaid (children)");
  ev.unclaimed = [];
  ev.unclaimedCurve = ev.unclaimedCurve!.map(p => ({ ...p, childMedicaid: 0 }));
  expect(offer(at(28288))).toBe("Healthy DC Plan");
  expect(offer(at(36000))).toBeUndefined();
  ev.unclaimedCurve = ev.unclaimedCurve.map(p => ({ ...p, chip: 6000 }));
  const chip = at(28288);
  const name = chip.programs.find(p => p.programId === "chip")!.displayName;
  expect(offer(chip)).toBe(name + " (children) and Healthy DC Plan (adults)");
  expect(offer(at(36000))).toBe(name + " (children)");
});

it("explains a zero premium and removes the basic plan from the card when a new offer blocks it", () => {
  const base = healthExample();
  base.evaluation.answers.annualEarnings = base.evaluation.curve.currentEarnings = 28288;
  base.evaluation.unclaimed = [{ program: "medicaid", annual: 6000 }];
  const compare = (employerPlanMonthly: number | null) => {
    const setup = { ...base.setup, hasEmployerCoverage: true, employerPlanMonthly };
    return buildVerdictFacts({ ...base, baseline: base, setup, evaluation: reapplyEmployerCoverage(base.evaluation, setup) });
  };
  const high = compare(null);
  expect(renderMoneyTable(high)).toContain("The job plan ($601/mo) exceeds 9.96% of household pay. Healthy DC Plan costs $0 if enrolled.");
  expect(renderUnclaimedBands(high)).toContain("DC Medicaid (children) and Healthy DC Plan (adults)");
  const low = compare(150);
  expect(renderUnclaimedBands(low)).toContain("DC Medicaid (children)");
  expect(renderUnclaimedBands(low)).not.toContain("Healthy DC Plan");
  expect(renderMoneyTable(low)).not.toContain("costs $0 if enrolled");
  expect(renderVerdictBand(low)).toContain("$150/mo less all-in · −$150/mo cash · same gross pay");
  expect(renderVerdictBand(low)).not.toMatch(/behind|\$0\/mo gross pay/);
  base.evaluation.curve.points = base.evaluation.curve.points.map(p => ({ ...p, programs: { ...p.programs, aca: 3000 } }));
  expect(renderMoneyTable(compare(null))).toContain("Marketplace help lowers the benchmark premium to $0.");
  const noAca = buildVerdictFacts({
    ...base,
    setup: { ...base.setup, state: "TX", hasEmployerCoverage: true, employerPlanMonthly: 600 },
    evaluation: {
      ...base.evaluation,
      answers: { ...base.evaluation.answers, state: "TX", hasEmployerCoverage: true, employerPlanMonthly: 600 },
      curve: {
        ...base.evaluation.curve,
        points: base.evaluation.curve.points.map(p => ({ ...p, medicalOOP: 0, programs: { ...p.programs, aca: 0 } })),
      },
    },
  });
  expect(renderMoneyTable(noAca)).not.toContain("Marketplace help lowers the benchmark premium to $0.");
});

it("explains paused job plans below 30 hours, names state Marketplace/BHP accurately, splits monthly cash whenever food aid is present, and uses helper/DC copy cleanly", async () => {
  // 1. State-specific keepCoverage & <30h / 0h paused job-plan notes across non-BHP, HealthCare.gov, BHP, Medicaid, gap, married, and non-hourly.
  const base = healthExample();
  const makeLive = (state: string, hours: number, employerPlanMonthly: number | null, extra: {
    payUnit?: "hour" | "month"; payAmount?: string; married?: boolean; spouseHours?: number; adultMedicaid?: boolean; gap?: boolean; pick?: BuildVerdictFactsInput["pick"]; locale?: "en" | "es-US"; t?: typeof bmT;
  } = {}) => {
    const payUnit = extra.payUnit ?? "hour";
    const payAmount = extra.payAmount ?? (payUnit === "hour" ? "25" : "3000");
    const annual = payUnit === "hour" ? Number(payAmount) * hours * 52 : Number(payAmount) * 12;
    const setup = {
      ...base.setup, state, payUnit, payAmount, hoursPerWeek: hours,
      hasEmployerCoverage: true, employerPlanMonthly,
      married: !!extra.married,
      ...(extra.married ? { spousePayUnit: "hour" as const, spousePayAmount: "20", spouseHoursPerWeek: extra.spouseHours ?? 40, spouseAnnualEarnings: 20 * (extra.spouseHours ?? 40) * 52 } : {}),
    };
    const points = base.evaluation.curve.points.map(p => ({
      ...p,
      coverageGap: !!extra.gap,
      programs: {
        ...p.programs,
        medicaid: extra.adultMedicaid ? 12000 : 0,
        aca: extra.adultMedicaid || extra.gap ? 0 : p.programs.aca,
      },
      childPrograms: extra.adultMedicaid ? { medicaid: 0 } : p.childPrograms,
      medicalOOP: extra.adultMedicaid || extra.gap ? 0 : p.medicalOOP,
    }));
    const evaluation = reapplyEmployerCoverage({
      ...base.evaluation,
      answers: {
        ...base.evaluation.answers, state, hoursPerWeek: hours, annualEarnings: annual,
        hasEmployerCoverage: true, employerPlanMonthly, getsMedicaid: !!extra.adultMedicaid,
        married: !!extra.married,
        spouseHoursPerWeek: extra.married ? (extra.spouseHours ?? 40) : null,
        spouseAnnualEarnings: extra.married ? 20 * (extra.spouseHours ?? 40) * 52 : 0,
      },
      curve: { ...base.evaluation.curve, currentEarnings: annual, points },
    }, setup);
    return buildVerdictFacts({ ...base, setup, evaluation, pick: extra.pick, locale: extra.locale ?? "en", t: extra.t ?? bmT });
  };
  const maHigh = renderCalculatorMain(makeLive("MA", 40, 650));
  expect(maHigh).toContain("Massachusetts Health Connector coverage costs the same or less, so we use that instead.");
  expect(maHigh).not.toContain("Basic Health Program");
  const txHigh = renderCalculatorMain(makeLive("TX", 40, 650));
  expect(txHigh).toContain("HealthCare.gov coverage costs the same or less, so we use that instead.");
  for (const [st, expected] of [
    ["DC", "DC Health Link or Healthy DC Plan"],
    ["MN", "MNsure or MinnesotaCare"],
    ["NY", "NY State of Health or Essential Plan"],
    ["OR", "HealthCare.gov or OHP Bridge"],
  ] as const) {
    expect(renderCalculatorMain(makeLive(st, 40, 650))).toContain(`${expected} coverage costs the same or less, so we use that instead.`);
  }
  const maPartTime = renderCalculatorMain(makeLive("MA", 25, 150));
  expect(maPartTime).toContain("Paused below 30 hrs/wk");
  expect(maPartTime).toContain("Below 30 hours a week, employers usually aren't required to offer health coverage, so this estimate switches off the job plan and uses Massachusetts Health Connector instead.");
  expect(maPartTime).toContain('value="150"');
  expect(maPartTime).not.toContain("Ask HR for both quotes.");
  expect(renderCalculatorMain(makeLive("DC", 25, 150))).toContain("uses DC Health Link or Healthy DC Plan instead.");
  // At 0h (via hours slider on a 40h setup), no job health plan is counted rather than claiming a <30h employer mandate.
  const zeroHours = renderCalculatorMain(makeLive("MA", 40, 150, { pick: { kind: "schedule", hours: 0 } }));
  expect(zeroHours).toContain("Job plan off at 0 hrs/wk");
  expect(zeroHours).toContain("At 0 hours a week, no job health plan is counted.");
  expect(zeroHours).not.toContain("uses Massachusetts Health Connector instead");
  // On adult Medicaid or non-expansion coverage gap, <30h does NOT falsely claim Marketplace/BHP replaces it.
  const medicaidPt = renderCalculatorMain(makeLive("MA", 20, 150, { adultMedicaid: true }));
  expect(medicaidPt).toContain("switches off the job plan at this schedule.");
  expect(medicaidPt).not.toContain("uses Massachusetts Health Connector instead");
  const gapPt = renderCalculatorMain(makeLive("TX", 20, 150, { gap: true }));
  expect(gapPt).toContain("switches off the job plan at this schedule.");
  expect(gapPt).not.toContain("uses HealthCare.gov instead");
  // Married with full-time spouse clarifies the pause tracks the first earner's hours.
  const marriedPt = renderCalculatorMain(makeLive("DC", 25, 150, { married: true, spouseHours: 40 }));
  expect(marriedPt).toContain("Below 30 hours a week for the first earner, this estimate switches off the job plan");
  // Non-hourly pay unit with explicit <30h also shows the paused note.
  const monthlyPt = renderCalculatorMain(makeLive("MA", 25, 150, { payUnit: "month", payAmount: "3000" }));
  expect(monthlyPt).toContain("Paused below 30 hrs/wk");
  const es = bind((await loadCatalog("es-US")).bm);
  expect(renderCalculatorMain(makeLive("MA", 25, 150, { locale: "es-US", t: es }), es)).toContain("En pausa debajo de 30 h/sem");

  // 2. Receipt splits Monthly cash & Food help whenever foodAidMonthly > 0 (1-col & multi-col), omits on print & zero-food, and drops child-care/meals wording on childless SNAP.
  const nowWithSnap = example({ state: "CO" }).facts;
  expect(nowWithSnap.now.receipt.foodAidMonthly).toBeGreaterThan(0);
  const nowTable = renderMoneyTable(nowWithSnap);
  expect(nowTable).toContain(bmT("receipt.monthlyCashRow"));
  expect(nowTable).toContain(bmT("receipt.monthlyFoodRow"));
  expect(renderMoneyTable(nowWithSnap, bmT, true)).not.toContain(bmT("receipt.monthlyCashRow"));
  const comparedSnap = example({ state: "CO" }, { pick: { kind: "pay", amount: 20.27 } }).facts;
  const comparedTable = renderMoneyTable(comparedSnap);
  expect(comparedTable).toContain(bmT("receipt.monthlyCashRow"));
  expect(comparedTable).toContain(bmT("receipt.monthlyFoodRow"));
  const noFood = example({ state: "TX", pay: "45", "childcare-subsidy": false }).facts;
  expect(noFood.now.receipt.foodAidMonthly).toBe(0);
  expect(renderMoneyTable(noFood)).not.toContain(bmT("receipt.monthlyCashRow"));
  const childlessSetup = setupFromFlags({ state: "CO", pay: "12", hours: "40", "no-wic": true });
  const childlessValid = validateSetup({ ...childlessSetup, medicareStop: false, confirmedCurrentHelp: true });
  if (!childlessValid.ok) throw Error(JSON.stringify(childlessValid.errors));
  const childlessSnap = buildVerdictFacts({ setup: { ...childlessSetup, medicareStop: false, confirmedCurrentHelp: true }, surface: "citizen", evaluation: evaluateOffline(childlessValid.answers)!, t: bmT });
  expect(childlessSnap.now.receipt.foodAidMonthly).toBeGreaterThan(0);
  const childlessTable = renderMoneyTable(childlessSnap);
  expect(childlessTable).toContain(bmT("receipt.monthlyCashNoteNoCare"));
  expect(childlessTable).toContain(bmT("receipt.monthlyFoodRowSnap"));
  expect(childlessTable).not.toContain("child care help, minus");
  expect(childlessTable).not.toContain("groceries and meals");

  // 3. Helper share buttons use third-person copy; DC reports name DHS instead of a county office (including Marketplace note on screen, helper, print, and anonymous).
  const helperShare = renderShareButtons(bmT, "helper");
  expect(helperShare).toContain("Copy link with these answers");
  expect(helperShare).toContain("Anyone with the link sees the numbers entered here.");
  expect(helperShare).toContain("Opens the questions fresh, with nothing filled in.");
  expect(helperShare).not.toMatch(/\bmy answers\b|\bwhat you entered\b|\babout you\b/i);
  const dcAca = example({ state: "DC", pay: "29" }, { surface: "helper", pick: { kind: "pay", amount: 31 } }).facts;
  expect(dcAca.reportingRules.some(r => r.program === "aca")).toBe(true);
  const dcHelperReports = renderReports(dcAca, bmT);
  expect(dcHelperReports).toContain("DC Department of Human Services (DHS) handles");
  expect(dcHelperReports).toContain("Update the DC Health Link application directly, not through DC Department of Human Services (DHS).");
  expect(dcHelperReports).not.toContain("county office");
  const dcCitizenReports = renderReports({ ...dcAca, surface: "citizen" }, bmT);
  expect(dcCitizenReports).toContain("Update your DC Health Link application directly, not through DC Department of Human Services (DHS).");
  const dcPrintReports = renderReports(dcAca, bmT, true);
  expect(dcPrintReports).toContain("Update your DC Health Link application directly, not through DC Department of Human Services (DHS).");
  expect(dcPrintReports).not.toContain("county office");
  const dcAnonReports = renderReports({ ...dcAca, handout: { ...dcAca.handout, anonymous: true } }, bmT, true);
  expect(dcAnonReports).toContain("Update the DC Health Link application directly, not through DC Department of Human Services (DHS).");
  expect(dcAnonReports).not.toMatch(/\byour\b|county office/i);
  // Heavy-week loading state communicates longer dual-curve wait.
  expect(renderLoadingState(bmT, true)).toContain("30 to 45 seconds");
});
