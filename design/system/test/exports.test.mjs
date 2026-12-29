import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import tokens from "@hotgap/design-system/tokens.json" with { type: "json" };
import postcss from "postcss";
import { components, tokenFile } from "./helpers.mjs";

test("the package exports the Paper tokens and all component styles with local fonts", () => {
  assert.deepEqual(tokens, tokenFile);
  const sheet = new URL(import.meta.resolve("@hotgap/design-system/styles.css"));
  assert.equal(sheet.href, new URL("../benefits-meter.css", import.meta.url).href);
  const css = readFileSync(sheet, "utf8");
  assert.ok(css.endsWith(components), "the full component sheet");
  assert.doesNotMatch(css, /@import|https?:|data:/i);

  const fonts = [];
  postcss.parse(css).walkAtRules("font-face", (face) => {
    const src = face.nodes.find(({ prop }) => prop === "src").value;
    assert.match(src, /^url\("claude-design\/project\/fonts\/[\w-]+\.woff2"\) format\("woff2"\)$/);
    const path = src.split('"')[1];
    assert.equal(readFileSync(new URL(path, sheet)).toString("ascii", 0, 4), "wOF2", path);
    fonts.push(path);
  });
  assert.deepEqual(fonts, tokens.type.fonts.map(({ file }) => `claude-design/project/${file}`));
  assert.equal(css.match(/url\(/gi).length, fonts.length, "only the local font files");
});
