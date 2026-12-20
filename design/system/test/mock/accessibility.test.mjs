// What a scanner can see, in every view, with everything open.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import { open, openEverything, pathTo, views } from "./browser.mjs";

const axe = readFileSync(pathTo("axe-core/axe.min.js"), "utf8");

describe("accessibility", { concurrency: true }, () => {
  for (const [name, hash] of Object.entries(views)) {
    test(name, async () => {
      const page = await open(hash);
      const isStory = hash.startsWith("#story");
      if (!isStory) await page.click("#edit");
      await openEverything(page);

      await page.evaluate(axe);
      const violations = await page.evaluate(async () => (await window.axe.run()).violations.map((v) => `${v.id}: ${v.nodes[0].target}`));
      assert.deepEqual(violations, [], "axe");

      const found = await page.evaluate(() => {
        const visible = (element) => element.getClientRects().length > 0;
        const ownText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const controls = [...document.querySelectorAll("button, input, select, a, summary")].filter(visible);
        return {
          smallText: [...document.querySelectorAll("body *")]
            .filter((e) => visible(e) && ownText(e) && parseFloat(getComputedStyle(e).fontSize) < 12)
            .map((e) => e.className),
          smallTargets: controls
            .filter((control) => !control.matches(".bm-skip-link"))
            .map((control) => control.closest("label.bm-choice, label.bm-pill-input") ?? control)
            .filter((target) => target.getBoundingClientRect().height < 43.5 || target.getBoundingClientRect().width < 43.5)
            .map((target) => target.textContent.trim()),
          headings: [...document.querySelectorAll("main :is(h1, h2, h3)")].filter(visible).map((h) => Number(h.tagName[1])),
          cardsWithoutHeading: [...document.querySelectorAll(".bm-card")].filter(
            (card) => visible(card) && !card.querySelector("h1, h2, h3"),
          ).length,
        };
      });
      assert.deepEqual(found.smallText, [], "text under 12px");
      assert.deepEqual(found.smallTargets, [], "targets under 44px");
      assert.equal(found.headings.filter((level) => level === 1).length, 1, "one h1");
      assert.equal(found.headings[0], 1, "h1 first");
      assert.ok(
        found.headings.every((level, i) => !i || level <= found.headings[i - 1] + 1),
        "no skipped heading level",
      );
      assert.equal(found.cardsWithoutHeading, 0, "every card has a heading");
      assert.deepEqual(page.problems, []);
    });
  }
});

describe("high contrast", { concurrency: true }, () => {
  for (const colorScheme of ["light", "dark"]) {
    test(`on a ${colorScheme} palette, what is chosen and the curve can still be seen`, async () => {
      const page = await open("#helper&pay=20.27", { forcedColors: "active", colorScheme });
      const { chosen, notChosen, line, ground } = await page.evaluate(() => {
        const style = (selector) => getComputedStyle(document.querySelector(selector));
        return {
          chosen: style('#pay-options [aria-pressed="true"]').backgroundColor,
          notChosen: style('#pay-options [aria-pressed="false"]').backgroundColor,
          line: style(".bm-chart__line").stroke,
          ground: style(".bm-chart").backgroundColor,
        };
      });
      const story = await open("#story&state=CO&with=TX", { forcedColors: "active", colorScheme });
      const names = await story.evaluate(() =>
        [...document.querySelectorAll(".bm-chart__name")].map((name) => getComputedStyle(name).color),
      );
      assert.equal(names.length, 2);
      const brightness = (color) =>
        color
          .match(/[\d.]+/g)
          .slice(0, 3)
          .reduce((sum, channel) => sum + Number(channel), 0) / 3;
      assert.notEqual(chosen, notChosen);
      for (const drawn of [line, ...names]) assert.ok(Math.abs(brightness(drawn) - brightness(ground)) > 150, `${drawn} on ${ground}`);
    });
  }
});
