import type { Page } from "@playwright/test";
import {
  test, expect, citizen, helper, pair, profile, visit, noOverflow, openAllDisclosures,
  checkLabels, assertTargets44px, runAxe, assertZeroForbiddenCopy,
} from "./support.js";

const sizes = [[1280, 900], [768, 1024], [640, 450], [375, 667], [320, 568], [320, 256]];
const pages = [
  "/?married=1",
  "/?zip=20011&married=1&kids=2,6&pay=17&hours=32&spouse-pay=17&spouse-hours=25&compare-hours=34&compare=17.5",
  "/?zip=20011&married=1&kids=3&pay=17&hours=40&spouse-pay=17&spouse-hours=25&childcare=1596&compare-hours=32&compare-spouse-hours=35",
  "/", "/caseworker", citizen, helper, helper + "&compare=20.27", citizen + "&medicare-stop=1",
  "/places", "/places?state=CO", pair, profile,
];
const spacing = `
  html { font-size: 200% !important; }
  body, body * {
    line-height: 1.5 !important;
    letter-spacing: .12em !important;
    word-spacing: .16em !important;
  }
  p { margin-bottom: 2em !important; }
`;

async function structure(page: Page) {
  const levels = await page.locator(":is(h1,h2,h3,h4,h5,h6):visible").evaluateAll(els => els.map(el => Number(el.tagName[1])));
  expect(levels[0]).toBe(1);
  expect(levels.filter(level => level === 1)).toHaveLength(1);
  expect(levels.filter((level, i) => i && level > levels[i - 1] + 1)).toEqual([]);
  await expect(page.locator(".bm-card:visible").filter({ hasNot: page.locator(":is(h1,h2,h3,h4,h5,h6):visible") })).toHaveCount(0);
  const tiny = await page.evaluate(() => Array.from(document.body.querySelectorAll("*"))
    .filter(el => el.checkVisibility() && parseFloat(getComputedStyle(el).fontSize) < 12 &&
      [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
    .map(el => el.outerHTML.slice(0, 80)));
  expect(tiny).toEqual([]);
}

async function stickyFocus(page: Page, height: number) {
  const strip = page.locator("#compare");
  if (!await strip.count()) return;
  const sticky = await strip.evaluate(el => getComputedStyle(el).position === "sticky");
  expect(sticky).toBe(height >= 500);
  if (!sticky) return;
  expect((await strip.boundingBox())!.height).toBeLessThan(height * .16);
  await page.locator("#share summary").focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Shift+Tab");
    const visible = await page.evaluate(() => {
      const active = document.activeElement!;
      const box = active.getBoundingClientRect();
      const strip = document.getElementById("compare")!;
      return active !== document.body && box.top < innerHeight && (strip.contains(active) ||
        box.bottom <= strip.getBoundingClientRect().top || box.top >= strip.getBoundingClientRect().bottom - 1);
    });
    expect(visible, "reverse Tab lands clear of the sticky comparison").toBe(true);
  }
}

for (const path of pages) {
  test(`WCAG 2.1 AA, open disclosures and responsive layout on ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await visit(page, path);
    if (path === helper) await page.locator("#edit").click();
    await expect(page.locator("html")).toHaveCSS("color-scheme", /^(only light|light only)$/);
    await expect(page.locator("body")).toHaveCSS("background-color", /rgb\((250, 248, 245|230, 224, 216)\)/);
    if (path.includes("compare-spouse-hours")) await expect(page.locator("#lever-spouse-hours")).toHaveValue("35");
    await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
    await openAllDisclosures(page);
    await assertZeroForbiddenCopy(page);
    await structure(page);
    expect(await runAxe(page)).toEqual([]);
    for (const [width, height] of sizes) {
      await test.step(`${width}×${height}`, async () => {
        await page.setViewportSize({ width, height });
        await noOverflow(page);
        await assertTargets44px(page);
        await checkLabels(page);
        await stickyFocus(page, height);
      });
    }
    await page.addStyleTag({ content: spacing });
    for (const [width, height] of sizes) {
      await test.step(`double text and WCAG spacing at ${width}`, async () => {
        await page.setViewportSize({ width, height });
        await noOverflow(page);
        await checkLabels(page);
      });
    }
  });
}

test("forced colors keep the active household view and selected pay visibly distinct", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  for (const path of [citizen, helper, "/places?state=CO"]) {
    await visit(page, path);
    const active = page.locator('.bm-pill:is([aria-current="page"], [aria-pressed="true"])');
    await expect(active).toHaveCount(2);
    for (const pill of await active.all()) {
      await expect(pill).toHaveCSS("forced-color-adjust", "none");
      const colors = await pill.evaluate(el => {
        const style = getComputedStyle(el);
        return [style.color, style.backgroundColor];
      });
      expect(colors[0]).not.toBe(colors[1]);
    }
  }
});

test("the full family selection fits on desktop and the credit map covers state-specific pay ranges", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, "/places?family=single-2-nosub&benefit=credits");
  const family = page.locator("#family-select");
  await expect(family).toHaveValue("single-2-nosub");
  const spare = await family.evaluate((el: HTMLSelectElement) => {
    const style = getComputedStyle(el);
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = style.font;
    return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - ctx.measureText(el.selectedOptions[0].text).width;
  });
  expect(spare).toBeGreaterThanOrEqual(0);
  await expect(page.locator("figure:has(#map) figcaption")).toContainText("across modeled pay levels");
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 667 });
    await noOverflow(page);
    await expect(page.locator("#map button").first()).toBeInViewport({ ratio: 1 });
  }
});
