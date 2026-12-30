import type { SummaryJson } from "@hotgap/core";
import { catalog, fill } from "./copy.js";
import { h } from "./dom.js";
import { dateWords, dayWords } from "./format.js";
import { pageHref, type Page } from "./nav.js";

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
