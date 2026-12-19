// Writes preview-heights.json: how tall each preview is, so Claude Design frames it without a gap.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { catalog } from "../catalog.mjs";

const here = (path) => new URL(path, import.meta.url);
const stylesheet = readFileSync(here("../benefits-meter.css"), "utf8").replaceAll('url("claude-design', `url("${here("../claude-design")}`);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const heights = {};
for (const name of Object.keys(catalog)) {
  await page.goto(here(`../claude-design/project/components/${name}/preview.html`).href);
  await page.addStyleTag({ content: stylesheet });
  await page.evaluate(() => document.fonts.ready);
  heights[name] = await page.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
}
await browser.close();
writeFileSync(here("../preview-heights.json"), `${JSON.stringify(heights, null, 2)}\n`);
console.log(`Measured ${Object.keys(heights).length} previews.`);
