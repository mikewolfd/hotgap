// The mock against the model's own output: pricing/families.json, the family priced as already getting child care help.
// The live site's files price a new family, and stand behind the new family's limit and everything else about a state.
// Nothing here goes through the mock's arithmetic to get its expected answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COPY, HOME, colorado, drops, money, monthly, programs, states, today } from "../../ultimate/src/facts.js";
import {
  PAY,
  USUAL_RAISE,
  asCsv,
  countOver,
  endedBy,
  everyState,
  everywhere,
  findState,
  finding,
  moreOnFewerCents,
  partlyCovered,
  raiseByState,
  raiseFinding,
  whyAhead,
} from "../../ultimate/src/story-facts.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const priced = read("../pricing/families.json");
const family = (code) => priced.states[code]["single-2"];
const [CO, TX] = ["CO", "TX"].map(family);
const texas = findState("TX").points;
/** The last yearly pay at which the model still pays something. */
const lastPay = (points, amount) => points.filter((point) => amount(point) > 0).at(-1).earnings;

test("every amount in every state is the model's", () => {
  assert.equal(states.length, 51);
  for (const { code, points } of states) {
    const theirs = family(code);
    assert.equal(points.length, 151, code);
    points.forEach(({ pay, net, premium, childcareBill: bill, snap, wic, cash, meals, childcareHelp }, i) => {
      const { earnings, netIncome, medicalOOP, childcareBill, programs: p } = theirs[i];
      assert.deepEqual(
        [pay, net, premium, bill, snap, wic, cash, meals, childcareHelp],
        [earnings, netIncome, medicalOOP, childcareBill, p.snap, p.wic, p.tanf, p.schoolmeals, p.childcare],
        `${code} at ${earnings}`,
      );
    });
  }
});

/** "42 states and DC", from a list of codes. */
const said = (codes) => `${codes.filter((code) => code !== "DC").length} states${codes.includes("DC") ? " and DC" : ""}`;
const codes = states.map(({ code }) => code);
/** The share of the bill the model pays, at a pay. */
const coveredIn = (code, pay) => {
  const { programs: p, childcareBill } = family(code)[pay / 1000];
  return p.childcare / childcareBill;
};

test("the national finding counts what the model says, state by state", () => {
  const { title, detail } = finding([]);
  const most = codes.filter((code) => coveredIn(code, PAY) > 0.5);
  const none = codes.filter((code) => coveredIn(code, PAY) === 0);
  assert.ok(title.endsWith(`child care in ${said(most)}, and has already ended in ${said(none)}`), title);
  assert.equal(most.length + endedBy(PAY).length + partlyCovered(PAY).length, 51);
  // What is left to lose in the last step that pays anything. No state is near the line between a stop and a fade.
  const atTheEnd = codes.map((code) => [code, lastPay(family(code), (p) => p.programs.childcare)]).filter(([, pay]) => pay < 150000);
  const left = atTheEnd.map(([code, pay]) => [code, coveredIn(code, pay)]);
  for (const [code, share] of left) assert.ok(share < 0.06 || share > 0.2, `${code} has ${share} left`);
  assert.ok(detail.includes(`stops all at once in ${said(left.filter(([, share]) => share > 0.2).map(([code]) => code))}.`), detail);
  assert.ok(
    [...most, ...none].every((code) => Math.abs(coveredIn(code, PAY) - 0.5) > 0.05),
    "a state is so near half that the count could turn on a dollar",
  );
});

test("the biggest drop in each state is the model's", () => {
  const monthlyIn = (code) => family(code).map(({ netIncome }) => Math.round(netIncome / 12));
  const losses = codes.map((code) => [
    code,
    Math.max(
      ...monthlyIn(code)
        .slice(1)
        .map((net, i) => monthlyIn(code)[i] - net),
    ),
  ]);
  for (const [code, loss] of losses) assert.equal(findState(code).drop.loss, loss, code);
  assert.equal(countOver(1000), said(losses.filter(([, loss]) => loss > 1000).map(([code]) => code)));
});

test("once help ends, the family is no worse off than the same one that never had it", () => {
  for (const code of codes) {
    const never = priced.states[code]["single-2-nosub"];
    const after = family(code).slice(lastPay(family(code), (p) => p.programs.childcare) / 1000 + 1);
    for (const { earnings, netIncome } of after)
      assert.ok(netIncome >= never[earnings / 1000] - 12, `${code} at ${earnings}: ${netIncome} against ${never[earnings / 1000]}`);
  }
});

/** How alike two orders are, from −1 to 1. */
function alike(a, b) {
  const places = (list) => list.map((amount) => list.filter((other) => other < amount).length);
  const [x, y] = [places(a), places(b)];
  const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;
  const [mx, my] = [mean(x), mean(y)];
  const sum = (f) => x.reduce((total, _, i) => total + f(x[i] - mx, y[i] - my), 0);
  return sum((p, q) => p * q) / Math.sqrt(sum((p) => p * p) * sum((_, q) => q * q));
}

test("nothing states are compared by puts the ones that help most last", () => {
  const helpGiven = codes.map((code) =>
    family(code)
      .slice(20, 121)
      .reduce((sum, { programs: p }) => sum + p.childcare, 0),
  );
  const inOrder = (amount) => codes.map((code) => amount(everyState.find((state) => state.code === code)));
  const raised = new Map(raiseByState(USUAL_RAISE).map((state) => [state.code, state]));
  const shown = {
    "how full a square is": inOrder(({ help }) => help.covered.reduce((sum, share) => sum + share, 0)),
    "the order of the raise": inOrder(({ code }) => raised.get(code).after),
  };
  for (const [what, amounts] of Object.entries(shown)) assert.ok(alike(amounts, helpGiven) > 0.3, `${what}: ${alike(amounts, helpGiven)}`);
  const drops = inOrder(({ drop }) => drop.loss);
  assert.ok(
    alike(drops, helpGiven) > 0.5,
    "the size of the drop no longer follows the help given: the reason not to rank by it has changed",
  );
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
  for (const { earnings, programs: p } of [...CO, ...TX]) {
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
  const points = CO;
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
  const steps = CO.filter((point, i, all) => i && keeps(point) - keeps(all[i - 1]) <= -1000);
  assert.deepEqual(
    drops(HOME).map(({ to }) => to),
    steps.map(({ earnings }) => earnings),
  );
  assert.equal(findState("CO").drop.to, lastPay(CO, (p) => p.programs.childcare) + 1000);
  assert.equal(findState("TX").drop.to, lastPay(TX, (p) => p.programs.childcare) + 1000);
});

test("the footer names the day and version the model ran", () => {
  const day = new Date(priced.generated).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  assert.equal(COPY.rules, `Rules as of ${day}, from PolicyEngine US ${priced.model.version}.`);
});

test("every state has a county, a care price with a source, and no tax below zero", () => {
  const { byState } = JSON.parse(
    readFileSync(new URL("../../../app/public/data/state-defaults.json", import.meta.url), "utf8"),
  ).childcareBasis;
  const areas = { county: "county", stateMedianCounty: "state", nationalMedian: "nation" };
  for (const { code, county, where, careArea, points } of everyState) {
    assert.ok(county && !/undefined/.test(where), code);
    assert.equal(careArea, areas[byState[code].preschool.split(" ")[0]], code);
    assert.ok(
      points.every(({ taxes }) => taxes >= -1),
      `${code} has a tax below zero`,
    );
  }
  for (const heading of ["taxes_a_month", "tax_credits_a_month", "child_care_help_a_month", "family", "assumes"])
    assert.ok(
      asCsv([findState("AK")])
        .split("\n")[0]
        .includes(heading),
      heading,
    );
  for (const row of asCsv([]).split("\n").slice(1)) assert.match(row, /who already gets child care help/); // a row is what gets pasted
});

test("a family already getting child care help never loses it sooner than a new one, and the mock says where the new one does", () => {
  for (const { code, newFamilyLimit, help } of everyState) {
    const live = read(`../../../app/public/data/states/${code}.json`).archetypes["single-2"].points.slice(0, 151);
    const last = live.findLastIndex(({ programs }) => programs.childcare > 0);
    assert.equal(newFamilyLimit, live[last + 1]?.earnings ?? null, code);
    if (newFamilyLimit && help.ends) assert.ok(help.ends >= newFamilyLimit, code);
  }
  assert.equal(
    everywhere().cutOffSooner,
    everyState.filter((s) => s.newFamilyLimit && (s.help.ends ?? Infinity) > s.newFamilyLimit).length,
  );
});

test("help that stops and starts again is never said to have ended", () => {
  for (const { code, points, drop } of everyState) {
    const again = points.find((p) => p.pay > drop.to && drop.help?.(p) > 0)?.pay;
    if (drop.words.endsWith("ends")) assert.ok(!again, code);
    if (drop.startsAgain) assert.equal(drop.startsAgain, again, code);
  }
});

test("child care is given as the reason one state is ahead only when it is most of the difference, after help", () => {
  const at = (code) => family(code)[PAY / 1000];
  const costs = (code) => Math.round((at(code).childcareBill - at(code).programs.childcare) / 12);
  let said = 0;
  for (const here of everyState)
    for (const there of everyState) {
      const why = here !== there && whyAhead([here, there]);
      if (!why) continue;
      said++;
      const [ahead, behind] = at(here.code).netIncome > at(there.code).netIncome ? [here, there] : [there, here];
      const lead = (at(ahead.code).netIncome - at(behind.code).netIncome) / 12;
      assert.ok(costs(behind.code) - costs(ahead.code) >= lead / 2 - 1, `${ahead.code} and ${behind.code}`);
      assert.ok(
        why.includes(`${money(costs(ahead.code))} a month in ${ahead.name} and ${money(costs(behind.code))} in ${behind.name}`),
        why,
      );
    }
  assert.ok(said);
});

test("a raise in every state is the model's own figures, before and after", () => {
  const monthly = (code, pay) => Math.round(family(code)[pay / 1000].netIncome / 12);
  for (const raise of [USUAL_RAISE, { from: 30000, to: 50000 }, { from: 10000, to: 20000 }]) {
    const changes = raiseByState(raise);
    for (const { code, before, after, share } of changes) {
      assert.deepEqual([before, after], [monthly(code, raise.from), monthly(code, raise.to)], code);
      assert.ok(Math.abs(share - ((after - before) * 12) / (raise.to - raise.from)) < 0.002, code);
    }
    const inOrder = changes.map(({ share }) => share).sort((a, b) => a - b);
    const { title, detail } = raiseFinding(raise);
    const typical = inOrder[25] >= 0.995 ? `$${inOrder[25].toFixed(2)}` : `${Math.round(inOrder[25] * 100)}¢`;
    assert.ok(title.includes(`keeps about ${typical} of each extra dollar`), title);
    const less = changes.filter(({ before, after }) => after < before).map(({ code }) => code);
    assert.ok(detail.includes(less.length ? `less than before in ${said(less)}.` : "more than before in every state"), detail);
    const [better, steepest] = moreOnFewerCents(raise);
    assert.ok(better.share < steepest.share && better.before > steepest.before && better.after > steepest.after);
  }
});

test("the setup card shows the child care bill the table counts", () => {
  const page = readFileSync(new URL("../../ultimate/src/index.html", import.meta.url), "utf8");
  const [, shown] = /Child care, \$ a month<input[^>]* value="([^"]+)"/.exec(page);
  assert.equal(`−$${shown}`, money(monthly((p) => -p.childcareBill, today(HOME), HOME)));
});
