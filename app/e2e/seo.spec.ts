import {
  test, expect, noOverflow, openAllDisclosures, assertTargets44px, runAxe, assertZeroForbiddenCopy,
} from "./support.js";

const spacing = `
  html { font-size: 200% !important; }
  body, body * {
    line-height: 1.5 !important;
    letter-spacing: .12em !important;
    word-spacing: .16em !important;
  }
  p { margin-bottom: 2em !important; }
`;

test("SEO discovery endpoints return 200 with all 60 canonical routes, static assets, and HTML 404", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const robotsText = await robots.text();
  expect(robotsText).toContain("User-agent: *");
  expect(robotsText).toContain("Sitemap: https://benefitsmeter.org/sitemap.xml");

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const sitemapText = await sitemap.text();
  expect(sitemapText.match(/<url>/g)).toHaveLength(60);
  expect(sitemapText).toContain("https://benefitsmeter.org/methodology");
  expect(sitemapText).toContain("https://benefitsmeter.org/guides/self-employed-and-marriage");
  expect(sitemapText).toContain("https://benefitsmeter.org/places/california");
  expect(sitemapText).toContain("https://benefitsmeter.org/places/texas");
  expect(sitemapText).toContain("https://benefitsmeter.org/places/colorado");
  expect(sitemapText).toContain("https://benefitsmeter.org/places/district-of-columbia");

  const llms = await request.get("/llms.txt");
  expect(llms.status()).toBe(200);
  const llmsText = await llms.text();
  expect(llmsText).toContain("# The Benefits Meter");
  expect(llmsText).toContain("https://benefitsmeter.org/methodology");
  expect(llmsText).toContain("https://benefitsmeter.org/guides/self-employed-and-marriage");

  const missing = await request.get("/places/not-a-real-state");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-type"]).toContain("text/html");
  expect(await missing.text()).toContain("We could not find that page");

  for (const asset of ["/favicon.ico", "/icon-192.png", "/apple-touch-icon.png", "/og/default.png", "/og/caseworker.png", "/og/places.png"]) {
    const res = await request.get(asset);
    expect(res.status(), asset).toBe(200);
  }
});

test("core pages keep rich English titles, canonicals, JSON-LD, and hydrated disclosures with guide links", async ({ page }) => {
  for (const [path, titlePart, canon] of [
    ["/", "Benefits Cliff Calculator", "https://benefitsmeter.org/"],
    ["/caseworker", "Caseworkers", "https://benefitsmeter.org/caseworker"],
    ["/places", "Benefits Cliffs by State", "https://benefitsmeter.org/places"],
  ] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(new RegExp(titlePart));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canon);
    expect(await page.locator('script[type="application/ld+json"]').count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator("#common-questions")).toBeAttached();
    await expect(page.locator('#common-questions a[href="/methodology"]')).toBeAttached();
    await expect(page.locator('#common-questions a[href="/guides/self-employed-and-marriage"]')).toBeAttached();
  }
  await page.goto("/places");
  await expect(page.locator("#state-pages-directory")).toBeAttached();
  await expect(page.locator('#state-pages-directory a[href="/places/california"]')).toBeAttached();
});

for (const [slug, stateLabel, mustContain, mustNotContain, code] of [
  [
    "california",
    "California",
    ["CalFresh", "$2,903/mo", "includes any gap above the cap", "$15,080/yr", "no child care voucher"],
    ["Medi-Cal and Medi-Cal", "rules generally lasts"],
    "CA",
  ],
  [
    "texas",
    "Texas",
    ["Texas Medicaid", "has not expanded adult Medicaid", "no Texas state income tax", "no child care voucher"],
    ["Texas state tax credits"],
    "TX",
  ],
  [
    "colorado",
    "Colorado",
    ["Colorado-checked reporting rules", "Health First Colorado", "counts only the published copay"],
    ["CCCAP rules period"],
    "CO",
  ],
  [
    "district-of-columbia",
    "Washington, DC",
    ["DC Medicaid", "Healthy DC Plan", "Visit official Washington, DC site", "District median income"],
    ["state site", "state credits", "state median income"],
    "DC",
  ],
  [
    "new-york",
    "New York",
    ["150% of the federal poverty line", "Essential Plan", "200% with child or dependent care"],
    [],
    "NY",
  ],
  [
    "new-mexico",
    "New Mexico",
    ["Universal Child Care", "No sharp cliff (gradual phase-out)"],
    ["Above modeled range", "rationed child care voucher"],
    "NM",
  ],
  [
    "louisiana",
    "Louisiana",
    ["$34/hr", "$70,000/yr"],
    ["near $7/hr ($14,000/yr)"],
    "LA",
  ],
  [
    "west-virginia",
    "West Virginia",
    ["entry limit", "$849/mo"],
    ["face a separate $1,346/mo"],
    "WV",
  ],
] as const) {
  test(`prerendered state page /places/${slug} passes WCAG 2.1 AA, responsive reflow, wife-lens accuracy, and calculator launch`, async ({ page }) => {
    const res = await page.goto(`/places/${slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toContainText(stateLabel);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://benefitsmeter.org/places/${slug}`);
    await openAllDisclosures(page);
    const mainText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    for (const phrase of mustContain) expect(mainText, `${slug} missing ${phrase}`).toContain(phrase);
    for (const bad of mustNotContain) expect(mainText, `${slug} contains ${bad}`).not.toContain(bad);
    await assertZeroForbiddenCopy(page);
    expect(await runAxe(page)).toEqual([]);

    const levels = await page.locator(":is(h1,h2,h3,h4,h5,h6):visible").evaluateAll(els => els.map(el => Number(el.tagName[1])));
    expect(levels[0]).toBe(1);
    expect(levels.filter(l => l === 1)).toHaveLength(1);
    expect(levels.filter((l, i) => i && l > levels[i - 1] + 1)).toEqual([]);

    for (const [width, height] of [[1280, 900], [375, 667], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await noOverflow(page);
      await assertTargets44px(page);
    }
    await page.addStyleTag({ content: spacing });
    for (const [width, height] of [[1280, 900], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await noOverflow(page);
    }

    if (code === "CA") {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.locator(`a[href="/?state=${code}"]`).click();
      await expect(page).toHaveURL(/\/\?state=CA/);
      await expect(page.locator("#setup-state")).toHaveValue("CA");
    }
  });
}

for (const [path, h1Part, mustContain] of [
  ["/methodology", "How The Benefits Meter works", "PolicyEngine US"],
  ["/guides/overtime-and-extra-hours", "overtime", "Heavy week hours, if any"],
  ["/guides/childcare-subsidy-cliff", "child care subsidy cliff", "full market rate before assistance"],
  ["/guides/medicaid-to-aca-and-chip", "Medicaid", "Job offers a health plan"],
  ["/guides/snap-reporting-and-rent", "SNAP", "130% of the federal poverty line"],
  ["/guides/self-employed-and-marriage", "1099 gig work", "Self-employed"],
] as const) {
  test(`prerendered guide ${path} passes WCAG 2.1 AA, headings, and 320px + 200% zoom reflow`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toContainText(new RegExp(h1Part, "i"));
    await expect(page.locator("main")).toContainText(mustContain);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://benefitsmeter.org${path}`);
    await openAllDisclosures(page);
    await assertZeroForbiddenCopy(page);
    expect(await runAxe(page)).toEqual([]);

    const levels = await page.locator(":is(h1,h2,h3,h4,h5,h6):visible").evaluateAll(els => els.map(el => Number(el.tagName[1])));
    expect(levels[0]).toBe(1);
    expect(levels.filter(l => l === 1)).toHaveLength(1);
    expect(levels.filter((l, i) => i && l > levels[i - 1] + 1)).toEqual([]);

    for (const [width, height] of [[1280, 900], [375, 667], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await noOverflow(page);
      await assertTargets44px(page);
    }
    await page.addStyleTag({ content: spacing });
    await page.setViewportSize({ width: 320, height: 568 });
    await noOverflow(page);
  });
}
