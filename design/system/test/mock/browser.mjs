// Opens the built mock in a real browser. One browser per test file, one fresh page per test.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { after } from "node:test";
import { chromium } from "@playwright/test";
import { loadPreview } from "../helpers.mjs";

const address = new URL("../../../ultimate/index.html", import.meta.url).href;
export const shots = fileURLToPath(new URL("shots/", import.meta.url));
export const pathTo = (module) => createRequire(import.meta.url).resolve(module);

const browser = await chromium.launch();
mkdirSync(shots, { recursive: true });
after(() => browser.close());

export const desktop = { width: 1280, height: 900 };
export const phone = { width: 375, height: 667 };

export const blank = async () => (await browser.newContext({ viewport: desktop })).newPage();

export async function preview(name) {
  const page = await blank();
  await loadPreview(page, name);
  return page;
}

/** A page at `hash`, which holds the answers. `problems` collects script errors and outside requests. */
export async function open(hash = "", { viewport = desktop, ...options } = {}) {
  const context = await browser.newContext({ viewport, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("request", (request) => /^https?:/.test(request.url()) && page.problems.push(`asked for ${request.url()}`));
  await page.goto(address + hash);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

export const headline = (page) => page.textContent("main h1");
export const focusedId = (page) => page.evaluate(() => document.activeElement.id);
export const openEverything = (page) =>
  page.evaluate(() => document.querySelectorAll("details").forEach((details) => (details.open = true)));
export const option = (page, label) => page.locator("#pay-options .bm-pill", { hasText: label });

/** Every state worth looking at. */
export const views = {
  "helper, today": "#helper",
  "helper, a raise": "#helper&pay=20.27",
  "helper, beside a drop": "#helper&pay=49.75",
  "helper, two pins": "#helper&pins=23.27+50.25",
  "Maria, a loss": "#maria&pay=50.25",
  "Maria, near the top of the scale": "#maria&wage=70",
  "helper, an 80-hour week": "#helper&hours=80&wage=10",
  "a stopped page": "#helper&medicare=1",
  "every state": "#story",
  "one state": "#story&state=CO",
  "two states": "#story&state=CO&with=TX",
  "two states, labels stacked": "#story&state=VT&with=IL",
};
