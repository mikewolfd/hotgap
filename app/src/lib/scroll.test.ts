import { afterEach, expect, test, vi } from "vitest";
import { watchScrollEdges } from "./scroll.js";

afterEach(() => vi.unstubAllGlobals());

test("legacy scrollers, tables and pill rows track both edges, including after insertion and disclosure", () => {
  class Scroller extends EventTarget {
    readonly children: Scroller[] = [];
    readonly attributes = new Set<string>();
    clientWidth = 100;
    scrollWidth = 200;
    scrollLeft = 0;
    constructor(readonly selector: string) { super(); }
    toggleAttribute(key: string, on: boolean) {
      if (on) this.attributes.add(key);
      else this.attributes.delete(key);
    }
    querySelectorAll(selector: string) {
      return this.children.filter(child => selector.split(/,\s*/).includes(child.selector));
    }
  }
  const body = new Scroller("body");
  const legacy = new Scroller(".hg-scroll-x"), table = new Scroller(".bm-table-scroll");
  const pills = new Scroller(".bm-pill-row"), unrelated = new Scroller(".other");
  body.children.push(legacy, table, unrelated);
  let rescan: () => void;
  vi.stubGlobal("document", { body, addEventListener: body.addEventListener.bind(body) });
  vi.stubGlobal("HTMLElement", Scroller);
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.stubGlobal("MutationObserver", class {
    constructor(readonly update: () => void) {}
    observe(target: Scroller) { if (target === body) rescan = this.update; }
  });

  watchScrollEdges();
  expect(unrelated.attributes.size).toBe(0);
  body.children.push(pills);
  rescan!();
  const start = "data-overflow-start", end = "data-overflow-end";
  for (const el of [legacy, table, pills]) {
    expect(el.attributes).toEqual(new Set([end]));
    el.scrollLeft = 50;
    el.dispatchEvent(new Event("scroll"));
    expect(el.attributes).toEqual(new Set([start, end]));
    el.scrollLeft = 100;
    el.dispatchEvent(new Event("scroll"));
    expect(el.attributes).toEqual(new Set([start]));
    el.scrollWidth = el.clientWidth;
  }
  body.dispatchEvent(new Event("toggle"));
  for (const el of [legacy, table, pills]) expect(el.attributes.size).toBe(0);
});
