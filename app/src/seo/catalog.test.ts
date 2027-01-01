import { STATE_CODES } from "@hotgap/core";
import { describe, expect, test } from "vitest";
import {
  ALL_STATE_ENTRIES,
  CANONICAL_ORIGIN,
  canonicalUrl,
  CORE_SEO_PAGES,
  FORBIDDEN_SEO_COPY,
  GUIDE_ENTRIES,
  STATE_NEIGHBORS,
  stateCodeFromSlug,
  statePagePath,
  stateSlug,
} from "./catalog.js";
import en from "../i18n/en.json" with { type: "json" };

describe("SEO catalog & state slugs", () => {
  test("every US state and DC maps cleanly to a unique lowercase slug and round-trips", () => {
    expect(ALL_STATE_ENTRIES).toHaveLength(51);
    const slugs = new Set<string>();
    for (const code of STATE_CODES) {
      const slug = stateSlug(code);
      expect(slug, code).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(slugs.has(slug), `duplicate slug ${slug}`).toBe(false);
      slugs.add(slug);
      expect(stateCodeFromSlug(slug)).toBe(code);
      expect(statePagePath(code)).toBe(`/places/${slug}`);
    }
    expect(stateSlug("CA")).toBe("california");
    expect(stateSlug("DC")).toBe("district-of-columbia");
    expect(stateSlug("NY")).toBe("new-york");
    expect(stateCodeFromSlug("not-a-state")).toBeNull();
  });

  test("canonicalUrl uses https://benefitsmeter.org with clean paths", () => {
    expect(canonicalUrl("/")).toBe(`${CANONICAL_ORIGIN}/`);
    expect(canonicalUrl("/caseworker")).toBe(`${CANONICAL_ORIGIN}/caseworker`);
    expect(canonicalUrl("/places/california")).toBe(`${CANONICAL_ORIGIN}/places/california`);
  });

  test("every state has at least 6 valid peer neighbors and zero self-links", () => {
    const valid = new Set(STATE_CODES);
    for (const code of STATE_CODES) {
      const peers = STATE_NEIGHBORS[code];
      expect(peers, code).toBeDefined();
      expect(peers.length, code).toBeGreaterThanOrEqual(6);
      expect(peers.includes(code), `${code} self-neighbor`).toBe(false);
      expect(new Set(peers).size, `${code} dup neighbors`).toBe(peers.length);
      for (const peer of peers) expect(valid.has(peer), `${code} -> ${peer}`).toBe(true);
    }
  });

  test("core page metadata stays within length caps and obeys plain-language copy rules", () => {
    expect(CORE_SEO_PAGES).toHaveLength(3);
    const titles = new Set<string>();
    const descs = new Set<string>();
    for (const page of CORE_SEO_PAGES) {
      expect(page.title.length, page.id).toBeLessThanOrEqual(65);
      expect(page.description.length, page.id).toBeLessThanOrEqual(165);
      expect(titles.has(page.title)).toBe(false);
      expect(descs.has(page.description)).toBe(false);
      titles.add(page.title);
      descs.add(page.description);
      for (const text of [page.title, page.description, page.h1, page.lead, page.ogImageAlt, ...page.faqs.flatMap(f => [f.question, f.answer])]) {
        expect(text.replace(/https?:\/\/\S+/g, ""), page.id).not.toMatch(FORBIDDEN_SEO_COPY);
      }
    }
  });

  test("methodology and decision guides have unique metadata, clean paths, and valid i18n keys", () => {
    expect(GUIDE_ENTRIES).toHaveLength(6);
    const paths = new Set<string>();
    const files = new Set<string>();
    const titles = new Set<string>(CORE_SEO_PAGES.map(p => p.title));
    const descs = new Set<string>(CORE_SEO_PAGES.map(p => p.description));
    for (const guide of GUIDE_ENTRIES) {
      expect(guide.path).toMatch(/^\/(?:methodology|guides\/[a-z0-9-]+)$/);
      expect(guide.file).toMatch(/^(?:methodology|guides\/[a-z0-9-]+)\.html$/);
      expect(paths.has(guide.path)).toBe(false);
      expect(files.has(guide.file)).toBe(false);
      expect(titles.has(guide.title)).toBe(false);
      expect(descs.has(guide.description)).toBe(false);
      paths.add(guide.path);
      files.add(guide.file);
      titles.add(guide.title);
      descs.add(guide.description);
      expect(guide.title.length, guide.id).toBeLessThanOrEqual(65);
      expect(guide.description.length, guide.id).toBeLessThanOrEqual(165);
      expect(en.bm.seo[guide.navLabelKey], guide.navLabelKey).toBeTruthy();
      for (const text of [guide.title, guide.description, guide.h1, guide.ogImageAlt]) {
        expect(text, guide.id).not.toMatch(FORBIDDEN_SEO_COPY);
      }
    }
  });
});
