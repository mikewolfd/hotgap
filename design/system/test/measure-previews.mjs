// Writes preview-heights.json: how tall each preview is, so Claude Design frames it without a gap.
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { catalog } from "../catalog.mjs";
import { loadPreview } from "./helpers.mjs";

const here = (path) => new URL(path, import.meta.url);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const heights = {};
for (const name of Object.keys(catalog)) {
  await loadPreview(page, name);
  heights[name] = await page.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
}
await browser.close();
writeFileSync(here("../preview-heights.json"), `${JSON.stringify(heights, null, 2)}\n`);
console.log(`Measured ${Object.keys(heights).length} previews.`);
