#!/usr/bin/env node
/**
 * Build-time SEO & AI-Search verification gate for app/dist/ (run via `npm run check:seo`).
 * Validates all 60 canonical routes (3 core + 1 methodology + 5 guides + 51 /places/{slug} pages),
 * 404.html, robots.txt, sitemap.xml, llms.txt, favicons, OG/Twitter cards, JSON-LD @graph,
 * internal links, stylesheets, headings, plain-language copy, zero third-party asset references,
 * and wife-lens domain accuracy gates.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const ORIGIN = "https://benefitsmeter.org";
const EXPECTED_ROUTE_COUNT = 60;
const FORBIDDEN_COPY = /\u2014|HotGap|\b(eligibility|portal|verify|compliance|case)\b/i;
const DUP_PROGRAM_STUTTER = /\b(Medi-Cal|MassHealth|BadgerCare Plus|SoonerCare|KanCare|QUEST Integration|Medical Assistance|NJ FamilyCare|Oregon Health Plan|Healthy Connections|North Carolina Medicaid|Ohio Medicaid|Mississippi Health Benefits|Medicaid)\s+and\s+\1\b(?!\s+(?:CHIP|Kids|Children|Plus)\b)/i;
const GRAMMAR_DEFECT = /\bkeeps\b[^.]{0,30}\bkept\b|\b1\s+cents\b|\ba\s+(?:Idaho|Employment|Oregon|Alabama|Alaska|Arizona|Arkansas|Illinois|Indiana|Iowa|Ohio|Oklahoma)\b|\brules\s+generally\s+lasts\b|\brules\s+period\b/i;
const BROKEN_TEMPLATE_TOKEN = /\b(?:NaN|undefined)\b|\bN\/A\b|\$0\/hr/;
const THIRD_PARTY_ASSET = /<(?:script|link|img|iframe)\b[^>]+(?:src|href)=["'](?:https?:\/\/(?!benefitsmeter\.org(?:\/|["']))|\/\/)/i;
const MAX_TITLE_LEN = 65;
const MAX_DESC_LEN = 165;
const MIN_WORDS = 240;
const MAX_OG_IMAGE_BYTES = 300 * 1024;

const distDir = resolve(import.meta.dirname, "../dist");
const errors = [];
const fail = (msg) => errors.push(msg);

function readDist(rel) {
  const full = resolve(distDir, rel);
  if (!existsSync(full)) {
    fail(`Missing required build output: ${rel}`);
    return null;
  }
  return readFileSync(full, "utf8");
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(s) {
  return s
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&#39;", "'");
}

function extractAttr(tag, attr) {
  const m = tag.match(new RegExp(`\\b${attr}=["']([^"']*)["']`, "i"));
  return m ? m[1] : null;
}

function distPathForPathname(pathname) {
  if (pathname === "/") return "index.html";
  const clean = pathname.replace(/^\//, "").replace(/\/$/, "");
  if (/\.[a-z0-9]+$/i.test(clean)) return clean;
  return `${clean}.html`;
}

// 1. Validate robots.txt
const robots = readDist("robots.txt");
if (robots) {
  if (!/^User-agent:\s*\*/m.test(robots)) fail("robots.txt missing `User-agent: *`");
  if (!/^Allow:\s*\//m.test(robots)) fail("robots.txt missing `Allow: /`");
  if (!/^Disallow:\s*\/api\//m.test(robots)) fail("robots.txt missing `Disallow: /api/`");
  if (!new RegExp(`^Sitemap:\\s*${ORIGIN}/sitemap\\.xml\\s*$`, "m").test(robots)) {
    fail(`robots.txt missing canonical Sitemap: ${ORIGIN}/sitemap.xml`);
  }
}

// 2. Validate static favicons, OG images, and 404.html
for (const icon of ["favicon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png"]) {
  const p = resolve(distDir, icon);
  if (!existsSync(p) || statSync(p).size === 0) fail(`Missing or empty icon: ${icon}`);
}
for (const og of ["og/default.png", "og/caseworker.png", "og/places.png"]) {
  const p = resolve(distDir, og);
  if (!existsSync(p)) {
    fail(`Missing OG image: ${og}`);
  } else {
    const bytes = statSync(p).size;
    if (bytes === 0 || bytes > MAX_OG_IMAGE_BYTES) {
      fail(`OG image ${og} size out of range (${bytes} bytes; max ${MAX_OG_IMAGE_BYTES})`);
    }
  }
}
const notFound = readDist("404.html");
if (notFound) {
  if (!/name="robots"\s+content="noindex/i.test(notFound)) fail("404.html must include noindex robots meta");
  if (THIRD_PARTY_ASSET.test(notFound)) fail("404.html contains third-party asset reference");
  if (FORBIDDEN_COPY.test(stripTags(notFound).replace(/https?:\/\/\S+/g, ""))) fail("404.html contains forbidden copy");
}

// 3. Validate sitemap.xml
const sitemap = readDist("sitemap.xml");
const sitemapUrls = [];
if (sitemap) {
  const urlBlocks = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)];
  if (urlBlocks.length !== EXPECTED_ROUTE_COUNT) {
    fail(`sitemap.xml expected ${EXPECTED_ROUTE_COUNT} URLs (3 core + 1 methodology + 5 guides + 51 states), got ${urlBlocks.length}`);
  }
  const seen = new Set();
  for (const [, block] of urlBlocks) {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    const lastmod = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim();
    if (!loc) { fail("sitemap.xml entry missing <loc>"); continue; }
    let parsedLoc;
    try {
      parsedLoc = new URL(loc);
    } catch {
      fail(`sitemap.xml invalid URL: ${loc}`);
      continue;
    }
    if (parsedLoc.origin !== ORIGIN) fail(`sitemap.xml non-canonical origin: ${loc}`);
    if (/\.html$|\?/.test(loc)) fail(`sitemap.xml URL contains .html or query string: ${loc}`);
    if (seen.has(loc)) fail(`sitemap.xml duplicate URL: ${loc}`);
    seen.add(loc);
    if (!lastmod || !/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) fail(`sitemap.xml invalid <lastmod> on ${loc}: ${lastmod}`);
    sitemapUrls.push(loc);
  }
}

// 4. Validate every canonical route
const titles = new Map();
const descriptions = new Map();

for (const url of sitemapUrls) {
  const rel = distPathForPathname(new URL(url).pathname);
  const html = readDist(rel);
  if (!html) continue;

  // No third-party script/stylesheet/img/iframe references
  if (THIRD_PARTY_ASSET.test(html)) {
    fail(`${rel}: contains third-party asset reference`);
  }

  // Single <title>
  const titleMatches = [...html.matchAll(/<title>([^<]*)<\/title>/gi)];
  if (titleMatches.length !== 1) fail(`${rel}: expected 1 <title>, found ${titleMatches.length}`);
  const title = decodeEntities((titleMatches[0]?.[1] ?? "").trim());
  if (!title) fail(`${rel}: missing <title>`);
  if (title.length > MAX_TITLE_LEN) fail(`${rel}: <title> too long (${title.length} > ${MAX_TITLE_LEN}): ${title}`);
  if (titles.has(title)) fail(`${rel}: duplicate <title> with ${titles.get(title)}: ${title}`);
  titles.set(title, rel);

  // Single meta description
  const metaTags = [...html.matchAll(/<meta\b[^>]+>/gi)].map(m => m[0]);
  const descTags = metaTags.filter(t => extractAttr(t, "name")?.toLowerCase() === "description");
  if (descTags.length !== 1) fail(`${rel}: expected 1 meta description, found ${descTags.length}`);
  const desc = decodeEntities(descTags[0] ? (extractAttr(descTags[0], "content") ?? "").trim() : "");
  if (!desc) fail(`${rel}: missing meta description`);
  if (desc.length > MAX_DESC_LEN) fail(`${rel}: meta description too long (${desc.length} > ${MAX_DESC_LEN})`);
  if (descriptions.has(desc)) fail(`${rel}: duplicate meta description with ${descriptions.get(desc)}`);
  descriptions.set(desc, rel);

  // Single canonical + verify stylesheets exist in dist
  const linkTags = [...html.matchAll(/<link\b[^>]+>/gi)].map(m => m[0]);
  const canonTags = linkTags.filter(t => (extractAttr(t, "rel") ?? "").toLowerCase().split(/\s+/).includes("canonical"));
  if (canonTags.length !== 1) fail(`${rel}: expected 1 canonical link, found ${canonTags.length}`);
  const canon = canonTags[0] ? extractAttr(canonTags[0], "href") : null;
  if (canon !== url) fail(`${rel}: canonical mismatch (expected ${url}, got ${canon})`);

  for (const tag of linkTags) {
    const relVal = (extractAttr(tag, "rel") ?? "").toLowerCase();
    const href = extractAttr(tag, "href");
    if (relVal.includes("stylesheet") && href?.startsWith("/")) {
      if (!existsSync(resolve(distDir, href.replace(/^\//, "")))) {
        fail(`${rel}: stylesheet target missing in dist: ${href}`);
      }
    }
  }

  // Robots
  const robotsTag = metaTags.find(t => extractAttr(t, "name")?.toLowerCase() === "robots");
  const robotsVal = robotsTag ? extractAttr(robotsTag, "content") : "";
  if (!robotsVal || !robotsVal.includes("index")) fail(`${rel}: missing index robots meta`);

  // Open Graph + Twitter
  const og = Object.fromEntries(
    metaTags
      .map(t => [extractAttr(t, "property")?.toLowerCase(), extractAttr(t, "content")])
      .filter(([k]) => k?.startsWith("og:")),
  );
  for (const reqOg of ["og:title", "og:description", "og:url", "og:image", "og:image:width", "og:image:height", "og:image:alt"]) {
    if (!og[reqOg]) fail(`${rel}: missing ${reqOg}`);
  }
  if (og["og:url"] !== url) fail(`${rel}: og:url mismatch (${og["og:url"]} !== ${url})`);
  if (og["og:image"]?.startsWith(`${ORIGIN}/`)) {
    const imgRel = og["og:image"].slice(ORIGIN.length + 1);
    if (!existsSync(resolve(distDir, imgRel))) fail(`${rel}: og:image file missing in dist: ${imgRel}`);
  } else {
    fail(`${rel}: og:image must use canonical origin (${og["og:image"]})`);
  }

  const tw = Object.fromEntries(
    metaTags
      .map(t => [extractAttr(t, "name")?.toLowerCase(), extractAttr(t, "content")])
      .filter(([k]) => k?.startsWith("twitter:")),
  );
  for (const reqTw of ["twitter:card", "twitter:title", "twitter:description", "twitter:url", "twitter:image", "twitter:image:alt"]) {
    if (!tw[reqTw]) fail(`${rel}: missing ${reqTw}`);
  }
  if (tw["twitter:url"] !== url) fail(`${rel}: twitter:url mismatch (${tw["twitter:url"]} !== ${url})`);

  // JSON-LD @graph
  const ldMatches = [...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  if (ldMatches.length === 0) {
    fail(`${rel}: missing JSON-LD`);
  } else {
    const types = new Set();
    for (const [, raw] of ldMatches) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed["@context"] !== "https://schema.org") fail(`${rel}: invalid JSON-LD @context`);
        const nodes = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
        for (const n of nodes) {
          if (n?.["@type"]) types.add(String(n["@type"]));
        }
      } catch (e) {
        fail(`${rel}: invalid JSON-LD JSON (${e.message})`);
      }
    }
    for (const reqType of ["Organization", "WebSite", "FAQPage"]) {
      if (!types.has(reqType)) fail(`${rel}: JSON-LD missing @type ${reqType}`);
    }
    if ((rel === "index.html" || rel === "caseworker.html") && !types.has("WebApplication")) {
      fail(`${rel}: JSON-LD missing @type WebApplication`);
    }
    if ((rel === "places.html" || rel === "methodology.html" || rel.startsWith("places/")) && !types.has("Dataset")) {
      fail(`${rel}: JSON-LD missing @type Dataset`);
    }
    if (rel === "methodology.html" && !types.has("AboutPage")) {
      fail(`${rel}: JSON-LD missing @type AboutPage`);
    }
    if (rel.startsWith("guides/") && !types.has("Article")) {
      fail(`${rel}: JSON-LD missing @type Article`);
    }
  }

  // Internal <a href="/..."> links resolve in dist
  const bodyHtml = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? "";
  for (const [, href] of bodyHtml.matchAll(/<a\b[^>]+href="(\/[^"#?]*)"/gi)) {
    const targetRel = distPathForPathname(href);
    if (!existsSync(resolve(distDir, targetRel))) {
      fail(`${rel}: broken internal link ${href} (missing dist/${targetRel})`);
    }
  }

  // Visible text word count + plain-copy + quality gates
  const visible = stripTags(bodyHtml);
  const words = visible ? visible.split(/\s+/).length : 0;
  if (words < MIN_WORDS) fail(`${rel}: too few visible raw HTML words (${words} < ${MIN_WORDS})`);
  const visibleNoUrls = visible.replace(/https?:\/\/\S+/g, "");
  if (FORBIDDEN_COPY.test(visibleNoUrls)) {
    const hit = visibleNoUrls.match(FORBIDDEN_COPY)?.[0];
    fail(`${rel}: forbidden copy in body (${JSON.stringify(hit)})`);
  }
  if (FORBIDDEN_COPY.test(title) || FORBIDDEN_COPY.test(desc)) {
    fail(`${rel}: forbidden copy in title or meta description`);
  }
  if (DUP_PROGRAM_STUTTER.test(visibleNoUrls)) {
    fail(`${rel}: duplicate Medicaid/CHIP brand stutter (${JSON.stringify(visibleNoUrls.match(DUP_PROGRAM_STUTTER)?.[0])})`);
  }
  if (GRAMMAR_DEFECT.test(visibleNoUrls)) {
    fail(`${rel}: grammar defect (${JSON.stringify(visibleNoUrls.match(GRAMMAR_DEFECT)?.[0])})`);
  }
  if (BROKEN_TEMPLATE_TOKEN.test(visibleNoUrls)) {
    fail(`${rel}: broken template token (${JSON.stringify(visibleNoUrls.match(BROKEN_TEMPLATE_TOKEN)?.[0])})`);
  }

  // State-page accuracy & wife-lens assumption-honesty gates (51 jurisdictions)
  if (rel.startsWith("places/")) {
    if (!/\$\d[\d,]*\/mo/.test(visibleNoUrls)) fail(`${rel}: missing HUD monthly rent ($X,XXX/mo)`);
    if (!/\$\d+\/hr/.test(visibleNoUrls)) fail(`${rel}: missing hourly pay figure ($XX/hr)`);
    if (!/no child care voucher/i.test(visibleNoUrls)) fail(`${rel}: missing unassisted (no child care voucher) row`);
    if (!/100% to 200% of the 2026 federal poverty line/i.test(visibleNoUrls)) {
      fail(`${rel}: missing explicit 100% to 200% federal poverty line explanation`);
    }
    if (!/\$15,080\/yr/.test(visibleNoUrls)) {
      fail(`${rel}: missing explicit $15,080/yr baseline spouse disclosure for married row`);
    }
    // Check table row consistency: "No sharp cliff" must pair with "None", never "Above modeled range" or a dollar exit
    for (const [, rowHtml] of bodyHtml.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
      if (rowHtml.includes("No sharp cliff")) {
        const tds = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => stripTags(m[1]));
        const exitCell = tds.at(-1) ?? "";
        if (exitCell !== "None") {
          fail(`${rel}: "No sharp cliff" row has inconsistent exit cell (${JSON.stringify(exitCell)})`);
        }
      }
    }
    // Balance-billing accuracy: CA must state gap included; CO must state prohibited/copay only
    if (rel === "places/california.html" && !/includes any gap above the cap/i.test(visibleNoUrls)) {
      fail(`${rel}: California must state model includes balance-billing gap above reimbursement cap`);
    }
    if (rel === "places/colorado.html" && !/counts only the published copay/i.test(visibleNoUrls)) {
      fail(`${rel}: Colorado must state model counts only the published copay while help lasts`);
    }
    if (rel === "places/district-of-columbia.html") {
      if (/\bstate (?:site|credits|agency|median income)\b/i.test(visibleNoUrls)) {
        fail(`${rel}: calls Washington, DC a "state" (${visibleNoUrls.match(/\bstate (?:site|credits|agency|median income)\b/i)?.[0]})`);
      }
      if (!/Healthy DC Plan/i.test(visibleNoUrls)) fail(`${rel}: missing Healthy DC Plan Basic Health Program`);
    }
    if (rel === "places/colorado.html" && !/Colorado-checked reporting rules/i.test(visibleNoUrls)) {
      fail(`${rel}: missing Colorado-checked reporting rules attribution`);
    }
    if ((rel === "places/texas.html" || rel === "places/kansas.html") && !/has not expanded adult Medicaid/i.test(visibleNoUrls)) {
      fail(`${rel}: non-expansion state must state it has not expanded adult Medicaid`);
    }
    if (rel === "places/wisconsin.html" && !/100% of the federal poverty line/i.test(visibleNoUrls)) {
      fail(`${rel}: Wisconsin must state its 100% FPL BadgerCare Plus adult coverage`);
    }
    if (rel === "places/new-york.html") {
      if (!/150% of the federal poverty line/i.test(visibleNoUrls)) fail(`${rel}: NY must state 150% FPL earned SNAP limit`);
      if (!/Essential Plan/i.test(visibleNoUrls)) fail(`${rel}: NY must name Essential Plan`);
    }
    if (rel === "places/louisiana.html" && /near \$7\/hr \(\$14,000\/yr\)/i.test(visibleNoUrls)) {
      fail(`${rel}: Louisiana still surfaces sub-minimum-wage $7/hr transient CCDF oscillation`);
    }
    if (rel === "places/oklahoma.html" && /near \$6\/hr \(\$13,000\/yr\)/i.test(visibleNoUrls)) {
      fail(`${rel}: Oklahoma still surfaces sub-minimum-wage $6/hr transient CCDF oscillation`);
    }
    if (rel === "places/west-virginia.html" && !/entry limit/i.test(visibleNoUrls)) {
      fail(`${rel}: West Virginia missing entry-limit warning`);
    }
    if (rel === "places/north-carolina.html" && !/entry limit/i.test(visibleNoUrls)) {
      fail(`${rel}: North Carolina missing entry-limit warning`);
    }
  }
  if (rel === "guides/medicaid-to-aca-and-chip.html") {
    if (!/\b9 states\b/i.test(visibleNoUrls)) fail(`${rel}: must list all 9 adult coverage-gap states`);
    if (!/Job offers a health plan/i.test(visibleNoUrls)) fail(`${rel}: must use exact checkbox label "Job offers a health plan"`);
  }

  // Heading hierarchy (exactly 1 <h1>, zero skipped heading levels)
  const headingLevels = [...bodyHtml.matchAll(/<h([1-6])\b/gi)].map(m => Number(m[1]));
  const h1Count = headingLevels.filter(l => l === 1).length;
  if (h1Count !== 1) fail(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);
  if (headingLevels[0] !== 1) fail(`${rel}: first heading must be <h1>, found <h${headingLevels[0]}>`);
  for (let i = 1; i < headingLevels.length; i++) {
    if (headingLevels[i] > headingLevels[i - 1] + 1) {
      fail(`${rel}: skipped heading level h${headingLevels[i - 1]} -> h${headingLevels[i]}`);
    }
  }
}

// 5. Validate llms.txt exists and every cited benefitsmeter.org URL resolves in dist
const llms = readDist("llms.txt");
if (llms) {
  const cited = [...llms.matchAll(/https:\/\/benefitsmeter\.org[^\s)]+/g)].map(m => m[0].replace(/[.,;]+$/, ""));
  if (cited.length < EXPECTED_ROUTE_COUNT) {
    fail(`llms.txt expected at least ${EXPECTED_ROUTE_COUNT} benefitsmeter.org URLs, got ${cited.length}`);
  }
  for (const u of new Set(cited)) {
    const rel = distPathForPathname(new URL(u).pathname);
    if (!existsSync(resolve(distDir, rel))) fail(`llms.txt cites missing dist route: ${u} (${rel})`);
  }
  const llmsNoUrls = llms.replace(/https?:\/\/\S+/g, "");
  if (FORBIDDEN_COPY.test(llmsNoUrls)) {
    fail(`llms.txt contains forbidden copy: ${llmsNoUrls.match(FORBIDDEN_COPY)?.[0]}`);
  }
  if (GRAMMAR_DEFECT.test(llmsNoUrls) || BROKEN_TEMPLATE_TOKEN.test(llmsNoUrls)) {
    fail(`llms.txt contains grammar defect or broken template token`);
  }
}

if (errors.length > 0) {
  console.error(`SEO check FAILED with ${errors.length} issue(s):`);
  for (const err of errors.slice(0, 40)) console.error(`  - ${err}`);
  if (errors.length > 40) console.error(`  ... and ${errors.length - 40} more`);
  process.exit(1);
}

console.log(`SEO check PASSED: ${sitemapUrls.length} canonical routes, 404.html, robots.txt, sitemap.xml, llms.txt, favicons, OG/Twitter cards, JSON-LD, internal links, headings, wife-lens accuracy, and plain-copy checks all green.`);
