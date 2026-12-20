// Thousands of random households. The headline, the chart's tag, the table and the handout must agree.
import assert from "node:assert/strict";
import test from "node:test";
import * as facts from "../../../ultimate/src/facts.js";
import * as views from "../../../ultimate/src/views.js";

const { HOME, HIGHEST_YEARLY_PAY, colorado, comparison, states, today, verdict } = facts;

// A small seeded generator, so a failure can be repeated.
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (low, high) => low + random() * (high - low);

function randomHousehold(i) {
  const hours = i % 3 ? 40 : Math.round(between(1, 80));
  const highest = HIGHEST_YEARLY_PAY / (hours * 52);
  const state = {
    ...HOME,
    hours,
    wage: +between(1, Math.min(highest, i % 2 ? 60 : 30)).toFixed(2),
    heavyHours: Math.round(between(1, 80)),
    getsWic: random() < 0.2,
    view: random() < 0.5 ? "maria" : "helper",
    wicOnHandout: true,
  };
  const options = facts.payOptions(state);
  const picks = [
    () => null,
    () => options[Math.floor(random() * options.length)].pick,
    () => ({ kind: "pay", wage: +between(1, highest).toFixed(2) }),
  ];
  return { ...state, pick: picks[i % 3]() };
}

const seenText = (html) =>
  html
    .replace(/<caption[\s\S]*?<\/caption>|<span class="bm-sr-only">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "|")
    .replace(/[|\s]*\|[|\s]*/g, "|");
const toNumber = (text) => (text === "–" ? 0 : Number(text.replace("−", "-").replace(/[$,+]/g, "")));
const rowOf = (html, name) => {
  const text = seenText(html);
  return text
    .slice(text.lastIndexOf(`|${name}|`) + 1)
    .split("|")
    .slice(1)
    .map(toNumber);
};
const moneyIn = (text) => (text.match(/\$[\d,]+(?:\.\d\d)?/g) ?? []).map(toNumber);

test("6,000 households: every view and the handout agree", () => {
  for (let i = 0; i < 6000; i++) {
    const state = randomHousehold(i);
    const where = JSON.stringify(state);
    const { title, detail } = verdict(state);
    const compared = comparison(state);
    const table = views.moneyTable(state);
    const [keptNow, keptThen, gain] = rowOf(table, state.view === "maria" ? "You keep" : "She keeps");
    const curve = views.moneyCurve(state);
    const tag = /bm-chart__tag[^>]*>(?:[^<:]+): (?:.+ or )?([^<]+)</.exec(curve)[1];

    assert.doesNotMatch(title + detail + seenText(table), /NaN|undefined|null|Infinity|\$0 a month (more|less)/, where);
    assert.doesNotMatch(detail, /[a-z:] (Food|Child|Health|Tax|Cash|School) /, where);
    assert.doesNotMatch(
      detail,
      /besides pay: .*((taxes|credits|meals|premiums) (goes|ends|starts)|(money|help|bill|WIC) (go|end|start)) /,
      where,
    );

    // What comes each month and what comes at tax time make up the whole. The headline has those two, and the line under it the whole.
    const [eachMonth, , monthlyChange] = rowOf(table, "Of that, each month");
    const [refund, , refundChange] = rowOf(table, "And once, at tax time");
    assert.ok(Math.abs(eachMonth * 12 + refund - keptNow * 12) <= 12, where);
    const says = (text, ...figures) => figures.every((figure) => !figure || moneyIn(text).includes(Math.abs(figure)));
    if (!/ or about /.test(title)) {
      assert.ok(compared ? says(title, monthlyChange, refundChange) : says(title, eachMonth, refund), `${title} / ${where}`);
      if (compared ? refundChange : refund) assert.ok(says(detail, compared ? gain : keptNow), `${detail} / ${where}`);
    }
    assert.doesNotMatch(detail, /tax credits (go|end)/, where);

    const household = compared?.household ?? today(state);
    assert.equal(/ or about /.test(title), household.besideDrop !== null, `gives both answers beside a drop: ${where}`);
    if (!compared) {
      if (household.besideDrop) assert.ok(says(title, keptNow), `${title} / ${keptNow}`);
      assert.equal(toNumber(tag), keptNow, where);
    } else {
      const [payNow, payThen] = rowOf(table, "Pay from work");
      const raise = payThen - payNow;
      assert.equal(keptThen - keptNow, gain, where);
      assert.equal(toNumber(tag), gain, where);
      if (household.besideDrop) assert.ok(says(title, gain), `${title} / ${gain}`);
      else assert.ok(says(detail, raise), `${detail} / ${raise}`);
      const dot = Number(/bm-chart__dot--compared" style="--x:([\d.]+)/.exec(curve)[1]);
      assert.ok(Math.abs(dot - (compared.household.pay / HIGHEST_YEARLY_PAY) * 100) < 0.01, `the dot sits on the compared pay: ${where}`);
    }

    assert.ok(views.handout(state).includes(title), `the handout has the same headline: ${where}`);
    const anonymous = seenText(views.handout({ ...state, anonymousHandout: true }));
    assert.doesNotMatch(anonymous, /Maria|\bher\b|\bshe\b|you told us/i, where);
  }
});

test("the rows add up to the total at every pay, on a step and between steps", () => {
  const sum = (p) => facts.ROWS.reduce((total, row) => total + row.amount(p, HOME), 0);
  for (let pay = 0; pay < HIGHEST_YEARLY_PAY; pay += 137.3) {
    const household = facts.householdAt(colorado, pay, HOME);
    assert.ok(Math.abs(sum(household) - facts.kept(household, HOME)) < 1e-6, `at ${pay}`);
  }
  for (const { points } of states) {
    for (const point of points)
      assert.ok(Math.abs(facts.householdAt(points, point.pay, HOME).net - point.net) < 1e-6, `the data is unchanged at ${point.pay}`);
  }
});

test("every drop has words, with and without WIC, for both readers", () => {
  for (const getsWic of [false, true])
    for (const view of ["helper", "maria"])
      for (const drop of facts.drops({ ...HOME, getsWic, view })) assert.ok(drop.words, `at ${drop.to}`);
});
