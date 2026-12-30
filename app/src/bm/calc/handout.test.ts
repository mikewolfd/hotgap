import { expect, it } from "vitest";
import { evaluateOffline, type CurvePoint } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { buildVerdictFacts, renderMessage, setupFromFlags, validateSetup } from "../model/index.js";
import { esc } from "../shared/html.js";
import { handoutFactsForClient, renderHandout } from "./handout.js";
import { renderDropList, renderVerdictBand } from "./views.js";

function example(anonymous: boolean, exact = false, state = "CO") {
  const setup = setupFromFlags({ state, kids: "3,7", pay: "12.37", hours: "38", "heavy-hours": "49",
    "childcare-subsidy": true, "no-snap": true, "no-wic": true, "medicare-stop": true, "continue-anyway": true });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const evaluation = evaluateOffline(result.answers)!;
  evaluation.unclaimed = [{ program: "wic", annual: 1212 }, { program: "snap", annual: 1512 }];
  if (exact) {
    evaluation.source = "live";
    evaluation.curve.points = evaluation.curve.points.map((p, i): CurvePoint => {
      const help = i < 26 ? 15000 : 0;
      const taxes = { federalIncomeTax: 600, employeePayrollTax: 2400, selfEmploymentTax: 480,
        stateIncomeTax: 360, localAndOtherTax: 120, totalTaxBeforeCredits: 3960,
        federalRefundableCredits: 1212, stateRefundableCredits: 0, localRefundableCredits: 0, repaidAdvancePtc: 0 };
      return { ...p, taxes, programs: { ...p.programs, childcare: help, snap: 0, wic: 0 },
        netIncome: p.earnings + help + 1212 - 3960 - 14000, medicalOOP: 0, childcareBill: 14000 };
    });
  } else {
    evaluation.curve.points = evaluation.curve.points.map(({ taxes: _t, ...rest }) => rest);
  }
  const facts = buildVerdictFacts({ evaluation, setup, surface: "helper", pick: { kind: "pay", amount: 13.03 },
    pins: [{ kind: "pay", amount: 18.96 }, { kind: "heavy" }], anonymousHandout: anonymous,
    excludedHandoutUnclaimed: ["snap"], rulesMeta: { date: "2026-12-29", version: exact ? "2.294.0" : "2.145.7" }, t: bmT });
  return { setup, facts, html: renderHandout(facts, setup) };
}

it.each([false, true])("prints second-person client copy with the same totals, only upcoming drops, and only selected offers (exact=%s)", exact => {
  const { facts, html } = example(false, exact);
  const clientFacts = handoutFactsForClient(facts);
  expect(html).toContain(renderVerdictBand(clientFacts));
  expect(html).toContain("All-in monthly average");
  expect(html).not.toMatch(/\b(She keeps|she'd|They keep|they'd)\b/);
  expect(facts.handout.dropsAhead.length).toBeGreaterThan(0);
  expect(html).toContain(renderDropList(clientFacts, { aheadOnly: true }));
  expect(html.match(/class="bm-drops__item"/g)).toHaveLength(facts.handout.dropsAhead.length);
  expect(facts.unclaimed.map(o => o.program).sort()).toEqual(["snap", "wic"]);
  expect(facts.handout.unclaimedIncluded.map(o => o.program)).toEqual(["wic"]);
  for (const offer of clientFacts.unclaimed) {
    expect(html.includes(esc(renderMessage(offer.title, bmT)))).toBe(offer.onHandout);
  }
  for (const point of [facts.now, facts.compared!.snapshot, ...facts.pinned.map(c => c.snapshot)]) {
    expect(html).toContain(`<td>${money(point.receipt.keptMonthly)}`);
    expect(html).toContain(`<td>${money(point.receipt.atTaxTimeAnnual)}`);
  }
  expect(html).toContain('class="calc-not-counted"');
  expect(html).toContain(esc(facts.reportingRules[0].verbatimQuestion));
  expect(html).toContain("719-636-0000");
  expect(html).not.toMatch(/<button|data-toggle-unclaimed/);
  if (exact) {
    expect(facts.headline.numbers.bracket).not.toBeNull();
    expect(html).toContain("Local and other tax");
    expect(html).toContain("after the drop");
    expect(html).not.toContain("new-applicant 2026 baseline");
  } else expect(html).toContain("new-applicant 2026 baseline");
});

it.each([false, true])("removes private data from anonymous markup including SVG text, scripts and offers (exact=%s)", exact => {
  const { facts, html } = example(true, exact);
  expect(html).toContain(bmT("handout.anonTitle"));
  expect(html).not.toMatch(/bm-chart__(dot|tag)|bm-table|<table|bm-chart__tick--second-line|12\.37|13\.03|18\.96|38h|49h|kids=|hours=/);
  expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\b(you|your|my|our|she|her|they|their|I)\b/i);
  for (const point of [facts.now, facts.compared!.snapshot, ...facts.pinned.map(p => p.snapshot)]) {
    expect(html).not.toContain(money(point.receipt.keptMonthly));
  }
  expect(html).not.toContain("My pay will be");
  expect(html).not.toContain("El Paso County, Colorado");
  expect(html).toContain("Help to ask about: WIC");
  expect(html).not.toContain("Help to ask about: SNAP");
  expect(html).not.toContain("$101 a month");
  expect(html.match(/class="bm-drops__item"/g)).toHaveLength(facts.drops.length);
});

it("retains reporting advice, limits, noncash notices, version and scope in both privacy modes", () => {
  for (const anonymous of [false, true]) for (const state of ["NC", "WV"]) {
    const { html, facts, setup } = example(anonymous, false, state);
    expect(html).toContain("Call 211");
    expect(html).toContain("Call and ask");
    expect(html).toContain("Who to tell about the raise");
    expect(html).toContain("Dec 29, 2026");
    expect(html).toContain("2.145.7");
    expect(html).toContain("entry limit");
    expect(html).toContain("waiting lists");
    expect(html).toContain(bmT("footer.estimate"));
    expect(html).toContain(bmT("footer.scope"));
    expect(html).not.toMatch(/\/places|#story|\u2014|hotgap|\b(eligibility|portal|verify|compliance|case)\b/i);
    const unversioned = renderHandout({ ...facts, meta: { ...facts.meta, modelVersion: null } }, setup);
    expect(unversioned).toContain("Rules as of Dec 29, 2026, from PolicyEngine US.");
  }
});
