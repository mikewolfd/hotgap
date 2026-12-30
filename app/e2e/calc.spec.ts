import { readFileSync } from "node:fs";
import type { HouseholdEvaluation, CurvePoint } from "@hotgap/core";
import { test, expect, visit, citizen, assertZeroForbiddenCopy, assertZeroPlacesLinks } from "./support.js";

// Recompute this household's paycheck and refund from the two surrounding API samples.
function expectedHeadline({ source, answers, curve }: HouseholdEvaluation) {
  const pay = answers.annualEarnings;
  const i = curve.points.findIndex(p => p.earnings >= pay);
  const a = curve.points[i - 1], b = curve.points[i];
  const interpolate = (value: (p: CurvePoint) => number) =>
    value(a) + (value(b) - value(a)) * (pay - a.earnings) / (b.earnings - a.earnings);
  const net = interpolate(p => p.netIncome - (source === "archetype" ? p.programs.wic + p.programs.tanf : 0));
  const refund = interpolate(p => p.taxes
    ? p.taxes.federalRefundableCredits + p.taxes.stateRefundableCredits + p.taxes.localRefundableCredits
    : p.programs.eitc + p.programs.ctc + (p.stateCredits ?? 0));
  const usd = (amount: number) => "$" + Math.round(amount).toLocaleString("en-US");
  return `At $18.27/hr, you keep about ${usd((net - refund) / 12)} a month` +
    (Math.round(refund) ? `, plus ${usd(refund)} in yearly tax credits` : "");
}

test("five blank question cards, validation focus, local names and a phone-sized first answer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, "/");
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator(".calc-setup__cards .bm-card")).toHaveCount(5);
  await expect(page.locator("#setup-pay")).toHaveValue("");
  await page.locator("#setup-kids-count").selectOption("2");
  for (const i of [0, 1]) await expect(page.locator("#setup-kid-age-" + i)).toHaveValue("");
  await expect(page.locator('[name="medicare-stop"]:checked')).toHaveCount(0);
  await page.locator("#setup-submit").click();
  await expect(page.locator('.bm-error[role="alert"]:visible').first()).toHaveText(/\S/);
  await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
  await page.locator("#setup-state").selectOption("CA");
  await expect(page.locator("#setup")).toContainText("CalFresh");
  await page.locator("#setup-zip").fill("80903");
  await expect(page.locator("#setup-state")).toHaveValue("CO");
  await expect(page.locator("#setup")).toContainText("CCCAP");
  await expect(page.locator("#setup-married")).toHaveValue("false");
  await page.locator("#setup-kid-age-0").fill("3");
  await page.locator("#setup-kid-age-1").fill("7");
  await page.locator("#setup-medicare-no").check();
  await page.locator("#setup-pay").fill("18.27");
  await page.locator("#setup-hours").fill("40");
  await page.locator("#setup-gets-snap").check();
  await page.locator("#setup-gets-childcare").check();
  const response = page.waitForResponse("**/api/evaluate");
  await page.locator("#setup-submit").click();
  const api = await response;
  expect(api.status()).toBe(200);
  const result: HouseholdEvaluation = await api.json();
  expect(result.answers).toMatchObject({ state: "CO", childAges: [3, 7], getsSnap: true, getsChildcareSubsidy: true, hoursPerWeek: 40 });
  await expect(page.locator("#setup")).toBeHidden();
  await expect(page.locator("main h1")).toHaveText(expectedHeadline(result));
  await page.evaluate(() => document.fonts.ready);
  for (const el of [page.locator("main h1"), page.locator("main .bm-chart__plot").first()]) {
    const box = (await el.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(667);
  }
  expect((await page.locator("main").innerText()).trim().split(/\s+/).length).toBeLessThanOrEqual(120);
  await assertZeroForbiddenCopy(page);
});

test("compare pills and typed pay update the verdict, focus, announcement and address together", async ({ page }) => {
  await visit(page, citizen);
  const pill = page.getByRole("button", { name: /\+\$2\/hr/ });
  await pill.click();
  await expect(pill).toBeFocused();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/compare=20\.27/);
  await expect(page.locator("main h1")).toContainText("$20.27/hr");
  await expect(page.locator("#announcer")).toContainText(await page.locator("main h1").innerText());
  const input = page.locator("#other-pay");
  await input.fill("22.75");
  await input.press("Enter");
  await expect(page.locator("main h1")).toContainText("$22.75/hr");
  await expect(page).toHaveURL(/compare=22\.75/);
  await input.fill("999");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('#other-pay-error[role="alert"]')).toHaveText(/\S/);
  await expect(page).not.toHaveURL(/compare=/);
  await expect(page.locator("main h1")).toContainText("$18.27/hr");
});

test("a heavy week survives a reload and keeps the usual week as its baseline", async ({ page }) => {
  await visit(page, citizen);
  await page.locator("#edit").click();
  await page.locator("#setup-heavy-hours").fill("50");
  await page.locator("#setup-submit").click();
  const pill = page.getByRole("button", { name: /Heavy weeks/ });
  await pill.click();
  await page.reload();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main h1")).toHaveText(/50 hours.*40 hours/i);
  await expect(page).toHaveURL(/heavy-hours=50.*compare=heavy/);
});

test("both sides of a $1,000 drop appear in the headline and chart", async ({ page }) => {
  const co = JSON.parse(readFileSync(new URL("../../core/data/states/CO.json", import.meta.url), "utf8")) as {
    archetypes: Record<string, { points: CurvePoint[] }>;
  };
  const pts = co.archetypes["single-2"].points;
  const dropIdx = pts.findIndex((p, i) => i > 20 && p.netIncome - pts[i - 1].netIncome < -2000);
  expect(dropIdx).toBeGreaterThan(20);
  const midHourly = (((pts[dropIdx - 1].earnings + pts[dropIdx].earnings) / 2) / 2080).toFixed(2);
  await visit(page, citizen.replace("18.27", midHourly));
  await expect(page.locator("main h1")).toHaveText(/\$[\d,]+ or about \$[\d,]+ a month/);
  await expect(page.locator("main .bm-chart__tag").first()).toHaveText(/\$[\d,]+ or \$[\d,]+/);
  await expect(page.locator("main .bm-band").first()).toContainText(/between .* and /);
});

test("Medicare and SSI stop evaluation until the reader explicitly continues", async ({ page }) => {
  await visit(page, citizen);
  await page.locator("#edit").click();
  await page.locator("#setup-medicare-yes").check();
  await page.locator("#setup-submit").click();
  const stop = page.locator(".bm-card--stop");
  await expect(stop).toContainText("1-800-677-1116");
  await expect(stop.locator('a[href*="shiphelp.org"]')).toBeVisible();
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page).toHaveURL(/medicare-stop=1/);
  await page.locator("#continue-anyway").click();
  await expect(page.locator("main .calc-not-counted + .bm-band h1")).toBeVisible();
  await expect(page).toHaveURL(/continue-anyway=1/);
  await page.reload();
  await expect(page.locator("main .calc-not-counted")).toContainText(/Medicare, SSI/);
});

test("only an explicit share or household navigation carries answers", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await visit(page, citizen);
  await page.locator("#share summary").click();
  await assertZeroPlacesLinks(page);
  for (const [id, note, url] of [["answers", "Anyone with the link", page.url()], ["blank", "Opens the questions fresh", new URL("/", page.url()).href]]) {
    const button = page.locator("#copy-" + id);
    await expect(button).toContainText(note);
    await button.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  }
  const search = new URL(page.url()).search;
  await page.getByRole("link", { name: "Helping someone" }).click();
  await expect(page.locator(".calc-columns")).toBeVisible();
  expect(new URL(page.url()).search).toBe(search);
});

test("caseworker side-by-side table headers stay sticky below the compare bar on desktop and tablet scroll", async ({ page }) => {
  for (const url of [
    "/caseworker" + citizen.slice(1) + "&compare=23.27",
    "/caseworker" + citizen.slice(1) + "&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=20.27&pin=19.27&pin=23.27",
  ]) {
    for (const size of [{ width: 1280, height: 900 }, { width: 850, height: 900 }]) {
      await page.setViewportSize(size);
      await visit(page, url);
      const th = page.locator(".calc-money-card > .bm-table-scroll > .bm-table thead th").first();
      await expect(th).toBeVisible();
      await page.evaluate(() => {
        const compare = document.getElementById("compare")!.getBoundingClientRect();
        const table = document.querySelector(".calc-money-card > .bm-table-scroll > .bm-table")!.getBoundingClientRect();
        window.scrollBy(0, table.top - compare.bottom + 240);
      });
      const pos = await page.evaluate(() => {
        const compare = document.getElementById("compare")!.getBoundingClientRect();
        const header = document.querySelector(".calc-money-card > .bm-table-scroll > .bm-table thead th")!.getBoundingClientRect();
        const table = document.querySelector(".calc-money-card > .bm-table-scroll > .bm-table")!.getBoundingClientRect();
        return { compareBottom: compare.bottom, headerTop: header.top, tableTop: table.top, tableBottom: table.bottom };
      });
      expect(pos.tableTop).toBeLessThan(pos.compareBottom - 100);
      expect(pos.tableBottom).toBeGreaterThan(pos.compareBottom + 150);
      expect(pos.headerTop).toBeGreaterThanOrEqual(pos.compareBottom - 2);
      expect(pos.headerTop).toBeLessThanOrEqual(pos.compareBottom + 4);
    }
  }
});

test("mobile receipt headers stay sticky below compare, custom pay shows left scroll cue, and heavy weeks keep compare on one desktop row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, citizen + "&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=20.27");
  const th = page.locator("#money .bm-table thead th").first();
  await expect(th).toBeVisible();
  await page.evaluate(() => {
    const compare = document.getElementById("compare")!.getBoundingClientRect();
    const table = document.querySelector("#money .bm-table")!.getBoundingClientRect();
    window.scrollBy(0, table.top - compare.height + 220);
  });
  const pos = await page.evaluate(() => {
    const compare = document.getElementById("compare")!.getBoundingClientRect();
    const header = document.querySelector("#money .bm-table thead th")!.getBoundingClientRect();
    const table = document.querySelector("#money .bm-table")!.getBoundingClientRect();
    const host = document.getElementById("money")!;
    return {
      compareBottom: compare.bottom, headerTop: header.top, tableTop: table.top, tableBottom: table.bottom,
      scrollX: host.classList.contains("calc-money-card--scroll-x"),
      scrollWidth: host.querySelector(".bm-table")?.scrollWidth,
      clientWidth: host.querySelector(".bm-table-scroll")?.clientWidth,
    };
  });
  expect(pos.scrollX).toBe(false);
  expect(pos.tableTop).toBeLessThan(pos.compareBottom - 80);
  expect(pos.tableBottom).toBeGreaterThan(pos.compareBottom + 100);
  expect(pos.headerTop).toBeGreaterThanOrEqual(pos.compareBottom - 2);
  expect(pos.headerTop).toBeLessThanOrEqual(pos.compareBottom + 4);

  // Scrolled custom pay on mobile exposes data-overflow-start for the left-edge fade.
  await visit(page, "/?state=NC&zip=27601&county=37183&kids=3,7&pay=18.27&hours=40&childcare-subsidy=1&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=27");
  await expect(page.locator("#pay-row")).toHaveAttribute("data-overflow-start", "");

  // Heavy weeks with 1.5x overtime stays on a single row at 851px desktop.
  await page.setViewportSize({ width: 851, height: 1024 });
  await visit(page, citizen + "&ccdf-enrolled=1&no-wic=1&no-tanf=1&heavy-hours=50&overtime=1&compare=heavy");
  const rows = await page.evaluate(() => {
    const items = [...document.querySelectorAll<HTMLElement>("#pay-options > *")];
    const tops = new Set(items.map(el => Math.round(el.getBoundingClientRect().top / 10)));
    return tops.size;
  });
  expect(rows).toBe(1);

  // Desktop 1280px calculator footer stays on <= 2 rows with no lone orphan link.
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, citizen + "&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=20.27");
  const desktopFooter = await page.evaluate(() => {
    const footerItems = [...document.querySelectorAll<HTMLElement>(".bm-footer > :not([hidden])")];
    const footerCenters = footerItems.map(el => {
      const r = el.getBoundingClientRect();
      return Math.round((r.top + r.bottom) / 2 / 20);
    });
    return {
      uniqueFooterRows: new Set(footerCenters).size,
      footerItems: footerItems.map(el => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent?.slice(0, 30), midY: Math.round((r.top + r.bottom) / 2), width: Math.round(r.width) };
      }),
    };
  });
  expect(desktopFooter.uniqueFooterRows, JSON.stringify(desktopFooter.footerItems)).toBeLessThanOrEqual(2);
});
