// Household answers travel only between the calculator and helper. The state
// comparison has its own navigation, with a blank link back to the calculator.
import { catalog, withLang } from "./copy.js";
import { h } from "./dom.js";

export type Page = "citizen" | "places" | "caseworker";

const PATH: Record<Page, string> = { citizen: "/", places: "/places", caseworker: "/caseworker" };

/** A page's address, `params` as its query and the active language carried. */
export function pageHref(page: Page, params = new URLSearchParams()): string {
  const q = withLang(params).toString();
  return PATH[page] + (q ? `?${q}` : "");
}

export function bmWordmark(href = pageHref("citizen")): HTMLElement {
  const { name, tagline } = catalog.bm.brand;
  return h("a", { class: "bm-wordmark", href },
    h("span", {}, name, " ", h("span", { class: "bm-wordmark__tagline" }, tagline)));
}

export function siteNav(current: Page, opts: { householdParams?: URLSearchParams } = {}): HTMLElement {
  const N = catalog.bm.nav;
  const link = (page: Page, text: string, params?: URLSearchParams) =>
    h("a", {
      class: "bm-button bm-button--text",
      href: pageHref(page, new URLSearchParams(params)),
      "aria-current": page === current ? "page" : undefined,
    }, text);
  const attrs = { class: "bm-row", "data-bm-nav": "", "data-bm-no-print": "", "aria-label": N.label };
  if (current === "places") {
    return h("nav", attrs, link("places", N.byState), link("citizen", N.tryWithYourPay));
  }
  return h("nav", attrs,
    link("citizen", N.forMe, opts.householdParams),
    link("caseworker", N.helpingSomeone, opts.householdParams));
}
