// Every screen size, zoom level and text size.
import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { open, openEverything, option, phone, shots, views } from "./browser.mjs";

const screens = {
  laptop: { width: 1280, height: 900 },
  tablet: { width: 768, height: 1024 },
  "laptop at 200%": { width: 640, height: 450 },
  phone,
  "small phone": { width: 320, height: 568 },
  "laptop at 400%": { width: 320, height: 256 },
};
const sidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("screens", { concurrency: 4 }, () => {
  for (const [screen, viewport] of Object.entries(screens)) {
    test(`${screen}: no sideways scroll, and nothing pinned covers the page or the focus`, async () => {
      for (const [name, hash] of Object.entries(views)) {
        const page = await open(hash, { viewport });
        await openEverything(page);
        assert.ok((await sidewaysScroll(page)) <= 0, `${name} scrolls sideways`);
        const pinned = await page.evaluate(() => {
          const bar = document.querySelector("#compare");
          return !bar.hidden && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
        });
        assert.ok(pinned / viewport.height < 0.16, `${name}: ${pinned}px pinned`);

        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        for (let i = 0; i < 16; i++) {
          await page.keyboard.press("Shift+Tab");
          const covered = await page.evaluate((height) => {
            const focused = document.activeElement;
            if (focused === document.body || focused.closest("#compare, .page-header, .bm-skip-link")) return null;
            const { top, bottom } = focused.getBoundingClientRect();
            const showing = Math.min(bottom, window.innerHeight) - Math.max(top, height);
            const isTallerThanScreen = bottom - top > window.innerHeight - height - 24;
            const enough = isTallerThanScreen ? 44 : bottom - top - 1;
            return showing < enough ? focused.textContent.trim().slice(0, 40) : null;
          }, pinned);
          assert.equal(covered, null, `${name}: focus is covered`);
        }
        await page.close();
      }
    });
  }
});

describe("larger text and wider spacing", { concurrency: 4 }, () => {
  const settings = {
    "browser text size doubled": "html { font-size: 200% !important }",
    "WCAG 1.4.12 spacing":
      "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }",
  };
  for (const [setting, css] of Object.entries(settings)) {
    for (const viewport of [screens.laptop, phone]) {
      test(`${setting}, ${viewport.width}px: nothing overlaps or is cut off`, async () => {
        for (const [name, hash] of Object.entries(views)) {
          const page = await open(hash, { viewport });
          await openEverything(page);
          await page.addStyleTag({ content: css });
          assert.ok((await sidewaysScroll(page)) <= 0, `${name} scrolls sideways`);
          const collisions = await page.evaluate(() => {
            const labels =
              ".bm-card__title, .bm-chart__tag, .bm-chart__tick, .bm-chart__drop-label, .bm-programs__end, .bm-programs__value, .bm-programs__name, .bm-hours__now-label";
            const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
            return [...document.querySelectorAll(".bm-chart, .bm-programs__item, #hours")].flatMap((group) => {
              const boxes = [...group.querySelectorAll(labels)]
                .filter((e) => e.getClientRects().length)
                .map((e) => [e.textContent.trim(), e.getBoundingClientRect()]);
              const edge = (group.closest(".bm-card") ?? group).getBoundingClientRect();
              const cutOff = boxes.filter(
                ([, box]) =>
                  box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1,
              );
              const overlapping = boxes.flatMap(([text, box], i) =>
                boxes
                  .slice(i + 1)
                  .filter(([, other]) => overlaps(box, other))
                  .map(([other]) => `${text} / ${other}`),
              );
              return [...overlapping, ...cutOff.map(([text]) => `${text} is cut off`)];
            });
          });
          assert.deepEqual(collisions, [], name);
          const unreachable = await page.evaluate(
            () => [...document.querySelectorAll(".bm-table-scroll")].filter((e) => e.scrollWidth > e.clientWidth && e.tabIndex < 0).length,
          );
          assert.equal(unreachable, 0, `${name}: a table scrolls but a keyboard can't reach it`);
          await page.close();
        }
      });
    }
  }
});

test("phone: the whole curve is on the first screen, and Maria's page is under 120 words", async () => {
  const page = await open("#maria", { viewport: phone });
  const { bottom, words } = await page.evaluate(() => {
    const mockNote = document.querySelector(".page-note").offsetHeight;
    return {
      bottom: document.querySelector(".bm-chart__plot").getBoundingClientRect().bottom - mockNote,
      words: document
        .querySelector("main")
        .innerText.split(/\s+/)
        .filter((word) => /[a-z]/i.test(word)).length,
    };
  });
  await page.screenshot({ path: `${shots}phone.png` });
  assert.ok(bottom <= phone.height, `the curve ends at ${bottom}px`);
  assert.ok(words <= 120, `${words} words`);
});

test("phone: every pay reached by keyboard can be seen whole", async () => {
  const page = await open("#helper", { viewport: phone });
  await option(page, "Now").focus();
  for (let i = 0; i < 6; i++) {
    const { text, left, right } = await page.evaluate(() => {
      const box = document.activeElement.getBoundingClientRect();
      return { text: document.activeElement.textContent, left: box.left, right: box.right };
    });
    assert.ok(left >= 0 && right <= phone.width, `${text} runs from ${left} to ${right}`);
    await page.keyboard.press("Tab");
  }
});

test("phone: every setup card can be scrolled to", async () => {
  const page = await open("", { viewport: phone });
  await page.click("#edit");
  const hidden = await page.evaluate(
    () =>
      [...document.querySelectorAll("#setup .bm-card")].filter((card) => {
        card.scrollIntoView({ block: "start" });
        return card.getBoundingClientRect().top > window.innerHeight;
      }).length,
  );
  assert.equal(hidden, 0);
});

test("a device set to dark still gets the light page", async () => {
  const page = await open("", { colorScheme: "dark" });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".bm-page")).backgroundColor), "rgb(250, 248, 245)");
});
