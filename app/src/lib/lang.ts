// Language names are autonyms: a reader always sees "English" in English.
// The language travels with the current page's answers, comparisons and view.
import { catalog, LANG_PARAM, LANGUAGES, languageName, locale } from "./copy.js";
import { h } from "./dom.js";

/** A native speaker must review the draft before we offer it publicly. */
export const SPANISH_PUBLIC_READY = false;

/** This page's address in another language: the search as it stands, `lang` set. */
export const langHref = (tag: string): string => {
  const q = new URLSearchParams(location.search);
  q.set(LANG_PARAM, tag);
  return `?${q}${location.hash}`;
};

export function languageSwitch(opts: { showDraftLocales?: boolean } = {}): HTMLElement {
  const active = locale();
  const showSpanish = SPANISH_PUBLIC_READY || opts.showDraftLocales;
  const links = LANGUAGES.filter(tag => tag !== active && (tag !== "es-US" || showSpanish));
  return h("nav", {
    class: "bm-row", "data-bm-lang": "", "data-bm-no-print": "",
    "aria-label": catalog.shared.language.label,
    hidden: links.length === 0,
  }, ...links.map(tag => h("a", {
    class: "bm-button bm-button--text",
    href: langHref(tag), lang: tag, hreflang: tag,
  }, languageName(tag))));
}
