// The docs describe what is really there: every class, every example, every figure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COPY, HOME, fieldMessages } from "../../ultimate/src/facts.js";
import { story } from "../../ultimate/src/story-views.js";
import { calculator } from "../../ultimate/src/views.js";
import { exampleFrom } from "../build.mjs";
import { catalog } from "../catalog.mjs";
import { classesIn, components, folders, readProject, tokenNames, tokens } from "./helpers.mjs";

const readmes = Object.fromEntries(
  folders.filter((name) => name !== "Cover").map((name) => [name, readProject(`components/${name}/README.md`)]),
);
const previews = Object.fromEntries(folders.map((name) => [name, readProject(`components/${name}/preview.html`)]));
const brandBook = readProject("README.md");
const styled = new Set([...components.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.(bm-[\w-]+)/g)].map(([, name]) => name));
const documented = new Map();
for (const [name, text] of Object.entries(readmes)) {
  for (const [, className] of text.matchAll(/^\| `(bm-[\w-]+)` \|/gm))
    documented.set(className, [...(documented.get(className) ?? []), name]);
}

/** Everything the product itself says: whole pages, every pattern, and its messages. A README can't vouch for its own figures. */
const product = [
  ...["helper", "maria"].map((view) => calculator({ ...HOME, view })),
  ...[[], ["CO"], ["CO", "TX"]].map((codes) => story(codes)),
  ...Object.values(catalog).flatMap(({ render }) => (render ? render() : [])),
  ...Object.values(fieldMessages(HOME)),
].join(" ");

test("the catalog and the folders match", () => {
  assert.deepEqual(Object.keys(catalog).sort(), folders.filter((name) => name !== "Cover").sort());
});

test("every class in the stylesheet is documented, and every documented class exists", () => {
  assert.deepEqual(
    [...styled].filter((name) => !documented.has(name)),
    [],
    "not documented",
  );
  assert.deepEqual(
    [...documented.keys()].filter((name) => !styled.has(name)),
    [],
    "documented but not styled",
  );
});

test("a class has one home, apart from bm-error, which two controls share", () => {
  const shared = [...documented].filter(([name, homes]) => homes.length > 1 && name !== "bm-error");
  assert.deepEqual(shared, []);
});

test("every component shows each of its classes in its example", () => {
  for (const [name, { render }] of Object.entries(catalog)) {
    if (render) continue;
    const shown = new Set(classesIn(exampleFrom(readmes[name])));
    const missing = [...documented]
      .filter(([className, homes]) => homes[0] === name && !shown.has(className))
      .map(([className]) => className);
    const shownElsewhere = new Set(Object.values(previews).flatMap(classesIn));
    assert.deepEqual(
      missing.filter((className) => !shownElsewhere.has(className)),
      [],
      `${name}: in no preview at all`,
    );
  }
});

test("examples and previews use only classes that exist", () => {
  for (const [name, html] of [...Object.entries(previews), ["README", exampleFrom(brandBook)]]) {
    const unknown = classesIn(html).filter((className) => className.startsWith("bm-") && !styled.has(className));
    assert.deepEqual(unknown, [], name);
    if (name !== "Cover")
      assert.deepEqual(
        classesIn(html).filter((className) => !/^(bm|page)-/.test(className)),
        [],
        name,
      );
  }
});

test("every page follows the template", () => {
  for (const [name, text] of Object.entries(readmes)) {
    assert.ok(text.startsWith(`# ${name}\n\n`), `${name}: title`);
    const sections = [...text.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading);
    const inOrder = ["Classes", "States", "Positions", "The sentences", "Accessibility", "Rules", "How it was chosen"].filter((heading) =>
      sections.includes(heading),
    );
    assert.deepEqual(sections, inOrder, `${name}: sections`);
    assert.ok(sections.includes("Rules"), `${name}: rules`);
    if (!catalog[name].render) assert.match(text, /```html\n[\s\S]+\n## Classes\n/, `${name}: example, then classes`);
  }
});

test("every token has a usage note, and every token named in the docs exists", () => {
  for (const { name, usage } of tokens) assert.ok(usage?.length > 10, name);
  const names = new Set([...tokenNames.map((name) => name.slice(2)), ...styled]);
  const typeStyles = new Set([
    "bm-type-page",
    "bm-type-verdict",
    "bm-type-title",
    "bm-type-body",
    "bm-type-figure",
    "bm-type-small",
    "bm-block",
    "bm-block__part",
    "bm-block--variant",
  ]);
  for (const [where, text] of [["README", brandBook], ...Object.entries(readmes)]) {
    for (const [, name] of text.matchAll(/`(?:--|\.)?((?:font-)?bm-[\w-]+)`/g))
      assert.ok(names.has(name) || typeStyles.has(name), `${where} mentions ${name}`);
  }
});

test("every dollar figure quoted in the docs is one the product shows", () => {
  const real = new Set(product.match(/\$[\d,]*\d(?:\.\d\d)?k?/g));
  const rulesOfTheGame = new Set(["$1", "$2", "$5", "$50", "$72", "$1,000", "$150,000", "$19.50", "$98.50"]);
  for (const [where, text] of [["README", brandBook], ...Object.entries(readmes)]) {
    for (const figure of text.match(/\$[\d,]*\d(?:\.\d\d)?k?/g) ?? [])
      assert.ok(real.has(figure) || rulesOfTheGame.has(figure), `${where} quotes ${figure}`);
  }
});

test("every sentence with a figure that the docs quote is one the product says", () => {
  const plain = (html) =>
    html
      .replace(/<[^>]+>/g, " ")
      .replaceAll("’", "'")
      .replace(/\s+/g, " ");
  const said = plain(product);
  for (const [name, text] of [["README", brandBook], ...Object.entries(readmes)]) {
    const prose = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
    const quotes = [...prose.matchAll(/"([^"]*)"/g)].map(([, quote]) => quote).filter((quote) => /\$\d/.test(quote));
    const examples = [...exampleFrom(text).matchAll(/>([^<]*\$\d[^<]*)</g)].map(([, words]) => words);
    for (const sentence of [...quotes, ...examples]) {
      if (sentence.trim().split(/\s+/).length > 4)
        assert.ok(said.includes(plain(sentence).trim().replace(/\.$/, "")), `${name} says: ${sentence}`);
    }
  }
});

test("the footer example carries the real date and version", () => {
  assert.ok(readmes.Footer.includes(`${COPY.estimate} ${COPY.rules}`));
});

test("no em dashes, and nothing loads from another company", () => {
  const sources = ["facts.js", "story-facts.js", "html.js", "views.js", "story-views.js", "page.js", "page.css", "index.html"].map((file) =>
    readFileSync(new URL(`../../ultimate/src/${file}`, import.meta.url), "utf8"),
  );
  for (const text of [
    brandBook,
    components,
    readProject("tokens.json"),
    ...Object.values(readmes),
    ...Object.values(previews),
    ...sources,
  ]) {
    assert.ok(!text.includes("\u2014"), text.slice(Math.max(0, text.indexOf("\u2014") - 60), text.indexOf("\u2014") + 20));
    assert.doesNotMatch(text, /googleapis|gstatic|unpkg|jsdelivr/);
  }
});
