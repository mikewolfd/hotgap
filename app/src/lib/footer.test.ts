import { readFileSync } from "node:fs";
import type { SummaryJson } from "@hotgap/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import { bmFooterContent, footerContent, ISSUES_URL, mountBmFooter, REPOSITORY_URL } from "./footer.js";

const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { license: string; repository: { url: string }; bugs: { url: string } };

describe("the site footer (marketing review M8)", () => {
  test("says who HotGap is from the repository's own record: open source, its licence, its code and its issues", () => {
    const c = footerContent(null);
    expect(c.about).toBe("HotGap is an open-source tool (AGPL-3.0 license) that shows what happens to a family's money when its pay goes up.");
    expect(pkg.license).toBe("AGPL-3.0-only");
    expect(c.links).toEqual([
      { text: "See the code", href: REPOSITORY_URL },
      { text: "Report a problem or ask a question", href: ISSUES_URL },
    ]);
    expect(REPOSITORY_URL).toBe(pkg.repository.url);
    expect(ISSUES_URL).toBe(pkg.bugs.url);
  });
  test("repeats the privacy promise word for word", () => {
    expect(footerContent(null).privacy).toBe("We don't save what you type. No sign up, no tracking.");
  });
  test("names the run and its model only when the page has the sweep's summary", () => {
    expect(footerContent(null).run).toBeNull();
    const summary = { generated: "2026-09-24T15:08:33.246Z", model: { endpoint: "engine", version: "2.6.10" } } as unknown as SummaryJson;
    expect(footerContent(summary).run).toBe("Data updated Sep 24, 2026, with policyengine-us 2.6.10.");
  });
});

describe("The Benefits Meter footer", () => {
  const summary: SummaryJson = {
    generated: "2026-09-24T15:08:33.246Z", year: "2026", archetypes: [], states: {},
    model: { endpoint: "engine", version: "2.294.0" },
  };

  afterEach(() => vi.unstubAllGlobals());

  test("explains scope, privacy, estimates and open source without a summary", () => {
    const c = bmFooterContent(null);
    expect(c.label).toBe("About The Benefits Meter");
    expect(c.scope).toContain("Not yet for Medicare, SSI or aging services.");
    expect(c.privacy).toBe("We don't save what you type. No sign up, no tracking.");
    expect(c.estimate).toBe("These are estimates from public rules, not a decision from any agency.");
    expect(c.openSource).toContain("AGPL-3.0");
    expect(c.links).toEqual([
      { text: "See the code", href: pkg.repository.url },
      { text: "Report a problem or ask a question", href: pkg.bugs.url },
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
    footer.setSummary(null);
    expect(rules).toMatchObject({ hidden: true, textContent: "" });
    expect(body.append).toHaveBeenCalledTimes(1);
  });
});
