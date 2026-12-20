// One light look (design/tokens.css § Colour): a browser set to dark still gets
// the light page. Each page's ground is painted before any household is asked
// for, so this one needs no engine.
import { expect, test } from "@playwright/test";

test.use({ colorScheme: "dark" });

const SURFACE = "rgb(250, 251, 252)", PLANE = "rgb(232, 235, 238)";
for (const [path, ground] of [["/", SURFACE], ["/places.html", SURFACE], ["/caseworker.html", PLANE]]) {
  test(`${path}: a browser set to dark still renders the light page`, async ({ page }) => {
    await page.goto(path);
    expect(await page.evaluate(() => ({
      browserIsDark: matchMedia("(prefers-color-scheme: dark)").matches,
      ground: getComputedStyle(document.body).backgroundColor,
      scheme: getComputedStyle(document.documentElement).colorScheme,
    }))).toEqual({ browserIsDark: true, ground, scheme: "light only" });   /* how Chromium reports `only light` */
  });
}
