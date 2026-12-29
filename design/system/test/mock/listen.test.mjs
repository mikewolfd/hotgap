// Guidepup's virtual screen reader: what is heard, reading through and after each action.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test, { describe } from "node:test";
import { open, openEverything, pathTo, preview, shots, views } from "./browser.mjs";

const reader = readFileSync(pathTo("@guidepup/virtual-screen-reader/browser.js"), "utf8");

async function startReader(page) {
  await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    window.reader = (await import(url)).virtual;
    await window.reader.start({ container: document.body });
  }, reader);
}

const readAll = (page) =>
  page.evaluate(async () => {
    const heard = [];
    while (heard.at(-1) !== "end of document" && heard.length < 4000) {
      heard.push(await window.reader.lastSpokenPhrase());
      await window.reader.next();
    }
    return heard;
  });

describe("reading through", { concurrency: true }, () => {
  for (const [name, hash] of Object.entries(views)) {
    test(name, async () => {
      const page = await open(hash);
      await openEverything(page);
      await startReader(page);
      const heard = await readAll(page);
      writeFileSync(`${shots}heard, ${name}.txt`, heard.join("\n")); // worth reading: it is what the page sounds like
      assert.equal(heard.at(-1), "end of document");
      for (const landmark of ["banner", "main", "contentinfo"]) assert.ok(heard.includes(landmark), landmark);
    });
  }
});

test("each profile question is heard with its evidence label and source in reading order", async () => {
  const page = await preview("ProfileCard");
  await startReader(page);
  const heard = (await readAll(page)).join("\n");
  const parts = await page.locator(".bm-profile-card :is(h2, .bm-chip, footer)").allTextContents();
  assert.equal(parts.length, 7 * 3);
  let start = 0;
  for (const part of parts) {
    const at = heard.indexOf(part, start);
    assert.ok(at >= start, part);
    start = at + part.length;
  }
});

test("a program is heard as whole phrases, not loose numbers", async () => {
  const page = await open("#helper");
  await startReader(page);
  const heard = await readAll(page);
  assert.ok(heard.includes("Lasts to $103,000 a year."));
  assert.ok(heard.includes("$2,602 a month now."));
  assert.ok(!heard.includes("to $54k"));
});

describe("after an action", { concurrency: true }, () => {
  const heardAfter = async (page, action) => {
    await startReader(page);
    await action();
    await page.waitForTimeout(150);
    return page.evaluate(async () => (await window.reader.spokenPhraseLog()).join("\n"));
  };

  test("a new answer is announced politely", async () => {
    const page = await open("#maria");
    assert.match(
      await heardAfter(page, () => page.locator("#pay-options .bm-pill", { hasText: "+$5/hr" }).click()),
      /polite: At \$23\.27 an hour you’d keep/,
    );
  });

  test("a wrong pay is announced at once", async () => {
    const page = await open("#maria");
    const type = async () => {
      await page.fill("#other-pay", "500");
      await page.press("#other-pay", "Enter");
    };
    assert.match(await heardAfter(page, type), /assertive: Enter an hourly pay/);
  });

  test("stopping is announced", async () => {
    const page = await open("#maria");
    await page.click("#edit");
    assert.match(await heardAfter(page, () => page.check('[name="medicare"][value="yes"]')), /polite: This page can’t count help/);
  });
});
