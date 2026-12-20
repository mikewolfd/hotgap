// The state profile: does each question pick what the model's own figures say it should? Two families, every state.
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { chromium } from "@playwright/test";
import { money } from "../../ultimate/src/facts.js";
import { FAMILIES, colorado, everywhere, findings, profile } from "../../state-profile/profile.mjs";

const words = (markup) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const everyPage = [
  ...Object.entries(everywhere).flatMap(([id, places]) => Object.entries(places).map(([code, curves]) => [code, id, curves[id]])),
  ...Object.keys(FAMILIES).map((id) => ["CO", id, colorado[id]]),
];

test("every page says something for every question, with no blank in it", () => {
  assert.equal(everyPage.length, 107);
  for (const [code, id, priced] of everyPage) {
    const said = words(profile(findings(code, id, priced)));
    assert.doesNotMatch(said, /undefined|NaN|null|Infinity/, `${code} ${id}`);
    assert.equal(said.match(/We know|Partly|Not yet (?!:)/g).length >= 7, true, `${code} ${id}`);
  }
});

test("the parts of a raise add up to what is kept", () => {
  for (const [code, id, priced] of everyPage) {
    const { line, twice, extra, gain, moves } = findings(code, id, priced);
    const kept = (pay) => Math.round(priced[pay].netIncome / 12);
    assert.equal(gain, kept(twice) - kept(line), `${code} ${id}`);
    assert.equal(
      moves.reduce((sum, { amount }) => sum + amount, extra),
      gain,
      `${code} ${id}`,
    );
  }
});

test("every drop is blamed on what fell the most", () => {
  const help = {
    "child care": ["childcare"],
    "food money": ["snap"],
    WIC: ["wic"],
    "school meals": ["schoolmeals"],
    "cash help": ["tanf"],
    "tax credits": ["eitc", "ctc"],
  };
  for (const [code, id, priced] of everyPage)
    for (const { to, words: said } of findings(code, id, priced).drops) {
      const [was, is] = [priced[to / 1000 - 1], priced[to / 1000]];
      const worth = ({ programs, stateCredits = 0 }, what) =>
        help[what].reduce((sum, key) => sum + (programs[key] ?? 0), what === "tax credits" ? stateCredits : 0);
      const falls = Object.keys(help).map((what) => [what, worth(was, what) - worth(is, what)]);
      const [what, size] = falls.reduce((a, b) => (b[1] > a[1] ? b : a));
      const isPremium = is.medicalOOP - was.medicalOOP > size;
      assert.match(said, isPremium ? /premium/ : new RegExp(what), `${code} ${id} at ${to}`);
    }
});

test("a bigger drop later is never left out when a smaller one on the way is named", () => {
  for (const [code, id, priced] of everyPage) {
    const found = findings(code, id, priced);
    if (!found.onTheWay || !found.later || found.later.loss <= found.onTheWay.loss) continue;
    assert.ok(words(profile(found)).includes(`A bigger one comes later: ${money(found.later.loss)}`), `${code} ${id}`);
  }
});

test("no family is told about help it doesn't get", () => {
  const couple = words(profile(findings("CO", "married-2", colorado["married-2"])));
  assert.doesNotMatch(couple, /child care help/i);
});

const browser = await chromium.launch();
after(() => browser.close());
for (const width of [320, 390, 768, 1280])
  test(`${width}px wide: no sideways scroll, and every menu and figure shows what it holds`, async () => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.goto(new URL("../../state-profile/index.html", import.meta.url).href);
    await tab.evaluate(() => document.fonts.ready);
    for (const id of Object.keys(FAMILIES)) {
      await tab.selectOption("#family", id);
      const found = await tab.evaluate(() => {
        const pen = document.createElement("canvas").getContext("2d");
        const isCut = (menu) => {
          const look = getComputedStyle(menu);
          pen.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
          return (
            pen.measureText(menu.selectedOptions[0].text).width >
            menu.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight)
          );
        };
        const figures = [...document.querySelectorAll("main:not([hidden]) :is(.profile-amount, .profile-known, h1, h2, h3)")];
        return {
          sideways: document.documentElement.scrollWidth - innerWidth,
          cut: [
            ...[...document.querySelectorAll("select")].filter(isCut).map((menu) => menu.selectedOptions[0].text),
            ...figures.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
          ],
        };
      });
      assert.deepEqual(found, { sideways: 0, cut: [] }, id);
    }
    await tab.close();
  });
