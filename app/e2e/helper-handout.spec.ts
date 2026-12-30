import type { Page } from "@playwright/test";
import type { HouseholdEvaluation } from "@hotgap/core";
import { test, expect, visit, helper, pdfPageCount, assertZeroForbiddenCopy, assertZeroPlacesLinks } from "./support.js";

test("helper layout, two pins, monthly totals, taxes and reporting contacts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, helper);
  const columns = () => page.locator(".calc-columns").evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(await columns()).toBe(2);
  await expect(page.locator("#levers")).toContainText("Cash they can spend or send home");
  await expect(page.locator("#lever-reset")).toHaveText("Reset to starting answers");
  const receiptWidth = (await page.locator(".calc-money-card").boundingBox())!.width;
  expect(receiptWidth).toBeGreaterThan((await page.locator(".calc-columns").boundingBox())!.width * 0.9);
  await page.setViewportSize({ width: 375, height: 667 });
  expect(await columns()).toBe(1);
  for (const id of [1, 2]) {
    await page.locator("#pay-option-" + id).click();
    await page.locator("#pin").click();
    await expect(page.locator("#clear-pins")).toBeFocused();
  }
  await page.locator("#pay-option-3").click();
  await expect(page.locator("#pin")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.getAll("pin")).toEqual(["19.27", "20.27"]);
  const table = page.locator("main .bm-table").first();
  await expect(table.locator("thead th")).toContainText(["Each month", "Now", "$19.27", "$20.27", "$23.27"]);
  const eachMonthRow = table.locator("tr.calc-table__sub").last();
  const annualRow = table.locator("tr.calc-table__annual");
  const totalRow = table.locator("tr.bm-table__total");
  await expect(eachMonthRow.locator("th")).toContainText("Each month total");
  await expect(annualRow.locator("th")).toContainText("Refundable tax credits, at tax time");
  await expect(totalRow.locator("th")).toContainText("All-in monthly average");
  const readAmounts = (row: ReturnType<typeof table.locator>) =>
    row.locator("td").evaluateAll(cells => cells.map(td => Number(td.firstChild!.textContent!.replace(/[$,/a-z]/gi, "").replace(/−/g, "-"))));
  const [average, paycheck, refund] = await Promise.all([readAmounts(totalRow), readAmounts(eachMonthRow), readAmounts(annualRow)]);
  expect(average).toHaveLength(4);
  for (const [i, amount] of average.entries()) expect(Math.abs(amount - paycheck[i] - refund[i] / 12)).toBeLessThanOrEqual(1);
  if (await page.locator("#tax-breakdown").count()) {
    await page.locator("#tax-breakdown summary").click();
    await expect(page.locator("#tax-breakdown")).toContainText(/Federal income tax/i);
  } else await expect(page.locator(".calc-columns .bm-chip--estimate")).toHaveText("new-applicant 2026 baseline");
  const report = page.locator("main .bm-card").filter({ has: page.locator(".bm-reports") });
  await expect(report).toContainText(/SNAP.*10th/);
  await expect(report).toContainText(/CCCAP.*10 calendar days/);
  await expect(report.locator('a[href="tel:7196360000"]')).toContainText("El Paso County");
  await expect(page.locator('main a[href="tel:211"]')).toHaveCount(0);
  await assertZeroForbiddenCopy(page);
  await page.locator("#clear-pins").press("Enter");
  await expect(page.locator("#pin")).toBeFocused();
  expect(new URL(page.url()).searchParams.has("pin")).toBe(false);
  await expect(table.locator("thead th")).toHaveCount(3);
  // When Now is selected there is no Pin button to receive focus.
  await page.locator("#pin").click();
  await page.locator("#pay-option-0").click();
  await page.locator("#clear-pins").press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

async function printLetter(page: Page, anonymous = false) {
  const headline = await page.locator("main h1").innerText();
  await assertZeroPlacesLinks(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator(":is([data-bm-no-print], .calc-strip, .calc-setup):visible")).toHaveCount(0);
  const handout = page.locator("#handout");
  await expect(handout).toBeVisible();
  if (!anonymous) {
    const expectedHandout = headline.replace(/\bthey keep\b/g, "you keep").replace(/\bthey'd\b/g, "you'd");
    await expect(handout.locator("h1")).toHaveText(expectedHandout);
  }
  await expect(handout.locator(".bm-chart__plot")).toBeVisible();
  await expect(handout).toContainText("Who to tell");
  await expect(handout).toContainText("These are estimates");
  const pdf = await page.pdf({ format: "Letter", preferCSSPageSize: true, printBackground: true });
  expect(pdfPageCount(pdf)).toBe(1);
}

for (const [scenario, query] of [["today", ""], ["raise", "&compare=20.27"]]) {
  test(`the ${scenario} handout fits one Letter page and repeats the verdict`, async ({ page }) => {
    await visit(page, helper + query);
    await printLetter(page);
  });
}

test("the longest handout includes only selected offers and still fits one Letter page", async ({ page }) => {
  // Offline sweeps contain no all-take-up comparison. Supply just that observation
  // on the real Worker result so the handout controls also run without a live engine.
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const evaluation: HouseholdEvaluation = await response.json();
    expect(evaluation.answers.getsWic).toBe(false);
    evaluation.unclaimed = [{ program: "wic", annual: 729 }];
    await route.fulfill({ response, json: evaluation });
  });
  await visit(page, helper + "&no-wic=1&medicare-stop=1&continue-anyway=1&compare=20.27&pin=19.27&pin=23.27");
  const toggle = page.locator('[data-toggle-unclaimed="wic"]');
  const offer = page.locator("#handout .bm-band--offer");
  await expect(offer).toContainText("WIC");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(offer).toHaveCount(0);
  await toggle.click();
  await expect(offer).toContainText("WIC");
  await expect(page.locator("#handout .calc-not-counted")).toHaveCount(1);
  await expect(page.locator("#handout .bm-drops__item").first()).toHaveCount(1);
  await expect(page.locator("#handout table").first().locator("thead th")).toHaveCount(5);
  await printLetter(page);
});

test("anonymous print removes personal amounts, comparisons and pronouns, keeping public guidance", async ({ page }) => {
  await visit(page, helper + "&compare=20.27&pin=19.27");
  const amount = await page.locator("main .bm-table__total td").first().innerText();
  await page.locator("#anonymous").check();
  await expect(page).toHaveURL(/anon=1/);
  await printLetter(page, true);
  const handout = page.locator("#handout");
  const text = await handout.innerText();
  expect(text).not.toContain(amount);
  expect(text).not.toMatch(/\$(18|19|20)\.27|\b(you|your|she|her|my|we|I)\b/i);
  await expect(handout.locator("table, .bm-chart__dot, .bm-chart__tag")).toHaveCount(0);
  await expect(handout.locator(".bm-drops")).toBeVisible();
  await expect(handout).toContainText("SNAP");
});
