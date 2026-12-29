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

/** The wordmark as a link home. */
export const wordmark = (text: string, cls = "hg-wordmark"): HTMLElement =>
  h("a", { class: cls, href: pageHref("citizen") }, text);

export function bmWordmark(href = pageHref("citizen")): HTMLElement {
  const { name, tagline } = catalog.bm.brand;
  return h("a", { class: "bm-wordmark", href },
    h("span", {}, name, " ", h("span", { class: "bm-wordmark__tagline" }, tagline)));
}

export interface SiteNavOptions {
  /** Only legacy navigation can opt back into a third link. */
  includePlaces?: boolean;
  householdParams?: URLSearchParams;
  style?: "bm" | "hg";
}

export function siteNav(current: Page, opts: SiteNavOptions = { style: "hg" }): HTMLElement {
  // Existing one-argument calls keep the legacy appearance. New callers can
  // pass just householdParams to get the Benefits Meter navigation.
  const bm = opts.style !== "hg";
  const includePlaces = opts.includePlaces ?? current === "places";
  const N = catalog.bm.nav;
  const legacy = catalog.shared.nav;
  const link = (page: Page, text: string, params?: URLSearchParams) =>
    h("a", {
      class: bm ? "bm-button bm-button--text" : undefined,
      href: pageHref(page, new URLSearchParams(params)),
      "aria-current": page === current ? "page" : undefined,
    }, text);
  const attrs = bm
    ? { class: "bm-row", "data-bm-nav": "", "data-bm-no-print": "", "aria-label": N.label }
    : { class: "hg-nav hg-no-print", "aria-label": legacy.label };
  if (current === "places") {
    return h("nav", attrs, link("places", N.byState), link("citizen", N.tryWithYourPay));
  }
  return h("nav", attrs,
    link("citizen", bm ? N.forMe : legacy.citizen, opts.householdParams),
    !bm && includePlaces && link("places", legacy.places),
    link("caseworker", bm ? N.helpingSomeone : legacy.caseworker, opts.householdParams));
}
