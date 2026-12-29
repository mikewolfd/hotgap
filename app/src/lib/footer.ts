import type { SummaryJson } from "@hotgap/core";
import { catalog, fill } from "./copy.js";
import { h } from "./dom.js";
import { dateWords, dayWords } from "./format.js";

/** The repository and its issue tracker (package.json `repository.url` and `bugs.url`). */
export const REPOSITORY_URL = "https://github.com/mikewolfd/hotgap";
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

export interface Footer {
  element: HTMLElement;
  /** Fill (or clear) the run line from the sweep's summary. */
  setSummary(summary: SummaryJson | null): void;
}

export interface BmFooterContent {
  label: string;
  scope: string;
  privacy: string;
  estimate: string;
  rules: string | null;
  openSource: string;
  links: { text: string; href: string }[];
}

function bmRulesLine(summary: SummaryJson | null): string | null {
  if (!summary) return null;
  const F = catalog.bm.footer;
  const { generated } = summary;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(generated) ? dayWords(generated) : dateWords(generated);
  const version = summary.model?.version;
  return version ? fill(F.rules, { date, version }) : fill(F.rulesUnversioned, { date });
}

export function bmFooterContent(summary: SummaryJson | null): BmFooterContent {
  const F = catalog.bm.footer;
  return {
    label: F.label,
    scope: F.scope,
    privacy: F.privacy,
    estimate: F.estimate,
    rules: bmRulesLine(summary),
    openSource: F.openSource,
    links: [{ text: F.code, href: REPOSITORY_URL }, { text: F.issues, href: ISSUES_URL }],
  };
}

/** Keep the disclosures visible even if the sweep summary never arrives. */
export function mountBmFooter(summary: SummaryJson | Promise<SummaryJson | null> | null = null, parent: HTMLElement = document.body): Footer {
  const c = bmFooterContent(null);
  const rules = h("p", { hidden: true });
  const setSummary = (s: SummaryJson | null): void => {
    const line = bmRulesLine(s);
    rules.textContent = line ?? "";
    rules.hidden = line === null;
  };
  const element = h("footer", { class: "bm-footer", "data-bm-no-print": "", "aria-label": c.label },
    h("p", {}, h("strong", {}, c.label), " ", c.scope),
    h("p", {}, c.privacy), h("p", {}, c.estimate), rules, h("p", {}, c.openSource),
    ...c.links.map(link => h("a", { href: link.href, rel: "noopener" }, link.text)));
  parent.append(element);
  if (summary instanceof Promise) void summary.then(setSummary, () => undefined);
  else setSummary(summary);
  return { element, setSummary };
}
