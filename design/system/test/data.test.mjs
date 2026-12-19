// The mock against the model's own published output: the same files the live site serves.
// Nothing here goes through the mock's arithmetic to get its expected answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COPY, HOME, colorado, drops, money, monthly, programs, texas, today, twoStates } from "../../ultimate/src/facts.js";

const modelOf = (code) => JSON.parse(readFileSync(new URL(`../../../app/public/data/states/${code}.json`, import.meta.url), "utf8"));
const [CO, TX] = ["CO", "TX"].map(modelOf);
const family = (state) => state.archetypes["single-2"].points;
/** The last yearly pay at which the model still pays something. */
const lastPay = (points, amount) => points.filter((point) => amount(point) > 0).at(-1).earnings;

test("every amount is the model's", () => {
  for (const [mine, theirs] of [
    [colorado, family(CO)],
    [texas, family(TX)],
  ]) {
    assert.equal(mine.length, theirs.length);
    theirs.forEach(({ earnings, netIncome, medicalOOP, childcareBill, programs: p }, i) => {
      const { pay, net, premium, childcareBill: bill, snap, wic, cash, meals, childcareHelp } = mine[i];
      assert.deepEqual(
        [pay, net, premium, bill, snap, wic, cash, meals, childcareHelp],
        [earnings, netIncome, medicalOOP, childcareBill, p.snap, p.wic, p.tanf, p.schoolmeals, p.childcare],
      );
    });
  }
});

// ---- is the model itself right? Worked out here from the 2026 rates in law, not from the model ----

/** Federal income tax for a head of household with two children, after the credits that can only lower it. */
function federalIncomeTax(pay, childcareBill) {
  const taxable = Math.max(0, pay - 24150); // standard deduction
  const brackets = [
    [0.1, 0, 17700],
    [0.12, 17700, 67450],
    [0.22, 67450, 105700],
    [0.24, 105700, Infinity],
  ];
  const tax = brackets.reduce((sum, [rate, from, to]) => sum + rate * Math.max(0, Math.min(taxable, to) - from), 0);
  const childTaxCredit = 2 * 2200;
  const careRate = Math.max(0.2, 0.35 - 0.01 * Math.ceil(Math.max(0, pay - 75000) / 2000)); // 35%, less a point per $2,000 over $75,000
  return Math.max(0, tax - childTaxCredit - careRate * Math.min(6000, childcareBill));
}
const payrollTax = (pay) => 0.0765 * pay;
const coloradoTaxes = (pay) => 0.0044 * pay + 0.044 * Math.max(0, pay - 24150); // family leave premium, then income tax

test("taxes match the law at every pay, in both states", () => {
  for (const { pay, taxes, childcareBill } of colorado) {
    const owed = payrollTax(pay) + coloradoTaxes(pay) + federalIncomeTax(pay, childcareBill);
    assert.ok(Math.abs(taxes - owed) <= 2, `Colorado at ${pay}: ${taxes}, worked out as ${owed}`);
  }
  for (const { pay, taxes, childcareBill } of texas) {
    const owed = payrollTax(pay) + federalIncomeTax(pay, childcareBill); // no state income tax
    assert.ok(Math.abs(taxes - owed) <= 2, `Texas at ${pay}: ${taxes}, worked out as ${owed}`);
  }
});

test("the earned income credit matches the law at every pay", () => {
  for (const { earnings, programs: p } of [...family(CO), ...family(TX)]) {
    const credit = Math.max(0, Math.min(0.4 * earnings, 7316, 7316 - 0.2106 * (earnings - 23890)));
    assert.ok(Math.abs(p.eitc - credit) <= 1, `at ${earnings}: ${p.eitc}, worked out as ${credit}`);
  }
});

test("Colorado's health coverage ends at its share of the poverty line", () => {
  const povertyLine = 27320; // three people, 2026
  const lastStepUnder = (limit) => Math.floor((limit * povertyLine) / 1000) * 1000;
  const until = Object.fromEntries(programs(HOME).map((program) => [program.name, program.until]));
  assert.equal(until["Maria’s own coverage"], lastStepUnder(1.38)); // Medicaid for adults
  assert.equal(until["Kids’ coverage"], lastStepUnder(2.65)); // CHP+
});

// ---- does the mock say what the model says? ----

test("each program ends where the model stops paying it", () => {
  const until = Object.fromEntries(programs(HOME).map((program) => [program.name, program.until]));
  const points = family(CO);
  assert.equal(
    until["Kids’ coverage"],
    lastPay(points, (p) => p.childPrograms.medicaid + p.childPrograms.chip),
  );
  assert.equal(
    until["Maria’s own coverage"],
    lastPay(points, (p) => p.programs.medicaid - p.childPrograms.medicaid),
  );
  assert.equal(
    until["Food money"],
    lastPay(points, (p) => p.programs.snap),
  );
  assert.equal(
    until.WIC,
    lastPay(points, (p) => p.programs.wic),
  );
  assert.equal(
    until["Child care help"],
    lastPay(points, (p) => p.programs.childcare),
  );
  assert.equal(
    until["Cash help"],
    lastPay(points, (p) => p.programs.tanf),
  );
});

test("the drops are the model's steps down, without WIC", () => {
  const keeps = ({ netIncome, programs: p }) => netIncome - p.wic;
  const steps = family(CO).filter((point, i, all) => i && keeps(point) - keeps(all[i - 1]) <= -1000);
  assert.deepEqual(
    drops(HOME).map(({ to }) => to),
    steps.map(({ earnings }) => earnings),
  );
  const { coloradoCare, texasCare } = twoStates();
  assert.equal(coloradoCare.at, lastPay(family(CO), (p) => p.programs.childcare) + 1000);
  assert.equal(texasCare.at, lastPay(family(TX), (p) => p.programs.childcare) + 1000);
});

test("the footer names the day and version the model ran", () => {
  const day = new Date(CO.generated).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  assert.equal(COPY.rules, `Rules as of ${day}, from PolicyEngine US ${CO.model.version}.`);
});

test("the setup card shows the child care bill the table counts", () => {
  const page = readFileSync(new URL("../../ultimate/src/index.html", import.meta.url), "utf8");
  const [, shown] = /Child care, \$ a month<input[^>]* value="([^"]+)"/.exec(page);
  assert.equal(`−$${shown}`, money(monthly((p) => -p.childcareBill, today(HOME), HOME)));
});
