import { expect, it } from "vitest";
import { answersFor, archetypeById, evaluateOffline } from "@hotgap/core";
import { money, tickMoney } from "../../lib/format.js";
import { buildVerdictFacts, setupFromFlags } from "../model/index.js";
import { onScale } from "../shared/html.js";
import { renderMoneyCurve } from "./chart.js";

function example(state = "CO", shape = "single-2", pay = 38000, compared?: number) {
  const a = { ...answersFor(state, archetypeById(shape)), annualEarnings: pay };
  return buildVerdictFacts({ evaluation: evaluateOffline(a)!, surface: "citizen",
    setup: setupFromFlags({ state, earnings: String(pay) }), pick: compared ? { kind: "pay", amount: compared } : null });
}

it.each([["CO", "single-2", 150000], ["AK", "single-2", 175000], ["AK", "married-dual-3", 230000]] as const)
("preserves both axis endpoints for %s %s and marks only interior ticks optional", (state, shape, top) => {
  const facts = example(state, shape);
  expect(facts.axisTop).toBe(top);
  const html = renderMoneyCurve(facts);
  const axis = html.slice(html.indexOf('class="bm-chart__axis'));
  expect(axis).toContain('<span class="bm-chart__tick" style="--x:0">$0</span>');
  expect(axis).toContain(`<span class="bm-chart__tick" style="--x:100">${tickMoney(top, "year")}</span>`);
  expect(axis.match(/class="bm-chart__tick"/g)).toHaveLength(2);
  expect(axis).toMatch(/bm-chart__tick bm-chart__optional/);
  expect(axis.match(/bm-chart__tick--second-line/g)).toHaveLength(1);
  expect(axis).toContain(`--x:${onScale(facts.now.annualPay, top)}`);
  expect(html.match(/class="bm-chart__drop(?:\s|")/g) ?? []).toHaveLength(facts.drops.length);
  for (const drop of facts.drops) expect(html).toContain(money(drop.toAnnual));
});

it("places the tag on the comparison, narrates both figures, and keeps both points even when close", () => {
  const f = example("CO", "single-2", 38000, 53000);
  const html = renderMoneyCurve(f);
  expect(html.match(/class="bm-chart__dot\b/g)).toHaveLength(2);
  const label = html.match(/<svg[^>]+aria-label="([^"]+)"/)![1];
  for (const point of [f.now, f.compared!.snapshot]) expect(label).toContain(money(point.receipt.keptMonthly));
  expect(html).toContain("bm-chart__dot--compared");
  expect(renderMoneyCurve(example("CO", "single-2", 38000, 39000)).match(/class="bm-chart__dot\b/g)).toHaveLength(2);
});

it("omits the original marker and tick when a new spouse wage puts the entire curve beyond them", () => {
  const f = example("CO", "single-2", 38000, 42000);
  f.levers.spouseAnnual = 40000;
  const html = renderMoneyCurve(f);
  expect(html).not.toContain('class="bm-chart__dot"');
  expect(html).not.toContain(" = Now");
  expect(html).toContain("bm-chart__dot--compared");
});

it("shows both sides inside a $1,000 step, with no personal information in the anonymous chart", () => {
  const probe = example("CO", "single-2", 38000);
  const drop = probe.drops.find(d => d.toAnnual > 20000) ?? probe.drops[0];
  const f = example("CO", "single-2", Math.round((drop.fromAnnual + drop.toAnnual) / 2));
  const bracket = f.headline.numbers.bracket!;
  expect(bracket.stepToAnnual - bracket.stepFromAnnual).toBe(1000);
  expect(renderMoneyCurve(f)).toContain(`${money(bracket.nearMonthly)} or ${money(bracket.farMonthly)}`);
  const anon = renderMoneyCurve(f, { showPins: false });
  expect(anon).not.toMatch(/bm-chart__(dot|tag|axis--two-lines|tick--second-line|drop-label)/);
  expect(anon).not.toContain(money(f.now.annualPay));
  expect(anon).not.toContain(money(f.now.receipt.keptMonthly));
  expect(anon).toBe(renderMoneyCurve(example("CO", "single-2", 12000, 34000), { showPins: false }));
});

it("extends the y-axis cleanly below $0 when monthly net drops negative", () => {
  const a = { ...answersFor("CO", archetypeById("single-2")), annualEarnings: 38000 };
  const evaluation = evaluateOffline(a)!;
  evaluation.curve.points = evaluation.curve.points.map((p, i) => i === 0 ? { ...p, netIncome: -12000 } : p);
  const facts = buildVerdictFacts({ evaluation, surface: "citizen", setup: setupFromFlags({ state: "CO", earnings: "38000" }) });
  const html = renderMoneyCurve(facts);
  expect(html).toContain("−$1,000");
  expect(html).toContain("$0");
});
