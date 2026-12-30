import type { Page } from "@playwright/test";
import { test, expect, visit, noOverflow, checkLabels, download, downloadCsv, profile, assertZeroForbiddenCopy } from "./support.js";

test("the cartogram has 51 keyboard destinations, four examples and an alphabetical phone grid", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await visit(page, "/places");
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
    /A lot of help, and it lasts.*New Mexico/, /A lot of help, then a sudden stop.*Maine/,
    /A sudden stop, early on.*Nevada/, /No sudden stop.*Vermont/,
  ]);
  await page.setViewportSize({ width: 375, height: 667 });
  await noOverflow(page);
  const grid = await tiles.evaluateAll(items => items.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { name: el.getAttribute("aria-label")!.split(", child care")[0].split(", ").slice(1).join(", "), x, y, width, height };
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
    expect(rows.every(r => /^−?(\d+¢|\$\d+\.\d{2})$/.test(r.share!))).toBe(true);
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
  await expect(page.locator(".bm-profile-grid .bm-chip:is(.bm-chip--known, .bm-chip--partial)")).toHaveCount(0);
  for (const [i, card] of (await cards.all()).entries()) {
    const footer = card.locator("footer.bm-card__footnote");
    await expect(footer).toBeVisible();
    if (i === 4 || i === 5) await expect(footer).not.toContainText("PolicyEngine");
    else await expect(footer).toContainText("PolicyEngine");
  }
  await expect(cards.nth(4)).toContainText("20,099");
  await expect(cards.nth(6)).toContainText("$117,000,000");
  await page.emulateMedia({ media: "print" });
  await expect(cards.locator("footer:visible")).toHaveCount(7);
  await page.emulateMedia({ media: "screen" });
  await page.locator("#first-state").selectOption("TX");
  await expect(cards.nth(4)).toContainText(/Child care assistance\s*No state data yet/);
  await expect(cards.nth(6)).toContainText("Waitlist funding costs");
  await expect(page.locator("main")).not.toContainText(/20,099|14,517|\$117(,000,000| million)/);
  await visit(page, "/places?state=DC&family=single-3&view=profile");
  await expect(cards.nth(5)).toContainText(/Sample too small.*Small sample/s);
  await expect(cards.nth(5).locator(".bm-profile-card__figure")).toHaveCount(0);
  for (const [state, amount] of [["AK", "$41,250"], ["HI", "$37,950"]]) {
    await visit(page, `/places?state=${state}&family=single-3&view=profile`);
    await expect(page.locator(".places-summary")).toContainText(amount);
    await expect(page.locator(".bm-chart__key")).toContainText(`2026 poverty line (${amount})`);
  }
});

const privateKeys = /\b(pay|zip|kids|rent|hours|medicare-stop|pin|compare|childcare-subsidy)=/i;
async function publicLinks(page: Page) {
  const hrefs = await page.locator("a[href]").evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href));
  expect(decodeURIComponent([page.url(), ...hrefs].join(" "))).not.toMatch(privateKeys);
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
  await visit(page, "/places?state=CO&pay=22&zip=94110&kids=3,7&medicare-stop=1&hours=40&pin=25&compare=26&rent=1234");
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
