import { afterEach, describe, expect, test, vi } from "vitest";
import { bmWordmark, siteNav } from "./nav.js";

// Inspect the elements passed to the shared DOM builder in the Node unit suite.
vi.mock("./dom.js", () => ({
  h: (tag: string, attrs: object, ...children: unknown[]) => ({ tag, ...attrs, children: children.filter(Boolean) }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("site navigation", () => {
  test.each(["citizen", "caseworker"] as const)("%s links only to the two household pages", current => {
    const householdParams = new URLSearchParams("state=CT&pay=18.25&pin=20&pin=22&lang=es-US");
    for (const opts of [{ style: "bm" }, { style: "bm", includePlaces: true }, { includePlaces: false }, {}] as const) {
      const nav = siteNav(current, { ...opts, householdParams });
      expect(nav).toMatchObject({
        tag: "nav", class: "bm-row", "data-bm-nav": "", "data-bm-no-print": "", "aria-label": "Who is this for?",
        children: [
          { tag: "a", class: "bm-button bm-button--text", href: "/?state=CT&pay=18.25&pin=20&pin=22", children: ["For me"], "aria-current": current === "citizen" ? "page" : undefined },
          { tag: "a", class: "bm-button bm-button--text", href: "/caseworker?state=CT&pay=18.25&pin=20&pin=22", children: ["Helping someone"], "aria-current": current === "caseworker" ? "page" : undefined },
        ],
      });
    }
    expect(householdParams.toString()).toBe("state=CT&pay=18.25&pin=20&pin=22&lang=es-US");
    expect(siteNav(current)).toMatchObject({
      class: "hg-nav hg-no-print", children: [{ href: "/" }, { href: "/caseworker" }],
    });
  });

  test("an explicit legacy link to the state page also leaves out household answers", () => {
    const householdParams = new URLSearchParams("pay=22");
    expect(siteNav("caseworker", { style: "hg", includePlaces: true, householdParams })).toMatchObject({
      children: [{ href: "/?pay=22" }, { href: "/places" }, { href: "/caseworker?pay=22" }],
    });
  });

  test("the state page never forwards answers or comparison settings in either style", () => {
    const householdParams = new URLSearchParams("state=CA&zip=90001&pay=22&kids=2&compare=23&pin=24&whatif=savings");
    for (const style of ["bm", "hg"] as const) {
      expect(siteNav("places", { style, householdParams })).toMatchObject({
        children: [
          { href: "/places", children: ["By state"], "aria-current": "page" },
          { href: "/", children: ["Try it with your pay"], "aria-current": undefined },
        ],
      });
    }
    expect(siteNav("places")).toMatchObject({ children: [{ href: "/places" }, { href: "/" }] });
  });

  test("the active language travels everywhere, personal answers only between household pages", async () => {
    vi.resetModules();
    vi.stubGlobal("location", { search: "?pay=15&lang=es-US" });
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("navigator", { languages: [] });
    const es = await import("./nav.js");
    const householdParams = new URLSearchParams("pay=15");
    expect(es.siteNav("places", { style: "bm", householdParams })).toMatchObject({
      class: "bm-row", "data-bm-nav": "", "data-bm-no-print": "",
      children: [{ href: "/places?lang=es-US" }, { href: "/?lang=es-US", children: ["Pruébalo con tu sueldo"] }],
    });
    expect(es.siteNav("citizen", { householdParams })).toMatchObject({
      children: [{ href: "/?pay=15&lang=es-US" }, { href: "/caseworker?pay=15&lang=es-US" }],
    });
    expect(es.bmWordmark()).toMatchObject({ href: "/?lang=es-US" });
  });

  test("wordmark links home by default and includes a distinct tagline", () => {
    expect(bmWordmark()).toMatchObject({
      tag: "a", class: "bm-wordmark", href: "/",
      children: [{ tag: "span", children: [
        "The Benefits Meter", " ", { class: "bm-wordmark__tagline", children: ["Run it before you say yes."] },
      ] }],
    });
    expect(bmWordmark("/caseworker")).toMatchObject({ href: "/caseworker" });
  });
});
