import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, visit, citizen, helper, profile, assertZeroHgResidue } from "./support.js";

test("the distribution contains only the local fonts, three shells and the published data", () => {
  const dist = resolve(import.meta.dirname, "../dist");
  const files = (path: string) => readdirSync(resolve(dist, path)).sort();
  const assets = files("assets");
  const fonts = assets.filter(name => name.endsWith(".woff2"));
  expect(fonts).toHaveLength(4);
  expect(fonts.map(name => name.replace(/-[\w-]{8}\.woff2$/, ""))).toEqual([
    "IBMPlexMono-500", "IBMPlexMono-600", "IBMPlexMono-700", "LibreFranklin",
  ]);
  const html = files(".").filter(f => f.endsWith(".html"));
  expect(html).toEqual(["404.html", "caseworker.html", "index.html", "methodology.html", "places.html"]);
  const placeHtml = files("places").filter(f => f.endsWith(".html")).map(f => "places/" + f);
  const guideHtml = files("guides").filter(f => f.endsWith(".html")).map(f => "guides/" + f);
  expect(placeHtml).toHaveLength(51);
  expect(guideHtml).toHaveLength(5);
  for (const file of [...html, ...placeHtml, ...guideHtml, ...assets.filter(f => /\.(js|css)$/.test(f)).map(f => "assets/" + f)]) {
    const text = readFileSync(resolve(dist, file), "utf8");
    expect(text.match(/fonts\.(googleapis|gstatic)\.com|tokens\.css|Archivo|\bhg-/i), file).toBeNull();
  }
  const states = files("data/states");
  expect(states).toHaveLength(51);
  expect(states.every(f => /^[A-Z]{2}\.json$/.test(f))).toBe(true);
  expect(files("data/curves")).toEqual(states);
  expect(files("data")).toEqual(["ccdf-balance-billing.json", "county-names.json", "curves", "local-offices.json", "program-names.json",
    "reach.json", "reporting-rules.json", "smi.json", "state-defaults.json", "state-empirical.json", "states",
    "summary.json", "unclaimed-rules.json", "zip3-state.json", "zip5-county.json"]);
  for (const name of [...files("data").filter(f => f.endsWith(".json")), ...states.flatMap(f => ["states/" + f, "curves/" + f])]) {
    expect(readFileSync(resolve(dist, "data", name)).equals(readFileSync(resolve(dist, "../../core/data", name))), name).toBe(true);
  }
});

test("all surfaces load local assets and all four font faces without third-party requests", async ({ page }) => {
  const fonts = new Set<string>();
  page.on("response", r => {
    if (r.request().resourceType() === "font" && r.ok()) fonts.add(new URL(r.url()).pathname);
  });
  for (const path of ["/", citizen, helper, "/places", profile]) {
    await visit(page, path);
    await assertZeroHgResidue(page);
    const status = await page.evaluate(async () => {
      const faces = [...document.fonts];
      await Promise.all(faces.map(face => face.load()));
      await document.fonts.ready;
      return { status: document.fonts.status, faces: faces.map(face => face.status) };
    });
    expect(status).toEqual({ status: "loaded", faces: Array(4).fill("loaded") });
  }
  expect(fonts.size).toBe(4);
  for (const font of fonts) expect(font).toMatch(/^\/assets\/.+\.woff2$/);
});
