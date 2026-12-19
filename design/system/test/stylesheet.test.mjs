// The promises the stylesheet makes: one naming rule, nothing leaks, no stray values, no repeats.
import assert from "node:assert/strict";
import test from "node:test";
import postcss from "postcss";
import { components, rootPatterns, tokenFile, tokenNames, tokenValue, tokens } from "./helpers.mjs";

const sheet = postcss.parse(components);
const rules = [];
sheet.walkRules((rule) => rules.push(rule));
const declarations = [];
sheet.walkDecls((declaration) => declarations.push(declaration));
const withoutRoot = declarations.filter(({ prop }) => !rootPatterns.includes(prop));

test("every class is bm-block, bm-block__part or bm-block--variant", () => {
  const name = /^bm-[a-z]+(-[a-z]+)*(__[a-z]+(-[a-z]+)*)?(--[a-z]+(-[a-z]+)*)?$/;
  for (const { selector } of rules) {
    for (const [, className] of selector.replace(/\[[^\]]*\]/g, "").matchAll(/\.([\w-]+)/g)) assert.match(className, name);
  }
});

test("nothing is styled outside a bm- class or .bm-root", () => {
  for (const { selectors } of rules) for (const selector of selectors) assert.match(selector, /bm-/, selector);
});

/** Splits at the commas that aren't inside brackets. */
function splitList(list) {
  const parts = [""];
  let depth = 0;
  for (const character of list) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && !depth) parts.push("");
    else parts[parts.length - 1] += character;
  }
  return parts;
}

/** How many classes, attributes and pseudo-classes a selector counts for. :is(), :not() and :has() count as their heaviest part, :where() as nothing. */
function weigh(selector) {
  const start = /:(where|is|not|has)\(/.exec(selector);
  if (!start) return (selector.replace(/::[\w-]+/g, "").match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) ?? []).length;
  let end = start.index + start[0].length;
  for (let depth = 1; depth; end += 1) depth += { "(": 1, ")": -1 }[selector[end]] ?? 0;
  const inside = selector.slice(start.index + start[0].length, end - 1);
  const rest = selector.slice(0, start.index) + selector.slice(end);
  return weigh(rest) + (start[1] === "where" ? 0 : Math.max(...splitList(inside).map(weigh)));
}

test("specificity is counted the way browsers count it", () => {
  const known = {
    ".a .b": 2,
    ":where(.a, .b):focus": 1,
    ":is(.a, .b:has(:checked))": 2,
    ".a:not(:has(.b, .c .d))": 3,
    ".a[open] > .b::before": 3,
  };
  for (const [selector, weight] of Object.entries(known)) assert.equal(weigh(selector), weight, selector);
});

test("no selector counts for more than three classes, so it stays easy to override", () => {
  for (const { selectors } of rules)
    for (const selector of selectors) assert.ok(weigh(selector) <= 3, `${selector} counts for ${weigh(selector)}`);
});

test("!important appears only where hidden must win", () => {
  for (const declaration of declarations) if (declaration.important) assert.equal(declaration.parent.selector, ".bm-root [hidden]");
});

test("no two rules have the same body", () => {
  const seen = new Map();
  for (const rule of rules) {
    const context = rule.parent.type === "atrule" ? rule.parent.params : "";
    const body = context + rule.nodes.map(String).join(";");
    assert.ok(rule.nodes.length < 2 || !seen.has(body), `${rule.selector} repeats ${seen.get(body)}`);
    seen.set(body, rule.selector);
  }
});

test("colors, sizes, spacing and corners come from tokens", () => {
  for (const { prop, value, parent } of withoutRoot) {
    assert.doesNotMatch(value, /#[0-9a-f]{3,8}\b|\brgba?\(/i, `${parent.selector} { ${prop}: ${value} }`);
    if (/^(font-size|padding|margin|gap)|^(row|column)-gap/.test(prop))
      assert.doesNotMatch(value, /(?<![\w.-])(?!0(?![.\d]))\d*\.?\d+(px|rem)/, `${parent.selector} { ${prop}: ${value} }`);
  }
});

test("no color is named and no corner is measured outside the tokens", () => {
  const isColored = /(^|-)color$|^(background|fill|stroke|outline|box-shadow)$|^border(-(top|right|bottom|left|block|inline))?$/;
  const allowed = new Set(["solid", "dashed", "none", "transparent", "inherit", "currentcolor", "only", "light"]);
  for (const { prop, value, parent } of withoutRoot) {
    const where = `${parent.selector} { ${prop}: ${value} }`;
    const isHighContrast = parent.parent.params?.includes("forced-colors");
    if (isColored.test(prop) && !isHighContrast) {
      const words = value.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, "").match(/(?<![\w.])[a-z]+/gi) ?? [];
      for (const word of words) assert.ok(allowed.has(word.toLowerCase()), where);
    }
    if (/radius$/.test(prop)) assert.match(value, /^(var\(--bm-radius-[\w-]+\)|0|50%)$/, where);
  }
});

test("every custom property used is defined, and every token is used", () => {
  const positions = new Set(["--x", "--y", "--to", "--after"]);
  const used = new Set(declarations.flatMap(({ value }) => [...value.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name)));
  const aliased = tokens.flatMap(({ value }) => /^\{(.+)\}$/.exec(value.light ?? "")?.[1] ?? []);
  const defined = new Set([...tokenNames, ...rootPatterns]);
  for (const name of used) assert.ok(defined.has(name) || positions.has(name), `${name} is not defined`);
  const unused = [...defined].filter((name) => !used.has(name) && !aliased.includes(name.slice(2)));
  assert.deepEqual(unused, [], "tokens nothing uses");
});

test("every token is written in a form Claude Design can read, because it drops the rest without saying so", () => {
  const length = /^(0|50%|\d*\.?\d+(px|rem|em))$/;
  const forms = { color: /^(#[0-9a-f]{6}|\{bm-[\w-]+\})$/, spacing: length, radius: length, shadow: /^[^;]*$/ };
  const single = /^[A-Za-z0-9 #%(),./+_-]{1,200}$/;
  for (const [family, { tokens: list = [] }] of Object.entries(tokenFile)) {
    for (const { name, value } of list) assert.match(value.light ?? value, forms[family] ?? single, name);
  }
  for (const { fontSize } of tokenFile.type.groups.flatMap((group) => group.styles)) assert.match(fontSize, length);
});

test("text is never smaller than 12px", () => {
  for (const { name, value } of tokens.filter(({ name }) => name.startsWith("bm-size-"))) assert.ok(parseFloat(value) * 16 >= 12, name);
});

// ---- contrast ----

const luminance = (hex) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [light, dark] = [luminance(tokenValue(a)), luminance(tokenValue(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

test("every contrast ratio quoted in a usage note is right", () => {
  let checked = 0;
  for (const { name, usage } of tokens) {
    for (const [, other, ratio, ground] of usage.matchAll(/(?:(bm-[\w-]+) \()?(\d+\.\d\d):1 on (bm-[\w-]+)/g)) {
      assert.ok(
        Math.abs(contrast(other ?? name, ground) - ratio) < 0.006,
        `${other ?? name} on ${ground} is ${contrast(other ?? name, ground).toFixed(2)}`,
      );
      checked += 1;
    }
  }
  assert.ok(checked > 30, `only ${checked} found`);
});

test("text reaches 4.5:1 and outlines and figures reach 3:1 on every ground they are used on", () => {
  const surfaces = ["bm-card", "bm-paper", "bm-fill"];
  for (const text of ["bm-ink", "bm-text", "bm-text-soft", "bm-text-muted", "bm-accent", "bm-good", "bm-bad"])
    for (const ground of surfaces) assert.ok(contrast(text, ground) >= 4.5, `${text} on ${ground}`);
  assert.ok(contrast("bm-control", "bm-good-fill") >= 3, "a button on an offer");
  for (const tone of ["good", "warn", "bad"]) assert.ok(contrast(`bm-${tone}`, `bm-${tone}-fill`) >= 4.5, tone);
  for (const mark of ["bm-control", "bm-bar", "bm-drop", "bm-compare"])
    for (const ground of surfaces) assert.ok(contrast(mark, ground) >= 3, `${mark} on ${ground}`);
  for (const [a, b] of [
    ["bm-bar-off", "bm-card"],
    ["bm-bar-off", "bm-paper"],
    ["bm-stripe", "bm-stripe-fill"],
    ["bm-bar", "bm-good-line"],
    ["bm-on-ink", "bm-ink"],
    ["bm-on-accent", "bm-accent"],
    ["bm-brand", "bm-card"],
  ])
    assert.ok(contrast(a, b) >= 3, `${a} on ${b}`);
});
