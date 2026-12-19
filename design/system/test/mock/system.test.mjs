// The stylesheet on its own in a real browser, away from the mock.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import { tokenFile } from "../helpers.mjs";
import { blank } from "./browser.mjs";

const stylesheet = readFileSync(new URL("../../benefits-meter.css", import.meta.url), "utf8");
const render = async (html, before = "") => {
  const page = await blank();
  await page.setContent(`<!doctype html><style>${before}</style><style>${stylesheet}</style>${html}`);
  return page;
};
const styleOf = (page, selector, properties) =>
  page.locator(selector).evaluate((element, names) => names.map((name) => getComputedStyle(element)[name]), properties);

describe("the stylesheet", { concurrency: true }, () => {
  test("leaves the rest of a page alone", async () => {
    const page = await render(
      '<p id="p">Text</p><button class="ibm-button" id="b">Theirs</button><div class="bm-root"><p>Ours</p></div>',
      ".ibm-button { padding: 10px }",
    );
    const [margin, font] = await styleOf(page, "#p", ["marginTop", "fontFamily"]);
    assert.equal(margin, "16px");
    assert.doesNotMatch(font, /Libre/);
    assert.deepEqual(await styleOf(page, "#b", ["paddingTop", "borderTopWidth"]), ["10px", "2px"]);
  });

  test("draws type as the tokens describe it", async () => {
    const examples = {
      "bm-type-page": '<h1 class="bm-page-title">x</h1>',
      "bm-type-verdict": '<h1 class="bm-band__title">x</h1>',
      "bm-type-title": '<h2 class="bm-card__title">x</h2>',
      "bm-type-body": "<p>x</p>",
      "bm-type-figure": '<table class="bm-table"><tbody><tr><td>x</td></tr></tbody></table>',
      "bm-type-small": '<div class="bm-chart__axis">x</div>',
    };
    const styles = tokenFile.type.groups.flatMap((group) => group.styles);
    assert.deepEqual(
      Object.keys(examples),
      styles.map(({ name }) => name),
    );
    const page = await render(
      `<div class="bm-root">${Object.entries(examples)
        .map(([name, html]) => `<div id="${name}">${html}</div>`)
        .join("")}</div>`,
    );
    for (const { name, fontSize, lineHeight, fontWeight, letterSpacing = "0" } of styles) {
      const size = parseFloat(fontSize) * 16;
      const selector = name === "bm-type-figure" ? `#${name} td` : `#${name} > *`;
      const [actualSize, actualLine, weight, spacing] = await styleOf(page, selector, [
        "fontSize",
        "lineHeight",
        "fontWeight",
        "letterSpacing",
      ]);
      assert.equal(actualSize, `${size}px`, name);
      assert.ok(Math.abs(parseFloat(actualLine) - size * lineHeight) < 0.1, `${name}: line ${actualLine}`);
      assert.equal(weight, String(fontWeight), name);
      assert.ok(Math.abs((parseFloat(spacing) || 0) - size * parseFloat(letterSpacing)) < 0.1, `${name}: spacing ${spacing}`);
    }
  });

  test("gives way to one class of yours, loaded later", async () => {
    const page = await render(
      '<div class="bm-root mine"><div class="bm-page"><h1 class="bm-page-title mine" id="title">x</h1><button class="bm-button bm-button--primary mine" id="button">x</button></div></div><style>.mine { background: rgb(1, 2, 3); color: rgb(4, 5, 6) }</style>',
    );
    for (const selector of [".bm-root", "#title", "#button"])
      assert.deepEqual(await styleOf(page, selector, ["backgroundColor", "color"]), ["rgb(1, 2, 3)", "rgb(4, 5, 6)"], selector);
  });

  test("shows focus on everything that can take it, even inside a card", async () => {
    const page = await render(`
      <div class="bm-root"><section class="bm-card"><div class="bm-table-scroll" role="region" aria-label="x" tabindex="0" id="scroll"><table class="bm-table"><tbody><tr><td>x</td></tr></tbody></table></div></section>
      <label class="bm-pill-input" id="pill"><input class="bm-pill-input__input" placeholder="x"></label></div>`);
    await page.keyboard.press("Tab");
    assert.deepEqual(await styleOf(page, "#scroll", ["outlineStyle", "outlineOffset"]), ["solid", "-2px"]); // inside, or the card would cut it off
    await page.keyboard.press("Tab");
    assert.deepEqual(await styleOf(page, "#pill", ["outlineStyle"]), ["solid"]);
    assert.deepEqual(await styleOf(page, "#pill input", ["outlineStyle"]), ["none"]); // one ring, not two
  });

  test("a total row is bold, and controls keep their size in a column", async () => {
    const page = await render(`
      <div class="bm-root bm-stack" style="width: 900px">
        <table class="bm-table"><tbody><tr class="bm-table__total"><th id="name">x</th><td id="sum">x</td></tr></tbody></table>
        <button class="bm-button" id="button">x</button>
        <label class="bm-pill-input" id="typed"><input class="bm-pill-input__input" placeholder="x"></label>
        <label class="bm-field" id="field">x<input class="bm-field__input"></label>
      </div>`);
    for (const id of ["#name", "#sum"]) assert.deepEqual(await styleOf(page, id, ["fontWeight"]), ["700"]);
    const box = (id) => page.locator(id).boundingBox();
    for (const id of ["#button", "#typed"]) assert.ok((await box(id)).width < 200 && (await box(id)).height === 44, id);
    assert.ok((await box("#field")).height < 80);
  });

  test("every state looks different from the one before it", async () => {
    const pairs = [
      ['<button class="bm-button">x</button>', '<button class="bm-button" aria-pressed="true">x</button>'],
      ['<button class="bm-button">x</button>', '<button class="bm-button" disabled>x</button>'],
      ['<button class="bm-pill" aria-pressed="false">x</button>', '<button class="bm-pill" aria-pressed="true">x</button>'],
      [
        '<label class="bm-choice"><input class="bm-choice__input" type="checkbox">x</label>',
        '<label class="bm-choice"><input class="bm-choice__input" type="checkbox" checked>x</label>',
      ],
      [
        '<label class="bm-choice"><input class="bm-choice__input" type="checkbox">x</label>',
        '<label class="bm-choice"><input class="bm-choice__input" type="checkbox" disabled>x</label>',
      ],
      ['<input class="bm-field__input">', '<input class="bm-field__input" aria-invalid="true">'],
      ['<input class="bm-field__input">', '<input class="bm-field__input" disabled>'],
      [
        '<label class="bm-pill-input"><input class="bm-pill-input__input" placeholder="x"></label>',
        '<label class="bm-pill-input"><input class="bm-pill-input__input" placeholder="x" value="1"></label>',
      ],
      [
        '<label class="bm-pill-input"><input class="bm-pill-input__input" placeholder="x"></label>',
        '<label class="bm-pill-input"><input class="bm-pill-input__input" placeholder="x" disabled></label>',
      ],
    ];
    const page = await render(`<div class="bm-root">${pairs.map((pair) => `<div class="pair">${pair.join("")}</div>`).join("")}</div>`);
    const same = await page.evaluate(() =>
      [...document.querySelectorAll(".pair")]
        .filter((pair) => {
          const look = (element) =>
            ["color", "backgroundColor", "borderTopColor", "opacity"].map((name) => getComputedStyle(element)[name]).join();
          return look(pair.children[0]) === look(pair.children[1]);
        })
        .map((pair) => pair.innerHTML),
    );
    assert.deepEqual(same, []);
  });

  test("text can be read in every combination of button classes and states", async () => {
    const kinds = ["", "bm-button--primary", "bm-button--text"];
    const buttons = kinds.flatMap((kind) =>
      ["false", "true"].map(
        (pressed) =>
          `<button class="bm-button bm-button--explained ${kind}" aria-pressed="${pressed}">Label<span class="bm-button__detail">Detail</span></button>`,
      ),
    );
    const page = await render(`<div class="bm-root">${buttons.join("")}</div>`);
    const colors = await page.evaluate(() =>
      [...document.querySelectorAll("button")].flatMap((button) => {
        const ground = getComputedStyle(button).backgroundColor;
        const behind = ground === "rgba(0, 0, 0, 0)" ? getComputedStyle(document.querySelector(".bm-root")).backgroundColor : ground;
        return [button, button.firstElementChild].map((element) => [button.outerHTML, getComputedStyle(element).color, behind]);
      }),
    );
    const luminance = (color) =>
      color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map((channel) => channel / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    for (const [html, text, ground] of colors) {
      const [light, dark] = [luminance(text), luminance(ground)].sort((a, b) => b - a);
      assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${text} on ${ground}: ${html}`);
    }
  });
});
