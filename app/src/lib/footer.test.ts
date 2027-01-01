import { readFileSync } from "node:fs";
import type { SummaryJson } from "@hotgap/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  bmFooterContent,
  buildSeoFaqDisclosure,
  buildStateDirectoryDisclosure,
  ISSUES_URL,
  mountBmFooter,
  REPOSITORY_URL,
} from "./footer.js";

const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { license: string; repository: { url: string }; bugs: { url: string } };

describe("The Benefits Meter footer", () => {
  const summary: SummaryJson = {
    generated: "2026-09-24T15:08:33.246Z", year: "2026", archetypes: [], states: {},
    model: { endpoint: "engine", version: "2.294.0" },
  };

  afterEach(() => vi.unstubAllGlobals());

  test("explains scope, privacy, estimates and open source without a summary", () => {
    expect(REPOSITORY_URL).toBe(pkg.repository.url);
    expect(ISSUES_URL).toBe(pkg.bugs.url);
    expect(pkg.license).toBe("AGPL-3.0-only");
    const c = bmFooterContent(null);
    expect(c.label).toBe("About The Benefits Meter");
    expect(c.scope).toContain("Doesn't cover Medicare, SSI, SSDI, or Social Security retirement.");
    expect(c.privacy).toBe("We don't save what you type. No account, no cookies, no cross-site tracking.");
    expect(c.estimate).toBe("These are estimates from public rules, not a decision from any agency.");
    expect(c.openSource).toContain("AGPL-3.0");
    expect(c.links).toEqual([
      { text: "By state", href: "/places" },
      { text: "See the code", href: pkg.repository.url, external: true },
      { text: "Report a problem or ask a question", href: pkg.bugs.url, external: true },
    ]);
    expect(bmFooterContent(null, "places").links).toEqual([
      { text: "See the code", href: pkg.repository.url, external: true },
      { text: "Report a problem or ask a question", href: pkg.bugs.url, external: true },
    ]);
    expect(c.rules).toBeNull();
    expect(JSON.stringify(c)).not.toMatch(/HotGap|\u2014/);
  });

  test("reports only the version recorded in the summary", () => {
    expect(bmFooterContent(summary).rules).toBe("Rules as of Sep 24, 2026, from PolicyEngine US 2.294.0.");
    expect(bmFooterContent({ ...summary, generated: "2026-09-24" }).rules).toBe(bmFooterContent(summary).rules);
    for (const model of [undefined, { endpoint: "api", version: null }]) {
      expect(bmFooterContent({ ...summary, model }).rules).toBe("Rules as of Sep 24, 2026, from PolicyEngine US.");
    }
  });

  test("mounts once and fills or clears only the dated line as data arrives", async () => {
    const body = { append: vi.fn() };
    vi.stubGlobal("document", {
      body,
      createElement: (tag: string) => ({
        tag, children: [] as unknown[],
        setAttribute(key: string, value: string) { Object.assign(this, { [key]: key === "hidden" ? true : value }); },
        append(child: unknown) { this.children.push(child); },
      }),
    });
    const pending = Promise.resolve(summary);
    const footer = mountBmFooter(pending);
    expect(body.append).toHaveBeenCalledExactlyOnceWith(footer.element);
    const c = bmFooterContent(null);
    const rules = footer.element.children[3];
    expect(footer.element).toMatchObject({
      tag: "footer", class: "bm-footer", "data-bm-no-print": "", "aria-label": c.label,
      children: [
        { children: [{ children: [c.label] }, " ", c.scope] },
        { children: [c.privacy] }, { children: [c.estimate] }, { hidden: true }, { children: [c.openSource] },
        ...c.links.map(link => ({ tag: "a", href: link.href, children: [link.text] })),
      ],
    });
    await pending;
    expect(rules).toMatchObject({ hidden: false, textContent: bmFooterContent(summary).rules });
    footer.setRules({ date: "2026-12-29", version: "2.299.4" });
    expect(rules).toMatchObject({ hidden: false, textContent: "Rules as of Dec 29, 2026, from PolicyEngine US 2.299.4." });
    footer.setSummary(null);
    expect(rules).toMatchObject({ hidden: true, textContent: "" });
    expect(body.append).toHaveBeenCalledTimes(1);
  });

  test("buildSeoFaqDisclosure and buildStateDirectoryDisclosure use padded landmarks, design-system summaries, and hreflang on Spanish", () => {
    const makeEl = (tag: string) => {
      const el: Record<string, unknown> & { children: unknown[]; setAttribute: (k: string, v: string) => void; append: (...c: unknown[]) => void } = {
        tag,
        children: [],
        setAttribute(key: string, value: string) { el[key] = value; },
        append(...kids: unknown[]) { el.children.push(...kids); },
      };
      return el;
    };
    vi.stubGlobal("document", { createElement: makeEl, createTextNode: (t: string) => t });

    const faqEn = buildSeoFaqDisclosure("citizen", "en") as unknown as Record<string, unknown> & { children: Array<Record<string, unknown>> };
    expect(faqEn.tag).toBe("section");
    expect(faqEn.class).toBe("seo-hydrated-wrap");
    expect(faqEn["data-bm-no-print"]).toBe("");
    const detailsEn = faqEn.children[0] as Record<string, unknown> & { children: Array<Record<string, unknown>> };
    expect(detailsEn.id).toBe("common-questions");
    expect(detailsEn.children[0]).toMatchObject({ tag: "summary", class: "bm-disclosure__summary" });
    expect(detailsEn.children[1]).toMatchObject({ tag: "div", class: "bm-disclosure__body" });

    const dirEs = buildStateDirectoryDisclosure("es-US") as unknown as Record<string, unknown> & { children: Array<Record<string, unknown>> };
    const dirBody = (dirEs.children[0] as { children: Array<{ children: Array<{ children: Array<Record<string, unknown>> }> }> }).children[1]!;
    const firstStateLink = dirBody.children[0]!.children[0]!;
    expect(firstStateLink.hreflang).toBe("en");
    expect(String(firstStateLink.href)).toMatch(/^\/places\//);
  });
});
