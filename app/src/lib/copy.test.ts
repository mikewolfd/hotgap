import { IntlMessageFormat } from "intl-messageformat";
import { describe, expect, test } from "vitest";
import coreEn from "../../../core/src/messages/en.json";
import en from "../i18n/en.json";
import esUS from "../i18n/es-US.json";
import { bmCopy, bmT, catalog, fill, loadCatalog, parts, resolveLocale, supported, type Params } from "./copy.js";
import { pseudo } from "./pseudo.js";

type Nest = { [k: string]: string | string[] | Nest };
const leaves = (o: Nest | string | string[], path = ""): [string, string][] =>
  typeof o === "string" ? [[path, o]] : Array.isArray(o) ? o.map((s, i) => [`${path}[${i}]`, s] as [string, string]) : Object.entries(o).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));

// A one-word choice like "up {more}" is literal text, not an argument named
// "more". Read the parser's nodes so test values include only real arguments.
function inspectMessage(message: string, locale = "en") {
  const ast = new IntlMessageFormat(message, locale, undefined, { ignoreTag: true }).getAst();
  const params: Params = {};
  const selectors = new Set<string>();
  // Ignore translated text and word order, while retaining the arguments in each branch.
  function shape(nodes: typeof ast): string[] {
    const slots: string[] = [];
    for (const node of nodes) {
      if (node.type === 0) continue; // literal
      if (node.type === 7) { slots.push("#"); continue; }
      const name = node.value;
      params[name] ??= "v";
      if ("options" in node) {
        selectors.add(name);
        if (!node.options.other) throw new Error(`Missing other for ${name} in ${message}`);
        if ("pluralType" in node) params[name] = 2;
        const kind = "pluralType" in node ? `${node.pluralType}:${node.offset}` : "select";
        const branches = Object.entries(node.options).map(([key, branch]) => [key, shape(branch.value)]).sort();
        slots.push(JSON.stringify([name, kind, branches]));
      } else {
        slots.push(`${node.type}:${name}`);
      }
    }
    return slots.sort();
  }
  const structure = shape(ast);
  return { structure, params, args: Object.keys(params).sort(), selectors: [...selectors].sort() };
}

describe("the reader", () => {
  test("a plural message chooses its branch by the locale's rule, the count handed over raw", () => {
    expect(fill("{n, plural, one {# child} other {# children}}", { n: 1 })).toBe("1 child");
    expect(fill("{n, plural, one {# child} other {# children}}", { n: 3 })).toBe("3 children");
    expect(fill("{n, plural, =0 {none} one {one} other {{n} of them}}", { n: 0 })).toBe("none");
  });
  test("a number that is not a selector is text as it arrived, never regrouped", () => {
    expect(fill("Rules for {year}.", { year: 2026 })).toBe("Rules for 2026.");
  });
  test("throws on a missing argument, an unknown param, whatever branch holds it", () => {
    expect(() => fill("{n, plural, one {a} other {{state}}}", { n: 1 })).toThrow(/missing param \{state\}/);
    expect(() => fill("plain", { extra: 1 })).toThrow(/unknown param extra/);
  });
  test("parts() marks an argument up through a plural branch", () => {
    expect(parts("{n, plural, one {Paid {pay}.} other {Paid {pay}, {n} times.}}", { n: 2, pay: "$1" })).toEqual([
      { text: "Paid " }, { slot: "pay", text: "$1" }, { text: ", 2 times." },
    ]);
  });
});

describe("the locale", () => {
  test("resolves the URL first, then the remembered choice, then the browser, then English", () => {
    expect(resolveLocale("?lang=es-US", null, [])).toBe("es-US");
    expect(resolveLocale("?lang=es-MX", null, [])).toBe("es-US");
    expect(resolveLocale("?lang=qps-ploc", "es-US", [])).toBe("qps-ploc");
    expect(resolveLocale("?lang=xx", "es-US", [])).toBe("es-US");
    expect(resolveLocale("", null, ["fr", "es", "en"])).toBe("es-US");
    expect(resolveLocale("", null, ["fr"])).toBe("en");
    expect(supported("EN")).toBe("en");
  });
  test("the English catalog contains only bm, core and shared", () => {
    expect(Object.keys(catalog).sort()).toEqual(["bm", "core", "shared"]);
    expect(Object.keys(esUS.shared).sort()).toEqual(Object.keys(en.shared).sort());
    expect(catalog.bm.errors.tryAgain).toBe("Try again");
  });
  test("a translation is laid over English, so a message it lacks still renders", async () => {
    const es = await loadCatalog("es-US");
    expect(es.bm.errors.tryAgain).not.toBe("");
    for (const [path] of leaves(en as unknown as Nest)) {
      if (path.startsWith("_")) continue;
      const v = path.split(/[.[\]]+/).filter(Boolean).reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], es);
      expect(typeof v, path).toBe("string");
    }
  });
  test("es-US: every message parses as ICU and names the arguments and selectors its English does (a translator moved words, never slots)", async () => {
    const shape = (m: string) => {
      const { args, selectors } = inspectMessage(m, "es-US");
      return { args, selectors };
    };
    const es = await loadCatalog("es-US");
    const enAll = leaves({ ...(en as unknown as Nest), core: coreEn as unknown as Nest }).filter(([p]) => !p.startsWith("_") && !p.startsWith("core._"));
    let translated = 0;
    for (const [path, m] of enAll) {
      const v = path.split(/[.[\]]+/).filter(Boolean).reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], es) as string;
      expect(shape(v), path).toEqual(shape(m));
      if (v !== m) translated++;
    }
    // Nearly everything reads differently; what does not is a name, a figure or a symbol ("SNAP", "{from} → {to}").
    expect(translated / enAll.length).toBeGreaterThan(0.85);
  });
});

describe("the pseudo-locale", () => {
  test("accents, brackets and lengthens every English message and keeps its arguments", () => {
    const messages = leaves(en as unknown as Nest).filter(([p]) => !p.startsWith("_"));
    expect(messages.length).toBeGreaterThan(350);
    for (const [path, m] of messages) {
      const p = pseudo(m);
      expect(p, path).toMatch(/^\[.*\]$/s);
      // The same arguments, the same plural and select structure: the pseudo message formats with the params English does.
      const { params } = inspectMessage(m);
      expect(() => fill(p, params), path).not.toThrow();
      expect(fill(p, params), path).not.toMatch(/[a-zA-Z]{4,}/);
    }
  });
  test("keeps a literal brace and a pound sign quoted", () => {
    expect(fill(pseudo("A '{'b'}' and {n, plural, one {'#'1} other {# more}}"), { n: 1 })).toBe("[Á {ƀ} áñð #1 ~~~~]");
  });
});

describe("The Benefits Meter catalog", () => {
  test("bm has matching keys and ICU branches in Spanish and renders cleanly in qps-ploc", async () => {
    expect(catalog.bm).toEqual(en.bm);
    expect(bmCopy()).toBe(catalog.bm);
    expect(bmT("setup.kidAgeLabel", { num: 2 })).toBe("Age of child 2");
    // Check the raw file before the English overlay can mask a missing translation.
    const english = new Map(leaves(en.bm));
    const spanish = new Map(leaves(esUS.bm));
    const ploc = new Map(leaves((await loadCatalog("qps-ploc")).bm));
    expect([...spanish.keys()].sort()).toEqual([...english.keys()].sort());
    expect([...ploc.keys()].sort()).toEqual([...english.keys()].sort());
    let translated = 0;
    for (const [key, text] of english) {
      const { structure, args, params } = inspectMessage(text);
      for (const arg of args) expect(arg, key).toMatch(/^[a-z][A-Za-z]*$/);
      const es = spanish.get(key)!;
      if (es !== text) translated++;
      expect(inspectMessage(es, "es-US").structure, key).toEqual(structure);
      const pseudoText = ploc.get(key)!;
      expect(inspectMessage(pseudoText).structure, key).toEqual(structure);
      const rendered = fill(pseudoText, params);
      expect(rendered, key).toMatch(/^\[.*\]$/s);
      expect(rendered, key).not.toMatch(/[a-zA-Z]{4,}|[{}]/);
    }
    expect(translated / english.size).toBeGreaterThan(0.85);
  });

  test("neither language uses em dashes in bm", () => {
    for (const [path, text] of leaves({ en: en.bm, es: esUS.bm })) expect(text, path).not.toContain("\u2014");
  });

  test("English uses plain words and both languages use only the new brand", () => {
    for (const [path, text] of leaves(en.bm)) expect(text, path).not.toMatch(/\b(eligibility|portal|verify|compliance|case)\b/i);
    for (const [path, text] of leaves({ en: en.bm, es: esUS.bm })) expect(text, path).not.toMatch(/HotGap/i);
  });
});
