// Paper shows the view you are on. From the calculator that is a one-page handout.
import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { finding } from "../../../ultimate/src/story-facts.js";
import { headline, open, option, preview, shots } from "./browser.mjs";

const pageCount = (pdf) => pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g).length;

test("the seven profile questions and their sources fit on a letter page without background colors", async () => {
  const page = await preview("ProfileCard");
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator(".bm-profile-card:visible .bm-card__footnote:visible").count(), 7);
  const margin = { top: "0.4in", right: "0.4in", bottom: "0.4in", left: "0.4in" };
  assert.equal(pageCount(await page.pdf({ format: "Letter", margin })), 1);
});

describe("the handout", { concurrency: true }, () => {
  const cases = { today: "#helper", "a raise": "#helper&pay=20.27", "the longest one": "#helper&medicare=2&pins=23.27&pay=20.27" };
  for (const [name, hash] of Object.entries(cases)) {
    test(`${name}: one page, and the screen's own headline`, async () => {
      const page = await open(hash);
      const pdf = await page.pdf({ path: `${shots}handout, ${name}.pdf`, preferCSSPageSize: true, printBackground: true });
      assert.equal(pageCount(pdf), 1);
      assert.equal(await page.textContent("#handout h1"), await headline(page));
      assert.match(await page.textContent("#handout"), /WIC/); // on the paper unless someone takes it off
    });
  }

  test("without her answers: one page, nothing about her, and it stays that way", async () => {
    const page = await open();
    await page.check("#anonymous");
    await option(page, "+$5/hr").click();
    const pdf = await page.pdf({ path: `${shots}handout, anonymous.pdf`, preferCSSPageSize: true, printBackground: true });
    assert.equal(pageCount(pdf), 1);
    assert.doesNotMatch(await page.textContent("#handout"), /Maria|\bher\b|\bshe\b|18\.27|3,839/i);
  });
});

test("the story prints the story, and a stopped page prints the stop", async () => {
  const printedTitle = async (hash) => {
    const page = await open(hash);
    await page.emulateMedia({ media: "print" });
    return page.evaluate(() =>
      [...document.querySelectorAll("h1")]
        .filter((h) => h.getClientRects().length)
        .map((h) => h.textContent)
        .join(),
    );
  };
  assert.equal(await printedTitle("#story"), finding([]).title);
  assert.match(await printedTitle("#helper&medicare=1"), /^This page can’t count help/);
  assert.match(await printedTitle("#maria"), /^At \$18\.27 an hour you keep/);
});

test("paper is white", async () => {
  const page = await open("#story");
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(255, 255, 255)");
});
