import { expect, it } from "vitest";
import { card, disclosure, dropLine, explainedButton, gridlines, linePath, moneyScale, onScale, payTicks, payTickValues, plotSvg, scrollRegion, twice } from "./html.js";

it("escapes text and quoted attributes but preserves trusted child markup", () => {
  const value = '"><b>&';
  for (const output of [
    card(value, "<i>ok</i>", { note: value, className: value }), disclosure(value, value, "", { open: true }),
    explainedButton(value, value, value, value), plotSvg(value, ""), scrollRegion(value), twice(value, value),
    payTicks([0], 10, () => value), gridlines(moneyScale([1]), () => value), dropLine(1, 10, value),
  ]) {
    expect(output).toContain("&quot;&gt;&lt;b&gt;&amp;");
    expect(output).not.toContain("<b>");
  }
  expect(card("A", "<i>ok</i>")).toContain("<i>ok</i>");
  expect(scrollRegion("A")).toContain('tabindex="0"');
});

it("keeps the endpoints and spaces labels on each actual earnings axis", () => {
  expect(payTickValues(150000)).toEqual([0, 50000, 100000, 150000]);
  expect(payTickValues(175000)).toEqual([0, 50000, 100000, 150000, 175000]);
  expect(payTickValues(230000)).toEqual([0, 50000, 100000, 150000, 200000, 230000]);
  expect(payTickValues(210000)).not.toContain(200000);
  expect(onScale(230000, 230000)).toBe(100);
  expect(onScale(-1, 0)).toBe(0);
  expect(dropLine(115000, 230000)).toContain('x1="500.0"');
  expect(linePath([[0, 100], [50, 75]])).toBe("M0.0,300.0 L500.0,225.0");
  expect(moneyScale([7800]).marks).toEqual([10000, 7500, 5000, 2500, 0]);
});
