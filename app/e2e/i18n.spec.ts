import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { citizen, helper, pair, profile, test, expect, visit, openAllDisclosures, noOverflow, downloadCsv } from "./support.js";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const en = read("../src/i18n/en.json"), es = read("../src/i18n/es-US.json");
const paths = [
  "/?married=1",
  "/?zip=20011&married=1&kids=2,6&pay=17&hours=32&spouse-pay=17&spouse-hours=25&compare-hours=34&compare=17.5",
  "/", citizen, citizen.replace("18.27", "26.20"), citizen + "&medicare-stop=1",
  "/?zip=20011&married=1&kids=3&pay=17&hours=40&spouse-pay=17&spouse-hours=25&childcare=1596&compare-hours=32&compare-spouse-hours=35&compare-plan=1",
  "/caseworker", helper, helper + "&compare=20.27", "/places", "/places?state=CO",
  "/places?family=single-2-nosub&benefit=credits",
  pair, profile, "/places?state=DC&family=single-3&view=profile", "/places?family=single-0",
];

function strings(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value ?? {}).flatMap(([key, item]) => strings(item, path ? path + "." + key : key));
}

// Preserve published names and citation titles. Only the exact data values
// are exempt, so English alongside an agency name still fails the check.
const names = [
  ...strings(read("../../core/data/program-names.json")).filter(([k]) => /\.(officialName|shortName)$/.test(k)).map(([, v]) => v),
  ...strings(read("../../core/data/local-offices.json")).filter(([k]) => /\.(name|agencyName)$/.test(k)).map(([, v]) => v),
  ...strings(read("../../core/data/state-empirical.json")).filter(([k]) => k.endsWith(".sourceName")).map(([, v]) => v),
  ...strings(read("../../core/data/county-names.json")).map(([, v]) => v.replace(/ (County|Parish|Borough|Municipality|Planning Region|city)$/, "")),
  "PolicyEngine US", "AGPL", "ACS", "PUMS",
];
const proper = new RegExp("(?<![A-Za-z])(?:" + [...new Set(names)].sort((a, b) => b.length - a.length)
  .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![A-Za-z])", "g");
const translated = new Map(strings(es));
const english = strings({ shared: en.shared, bm: en.bm }).filter(([key, value]) => translated.get(key) !== value)
  .flatMap(([, value]) => value.split(/\{[^{}]*\}/)).map(s => s.trim())
  .filter(s => !/[{}]/.test(s) && s.length >= 18 && s.split(/\s+/).length >= 3);

async function visibleCopy(page: Page) {
  return page.evaluate(() => {
    const values = [document.title];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest("[data-bm-lang], script, style") || !el.checkVisibility({ visibilityProperty: true })) continue;
      if (el instanceof HTMLSelectElement) {
        for (const option of el.options) values.push(option.text);
      }
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) values.push(node.textContent.trim());
      }
      for (const key of ["aria-label", "alt", "placeholder", "title"]) {
        const value = el.getAttribute(key);
        if (value) values.push(value);
      }
    }
    return [...new Set(values)];
  });
}

for (const lang of ["qps-ploc", "es-US"]) {
  test(`${lang} localizes titles, visible copy, accessible names and links without overflow`, async ({ page }) => {
    for (const path of paths) {
      await test.step(path, async () => {
        await visit(page, path + (path.includes("?") ? "&" : "?") + "lang=" + lang);
        await openAllDisclosures(page);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
        await expect(page).toHaveTitle(lang === "es-US" ? es.bm.brand.name : /^\[.*~+\]$/);
        const back = page.locator('[data-bm-lang] a[lang="en"]');
        await expect(back).toBeVisible();
        await expect(back).toHaveText("English");
        const url = new URL(page.url());
        url.searchParams.set("lang", "en");
        expect(new URL((await back.getAttribute("href"))!, page.url()).href).toEqual(url.href);
        for (const width of [1280, 375]) {
          await page.setViewportSize({ width, height: width === 375 ? 667 : 900 });
          await noOverflow(page);
          const texts = await visibleCopy(page);
          const stray = lang === "qps-ploc"
            ? texts.map(s => s.replace(proper, "")
              // Intl falls back to English for pseudo-locale dates and lists.
              .replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?= \d{1,2}, \d{4})/g, "")
              .replace(/(?<=[\d\], ]|^),? and (?=[\d$\[ .,]|$)/g, " ")).filter(s => /[a-zA-Z]{3,}/.test(s))
            : english.filter(phrase => texts.some(s => s.includes(phrase)));
          expect.soft([...new Set(stray)], path + " " + lang + " " + width).toEqual([]);
        }
      });
    }
  });
}

test("English hides the draft switch, Spanish localizes dates and lists while keeping URL keys and CSV headers", async ({ page }) => {
  await visit(page, "/");
  await expect(page.locator("[data-bm-lang]")).toHaveAttribute("hidden", "");
  const summary = page.waitForResponse("**/data/summary.json");
  await visit(page, citizen + "&lang=es-US");
  await expect(page.locator(".calc-household")).toContainText("3 y 7");
  const date = (await (await summary).json()).generated;
  const expected = await page.evaluate(iso => new Intl.DateTimeFormat("es-US", { dateStyle: "medium" }).format(new Date(iso)), date);
  await visit(page, "/places?lang=es-US");
  await expect(page.locator(".bm-footer")).toContainText(expected);
  const spanish = new URL(page.url());
  const headers = async () => {
    await page.locator("#story-method summary").click();
    return [(await downloadCsv(page)).header, (await downloadCsv(page, "#download-sweep")).header];
  };
  const spanishHeaders = await headers();
  await page.locator('[data-bm-lang] a[lang="en"]').click();
  await expect(page.locator("#map")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  spanish.searchParams.delete("lang");
  expect(new URL(page.url()).search).toEqual(spanish.search);
  expect(spanishHeaders).toEqual(await headers());
});
