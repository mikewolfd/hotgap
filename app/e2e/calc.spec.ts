import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { peBody, point } from "../../core/src/testing.js";
import { analyzeCurve, CCDF_MONTHS, evaluateCurve, parsePEResponse, type HouseholdEvaluation, type CurvePoint } from "@hotgap/core";
import { test, expect, visit, citizen, noOverflow, assertTargets44px, assertZeroForbiddenCopy, assertZeroPlacesLinks } from "./support.js";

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
  expect((await page.locator("#result-top").innerText()).trim().split(/\s+/).length).toBeLessThanOrEqual(120);
  await expect(page.locator("#programs h2")).toHaveText("Where each program ends");
  await expect(page.locator("#programs .bm-programs__bar").first()).toBeVisible();
  await assertZeroForbiddenCopy(page);
});

test("setup names both health programs and updates the national price without entering a quote", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await visit(page, "/");
  const health = page.locator("#setup-gets-medicaid"), state = page.locator("#setup-state");
  await expect(health).toHaveAccessibleName("Health coverage (Medicaid)");
  await expect(page.locator("main")).toContainText("except in NC and WV");
  await state.selectOption("DC");
  await expect(page.locator("main")).not.toContainText("except in NC and WV");
  await expect(health).toHaveAccessibleName("Health coverage (DC Medicaid or Healthy DC Plan)");
  await state.selectOption("NY");
  await expect(health).toHaveAccessibleName("Health coverage (New York Medicaid or Essential Plan)");
  await page.locator("#setup-employer-coverage").check();
  const cost = page.locator("#setup-employer-plan-cost"), basis = page.locator("#basis-plan");
  const estimate = async (price: string) => {
    await expect(cost).toHaveValue("");
    await expect(cost).toHaveAttribute("placeholder", price);
    await expect(basis.locator(".bm-chip--estimate")).toHaveText("Our estimate");
    await expect(basis).toContainText("$" + price + "/mo");
  };
  await estimate("149");
  await expect(basis).toContainText("for one adult is $149/mo. Enter the quote from your job");
  await page.locator("#setup-married").selectOption("true");
  await estimate("392");
  await expect(basis).toContainText("everyone who needs coverage");
  await expect(basis).toContainText("Federal rules test employee-only and family quotes separately.");
  await page.locator("#setup-kids-count").selectOption("1");
  await estimate("601");
  await cost.fill("0");
  await expect(cost).toBeFocused();
  await expect(basis.locator(".bm-chip--entered")).toHaveText("Your number");
  await page.locator("#setup-married").selectOption("false");
  await expect(cost).toHaveValue("0");
  await cost.clear();
  await estimate("392");
  await page.locator("#setup-kids-count").selectOption("2");
  await estimate("601");
  await noOverflow(page);
  await assertTargets44px(page);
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

  // Keep the custom field fully visible, including when extra pills require scrolling.
  await visit(page, "/?state=NC&zip=27601&county=37183&kids=3,7&pay=18.27&hours=40&childcare-subsidy=1&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=27");
  const strip = page.locator("#pay-row");
  await expect(page.locator("#compare-custom")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#other-pay")).toBeInViewport({ ratio: 1 });
  if (await strip.evaluate(el => el.scrollWidth > el.clientWidth)) {
    await expect(strip).toHaveAttribute("data-overflow-start", "");
  }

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

const dcCouple = "/?zip=20011&married=1&kids=2,6&pay=17&hours=32&spouse-pay=17&spouse-hours=25&no-medicaid=1&no-wic=1&no-tanf=1&no-snap=1";

// A DC couple at $50,388. The offline Worker has no second curve for benefits
// the family didn't select. Supply that curve and keep the real plan controls.
async function dcCoverage(page: Page) {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const { answers, curve }: HouseholdEvaluation = await response.json();
    const points = curve.points.map(({ earnings }) => {
      const premium = earnings >= 44000 ? 4500 : 0;
      return point(earnings, earnings + answers.spouseAnnualEarnings - premium,
        { medicalOOP: premium, programs: { aca: premium ? 6000 : 0 }, childcareBill: 0 });
    });
    const ev = evaluateCurve(answers, { ...curve, points, currentEarnings: answers.annualEarnings }, "live");
    ev.unclaimed = [{ program: "medicaid", annual: 6000 }, { program: "snap", annual: 3276 }];
    ev.unclaimedCurve = points.map(({ earnings }) => ({
      earnings, adultMedicaid: earnings <= 23000 ? 20000 : 0, childMedicaid: earnings <= 90000 ? 6000 : 0, chip: 0,
      snap: earnings <= 28000 ? 3276 : earnings <= 29000 ? 2892 : 0,
    }));
    await route.fulfill({ response, json: ev });
  });
  await visit(page, dcCouple);
}

test("DC food and health offers match the bars when testing a new job plan at the same pay", async ({ page }) => {
  await dcCoverage(page);
  const offers = page.locator("#reports .bm-band--offer");
  const health = offers.filter({ hasText: "DC Medicaid" });
  await expect(offers.filter({ hasText: "SNAP" })).toContainText("$264");
  await expect(page.locator("#programs [data-program=snap]")).toContainText("+$264");
  await expect(offers.filter({ hasText: "SNAP" })).not.toContainText("$273");
  await expect(health).toContainText("DC Medicaid (children) and Healthy DC Plan (adults)");
  const child = page.locator("#programs [data-program=medicaid]").filter({ hasText: "children" });
  await expect(child).toContainText("child covered if enrolled");
  await expect(page.locator("#programs [data-program=bhp]")).toContainText("covered if enrolled");
  await page.locator("#lever-coverage").check();
  await expect(page.locator("#lever-plan-note")).toContainText("$72,410/yr");
  await page.locator("#money > summary").click();
  await expect(page.locator("#money")).toContainText("The job plan ($601/mo) exceeds 9.96% of household pay. Healthy DC Plan costs $0 if enrolled.");
  await page.locator("#lever-plan-cost").fill("150");
  await expect(page).toHaveURL(/compare-plan-cost=150/);
  await expect(page).not.toHaveURL(/employer-coverage/);
  await expect(page.locator("#result-top")).toContainText("$150/mo less all-in");
  await expect(page.locator("#result-top")).toContainText("same gross pay");
  await expect(page.locator("#result-top")).not.toContainText(/behind|\$0\/mo gross pay/);
  await expect(health).toContainText("DC Medicaid (children)");
  await expect(health).not.toContainText("Healthy DC Plan");
  await expect(child).toContainText("child covered if enrolled");
  await expect(page.locator("#programs [data-program=bhp]")).toHaveCount(0);
  await noOverflow(page);
  await page.locator("#pay-option-0").click();
  await expect(page.locator("#lever-coverage")).not.toBeChecked();
  await expect(health).toContainText("Healthy DC Plan (adults)");
});

test("editing the Step 1 estimate updates Now immediately and isolates the raise", async ({ page }) => {
  await dcCoverage(page);
  await page.locator("#edit").click();
  await page.locator("#setup-employer-coverage").check();
  await expect(page.locator("#setup-employer-plan-cost")).toHaveValue("");
  await expect(page.locator("#basis-plan")).toContainText("everyone who needs coverage");
  await page.locator("#setup-submit").click();
  const quote = page.locator("#lever-plan-cost");
  await expect(quote).toHaveAttribute("placeholder", "601");
  await expect(page.locator("#money")).toContainText("Healthy DC Plan costs $0 if enrolled.");
  for (const digit of "150") {
    await quote.pressSequentially(digit);
    await expect(page.locator("#pay-option-0")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#result-top")).not.toContainText(/less all-in|behind|same gross pay/);
    await expect(page.locator("#result-top .bm-band--bad")).toHaveCount(0);
  }
  await expect(page).toHaveURL(/employer-plan-cost=150/);
  await expect(page).not.toHaveURL(/compare-plan/);
  const premium = page.locator("#money tr").filter({ hasText: "Health premiums" });
  await expect(premium.locator("td")).toHaveText(["−$150"]);
  await page.locator("#pay-option-1").click();
  await expect(premium.locator("td")).toHaveText(["−$150", /−\$150.*no change/i]);
  await page.locator("#pay-option-0").click();
  await page.reload();
  await expect(quote).toHaveValue("150");
  await expect(page.locator("#pay-option-0")).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => window.scrollTo(0, 0));
  const plot = (await page.locator("#chart .bm-chart__plot").boundingBox())!;
  expect(plot.y + plot.height).toBeLessThanOrEqual(667);
  await noOverflow(page);
});

test("married setup validates hours and the DC Medicaid and WIC offers each have direct contacts", async ({ page }) => {
  // The offline Worker omits the all-take-up observation. Supply only the two
  // offers. The answers, office directory, program names and screening are real.
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const evaluation: HouseholdEvaluation = await response.json();
    expect(evaluation.answers).toMatchObject({ state: "DC", married: true, hoursPerWeek: 16,
      spouseHoursPerWeek: 25, spouseAnnualEarnings: 22100 });
    evaluation.unclaimed = [{ program: "medicaid", annual: 5900 }, { program: "wic", annual: 1200 }];
    await route.fulfill({ response, json: evaluation });
  });
  await visit(page, "/");
  const more = page.locator("#setup-more");
  await expect(more).not.toHaveAttribute("open", "");
  await expect(more.locator("summary")).toContainText("More details (optional)");
  await expect(page.locator(".calc-setup__cards > .bm-card").nth(2).locator("#setup-employer-coverage")).toBeVisible();
  await more.locator("summary").click();
  await expect(more.locator("summary")).not.toContainText(/rent|child care bill|Job health plan/i);
  await expect(more.locator('a[href="#setup-rent"], a[href="#setup-childcare"], #setup-employer-coverage')).toHaveCount(0);
  await more.locator("summary").click();
  await page.locator("#setup-zip").fill("20011");
  await expect(page.locator("#setup-state")).toHaveValue("DC");
  await page.locator("#setup-married").selectOption("true");
  await page.locator("#setup-kids-count").selectOption("2");
  await page.locator("#setup-kid-age-0").fill("2");
  await page.locator("#setup-kid-age-1").fill("6");
  await page.locator("#setup-medicare-no").check();
  await page.locator("#setup-pay").fill("17");
  await page.locator("#setup-hours").fill("16");
  await page.locator("#setup-spouse-earnings").fill("17");
  const hours = page.locator("#setup-spouse-hours");
  await expect(page.locator("#setup-employer-coverage")).toHaveAccessibleName("Either job offers a health plan");
  await expect(page.locator("#basis-spouse-hours")).toHaveText("Our estimate");
  await expect(hours).toHaveAccessibleName("Spouse's hours a week");
  await expect(hours).toHaveAttribute("name", "spouseHoursPerWeek");
  const bottoms = await page.locator(".calc-spouse-pay input").evaluateAll(fields => fields.map(el => el.getBoundingClientRect().bottom));
  expect(bottoms[0]).toBe(bottoms[1]);
  await hours.fill("81");
  await expect(page.locator("#basis-spouse-hours")).toHaveCount(0);
  await page.locator("#setup-submit").click();
  await expect(hours).toBeFocused();
  await expect(page.locator("#err-spouse-hours[role=alert]")).toContainText("80");
  await hours.fill("25");
  await page.locator("#setup-submit").click();
  await expect(page.locator("#lever-spouse-hours")).toHaveValue("25");
  await expect(page).toHaveURL(/spouse-hours=25/);
  const offers = page.locator("main .bm-band--offer");
  await expect(offers).toHaveCount(2);
  for (const program of ["Medicaid", "WIC"]) {
    const card = offers.filter({ has: page.getByRole("heading", { name: new RegExp("Help you may qualify for: .*" + program) }) });
    await expect(card.locator('a[href="tel:2027275355"]')).toHaveText("Call DC Public Benefits Call Center (202) 727-5355");
    await expect(card.locator('a[href^="https://districtdirect.dc.gov/"]')).toContainText("District of Columbia Department of Human Services");
    await expect(card.locator('a[href="tel:211"]')).toHaveCount(0);
  }
  await page.locator("#edit").click();
  await expect(hours).toHaveValue("25");
  await page.locator("#setup-spouse-unit").selectOption("year");
  await expect(hours).toHaveCount(0);
});

test("guide jumps open the right sections and the first phone answer stays above the controls and bars", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, dcCouple);
  const guide = page.locator("#guide");
  await expect(guide).toBeVisible();
  await expect(guide.locator('a[href="#reports"]')).toHaveCount(0);
  const chart = page.locator("#chart");
  const levers = page.locator("#levers");
  const programs = page.locator("#programs");
  await expect(chart).toContainText("Combined household pay (your pay added to spouse’s 25 hrs/wk at $17/hr)");
  await expect(chart).toContainText("Combined yearly pay (starts at spouse's $22,100/yr)");
  await expect(chart).toContainText("$50k = Now");
  await expect(levers).toContainText("$50,388/yr");
  await expect(programs).toContainText("Combined household pay. Bars show $22k");
  await expect(page.locator("main")).not.toContainText(/about (?:6[1-9]|[7-9]\d|\d{3,}) hrs\/wk/);
  await expect(programs.locator(".bm-programs__bar").first()).toBeVisible();
  await expect(programs).toContainText(/about \d+ hrs\/wk at \$17\/hr/);
  const positions = await Promise.all([guide, chart, levers].map(el => el.boundingBox()));
  expect(positions[0]!.x + positions[0]!.width).toBeLessThan(positions[1]!.x);
  expect(positions[1]!.x + positions[1]!.width).toBeLessThan(positions[2]!.x);
  await page.locator("#lever-hours").press("ArrowRight");
  const sections = ["result-top", "programs", "reports", "money", "hours", "drops"];
  await expect(guide).toHaveId("guide");
  expect(await guide.locator("a").evaluateAll(links => links.map(a => a.getAttribute("href")!.slice(1)))).toEqual(sections);
  expect(await page.locator(sections.map(id => "#" + id).join(",")).evaluateAll(els => els.map(e => e.id))).toEqual(sections);
  for (const id of [...sections.slice(1), "result-top"]) {
    const jump = guide.locator(`a[href="#${id}"]`);
    await jump.press("Enter");
    await expect(jump).toHaveAttribute("aria-current", "location");
    if (["hours", "money", "drops"].includes(id)) {
      await expect(page.locator("#" + id)).toHaveAttribute("open", "");
      await expect(page.locator(`#${id} > summary`)).toBeFocused();
    } else await expect(page.locator("#" + id)).toBeFocused();
  }
  await page.locator("#lever-reset").click();
  await expect(page.locator("#hours")).toContainText("combined household pay is $50,388/yr");
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, dcCouple);
  await expect(guide).toBeHidden();
  await noOverflow(page);
  for (const el of [page.locator("main h1"), chart.locator(".bm-chart__plot")]) {
    const box = (await el.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(667);
  }
  expect((await chart.boundingBox())!.y).toBeLessThan((await levers.boundingBox())!.y);
  expect((await levers.boundingBox())!.y).toBeLessThan((await programs.boundingBox())!.y);
  await visit(page, "/?zip=20011&married=1&kids=2,6&pay=17&hours=32&spouse-pay=17&spouse-hours=25&compare-hours=34&compare=17.5");
  expect((await page.locator("#result-top").innerText()).split(/\s+/).length).toBeLessThanOrEqual(120);
  expect(await chart.locator(".bm-chart__plot").evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(667);
  await noOverflow(page);
});

test("hours and pay move synchronously, keep a drag active and restore cash, food and all-in totals", async ({ page }) => {
  let requests = 0;
  page.on("request", r => { if (r.url().endsWith("/api/evaluate")) requests++; });
  await visit(page, dcCouple);
  const hours = page.locator("#lever-hours");
  const amounts = page.locator("#levers .calc-amounts");
  const initial = (await amounts.textContent())!;
  await expect(amounts).toContainText("Cash you can spend or send home");
  await expect(amounts).toContainText("Food help");
  await expect(amounts).toContainText("All-in monthly average");
  const read = async (id: string) => Number((await page.locator("#lever-" + id).innerText()).replace(/[$,]/g, "").replace("−", "-"));
  const monthly = Number((await page.locator("main h1").innerText()).match(/about \$([\d,]+)/)![1].replace(/,/g, ""));
  expect(await read("cash") + await read("food")).toBe(monthly);
  expect(await read("all-in")).toBeGreaterThan(monthly);
  const result = await hours.evaluate((input: HTMLInputElement) => {
    input.value = "34";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return { keptNode: input.isConnected, text: document.querySelector("main h1")!.textContent, url: location.search };
  });
  expect(result.keptNode).toBe(true);
  expect(result.text).toContain("You 34h + spouse 25h");
  expect(result.url).toContain("compare-hours=34");
  await expect(amounts).not.toHaveText(initial);
  await expect(page.locator('.calc-guide a[href="#reports"]')).toBeVisible();
  await page.locator("#lever-pay").press("ArrowRight");
  await expect(page.locator("#lever-pay")).toHaveAttribute("aria-valuetext", "$17.50");
  await expect(page).toHaveURL(/compare-hours=34&compare=17\.5/);
  await expect(page.locator("#reports")).toContainText("$17.50/hr for 34 hours a week");
  await expect(page.locator("#levers")).toContainText("$53,040/yr");
  await expect(page.locator("#compare-custom")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#pay-option-0")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#levers")).not.toContainText("Use best hours: 60");
  await hours.scrollIntoViewIfNeeded();
  const rect = (await hours.boundingBox())!;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + rect.width * .3, y);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * .8, y, { steps: 6 });
  await page.mouse.up();
  expect(Number(await hours.inputValue())).toBeGreaterThan(43);
  await hours.press("Home");
  await expect(hours).toHaveValue("0");
  await expect(page.locator("#levers")).toContainText("$22,100/yr");
  await page.locator("#lever-reset").click();
  await expect(hours).toHaveValue("32");
  await expect(amounts).toHaveText(initial);
  await expect(page).not.toHaveURL(/compare/);
  expect(requests).toBe(1);
});

test("spouse changes preview now, debounce into one matching refresh, cache visits and ignore a late reply", async ({ page }) => {
  const sent: HouseholdEvaluation["answers"][] = [];
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const evaluation: HouseholdEvaluation = await response.json();
    sent.push(evaluation.answers);
    // Exercise the live-response branch independently of the offline-engine test.
    // A distinct returned curve lets the test distinguish preview from replacement.
    evaluation.source = "live";
    if (evaluation.answers.spouseHoursPerWeek === 28) await held;
    evaluation.curve.points = evaluation.curve.points.map(p => ({
      ...p, netIncome: p.netIncome + (evaluation.answers.spouseHoursPerWeek ?? 0) * 120,
    }));
    await route.fulfill({ response, json: evaluation });
  });
  await visit(page, dcCouple);
  const hours = page.locator("#lever-spouse-hours"), pay = page.locator("#lever-spouse-pay");
  const badge = page.locator("#levers .calc-updating");
  const cash = page.locator("#lever-cash");
  const original = await cash.innerText();
  await hours.press("ArrowRight");
  await hours.press("ArrowRight");
  await pay.press("ArrowRight");
  await expect(badge).toContainText("Updating exact household numbers");
  await expect(page.locator("#chart")).toContainText("27 hrs/wk at $17.50/hr");
  expect(sent).toHaveLength(1);
  const preview = await cash.innerText();
  await expect(badge).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ spouseAnnualEarnings: 24570, spouseHoursPerWeek: 27 });
  expect(await cash.innerText()).not.toBe(preview);
  const updated = await cash.innerText();
  await hours.press("ArrowRight");
  await expect.poll(() => sent.length).toBe(3);
  const late = page.waitForResponse("**/api/evaluate");
  await hours.press("ArrowLeft");
  await expect(badge).toHaveCount(0);
  release();
  await late;
  await expect(hours).toHaveValue("27");
  await expect(cash).toHaveText(updated);
  await page.locator("#lever-reset").click();
  await expect(hours).toHaveValue("25");
  await expect(cash).toHaveText(original);
  await expect(badge).toHaveCount(0);
  await hours.press("Home");
  await expect(page.locator("#levers")).toContainText("$28,288/yr");
  await expect(badge).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ spouseAnnualEarnings: 0, spouseHoursPerWeek: 0 });
  expect(sent).toHaveLength(4);
});

test("job plan quotes and both switch directions use the original curve without another request", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 730 });
  let requests = 0;
  await page.route("**/api/evaluate", async route => {
    requests++;
    const response = await route.fetch();
    const { answers, curve }: HouseholdEvaluation = await response.json();
    // Give every run the same known $343 Marketplace premium after state help.
    const points = curve.points.map(({ earnings }) => point(earnings, earnings - 4416, {
      medicalOOP: 4416, programs: { aca: 5100 }, statePremiumAssistance: 300, childcareBill: 0,
    }));
    await route.fulfill({ response, json: evaluateCurve(answers, { ...curve, points, currentEarnings: answers.annualEarnings }, "live") });
  });
  const link = "/?state=CO&pay=59228&unit=year&hours=40&kids=3,7&no-medicaid=1";
  await visit(page, link);
  await page.locator("#money > summary").click();
  await expect(page.locator("#money")).toContainText("local benchmark price");
  await page.locator("#update-plan").click();
  const toggle = page.locator("#lever-coverage"), quote = page.locator("#lever-plan-cost");
  const note = page.locator("#lever-plan-note"), cash = page.locator("#lever-cash");
  const original = await cash.innerText();
  await expect(toggle).toBeFocused();
  await toggle.check();
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  await expect(page.locator("#money")).toHaveAttribute("open", "");
  await expect(page).toHaveURL(/compare-plan=1/);
  expect(new URL(page.url()).searchParams.has("employer-coverage")).toBe(false);
  await expect(page.locator("#result-top")).toContainText("With a job health plan offer.");
  await expect(page.locator("#compare-custom")).toHaveAttribute("aria-pressed", "true");
  await expect(cash).toHaveText(original);
  await expect(quote).toHaveAttribute("placeholder", "601");
  await expect(quote).toHaveAttribute("aria-describedby", "lever-plan-note");
  await expect(note).toContainText("Estimated cost of $601/mo exceeds 9.96% of household income below $72,410/yr.");
  await expect(note).toContainText("Federal rules test employee-only and family coverage separately. Ask HR for both quotes.");
  const editPlan = page.locator("#money #update-plan");
  await expect(editPlan).toHaveText("Edit job plan");
  await editPlan.click();
  await expect(quote).toBeFocused();
  // Observe the result in the input event itself, before any timer or request can finish.
  await quote.evaluate((field: HTMLInputElement) => {
    field.dataset.focused = "yes";
    field.addEventListener("blur", () => { field.dataset.focused = "no"; }, { once: true });
    document.addEventListener("input", function record(event) {
      if (event.target !== field || field.value !== "150") return;
      field.dataset.immediate = document.querySelector("#lever-plan-note")!.textContent!;
      document.removeEventListener("input", record);
    });
  });
  await quote.pressSequentially("150", { delay: 0 });
  await expect(quote).toBeFocused();
  await expect(quote).toHaveAttribute("data-focused", "yes");
  await expect(quote).toHaveAttribute("data-immediate", /Quoted cost of \$150\/mo.*We use the job plan/);
  expect(await quote.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([3, 3]);
  await expect(page.locator("#money")).toContainText("Quoted job health plan premium.");
  expect(requests).toBe(1);
  await quote.pressSequentially(".25", { delay: 0 });
  await expect(quote).toHaveValue("150.25");
  await expect(note).toContainText("$150.25/mo");
  await expect(note).toContainText("We use the job plan.");
  await expect(cash).not.toHaveText(original);
  await expect(page).toHaveURL(/compare-plan-cost=150.25/);
  await noOverflow(page);
  await quote.fill("601");
  await expect(note).toContainText("Quoted cost of $601/mo exceeds 9.96% of household income below $72,410/yr.");
  await expect(note).toContainText("Connect for Health Colorado coverage costs the same or less, so we use that instead.");
  await expect(page.locator("#money")).not.toContainText("Quoted job health plan premium.");
  const pay = page.locator("#other-pay");
  await pay.fill("72409");
  await pay.press("Enter");
  await expect(note).toContainText("coverage costs the same or less");
  await pay.fill("72410");
  await pay.press("Enter");
  await expect(note).toContainText("We use the job plan.");
  await pay.fill("59228");
  await pay.press("Enter");
  await quote.fill("800");
  await expect(cash).toHaveText(original);
  await expect(note).toContainText("coverage costs the same or less");
  await toggle.uncheck();
  await expect(cash).toHaveText(original);
  await expect(page).not.toHaveURL(/employer-coverage|compare-plan/);
  expect(requests).toBe(1);

  await page.locator("#edit").click();
  await page.locator("#setup-employer-coverage").check();
  const setupQuote = page.locator("#setup-employer-plan-cost");
  await setupQuote.fill("5001");
  await page.locator("#setup-submit").click();
  await expect(setupQuote).toHaveAttribute("aria-invalid", "true");
  // Unchecking clears the stale/invalid quote so turning coverage back on later starts from the estimate.
  await page.locator("#setup-employer-coverage").uncheck();
  await page.locator("#setup-submit").click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(quote).toHaveValue("");
  await expect(page).toHaveURL(/compare-plan=1/);
  await expect(page).not.toHaveURL(/compare-plan-cost=/);
  await page.locator("#edit").click();
  await page.locator("#setup-employer-coverage").check();
  await setupQuote.fill("150");
  await page.locator("#setup-submit").click();
  await expect(quote).toHaveValue("150");
  await expect(page.locator("#money")).toContainText("Quoted job health plan premium.");
  await expect(cash).not.toHaveText(original);
  await expect(page).toHaveURL(/employer-plan-cost=150/);
  await toggle.uncheck();
  await expect(page.locator("#money")).toContainText("Quoted job health plan premium.");
  await expect(page.locator("#money")).not.toContainText("Estimated job health plan premium.");
  await expect(page.locator("#money")).toContainText("Estimated Marketplace premium");
  expect(requests).toBe(1);

  await visit(page, link + "&employer-coverage=1&employer-plan-cost=0");
  await expect(quote).toHaveValue("0");
  await expect(page.locator("#money #update-plan")).toHaveText("Edit job plan");
  await expect(cash).not.toHaveText(original);
  await toggle.uncheck();
  await expect(cash).toHaveText(original);
  await toggle.check();
  await quote.fill("");
  await expect(page).not.toHaveURL(/(?:compare-plan-cost|employer-plan-cost)=/);
  await expect(cash).toHaveText(original);
  expect(requests).toBe(2);
  await page.reload();
  await expect(quote).toHaveValue("");
  await expect(cash).toHaveText(original);
  expect(requests).toBe(3);
  await page.locator("#edit").click();
  await page.locator("#setup-pay").fill("60000");
  await page.locator("#setup-submit").click();
  await expect(quote).toHaveValue("");
  expect(requests).toBe(4);
});

test("shared schedules round-trip zero spouse hours and helper pins without losing either rate", async ({ page }) => {
  const path = "/caseworker" + dcCouple.slice(1).replace("spouse-hours=25", "spouse-hours=0") + "&compare-hours=34&compare=19";
  await visit(page, path);
  await expect(page.locator("#lever-spouse-hours")).toHaveValue("0");
  await expect(page.locator("#lever-spouse-pay")).toHaveValue("17");
  await expect(page.locator("#lever-hours")).toHaveValue("34");
  await expect(page.locator("#lever-pay")).toHaveValue("19");
  await page.locator("#pin").click();
  await page.locator("#lever-hours").press("ArrowLeft");
  await page.reload();
  await expect(page.locator("#lever-hours")).toHaveValue("33");
  await expect(page.locator("#lever-pay")).toHaveValue("19");
  await expect(page.locator("#lever-spouse-pay")).toHaveValue("17");
  await expect(page.locator(".calc-money-card")).toContainText("34 hrs/wk");
  await expect(page.locator("#unpin-0")).toBeVisible();
  await page.locator("#anonymous").check();
  await expect(page.locator("#handout")).not.toContainText("33 hrs/wk");
  await expect(page.locator("#handout")).not.toContainText("$19/hr");
});

test("a mismatched refresh rolls back the household and keeps the worker's selected schedule", async ({ page }) => {
  await visit(page, dcCouple + "&compare-hours=34");
  const original = await page.locator("#lever-cash").innerText();
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const evaluation: HouseholdEvaluation = await response.json();
    evaluation.answers.spouseHoursPerWeek = 18;
    await route.fulfill({ response, json: evaluation });
  });
  await page.locator("#lever-spouse-hours").press("ArrowRight");
  await expect(page.locator("#handout")).toContainText("still updating");
  await expect(page.locator("#toast")).toContainText("last confirmed answers");
  await expect(page.locator("#lever-hours")).toHaveValue("34");
  await expect(page.locator("#lever-spouse-hours")).toHaveValue("25");
  await expect(page.locator("#lever-cash")).toHaveText(original);
  await expect(page).toHaveURL(/spouse-hours=25/);
  await expect(page.locator(".calc-updating")).toHaveCount(0);
});

test("salaried earners adjust pay in the original units and can return to their answers", async ({ page }) => {
  await visit(page, "/?state=CO&married=1&pay=45000&unit=year&spouse-pay=2000&spouse-unit=month");
  await expect(page.locator("#lever-hours, #lever-spouse-hours, #lever-best, .calc-guide a[href='#hours']")).toHaveCount(0);
  await page.locator("#lever-pay").press("ArrowRight");
  await expect(page.locator("#lever-pay")).toHaveValue("45500");
  await expect(page.locator("#levers")).toContainText("$69,500/yr");
  await page.locator("#lever-spouse-pay").press("ArrowLeft");
  await expect(page.locator("#levers")).toContainText("$68,900/yr");
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  await expect(page.locator("#lever-spouse-pay")).toHaveValue("1950");
  await page.locator("#lever-reset").click();
  await expect(page.locator("#levers")).toContainText("$69,000/yr");
});

// Selected samples from the DC review household’s live evaluations, rounded to
// cents. Only the intervals under test use recorded data. Fill the rest of
// the axis with a rising line so the tests need no outside requests.
function reviewEvaluation(ev: HouseholdEvaluation) {
  const tested = ev.answers.spouseHoursPerWeek === 35;
  const samples = new Map<number, number[]>(tested ? [
    [28, [33129.63, 4343.88, 0, 537.2, 2700]], [29, [33733.5, 4483.51, 0, 417.2, 2700]],
  ] : [
    // Thousands of dollars of pay, then net income, premium, EITC, CTC, state credits.
    [28, [33342.70, 0, 1400.39, 1460, 3890.33]], [29, [33821.56, 0, 1240.59, 1360, 3754.50]],
    [30, [34289.43, 0, 1080.79, 1260, 3618.67]], [31, [34757.30, 0, 920.99, 1160, 3482.84]],
    [32, [35225.18, 0, 761.19, 1060, 3347.01]], [33, [31935.22, 3757.82, 601.39, 960, 3211.18]],
    [34, [32250.75, 3910.17, 441.59, 860, 3075.35]], [35, [32561.26, 4065.52, 281.79, 758, 2939.52]],
    [36, [32856.59, 4218.06, 121.99, 638, 2803.69]], [37, [33236.81, 4355.67, 0, 518, 2700]],
    [84, [60427.67, 10567.56, 0, 0, 1225]], [85, [55133.89, 16599.84, 0, 0, 1225]],
  ]);
  ev.source = "live";
  ev.curve.points = ev.curve.points.slice(0, 151).map((p, i) => {
    const [netIncome, medicalOOP, eitc, ctc, stateCredits] = samples.get(i) ??
      [i < 28 ? 19000 + i * 500 : i < 85 ? 14900 + i * 500 : 13000 + i * 500, i < 33 ? 0 : 4500, 0, 0, 0];
    const programs = { ...p.programs };
    for (const id of Object.keys(programs) as (keyof typeof programs)[]) programs[id] = 0;
    const aca = !ev.answers.hasEmployerCoverage && i >= (tested ? 24 : 33) && i <= (tested ? 75 : 84) ? 6032.28 : 0;
    return { ...p, programs: { ...programs, eitc, ctc, aca }, childPrograms: {}, netIncome, medicalOOP, stateCredits,
      childcareBill: 19152, taxes: undefined, otherBenefits: 0 };
  });
  ev.analysis = analyzeCurve(ev.curve.points, ev.curve.currentEarnings);
  ev.deferred = [];
  ev.unclaimed = [{ program: "medicaid", annual: 6409 }, { program: "wic", annual: 729 }];
  ev.unclaimedCurve = ev.curve.points.map(({ earnings }) => ({
    earnings, adultMedicaid: earnings <= (tested ? 6000 : 15000) ? 20425 : 0,
    childMedicaid: earnings <= (tested ? 57000 : 66000) ? 6409 : 0,
    chip: 0, wic: earnings <= (tested ? 57000 : 66000) ? 729 : 0,
  }));
  return ev;
}

test("the DC household keeps the submitted baseline through preview, refresh, sharing and Now", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const ev = reviewEvaluation(await response.json());
    if (ev.answers.spouseHoursPerWeek === 35) await hold;
    await route.fulfill({ response, json: ev });
  });
  await visit(page, dcCouple.replace("kids=2,6", "kids=3").replace("hours=32", "hours=40") + "&childcare=1596");
  const answer = page.locator("#result-top");
  const chart = page.locator("#chart");
  const bars = page.locator("#programs");
  await expect(answer).toContainText("$2,403 a month, plus $3,830");
  await expect(answer).toContainText("36 hrs/wk, avoiding a drop adds $207/mo");
  await expect(chart).toContainText("$57k = Now");
  await expect(chart).toContainText("$106k–$107k");
  await expect(bars).toContainText("Bars show $22k to $172k");
  await expect(bars).not.toContainText(/not mapped|\?/);
  await expect(bars.locator('[data-program="medicaid"]')).toHaveCount(2);
  await expect(bars.locator('[data-program="medicaid"]').first()).toContainText("$37,100");
  await expect(bars.locator('[data-program="wic"]')).toContainText("$88,100");
  await expect(bars.locator(".bm-programs__bar--could")).toHaveCount(4);
  const basic = bars.locator('[data-program="bhp"]');
  await expect(basic).toContainText("Healthy DC Plan (Basic Health Program)");
  await expect(basic).toContainText("$37,100 to $55,100 · about 36 hrs/wk at $17/hr");
  await expect(bars).toContainText("Red = sudden drop");
  const credits = await bars.locator(':is([data-program="eitc"], [data-program="ctc"], [data-program="stateCredits"]) .bm-programs__value')
    .evaluateAll(rows => rows.map(row => Number(row.textContent!.match(/\$(\d+)/)![1])));
  expect(credits).toEqual([19, 60, 240]);
  expect(credits.reduce((a, b) => a + b, 0)).toBe(Math.round(3830 / 12));
  await expect(page.locator("#hours thead")).toContainText("Your hours a weekCash each monthAll-in monthly average");
  await expect(page.locator("#hours tbody th").filter({ hasText: /^59$/ })).toHaveCount(0);
  await expect(page.locator("#drops")).toContainText("$106,100 to $107,100");
  await expect(page.locator("main")).not.toContainText(/about (?:6[1-9]|[7-9]\d|\d{3,}) hrs\/wk/);
  const best = page.locator("#lever-best");
  await expect(best).toHaveText("Try 36 hrs/wk (avoids drop, +$207/mo)");
  await best.click();
  await expect(page.locator("#lever-hours")).toHaveValue("36");
  await expect(page.locator("#lever-all-in")).toHaveText("$2,929");
  const move = (id: string, value: string) => page.locator(id).evaluate((el: HTMLInputElement, n) => {
    el.value = n;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
  await move("#lever-hours", "32");
  await expect(answer).toContainText("Health premiums drop to $0 if you enroll in Healthy DC Plan");
  await expect(answer).not.toContainText("enroll in DC Medicaid");
  await expect(best).toContainText("+$207/mo vs today");
  await move("#lever-spouse-hours", "35");
  await expect(page.locator("#chart .calc-estimating, #programs .calc-estimating")).toHaveCount(2);
  await expect(page.locator("#reports .bm-band--offer")).toHaveCount(2);
  await expect(answer).not.toContainText("$341");
  release();
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  const checkAnswer = async () => {
    await expect(answer.locator(".bm-band--good")).toContainText("You 32h + spouse 35h: about $2,508 a month, plus $3,203");
    await expect(answer).toContainText("$53/mo more all-in · +$105/mo cash · +$147/mo gross pay");
    await expect(page.locator("#lever-all-in")).toHaveText("$2,775");
    await expect(page.locator("#levers")).toContainText("$59,228/yr");
    await expect(page.locator("#money")).toContainText("$2,722");
    await expect(chart).toContainText("$57k = Now");
    await expect(chart.locator(".bm-chart__tag")).toHaveText("32h + 35h: $2,775");
    await expect(page.locator("#money thead").first()).toContainText("You 32h + spouse 35h");
    const q = new URL(page.url()).searchParams;
    expect([q.get("hours"), q.get("spouse-hours"), q.get("compare-hours"), q.get("compare-spouse-hours")]).toEqual(["40","25","32","35"]);
  };
  await checkAnswer();
  await page.reload();
  await checkAnswer();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator("#other-pay")).toBeInViewport({ ratio: 1 });
  for (const selector of ["main h1", "#chart .bm-chart__plot"]) {
    const box = (await page.locator(selector).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(667);
  }
  await noOverflow(page);
  await assertZeroForbiddenCopy(page);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 900 });
    const geometry = await chart.evaluate(el => {
      const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
      const dot = box(".bm-chart__dot:not(.bm-chart__dot--compared)");
      const other = box(".bm-chart__dot--compared");
      const tick = box(".bm-chart__tick--second-line");
      const tag = box(".bm-chart__tag");
      const x = dot.x + dot.width / 2;
      return { offset: Math.abs(x - tick.x - tick.width / 2), x, otherX: other.x + other.width / 2,
        labelGap: Math.max(Math.min(dot.top, other.top) - tag.bottom, tag.top - Math.max(dot.bottom, other.bottom)) };
    });
    expect(geometry.offset).toBeLessThan(1);
    expect(geometry.x).toBeLessThan(geometry.otherX);
    expect(geometry.labelGap).toBeGreaterThan(0);
  }
  const label = await bars.locator('[data-program="medicaid"]').first().evaluate(el => {
    const end = el.querySelector(".bm-programs__end")!.getBoundingClientRect();
    const bar = el.querySelector(".bm-programs__bar")!.getBoundingClientRect();
    const marker = el.querySelector(".bm-programs__now")!.getBoundingClientRect();
    return { gap: end.left - bar.right, clear: end.right < marker.left };
  });
  expect(Math.abs(label.gap)).toBeLessThan(2);
  expect(label.clear).toBe(true);
  await page.locator("#lever-coverage").check();
  await expect(page.locator("#reports")).toContainText("report a job health plan offer");
  await expect(page.locator("#reports")).toContainText("stop advance tax credits and end Marketplace coverage");
  await expect(basic).toContainText("Healthy DC Plan");
  await expect(page.locator("#lever-all-in")).toHaveText("$2,775");
  await page.locator("#lever-plan-cost").fill("150");
  await expect(basic).toHaveCount(0);
  await page.locator("#pay-option-0").click();
  await expect(page.locator("#lever-hours")).toHaveValue("40");
  await expect(page.locator("#lever-spouse-hours")).toHaveValue("25");
  await expect(page.locator("#lever-cash")).toHaveText("$2,403");
  await expect(page).not.toHaveURL(/compare-/);
});

test("free care is the default, assistance starts with the county price and a zero comparison leaves the bill intact", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, "/");
  await page.locator("#setup-zip").fill("20011");
  await page.locator("#setup-married").selectOption("true");
  const fields = page.locator(".calc-spouse-pay .bm-field__input");
  await expect(fields).toHaveCount(3);
  const [pay, unit, hours] = await fields.evaluateAll(inputs => inputs.map(el => el.getBoundingClientRect().y));
  expect(pay).toBe(unit);
  expect(hours).toBeGreaterThan(pay);
  await page.locator("#setup-kids-count").selectOption("1");
  await page.locator("#setup-kid-age-0").fill("3");
  await page.locator("#setup-medicare-no").check();
  await page.locator("#setup-pay").fill("17");
  await expect(page.locator("#setup-care-no")).toBeChecked();
  await expect(page.locator("#setup-childcare")).toHaveCount(0);
  await page.locator("#setup-gets-childcare").check();
  await expect(page.locator("#setup-care-yes")).toBeChecked();
  await expect(page.locator("#setup-childcare")).toHaveValue("1596");
  await page.locator("#setup-gets-childcare").uncheck();
  await expect(page.locator("#setup-care-no")).toBeChecked();
  await page.locator("#setup-care-yes").check();
  await expect(page.locator("#basis-childcare")).toContainText("Our estimate");
  await expect(page.locator("#setup-childcare")).toHaveValue("1596");
  await page.locator("#setup-submit").click();
  await expect(page.locator("#lever-care-details")).toContainText("$1,596/mo");
  await page.reload();
  await page.locator("#money > summary").click();
  await page.locator("#edit-care").click();
  await expect(page.locator("#lever-care")).toBeFocused();
  const reply = page.waitForResponse("**/api/evaluate");
  await page.locator("#lever-zero-care").click();
  expect((await (await reply).json()).answers.monthlyChildcare).toBe(0);
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  await expect(page).toHaveURL(/compare-childcare=0/);
  await expect(page.locator("#lever-care-details")).toContainText("$0/mo");
  await expect(page.locator("#money tr").filter({hasText: "Child care bill"}).first()).toContainText("$1,596");
  await page.locator("#edit").click();
  await expect(page.locator("#setup-childcare")).toHaveValue("1596");
  await expect(page.locator("#basis-childcare")).toContainText("Our estimate");
  await noOverflow(page);
});

test("Colorado food and child coverage follow the compared pay in both the verdict and the bars", async ({ page }) => {
  await visit(page, citizen + "&ccdf-enrolled=1&no-wic=1&no-tanf=1&compare=20.27");
  const bars = page.locator("#programs");
  await expect(page.locator("#result-top")).toContainText(/Child coverage changes from Health First Colorado .* to .*CHP\+/);
  await expect(bars.locator('[data-program="snap"]')).toContainText(/\$244.*was \$345/);
  await expect(bars.locator('[data-program="schoolmeals"]')).toContainText("$93");
  await expect(page.locator("#lever-food")).toHaveText("$337");
  await expect(bars.locator(".calc-coverage-change")).toHaveCount(2);
  await expect(bars.locator('[data-program="chip"]')).toContainText("child covered");
  await expect(page.locator("#lever-best")).toHaveCount(0);
});

test("the Colorado receipt explains the copay and keeps private months in both states at the partial-year step", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  // Parse two compact responses with the observed subsidy and expense totals
  // around the October change. Other pay levels use simple illustrative costs.
  await page.route("**/api/evaluate", async route => {
    const response = await route.fetch();
    const { answers, curve }: HouseholdEvaluation = await response.json();
    const co = answers.state === "CO", count = 151;
    const raw = JSON.parse(peBody({ count, max: 150000, step: 1000 }));
    const h = raw.result.households.h, spm = raw.result.spm_units.s;
    const series = (value: (i: number) => number) => Array.from({ length: count }, (_, i) => value(i));
    const aid = co
      ? series(i => i < 50 ? 16632 : i < 99 ? 14532 : i === 99 ? 7485.80 : i < 104 ? 1850.45 : 0)
      : series(i => i < 77 ? 28002 : i < 80 ? 6816 : 0);
    h.state_name = { "2026": answers.state };
    h.household_net_income = { "2026": series(i => 1000 * i + aid[i]) };
    h.household_benefits = spm.child_care_subsidies = { "2026": aid };
    spm.spm_unit_pre_subsidy_childcare_expenses = { "2026": co ? 33276 : 30828 };
    spm.childcare_expenses = { "2026": co
      ? series(i => i < 50 ? 2124 : i < 99 ? 4224 : i === 99 ? 11268 : i < 104 ? 27795 : 33276)
      : series(i => 30828 - aid[i]) };
    if (!co) {
      spm.wa_wccc = {};
      spm.wa_wccc_copay = {};
      CCDF_MONTHS.forEach((month, m) => {
        spm.wa_wccc[month] = series(i => m < 9 ? (i < 77 ? 2354 : 0) : (i < 80 ? 2272 : 0));
        spm.wa_wccc_copay[month] = m < 9 ? 215 : 297;
      });
    }
    const points = parsePEResponse(raw, count);
    await route.fulfill({ response, json: evaluateCurve(answers, { ...curve, points, currentEarnings: answers.annualEarnings }, "live") });
  });
  const show = async (state: string, pay: number, price: number) => {
    await visit(page, `/?state=${state}&kids=3,7&pay=${pay}&unit=year&hours=40&childcare-subsidy=1&ccdf-enrolled=1&childcare=${price}`);
    await page.locator("#money > summary").click();
  };
  const compare = async (pay: number) => {
    await page.locator("#other-pay").fill(String(pay));
    await page.locator("#other-pay").press("Enter");
  };
  const bill = page.locator("#money tr").filter({ hasText: "Child care bill" }).first();
  await show("CO", 40000, 2773);
  await expect(bill.locator("td")).toHaveText("−$1,563");
  await expect(bill).toContainText("Your copay is $177/mo. If help ends, the full market rate ($2,773/mo) applies.");
  await expect(page.locator("#lever-care-details")).toContainText("Edit child care · $2,773/mo market rate");
  await expect(page.locator("#chart")).toContainText("Market child care rate held steady. The bill is capped while help lasts.");
  await compare(60000);
  await expect(bill).toContainText("Your copay is $177/mo → $352/mo.");
  await noOverflow(page);
  for (const [state, start, rate, after] of [["CO", 99000, 2773, "−$2,470"], ["WA", 76000, 2569, "−$2,569"]] as const) {
    await show(state, start, rate);
    const kept = async () => Number((await page.locator("#lever-all-in").innerText()).replace(/[$,]/g, ""));
    const before = await kept();
    await compare(start + 1000);
    await expect(bill.locator("td").nth(1)).toContainText(after);
    expect(await kept()).toBeLessThan(before);
    await noOverflow(page);
  }
});

test("each Marketplace cutoff has its own hours on the Colorado program bar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, citizen.replace("18.27", "27") + "&ccdf-enrolled=1");
  await expect(page.locator("#programs [data-program=aca] .bm-programs__note"))
    .toHaveText(/\$66,000 \(adult\) · about 47 hrs\/wk at \$27\/hr, then .*\$106,000 \(family\)$/);
  await noOverflow(page);
});
