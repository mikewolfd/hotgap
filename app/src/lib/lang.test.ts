import { afterEach, describe, expect, test, vi } from "vitest";
import { languageSwitch, SPANISH_PUBLIC_READY } from "./lang.js";

vi.mock("./dom.js", () => ({
  h: (tag: string, attrs: object, ...children: unknown[]) => ({ tag, ...attrs, children }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("language switch", () => {
  const bmAttrs = { class: "bm-row", "data-bm-lang": "", "data-bm-no-print": "" };

  test("the public calculator hides the draft switch while legacy and preview links keep the page state", () => {
    vi.stubGlobal("location", { search: "?pay=20&pin=21&pin=22", hash: "#receipt" });
    expect(SPANISH_PUBLIC_READY).toBe(false);
    expect(languageSwitch({ style: "bm" })).toMatchObject({ ...bmAttrs, hidden: true, children: [] });
    const spanish = { tag: "a", lang: "es-US", hreflang: "es-US", href: "?pay=20&pin=21&pin=22&lang=es-US#receipt", children: ["Español"] };
    expect(languageSwitch()).toMatchObject({ class: "hg-lang hg-no-print", children: [spanish] });
    expect(languageSwitch({ style: "bm", showDraftLocales: true })).toMatchObject({
      ...bmAttrs, hidden: false, children: [{ ...spanish, class: "bm-button bm-button--text" }],
    });
  });

  test.each(["es-US", "qps-ploc"])("a direct %s link always offers a return to English", async tag => {
    vi.resetModules();
    vi.stubGlobal("location", { search: `?lang=${tag}&state=CT`, hash: "#help" });
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("navigator", { languages: [] });
    const page = await import("./lang.js");
    expect(document.documentElement.lang).toBe(tag);
    expect(page.languageSwitch({ style: "bm" })).toMatchObject({
      ...bmAttrs, hidden: false,
      children: [{ tag: "a", lang: "en", hreflang: "en", href: "?lang=en&state=CT#help", class: "bm-button bm-button--text", children: ["English"] }],
    });
  });
});
