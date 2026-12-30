import { readFileSync } from "node:fs";
import type { HouseholdEvaluation, CurvePoint } from "@hotgap/core";
import { test, expect, visit, citizen, noOverflow, assertZeroForbiddenCopy, assertZeroPlacesLinks } from "./support.js";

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

const dcCouple = "/?zip=20011&married=1&kids=2,6&pay=17&hours=32&spouse-pay=17&spouse-hours=25&no-medicaid=1&no-wic=1&no-tanf=1&no-snap=1";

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
  await expect(more.locator("summary")).toContainText("Optional step 2");
  await more.locator("summary").click();
  await expect(page.locator("#setup-employer-coverage")).toBeVisible();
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
  await expect(hours).toHaveAccessibleName("Spouse's hours a week");
  await expect(hours).toHaveAttribute("name", "spouseHoursPerWeek");
  const bottoms = await page.locator(".calc-spouse-pay input").evaluateAll(fields => fields.map(el => el.getBoundingClientRect().bottom));
  expect(bottoms[0]).toBe(bottoms[1]);
  await hours.fill("81");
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
  const guide = page.locator(".calc-guide");
  await expect(guide).toBeVisible();
  await expect(guide.locator('a[href="#reports"]')).toHaveCount(0);
  const chart = page.locator("#chart");
  const levers = page.locator("#levers");
  const programs = page.locator("#programs");
  await expect(chart).toContainText("Your hours (with your spouse at 25 hrs/wk at $17/hr)");
  await expect(chart).toContainText("$50,388/yr");
  await expect(programs.locator(".bm-programs__bar").first()).toBeVisible();
  await expect(programs).toContainText(/about \d+ hrs\/wk at \$17\/hr/);
  const positions = await Promise.all([guide, chart, levers].map(el => el.boundingBox()));
  expect(positions[0]!.x + positions[0]!.width).toBeLessThan(positions[1]!.x);
  expect(positions[1]!.x + positions[1]!.width).toBeLessThan(positions[2]!.x);
  await page.locator("#lever-hours").press("ArrowRight");
  for (const id of ["programs", "hours", "money", "drops", "reports", "result-top"]) {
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
  expect(result.text).toContain("34 hrs/wk at $17/hr");
  expect(result.url).toContain("compare-hours=34");
  await expect(amounts).not.toHaveText(initial);
  await expect(page.locator('.calc-guide a[href="#reports"]')).toBeVisible();
  await page.locator("#lever-pay").press("ArrowRight");
  await expect(page.locator("main h1")).toContainText("34 hrs/wk at $17.50/hr");
  await expect(page).toHaveURL(/compare-hours=34&compare=17\.5/);
  await expect(page.locator("#reports")).toContainText("$17.50/hr for 34 hours a week");
  await expect(page.locator("#levers")).toContainText("$53,040/yr");
  const best = page.locator("#lever-best");
  const optimal = (await best.innerText()).match(/(\d+) hrs/)![1];
  await best.click();
  await expect(hours).toHaveValue(optimal);
  await expect(page.locator("#lever-pay")).toHaveValue("17.5");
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

test("a Marketplace premium links to the job plan switch and the Worker receives the choice without losing the receipt", async ({ page }) => {
  await visit(page, "/?state=CO&pay=36&hours=40&kids=3,7&no-medicaid=1");
  await page.locator("#money > summary").click();
  await expect(page.locator("#money")).toContainText("local benchmark price");
  await page.locator("#update-plan").click();
  const toggle = page.locator("#lever-coverage");
  await expect(toggle).toBeFocused();
  const response = page.waitForResponse("**/api/evaluate");
  await toggle.check();
  await expect(page.locator("#levers .calc-updating")).toBeVisible();
  const reply: HouseholdEvaluation = await (await response).json();
  expect(reply.answers.hasEmployerCoverage).toBe(true);
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  await expect(toggle).toBeChecked();
  await expect(page.locator("#money")).toHaveAttribute("open", "");
  await expect(page).toHaveURL(/employer-coverage=1/);
  await toggle.uncheck();
  await expect(page.locator("#levers .calc-updating")).toHaveCount(0);
  await expect(page).not.toHaveURL(/employer-coverage/);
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
