import { expect, it } from "vitest";
import { evaluateOffline } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { money } from "../../lib/format.js";
import { buildVerdictFacts, renderMessage, setupFromFlags, validateSetup } from "../model/index.js";
import { buildCalculatorFacts, renderHoursCurve } from "./hoursChart.js";

function example(unit = "hour", pay = "18.27") {
  const setup = setupFromFlags({ state: "CO", unit, pay, kids: "3,7", "childcare-subsidy": true });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  return buildVerdictFacts({ setup, evaluation: evaluateOffline(result.answers)!, surface: "citizen" });
}

it("omits the hours section for non-hourly earnings", () => {
  expect(renderHoursCurve(example("year", "38000"))).toBe("");
  expect(renderHoursCurve(example("month", "3000"))).toBe("");
});

it("leads with the $50 range, preserves both endpoints and labels the hours scale once", () => {
  const setup = setupFromFlags({ state: "CO", unit: "hour", pay: "18.27", kids: "3,7", "childcare-subsidy": true });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const ev = evaluateOffline(result.answers)!;
  ev.curve.points = ev.curve.points.map(p => ({
    ...p,
    netIncome: p.earnings < 34000 ? 30000 + p.earnings * 0.5
      : p.earnings <= 52000 ? 48000 - Math.abs(p.earnings - 46000) * 0.04
      : 42000,
  }));
  const f = buildVerdictFacts({ setup, evaluation: ev, surface: "citizen" }), w = f.weeks!;
  const html = renderHoursCurve(f);
  expect(w.nearlyRange.fromHours).toBeLessThan(w.nearlyRange.toHours);
  expect(html.startsWith(`<p>${renderMessage(w.headline, bmT)}</p>`)).toBe(true);
  expect(html.split("</p>")[0]).toContain("within $50 a month");
  expect(html.match(/bm-chart__tick--second-line/g)).toHaveLength(1);
  expect(html).toContain(`class="bm-chart__tick" style="--x:0">${w.firstHours}h`);
  expect(html).toContain(`class="bm-chart__tick" style="--x:100">${w.lastHours}h`);
  expect(html).toContain("bm-chart__optional");
  expect(html).toContain('role="region"');
  for (const row of w.landmarkRows) expect(html).toContain(money(row.keepsMonthly));
});

it("inserts a fractional now landmark once and draws both sides of a drop at one x coordinate", () => {
  const f = example(), w = f.weeks!;
  const now = { ...w.now, hours: 37.5, nearSideMonthly: 4231 };
  const points = w.points.map((p, i) => i === 1 ? { ...p, nearSideMonthly: 4231 } : p);
  const html = renderHoursCurve({ ...f, weeks: { ...w, now, points } });
  expect(html.match(/<th scope="row">37\.5, now/g)).toHaveLength(1);
  expect(html).toContain(`$4,231 or ${money(now.keepsMonthly)}`);
  expect(html).toMatch(/L([\d.]+),[\d.]+ L\1,[\d.]+/);
  expect(html).toContain(bmT("hours.footnote"));
});

it("labels the marker with the compared wage instead of 'now' when comparing a raise", () => {
  const setup = setupFromFlags({ state: "CO", unit: "hour", pay: "18.27", kids: "3,7", "childcare-subsidy": true });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const f = buildVerdictFacts({
    setup, evaluation: evaluateOffline(result.answers)!, surface: "citizen", pick: { kind: "pay", amount: 25 },
  });
  const html = renderHoursCurve(f);
  expect(html).toContain("40h at $25/hr:");
  expect(html).toContain("40, usual hours");
  expect(html).not.toContain("40h now:");
});

it("uses the selected rate for best hours, the receipt and reports while preserving the submitted week", () => {
  const setup = setupFromFlags({ state: "CO", kids: "3,7", pay: "17", hours: "32", married: true,
    "spouse-pay": "17", "spouse-hours": "25" });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const input = { setup, surface: "citizen" as const, evaluation: evaluateOffline(result.answers)!, overtime: true };
  const original = buildVerdictFacts(input);
  const f = buildCalculatorFacts({ ...input, pick: { kind: "schedule", hours: 46, amount: 20 } });
  expect(f.now).toEqual(original.now);
  expect(f.compared!.snapshot).toMatchObject({ hoursPerWeek: 46, displayPay: 20, annualPay: 20 * 49 * 52 });
  expect(f.levers.selected).toMatchObject({ hours: 46, wage: 20, householdAnnualPay: 20 * 49 * 52 + 22100 });
  expect(f.levers.selected.monthlyAllIn).toEqual(f.hours!.points.find(p => p.hours === 46)!.keepsMonthly);
  expect(f.levers.optimal).toMatchObject({ hours: f.hours!.best.hours, wage: 20, monthlyAllIn: f.hours!.best.keepsMonthly });
  expect(renderMessage(f.hours!.headline, bmT)).toContain("$73,060/yr");
  expect(f.reportingRules.length).toBeGreaterThan(0);
  for (const rule of f.reportingRules) expect(rule.verbatimQuestion).toContain("$20/hr for 46 hours a week");
});

it("keeps zero hours, equal-earnings schedules and distinct pins, including a pin at the equivalent usual-week rate", () => {
  const setup = setupFromFlags({ state: "CO", pay: "20", hours: "40" });
  const result = validateSetup(setup);
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  const input = { setup, surface: "helper" as const, evaluation: evaluateOffline(result.answers)! };
  const zero = buildCalculatorFacts({ ...input, pick: { kind: "schedule", hours: 0 } });
  expect(zero.compared!.snapshot).toMatchObject({ annualPay: 0, hoursPerWeek: 0, displayPay: 20 });
  const same = buildCalculatorFacts({ ...input, pick: { kind: "schedule", hours: 32, amount: 25 } });
  expect(same.compared!.snapshot.annualPay).toBe(same.now.annualPay);
  expect(same.headline.detail.key).toBe("levers.same");
  const pinned = buildCalculatorFacts({ ...input, pick: { kind: "schedule", hours: 30, amount: 24 },
    pins: [{ kind: "schedule", hours: 30, amount: 22 }, { kind: "pay", amount: 18 }] });
  expect(pinned.pinned.map(p => p.snapshot.annualPay).sort()).toEqual([22 * 30 * 52, 18 * 40 * 52]);
  expect(pinned.pinned.every(p => p.isPinned)).toBe(true);
  const high = buildCalculatorFacts({ ...input, pick: { kind: "schedule", hours: 12, amount: 110 } });
  expect(high.levers.optimal?.wage).toBe(110);
});
