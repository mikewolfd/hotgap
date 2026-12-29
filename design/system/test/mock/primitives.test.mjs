import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pathTo, preview } from "./browser.mjs";

const axe = readFileSync(pathTo("axe-core/axe.min.js"), "utf8");

for (const name of ["Deferral", "Provenance", "Drawer", "Notice", "ProfileCard"]) {
  test(`${name}: accessible on Paper, with no clipping at phone width or double text size`, async () => {
    const page = await preview(name);
    await page.evaluate(axe);
    // The preview is a fragment. Run axe on the example inside the preview shell.
    const problems = await page.evaluate(async () => {
      const { violations, incomplete } = await window.axe.run(document.body.firstElementChild);
      return [...violations, ...incomplete.filter((v) => v.id === "color-contrast")].map((v) => [v.id, v.nodes[0].target]);
    });
    assert.deepEqual(problems, []);
    for (const width of [1280, 768, 640, 375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const size of [100, 200]) {
        const result = await page.evaluate((percent) => {
          document.documentElement.style.fontSize = `${percent}%`;
          const clipped = [...document.querySelectorAll("body, body *")]
            .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.className);
          const cards = [...document.querySelectorAll(".bm-profile-card")];
          const columns = new Set(cards.map((card) => card.offsetLeft)).size;
          return { clipped, columns };
        }, size);
        const columns = name === "ProfileCard" ? (width >= 768 ? 2 : 1) : 0;
        assert.deepEqual(result, { clipped: [], columns }, `${width}px, ${size}%`);
      }
    }
    await page.close();
  });
}

test("the setup drawer has a visible keyboard focus ring and keeps edits while closed", async () => {
  const page = await preview("Drawer");
  const summary = page.locator("summary");
  const rent = page.getByLabel("Monthly rent", { exact: false });
  await page.keyboard.press("Tab");
  assert.ok((await summary.boundingBox()).height >= 44);
  assert.ok(await summary.evaluate((el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle === "solid"));
  await page.keyboard.press("Tab");
  await page.keyboard.type("975");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  assert.equal(await rent.isVisible(), false);
  await page.keyboard.press("Enter");
  assert.equal(await rent.isVisible(), true);
  assert.equal(await rent.inputValue(), "975");
});

test("extended pay scales keep both ends and the second line inside the axis", async () => {
  const page = await preview("Chart");
  await page.locator(".bm-chart").evaluate((chart) => chart.classList.add("bm-chart--scaled"));
  const axis = page.locator(".bm-chart__axis");
  for (const max of [180, 230]) {
    await axis.evaluate((el, end) => {
      const [, mid, last, pin] = el.children;
      mid.textContent = `$${end / 2}k`;
      last.textContent = `$${end}k`;
      pin.style.setProperty("--x", 100);
      pin.textContent = `$${end}k = your pay`;
    }, max);
    for (const width of [320, 375, 640, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const size of [100, 200]) {
        const shown = await axis.evaluate((el, percent) => {
          document.documentElement.style.fontSize = `${percent}%`;
          const edge = el.getBoundingClientRect();
          const ticks = [...el.children].filter((tick) => tick.getClientRects().length);
          const boxes = ticks.map((tick) => {
            const range = document.createRange();
            range.selectNodeContents(tick);
            return range.getBoundingClientRect();
          });
          const outside = boxes.some((b) => b.left < edge.left - 1 || b.right > edge.right + 1 || b.bottom > edge.bottom + 1);
          const overlap = boxes.some((a, i) => boxes.slice(i + 1).some((b) =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
          return { labels: ticks.map((tick) => tick.textContent), outside, overlap };
        }, size);
        const where = `${max}k at ${width}px, ${size}%`;
        assert.ok(shown.labels.includes("$0") && shown.labels.includes(`$${max}k`) && shown.labels.includes(`$${max}k = your pay`), where);
        assert.equal(shown.outside || shown.overlap, false, where);
      }
    }
  }
});
