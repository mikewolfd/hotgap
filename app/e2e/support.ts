import { expect, test as base, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseCsv } from "./parseCsv.mjs";
import { pdfObjects, pdfPages } from "./pdf.mjs";

export { expect };
export const household = "zip=80903&kids=3,7&pay=18.27&unit=hour&hours=40&childcare-subsidy=1";
export const citizen = "/?" + household;
export const helper = "/caseworker?" + household;
export const pair = "/places?state=CO&with=TX";
export const profile = "/places?state=CO&view=profile";

export function consoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  return errors;
}

export function externalRequests(page: Page, origin: string) {
  const external: string[] = [];
  page.on("request", r => { if (new URL(r.url()).origin !== origin) external.push(r.url()); });
  return external;
}

export async function assertZeroHgResidue(page: Page) {
  const residue = await page.evaluate(() => {
    const legacy = /\bhg-|Archivo|fonts\.(googleapis|gstatic)\.com|tokens\.css/i;
    return [...Array.from(document.querySelectorAll("[class]"), el => el.getAttribute("class")!),
      ...Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules, r => r.cssText))]
      .filter(text => legacy.test(text));
  });
  expect(residue).toEqual([]);
}

export async function assertZeroForbiddenCopy(page: Page) {
  const text = (await page.locator("body").innerText()).replace(/https?:\/\/\S+/g, "");
  expect(text.match(/\u2014|HotGap|\b(eligibility|portal|verify|compliance|case)\b/gi)).toBeNull();
}

export async function assertZeroPlacesLinks(page: Page) {
  await expect(page.locator('a[href*="#story"]')).toHaveCount(0);
  // Handout print markup must never carry /places links; on-screen footer may carry a parameter-free /places link (optional lang only).
  await expect(page.locator('#handout a[href*="/places"]')).toHaveCount(0);
  const placesHrefs = await page.locator('a[href*="/places"]').evaluateAll(els =>
    els.map(el => (el as HTMLAnchorElement).getAttribute("href") ?? ""));
  for (const href of placesHrefs) {
    const url = new URL(href, "https://example.invalid");
    expect([...url.searchParams.keys()].every(k => k === "lang"), `Places link carried non-lang params: ${href}`).toBe(true);
  }
}

// Start recording before the very first navigation, including boot and lazy imports.
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors = consoleErrors(page);
    const external = externalRequests(page, new URL(baseURL!).origin);
    await use(page);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    if (page.url() !== "about:blank") {
      await assertZeroHgResidue(page);
      if (!new URL(page.url()).pathname.startsWith("/places")) await assertZeroPlacesLinks(page);
    }
  },
});

export async function visit(page: Page, path: string) {
  await page.goto(path);
  const ready = path.startsWith("/places") ? ".places-finding, .places-profile-top"
    : path.includes("medicare-stop=1") && !path.includes("continue-anyway=1") ? ".bm-card--stop"
    : path.includes("pay=") ? "#compare" : "#setup";
  await expect(page.locator(ready)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

export async function openAllDisclosures(page: Page) {
  await page.evaluate(async () => {
    for (const d of document.querySelectorAll("details")) d.open = true;
    await document.fonts.ready;
  });
}

export async function noOverflow(page: Page) {
  const { width, viewport } = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth, viewport: innerWidth,
  }));
  expect(width, page.url()).toBeLessThanOrEqual(viewport);
}

export async function assertTargets44px(page: Page) {
  const small = await page.locator("button, input, select, a:not(.bm-skip-link), summary").evaluateAll(elements =>
    elements.flatMap(el => {
      const target = el.closest("label.bm-choice, label.bm-pill-input") ?? el;
      const { width, height } = target.getBoundingClientRect();
      return target.checkVisibility() && (width < 43.5 || height < 43.5)
        ? [`${el.id || el.outerHTML.slice(0, 80)} ${width}×${height}`] : [];
    }));
  expect(small, page.url()).toEqual([]);
}

export async function runAxe(page: Page, selector?: string) {
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve("axe-core/axe.min.js") });
  return page.evaluate(async selector => {
    const { axe } = window as unknown as { axe: typeof import("axe-core") };
    const result = await axe.run(selector ?? document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return result.violations.map(v => ({ rule: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary]) }));
  }, selector);
}

export function pdfPageCount(buf: Buffer) {
  const pages = pdfPages(pdfObjects(buf));
  for (const page of pages) expect(page.dict).toMatch(/\/MediaBox\s*\[0 0 612 792\]/);
  return pages.length;
}

export async function download(page: Page, selector: string) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator(selector).click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

export async function downloadCsv(page: Page, selector = "#download") {
  const { name, bytes } = await download(page, selector);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  expect(text.startsWith("\uFEFF")).toBe(true);
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text.replaceAll("\r\n", "").match(/[\r\n]/)).toBeNull();
  const [header, ...rows] = parseCsv(text.slice(1));
  expect(new Set(rows.map(row => row.length))).toEqual(new Set([header.length]));
  expect(name).toMatch(/^benefits-meter-.+-\d{4}-\d{2}-\d{2}\.csv$/);
  return { name, text, header, rows };
}

// Measure text fragments instead of padded grid boxes, which share the same
// grid cell by design. Wrapped lines from the same label belong together.
export async function checkLabels(page: Page) {
  const issues = await page.evaluate(() => {
    const issues: string[] = [];
    for (const axis of document.querySelectorAll(".bm-chart__axis")) {
      if (axis.querySelectorAll(".bm-chart__tick--second-line").length > 1) issues.push("extra axis line");
    }
    for (const el of document.querySelectorAll<HTMLElement>(".bm-table-scroll")) {
      if (el.scrollWidth > el.clientWidth && el.tabIndex < 0) issues.push("unreachable table");
    }
    const labels = [".bm-chart__name", ".bm-chart__tag", ".bm-chart__tick", ".bm-chart__drop-label",
      ".bm-chart__gridline-label", ".bm-programs__name", ".bm-programs__end", ".bm-programs__value > [aria-hidden]"];
    for (const frame of document.querySelectorAll(".bm-chart, .bm-programs__item")) {
      const bounds = frame.getBoundingClientRect();
      const boxes: { label: Element; rect: DOMRect }[] = [];
      for (const label of frame.querySelectorAll(labels.join(","))) {
        const range = document.createRange();
        range.selectNodeContents(label);
        for (const rect of range.getClientRects()) {
          if (!rect.width || !rect.height) continue;
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
              rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1) issues.push("outside: " + label.textContent);
          for (const { label: other, rect: b } of boxes) {
            if (other !== label && rect.left < b.right - 1 && rect.right > b.left + 1 &&
                rect.top < b.bottom - 1 && rect.bottom > b.top + 1) issues.push(label.textContent + " overlaps " + other.textContent);
          }
          boxes.push({ label, rect });
        }
      }
    }
    return [...new Set(issues)];
  });
  expect(issues, page.url()).toEqual([]);
}
