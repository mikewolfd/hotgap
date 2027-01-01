import type { SummaryJson } from "@hotgap/core";
import { bmT, catalog, fill, locale } from "./copy.js";
import { h } from "./dom.js";
import { dateWords, dayWords } from "./format.js";
import { stateName } from "./names.js";
import { pageHref, type Page } from "./nav.js";
import { ALL_STATE_ENTRIES, GUIDE_ENTRIES } from "../seo/catalog.js";

/** The repository and its issue tracker (package.json `repository.url` and `bugs.url`). */
export const REPOSITORY_URL = "https://github.com/mikewolfd/hotgap";
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

export interface FooterRulesMeta {
  date: string;
  version: string | null;
}

export interface Footer {
  element: HTMLElement;
  /** Fill (or clear) the run line from the sweep's summary. */
  setSummary(summary: SummaryJson | null): void;
  /** Fill (or clear) the run line directly from live or offline rules metadata. */
  setRules(meta: FooterRulesMeta | null): void;
}

export interface BmFooterContent {
  label: string;
  scope: string;
  privacy: string;
  estimate: string;
  rules: string | null;
  openSource: string;
  links: { text: string; href: string; external?: boolean }[];
}

function bmRulesLineFromMeta(meta: FooterRulesMeta | null): string | null {
  if (!meta) return null;
  const F = catalog.bm.footer;
  const raw = meta.date;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? dayWords(raw)
    : raw.includes("T") ? dateWords(raw) : raw;
  return meta.version ? fill(F.rules, { date, version: meta.version }) : fill(F.rulesUnversioned, { date });
}

function bmRulesLine(summary: SummaryJson | null): string | null {
  return summary ? bmRulesLineFromMeta({ date: summary.generated, version: summary.model?.version ?? null }) : null;
}

export function bmFooterContent(summary: SummaryJson | null, page?: Page): BmFooterContent {
  const F = catalog.bm.footer;
  return {
    label: F.label,
    scope: F.scope,
    privacy: F.privacy,
    estimate: F.estimate,
    rules: bmRulesLine(summary),
    openSource: F.openSource,
    links: [
      ...(page === "places" ? [] : [{ text: catalog.bm.nav.byState, href: pageHref("places") }]),
      { text: F.code, href: REPOSITORY_URL, external: true },
      { text: F.issues, href: ISSUES_URL, external: true },
    ],
  };
}

/** Keep the disclosures visible even if the sweep summary never arrives. */
export function mountBmFooter(summary: SummaryJson | Promise<SummaryJson | null> | null = null, parent: HTMLElement = document.body, page?: Page): Footer {
  const c = bmFooterContent(null, page);
  const rules = h("p", { hidden: true });
  const setRules = (meta: FooterRulesMeta | null): void => {
    const line = bmRulesLineFromMeta(meta);
    rules.textContent = line ?? "";
    rules.hidden = line === null;
  };
  const setSummary = (s: SummaryJson | null): void => {
    setRules(s ? { date: s.generated, version: s.model?.version ?? null } : null);
  };
  const element = h("footer", { class: "bm-footer", "data-bm-no-print": "", "aria-label": c.label },
    h("p", {}, h("strong", {}, c.label), " ", c.scope),
    h("p", {}, c.privacy), h("p", {}, c.estimate), rules, h("p", {}, c.openSource),
    ...c.links.map(link => h("a", { href: link.href, ...(link.external ? { rel: "noopener" } : {}) }, link.text)));
  parent.append(element);
  if (summary instanceof Promise) void summary.then(setSummary, () => undefined);
  else setSummary(summary);
  return { element, setSummary, setRules };
}

function seoFaqPairs(page: Page): readonly { q: string; a: string }[] {
  const s = catalog.bm.seo;
  if (page === "caseworker") {
    return [
      { q: s.helperFaqQ1, a: s.helperFaqA1 },
      { q: s.helperFaqQ2, a: s.helperFaqA2 },
      { q: s.helperFaqQ3, a: s.helperFaqA3 },
      { q: s.helperFaqQ4, a: s.helperFaqA4 },
    ];
  }
  if (page === "places") {
    return [
      { q: s.placesFaqQ1, a: s.placesFaqA1 },
      { q: s.placesFaqQ2, a: s.placesFaqA2 },
      { q: s.placesFaqQ3, a: s.placesFaqA3 },
    ];
  }
  return [
    { q: s.citizenFaqQ1, a: s.citizenFaqA1 },
    { q: s.citizenFaqQ2, a: s.citizenFaqA2 },
    { q: s.citizenFaqQ3, a: s.citizenFaqA3 },
    { q: s.citizenFaqQ4, a: s.citizenFaqA4 },
    { q: s.citizenFaqQ5, a: s.citizenFaqA5 },
  ];
}

/**
 * Collapsed-by-default screen-only FAQ disclosure mounted above the footer inside a
 * padded landmark region so hydrated DOM stays in 1:1 parity with FAQPage JSON-LD
 * without heading jumps or print handout bloat.
 */
export function buildSeoFaqDisclosure(page: Page, currentLocale: string = locale()): HTMLElement {
  const s = catalog.bm.seo;
  const hrefLangAttr = currentLocale === "en" ? {} : { hreflang: "en" };
  const list = h("dl", { class: "seo-faq-list" },
    ...seoFaqPairs(page).flatMap(({ q, a }) => [h("dt", {}, q), h("dd", {}, a)]));
  const guides = h("nav", { class: "bm-row seo-dir-grid", "aria-label": s.guidesHeading },
    ...GUIDE_ENTRIES.map(g => h("a", { class: "bm-pill seo-dir-link", href: g.path, ...hrefLangAttr }, s[g.navLabelKey])));
  const title = bmT("seo.faqTitle");
  const details = h("details", {
    id: "common-questions",
    class: "bm-disclosure seo-hydrated-disclosure",
  },
  h("summary", { class: "bm-disclosure__summary" }, h("span", { class: "bm-disclosure__title" }, title)),
  h("div", { class: "bm-disclosure__body" }, list, guides));
  return h("section", { class: "seo-hydrated-wrap", "aria-label": title, "data-bm-no-print": "" }, details);
}

/** Collapsed-by-default 51-state directory mounted on /places linking all prerendered state pages. */
export function buildStateDirectoryDisclosure(currentLocale: string = locale()): HTMLElement {
  const hrefLangAttr = currentLocale === "en" ? {} : { hreflang: "en" };
  const links = ALL_STATE_ENTRIES.map(entry =>
    h("a", { class: "bm-pill seo-dir-link", href: entry.path, ...hrefLangAttr }, stateName(entry.code)),
  );
  const title = bmT("seo.stateDirectoryTitle");
  const details = h("details", {
    id: "state-pages-directory",
    class: "bm-disclosure seo-hydrated-disclosure",
  },
  h("summary", { class: "bm-disclosure__summary" }, h("span", { class: "bm-disclosure__title" }, title)),
  h("div", { class: "bm-disclosure__body" }, h("nav", { class: "bm-row seo-dir-grid", "aria-label": title }, ...links)));
  return h("section", { class: "seo-hydrated-wrap", "aria-label": title, "data-bm-no-print": "" }, details);
}
