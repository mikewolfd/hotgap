import type { Page } from "@playwright/test";
import { test, expect, visit, noOverflow, checkLabels, download, downloadCsv, profile, assertTargets44px, runAxe, openAllDisclosures, assertZeroForbiddenCopy } from "./support.js";

test("the cartogram has 51 keyboard destinations, four examples and an alphabetical phone grid", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, "/places");
  const totals = await page.locator("#map button[data-state]").evaluateAll(tiles =>
    tiles.map(tile => Number(tile.getAttribute("aria-label")!.match(/\$([\d,]+) a month/)![1].replaceAll(",", ""))));
  expect(totals).toHaveLength(51);
  const low = Math.min(...totals).toLocaleString("en-US"), high = Math.max(...totals).toLocaleString("en-US");
  await expect(page.locator("h1")).toHaveText(`All programs combined at $60,000/yr · $${low} to $${high} a month before rent`);
  await expect(page.locator("#map [data-state=AL]")).toHaveAccessibleName("Alabama, $2,596 a month before rent at $60,000 a year");
  await expect(page.locator("#raise h2")).toContainText("All programs combined");
  await expect(page.locator(".places-finding")).toContainText("before rent");
  await expect(page.getByRole("group", { name: "Benefit", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "All programs", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(new URL(page.url()).searchParams.has("benefit")).toBe(false);
  await page.getByRole("button", { name: "Child care", exact: true }).click();
  const stops = await page.locator('#map button[data-state]:not([aria-label*="*"])').evaluateAll(tiles =>
    tiles.filter(tile => /then stops|drops sharply/.test(tile.getAttribute("aria-label")!)).length);
  await expect(page.locator("h1")).toContainText(`In ${stops} of 49 places`);
  const tiles = page.locator(".bm-map__tile");
  await expect(tiles).toHaveCount(51);
  expect(await page.locator("#map").evaluate(map => getComputedStyle(map).gridTemplateColumns.split(" ").length)).toBe(12);
  await expect(page.locator('#map [tabindex="-1"]')).toHaveCount(50);
  const current = page.locator('#map [tabindex="0"]');
  await current.focus();
  for (const [key, code] of [["ArrowRight", "ME"], ["ArrowDown", "NH"], ["Home", "AK"], ["End", "FL"]]) {
    await page.keyboard.press(key);
    await expect(current).toHaveAttribute("data-state", code);
    await expect(current).toBeFocused();
  }
  await expect(page.locator(".bm-help-shapes__item")).toHaveText([
    /A lot of help, and it lasts/, /A lot of help, then a sudden stop/,
    /A sudden stop, early on/, /No sudden stop/,
  ]);
  await page.setViewportSize({ width: 375, height: 667 });
  await noOverflow(page);
  const grid = await tiles.evaluateAll(items => items.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { name: el.getAttribute("aria-label")!.split(", child care")[0].replace(/^[^,]+, /, ""), x, y, width, height };
  }).sort((a, b) => a.y - b.y || a.x - b.x));
  expect(grid.every(t => t.height >= 44 && t.width >= 44)).toBe(true);
  const names = grid.map(t => t.name);
  expect(new Set(names).size).toBe(51);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  await assertZeroForbiddenCopy(page);
});

test("the raise plot ranks monthly dollars after the raise and pairs them with the share kept", async ({ page }) => {
  await visit(page, "/places");
  const read = async () => {
    const rows = await page.locator(".bm-gains__row").evaluateAll(items => items.map(row => ({
      amount: Number(row.querySelector(".bm-gains__amount")!.textContent!.replace(/[$,]/g, "")),
      share: row.querySelector(".bm-gains__value")!.textContent,
    })));
    expect(rows).toHaveLength(51);
    expect(rows.every(r => /^−?(\d+(?:\.\d)?¢|\$\d+\.\d{2})$/.test(r.share!))).toBe(true);
    const amounts = rows.map(r => r.amount);
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    return rows;
  };
  const initial = await read();
  await page.locator("#raise-from").selectOption("30000");
  await page.locator("#raise-to").selectOption("70000");
  await expect(page).toHaveURL(/raise=30000-70000/);
  await expect(page.locator("#raise h2")).toContainText("$70,000");
  expect(await read()).not.toEqual(initial);
});

test("country, single state and comparison are distinct browser history entries", async ({ page }) => {
  await visit(page, "/places");
  await page.locator('#map [data-state="CO"]').click();
  await expect(page.locator("[data-places-view]")).toHaveCount(2);
  await expect(page.locator(".bm-chart__line")).toHaveCount(1);
  await page.locator("#second-state").selectOption("TX");
  await expect(page).toHaveURL(/state=CO&with=TX/);
  await expect(page.locator(".bm-chart__line")).toHaveCount(2);
  await expect(page.locator(".bm-chart__drop-label")).toHaveCount(2);
  await checkLabels(page);
  await page.goBack();
  await expect(page.locator("#second-state")).toHaveValue("");
  await expect(page.locator(".bm-chart__line")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator(".bm-map__tile")).toHaveCount(51);
});

test("Alaska single-3 uses the entire $205k axis and exports every modeled step", async ({ page }) => {
  const response = page.waitForResponse("**/data/curves/AK.json");
  await visit(page, "/places?state=AK&family=single-3");
  const series = (await (await response).json()).archetypes["single-3"];
  const axis = page.locator(".bm-chart__axis");
  await expect(axis.locator(".bm-chart__tick--second-line")).toHaveCount(1);
  await expect(axis.locator(".bm-chart__tick:not(.bm-chart__optional)").filter({ hasText: /^\$205k$/ })).toBeVisible();
  const { rows, header } = await downloadCsv(page);
  expect(rows).toHaveLength(series.netIncome.length);
  expect(rows.map(r => Number(r[header.indexOf("yearly_pay")]))).toEqual(rows.map((_, i) => i * series.step));
  expect(rows.at(-1)![header.indexOf("yearly_pay")]).toBe("205000");
});

test("seven sourced questions print with the profile and distinguish uncollected and suppressed data", async ({ page }) => {
  await visit(page, profile);
  const cards = page.locator(".bm-profile-grid .bm-profile-card");
  await expect(cards).toHaveCount(7);
  await expect(cards.first()).toContainText("We count only the state copay while help lasts. If help ends, the family pays the full market rate.");
  await expect(page.locator("main")).not.toContainText(/balance-billing|mostly above the provider cap/);
  await expect(page.locator(".bm-profile-grid .bm-chip:is(.bm-chip--known, .bm-chip--partial)")).toHaveCount(0);
  for (const [i, card] of (await cards.all()).entries()) {
    const footer = card.locator("footer.bm-card__footnote");
    await expect(footer).toBeVisible();
    if (i === 4 || i === 5) await expect(footer).not.toContainText("PolicyEngine");
    else await expect(footer).toContainText("PolicyEngine");
  }
  await expect(cards.nth(4)).toContainText("20,099");
  await expect(cards.nth(4)).toContainText("$117,000,000");
  await page.emulateMedia({ media: "print" });
  await expect(cards.locator("footer:visible")).toHaveCount(7);
  await page.emulateMedia({ media: "screen" });
  await page.locator("#first-state").selectOption("TX");
  await expect(cards.nth(4)).toContainText(/Child care assistance\s*No state data yet/);
  await expect(cards.nth(4)).toContainText("Waitlist funding costs");
  await expect(page.locator("main")).not.toContainText(/20,099|14,517|\$117(,000,000| million)/);
  await visit(page, "/places?state=DC&family=single-3&view=profile");
  await expect(cards.first()).toContainText("We count only the District copay while help lasts.");
  await expect(page.locator("main")).not.toContainText(/balance-billing|this model charges any gap/i);
  await expect(cards.nth(5)).toContainText(/Sample too small.*Small sample/s);
  await expect(cards.nth(5).locator(".bm-profile-card__figure")).toHaveCount(0);
  for (const [state, amount] of [["AK", "$41,250"], ["HI", "$37,950"]]) {
    await visit(page, `/places?state=${state}&family=single-3&view=profile`);
    await expect(page.locator(".places-summary")).toContainText(amount);
    await expect(page.locator(".bm-chart__key")).toContainText("rounded up past twice the poverty line");
  }
});

const privateKeys = /\b(pay|zip|kids|rent|hours|medicare-stop|pin|compare|childcare-subsidy)=/i;
async function publicLinks(page: Page) {
  const hrefs = await page.locator("a[href]:not([data-run-state])").evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href));
  expect(decodeURIComponent([page.url(), ...hrefs].join(" "))).not.toMatch(privateKeys);
  for (const link of await page.locator("[data-run-state]").all()) {
    const destination = new URL((await link.getAttribute("href"))!, page.url());
    expect(destination.pathname).toBe("/");
    expect(Object.fromEntries(destination.searchParams)).toEqual({ state: await link.getAttribute("data-run-state"), kids: "3,7" });
  }
}

test("country downloads preserve all rows, quoted names, local date and suppressed blanks", async ({ page }) => {
  const summary = page.waitForResponse("**/data/summary.json");
  await visit(page, "/places?family=single-3&zip=94110&pay=22");
  await publicLinks(page);
  const date = new Date((await (await summary).json()).generated).toLocaleDateString("sv-SE");
  const story = await downloadCsv(page);
  expect(story.name).toContain(date);
  expect(story.rows).toHaveLength(51);
  expect(story.rows.find(row => row[2] === "DC")![0]).toBe("Washington, DC");
  await page.locator("#story-method summary").click();
  const sweep = await downloadCsv(page, "#download-sweep");
  expect(sweep.name).toContain(date);
  expect(sweep.header).toHaveLength(49);
  expect(sweep.rows).toHaveLength(51);
  expect(new Set(sweep.rows.map(r => r[0]))).toEqual(new Set(story.rows.map(r => r[2])));
  for (const code of ["DC", "ME"]) expect(sweep.rows.find(r => r[0] === code)!.slice(39, 43)).toEqual(["", "", "", ""]);
  expect(story.text + sweep.text).not.toMatch(privateKeys);
});

test("household answers never enter state links, citation, CSV or the SVG rendered to PNG", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  await visit(page, "/places?state=CO&pay=22&zip=94110&kids=2,5,9&medicare-stop=1&hours=40&pin=25&compare=26&rent=1234");
  await publicLinks(page);
  await page.locator("#cite").click();
  await expect(page.locator("#toast")).toHaveText("Citation copied.");
  const citation = await page.evaluate(() => navigator.clipboard.readText());
  expect(citation).toContain(page.url());
  expect(citation).toMatch(/Colorado.*PolicyEngine/);
  expect(citation).not.toMatch(privateKeys);
  const csv = await downloadCsv(page);
  expect(csv.text).not.toMatch(privateKeys);
  // Inspect the actual image source, leaving the browser's blob, canvas and download intact.
  const svg = page.evaluate(() => new Promise<string>(resolve => {
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
      if (blob instanceof Blob && blob.type === "image/svg+xml") {
        URL.createObjectURL = create;
        void blob.text().then(resolve);
      }
      return create(blob);
    };
  }));
  const { bytes } = await download(page, "#save-image");
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(bytes.length).toBeGreaterThan(1000);
  const source = (await svg).replace(/<style>[\s\S]*?<\/style>/, "");
  expect(source).toContain("Colorado");
  expect(source).not.toMatch(privateKeys);
});

const filters = [
  ["childcare", "Child care", /child care help ends/i, /child care/i],
  ["medicaid", "Medicaid & CHIP", /Medicaid & CHIP/, /last yearly pay with public coverage/i],
  ["snap", "Food money (SNAP)", /Food money .SNAP./, /monthly SNAP/i],
  ["aca", "Health plans (ACA)", /Health plans .ACA./, /peak monthly premium help/i],
  ["credits", "Tax credits", /Tax credits/, /largest yearly total/i],
] as const;

test("changing benefits during the first load shares pending state data", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let loads = 0;
  await page.route("**/data/states/CO.json", async route => {
    loads++;
    await held;
    await route.continue();
  });
  await page.goto("/places?state=CO", { waitUntil: "domcontentloaded" });
  await expect.poll(() => loads).toBe(1);
  await page.locator("#benefit-aca").click();
  await page.locator("#benefit-snap").click();
  release();
  await expect(page.locator("h1")).toHaveText("Food money (SNAP) in Colorado");
  expect(loads).toBe(1);
});

test("switching benefits reuses loaded curves, keeps keyboard focus and restores history", async ({ page }) => {
  await visit(page, "/places");
  const requests: string[] = [];
  page.on("request", r => requests.push(r.url()));
  for (const [benefit, name, title, rank] of filters) {
    const button = page.getByRole("button", { name, exact: true });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("h1")).toHaveText(title);
    await expect(page.locator("#raise h2")).toHaveText(rank);
    expect(new URL(page.url()).searchParams.get("benefit")).toBe(benefit);
    await expect(page.locator("#map button")).toHaveCount(51);
    await expect(page.locator("#map [tabindex='0']")).toHaveCount(1);
    await expect(page.locator("#raise-bars button")).toHaveCount(51);
    const values = await page.locator("#raise-bars button").evaluateAll(rows =>
      rows.map(r => Number(r.getAttribute("data-value"))));
    expect(values).toEqual([...values].sort((a, b) => b - a));
    await expect(page.locator("#map [data-state=NC]")).toContainText(benefit === "childcare" ? "NC*" : "NC");
    if (benefit !== "childcare") await expect(page.locator("main")).not.toContainText(/NC\*|WV\*|entry limit|continuing limit/i);
    if (benefit === "medicaid") {
      await expect(page.locator("#map [data-state=TX]")).toHaveAccessibleName(/Texas.*No Medicaid expansion.*\$5,000–\$26,000/);
      await expect(page.locator("#map [data-state=MN]")).toHaveAccessibleName(/MinnesotaCare/);
      await expect(page.locator("#raise")).not.toContainText(/a month|kept per extra dollar/);
    }
    if (benefit === "aca") await expect(page.locator("#map [data-state=CO]")).toHaveAccessibleName(/\$38,000–\$67,000 and \$73,000–\$106,000/);
    await assertZeroForbiddenCopy(page);
  }
  await page.goBack();
  await expect(page.locator("h1")).toContainText("Health plans");
  await page.goForward();
  await expect(page.locator("h1")).toContainText("Tax credits");
  await page.locator("#benefit-all").click();
  await expect(page.locator("#raise h2")).toContainText("All programs combined");
  expect(new URL(page.url()).searchParams.has("benefit")).toBe(false);
  expect(requests).toEqual([]);
});

test("a filtered drill-down survives comparison, the full brief, links, exports and back", async ({ page }) => {
  await visit(page, "/places?benefit=snap&raise=30000-70000");
  await page.locator("#raise-bars [data-state=CO]").click();
  await expect(page.locator("h1")).toContainText("Food money (SNAP) in Colorado");
  await expect(page.locator("#see-all")).toHaveAttribute("href", /benefit=snap.*raise=30000-70000/);
  await page.locator('[data-places-view="profile"]').click();
  await expect(page.locator(".bm-profile-card")).toHaveCount(7);
  await expect(page.locator("#see-all")).toHaveAttribute("href", /benefit=snap/);
  await expect(page.locator(".places-benefits")).toHaveCount(0);
  await page.locator('[data-places-view="overview"]').click();
  await expect(page.locator("#benefit-snap")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#second-state").selectOption("TX");
  await expect(page.locator(".bm-chart__line")).toHaveCount(2);
  await expect(page.locator(".bm-chart__drop-label")).toHaveCount(2);
  await page.locator("#benefit-medicaid").click();
  await expect(page.locator("h1")).toHaveText("Medicaid & CHIP in Colorado and Texas");
  await expect(page.locator("main")).toContainText("$5,000–$26,000");
  await expect(page.locator(".bm-chart__line")).toHaveCount(0);
  const csv = await downloadCsv(page);
  expect(csv.header).toContain("adult_coverage_gap");
  expect(csv.header).not.toContain("kept_a_month");
  expect(csv.name).toContain("medicaid");
  await page.goBack();
  await expect(page.locator("h1")).toHaveText("Food money (SNAP) in Colorado and Texas");
  await page.locator("#see-all").click();
  await expect(page.locator("#map button")).toHaveCount(51);
  await page.locator("#raise-from").selectOption("20000");
  await expect(page.locator("#raise h2")).toContainText("$20,000");
  await expect(page).toHaveURL(/benefit=snap&raise=20000-70000/);
  await page.locator("#benefit-childcare").click();
  await page.locator("#family-select").selectOption("single-0");
  await expect(page.locator("#benefit-childcare")).toBeDisabled();
  await expect(page.locator("h1")).toContainText("All programs combined");
  expect(new URL(page.url()).searchParams.has("benefit")).toBe(false);
});

for (const [benefit] of filters) {
  test(benefit + " rankings and state charts stay accessible down to 320 pixels", async ({ page }) => {
    await visit(page, "/places?benefit=" + benefit);
    for (const mode of ["country", "single", "pair"]) {
      if (mode === "single") await page.locator("#map [data-state=CO]").click();
      if (mode === "pair") await page.locator("#second-state").selectOption("TX");
      await openAllDisclosures(page);
      const levels = await page.locator(":is(h1,h2,h3,h4,h5,h6):visible").evaluateAll(els => els.map(el => Number(el.tagName[1])));
      expect(levels[0]).toBe(1);
      expect(levels.slice(1).every((level, i) => level > 1 && level <= levels[i] + 1)).toBe(true);
      await assertZeroForbiddenCopy(page);
      expect(await runAxe(page)).toEqual([]);
      for (const [width, height] of [[1280, 900], [768, 1024], [640, 450], [375, 667], [320, 568], [320, 256]]) {
        await page.setViewportSize({ width, height });
        await noOverflow(page);
        await assertTargets44px(page);
        await checkLabels(page);
        const tiny = await page.evaluate(() => [...document.body.querySelectorAll("*")].filter(el =>
          el.checkVisibility() && parseFloat(getComputedStyle(el).fontSize) < 12 &&
          [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
        ).map(el => el.outerHTML.slice(0, 80)));
        expect(tiny).toEqual([]);
      }
      const zoom = await page.addStyleTag({ content: "html { font-size: 200% !important } body * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important }" });
      await noOverflow(page);
      await checkLabels(page);
      await zoom.evaluate(el => { el.parentNode?.removeChild(el); });
    }
  });
}

test("narrow screens use the localized benefit menu, including after reload", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const lang of ["es-US", "qps-ploc"]) {
    await visit(page, "/places?lang=" + lang);
    for (const [benefit] of filters) {
      await page.locator("#benefit-select").selectOption(benefit);
      await expect(page.locator("h1")).toHaveText(lang === "qps-ploc" ? /^\[.*\]$/ : /cuidado infantil|Medicaid|alimentos|salud|tributarios/i);
      await noOverflow(page);
      await assertZeroForbiddenCopy(page);
      await expect(page.locator('[data-bm-lang] a[lang="en"]')).toHaveAttribute("href", new RegExp("benefit=" + benefit));
    }
    await page.reload();
    await expect(page.locator("#benefit-select")).toHaveValue("credits");
  }
});

test("all six maps show a complete first row at 375×667 and the family menu includes the no-help option", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, "/places");
  for (const benefit of ["all", ...filters.map(([id]) => id)]) {
    await page.locator("#benefit-select").selectOption(benefit);
    const tile = page.locator("#map button").first();
    await expect(tile).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".places-finding")).not.toContainText(/1 adult, 2 children|NC\*|WV\*/);
    await noOverflow(page);
    if (benefit === "all" || benefit === "childcare") {
      await expect(page.locator(".places-columns")).toContainText("In 11 places (CO, DC, MA, ME, NE, NM, OH, OK, RI, WA, WV), participating child care providers can't charge above the payment cap.");
      await expect(page.locator(".places-columns")).toContainText("In the other 40 states, we include any difference between the local market rate and the state's payment cap.");
      await expect(page.locator("main")).not.toContainText(/balance-billing|this model charges any gap/i);
    }
    if (benefit === "childcare") {
      const cutoffs = await page.locator("#map button").evaluateAll(tiles => tiles.map(tile => {
        const code = tile.getAttribute("data-state");
        const amount = tile.querySelector(".bm-map__value")!.textContent!;
        const rank = document.querySelector('#raise-bars [data-state="' + code + '"]')!;
        return [Number(amount.replace(/[^0-9]/g, "")) * 1000, Number(rank.getAttribute("data-value"))];
      }));
      expect(cutoffs).toHaveLength(51);
      for (const [tile, rank] of cutoffs) expect(tile).toBe(rank);
    }
  }
  const menu = page.locator("#family-select");
  await expect(menu.locator('[value="single-2-nosub"]')).toHaveText("1 adult, 2 children aged 3 and 7 (no child care help)");
  await page.locator("#benefit-select").selectOption("childcare");
  await menu.selectOption("single-2-nosub");
  await expect(page.locator("#benefit-select")).toHaveValue("all");
  await expect(page.locator("#benefit-select option[value=childcare]")).toBeDisabled();
  await expect(page.locator("#map button")).toHaveCount(51);
  await expect(page.locator("main")).not.toContainText(/NC\*|WV\*|entry limit/);
  await expect(page).toHaveURL(/family=single-2-nosub/);
  await page.reload();
  await expect(menu).toHaveValue("single-2-nosub");
  await expect(page.locator("#map button").first()).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator(".places-summary")).toContainText("pays the full child care bill");
  await noOverflow(page);
});

test("every ranking reads down the first column before the second and values carry units", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, "/places");
  for (const [benefit, unit] of [["all", ""], ["childcare", "/yr"], ["medicaid", "/yr"],
    ["snap", "/mo"], ["aca", "/mo peak"], ["credits", "/yr peak"]]) {
    await page.locator("#benefit-" + benefit).click();
    const rows = await page.locator("#raise-bars > [data-state]").evaluateAll(elements => elements.map(el => {
      const { x, y } = el.getBoundingClientRect();
      return { x, y, amounts: [...el.querySelectorAll(".places-rank-numbers strong")].map(n => n.textContent) };
    }));
    expect(rows).toHaveLength(51);
    expect(new Set(rows.map(row => row.x)).size).toBe(2);
    expect(rows).toEqual([...rows].sort((a, b) => a.x - b.x || a.y - b.y));
    if (unit) for (const row of rows) {
      expect(row.amounts.length).toBeGreaterThan(0);
      for (const amount of row.amounts) expect(amount).toContain(unit);
    }
    if (benefit === "medicaid") {
      await expect(page.locator(".places-summary")).toContainText("Tennessee and Wisconsin");
      for (const code of ["MN", "NY", "OR", "DC"]) {
        await expect(page.locator('#map [data-state=' + code + ']')).toContainText("BHP $54k");
        await expect(page.locator('#raise-bars [data-state=' + code + ']')).toContainText("BHP $54,000/yr");
      }
    }
    if (benefit === "aca") {
      for (const code of ["NY", "DC"]) {
        await expect(page.locator('#raise-bars [data-state=' + code + ']')).toContainText(/Covered by .*Basic Health Program/);
      }
    }
  }
});

test("the calculator bridge carries just the selected state, preset family and language", async ({ page }) => {
  await visit(page, "/places?state=CO&family=married-1&pay=78000&hours=40&kids=6,12&rent=1200&lang=es-US");
  const check = async (code: string) => {
    const link = page.locator('[data-run-state="' + code + '"]');
    await expect(link).toHaveText(/Haz tus propios cálculos en/);
    const url = new URL((await link.getAttribute("href"))!, page.url());
    expect(url.pathname).toBe("/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ state: code, kids: "3", married: "1", lang: "es-US" });
  };
  await check("CO");
  await page.locator('[data-places-view="profile"]').click();
  await expect(page.locator(".bm-profile-card")).toHaveCount(7);
  await check("CO");
  await page.locator('[data-places-view="overview"]').click();
  await page.locator("#second-state").selectOption("TX");
  await check("CO");
  await check("TX");
  await page.locator('[data-run-state="TX"]').click();
  await expect(page.locator("#setup")).toBeVisible();
  await expect(page).not.toHaveURL(/pay=|hours=|rent=/);
});

test("the DC brief and state comparisons explain the actual child care bill on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await visit(page, "/places?state=DC&view=profile");
  const climb = page.locator(".bm-profile-grid .bm-profile-card").nth(2);
  await expect(climb).toContainText("−$552");
  await expect(climb).toContainText("$420");
  await expect(climb).toContainText("adding $552/mo in prorated child care costs ($132/mo net");
  await expect(climb).not.toContainText("$904");
  await noOverflow(page);
  await visit(page, "/places?state=CO&benefit=childcare");
  const notes = page.locator(".bm-card").filter({ has: page.getByRole("heading", { name: "What to know" }) });
  await expect(notes).toContainText("Colorado bars participating child care providers");
  await expect(page.locator("main")).toContainText("When help ends at $104,000, the full market rate ($2,773/mo) applies.");
  await expect(page.locator("main")).not.toContainText(/Each line shows|unless marked otherwise|no health plan through work/);
  await expect(page.locator(".bm-chart__key")).toContainText("Shows how much of the child care bill");
  await noOverflow(page);
  for (const [selection, statement] of [
    ["TX", "Texas allows child care providers to charge families"],
    ["CO&with=DC", "Both Colorado and Washington, DC bar participating child care providers"],
    ["TX&with=CO", "Texas allows providers to charge above the payment cap"],
    ["TX&with=VA", "Both Texas and Virginia allow child care providers"],
  ]) {
    await visit(page, "/places?state=" + selection);
    await expect(notes).toContainText(statement);
    await expect(page.locator(".places-finding")).not.toContainText("Pay, benefits (including food aid)");
    await expect(page.locator(".bm-chart__key")).toContainText("Pay, benefits (including food aid)");
    await noOverflow(page);
    await assertZeroForbiddenCopy(page);
  }
});
