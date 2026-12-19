// What happens when someone uses it.
import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { focusedId, headline, open, option, phone } from "./browser.mjs";

const announced = (page) => page.textContent("#announcer");

describe("comparing pays", { concurrency: true }, () => {
  test("opens on today, with nothing compared or announced", async () => {
    const page = await open();
    assert.equal(await headline(page), "At $18.27 an hour she keeps about $3,837 a month");
    assert.equal(await option(page, "Now").getAttribute("aria-pressed"), "true");
    assert.equal(await announced(page), "");
  });

  test("picking a raise answers it, announces it, and says to report it", async () => {
    const page = await open();
    await option(page, "+$2/hr").click();
    assert.match(await headline(page), /^At \$20\.27 an hour she’d earn \$346 a month more/);
    assert.match(await announced(page), /\$20\.27/);
    assert.match(await page.textContent("main"), /within days/);
  });

  test("a typed pay is answered to the cent, without Enter", async () => {
    const page = await open();
    await page.fill("#other-pay", "19.50");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $19.50 an hour"));
    assert.equal(await page.inputValue("#other-pay"), "19.50");
  });

  test("a pay it can't answer is explained, and takes the old answer with it", async () => {
    const page = await open("#helper&pay=60");
    for (const text of ["90", "abc", "0"]) {
      await page.fill("#other-pay", text);
      await page.press("#other-pay", "Enter");
      await page.waitForSelector('#other-pay[aria-invalid="true"]');
      assert.match(await page.textContent("#other-pay-error"), /\$1 to \$72/);
      assert.match(await headline(page), /^At \$18\.27/);
      assert.equal(await page.inputValue("#other-pay"), text);
    }
  });

  test("a pay still being typed doesn't replace the one just picked", async () => {
    const page = await open();
    await page.fill("#other-pay", "30");
    await option(page, "+$2/hr").click();
    await page.waitForTimeout(800);
    assert.match(await headline(page), /^At \$20\.27/);
  });

  test("a pay still being typed survives a change of view", async () => {
    const page = await open();
    await page.fill("#other-pay", "19.50");
    await page.click("text=Maria’s view");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $19.50 an hour you"));
  });

  test("a pay it can't answer keeps its explanation when the view changes", async () => {
    const page = await open();
    await page.fill("#other-pay", "500");
    await page.press("#other-pay", "Enter");
    await page.waitForSelector('#other-pay[aria-invalid="true"]');
    await page.click("text=Maria’s view");
    assert.equal(await page.inputValue("#other-pay"), "500");
    assert.match(await page.textContent("#other-pay-error"), /Enter an hourly pay/);
  });

  test("focus and open details survive a change", async () => {
    const page = await open();
    await page.click("#hours summary");
    await option(page, "+$5/hr").focus();
    await page.keyboard.press("Enter");
    assert.match(await page.evaluate(() => document.activeElement.textContent), /^\+\$5\/hr/);
    assert.ok(await page.evaluate(() => document.querySelector("#hours").open));
  });

  test("a pay can be pinned once, and cleared", async () => {
    const page = await open();
    const columns = () => page.locator(".bm-table").first().locator("thead th").count();
    await option(page, "+$1/hr").click();
    await page.click("#pin");
    assert.equal(await columns(), 3);
    await option(page, "+$1/hr").click();
    assert.equal(await page.locator("#pin").count(), 0);
    await option(page, "Now").click();
    await page.click("#clear-pins");
    assert.equal(await columns(), 2);
  });

  test("phone: the chosen pay is scrolled into view", async () => {
    const page = await open("#maria&pay=54.33", { viewport: phone });
    const { left, right } = await page.locator('#pay-options [aria-pressed="true"]').evaluate((e) => e.getBoundingClientRect().toJSON());
    assert.ok(left >= 0 && right <= phone.width);
  });
});

describe("setup", { concurrency: true }, () => {
  test("every answer can be reached by keyboard", async () => {
    const page = await open();
    await page.click("#edit");
    assert.equal(await focusedId(page), "setup-title");
    const reached = [];
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Tab");
      reached.push(await page.evaluate(() => (document.activeElement.labels?.[0] ?? document.activeElement).innerText.trim()));
    }
    for (const label of [
      "ZIP code",
      "Adults",
      "Kids’ ages",
      "No",
      "Hourly pay, $",
      "Hours a week",
      "Heavy week, if any",
      "WIC",
      "Rent, $ a month",
      "See the answer",
    ])
      assert.ok(reached.includes(label), `${label} not in ${reached}`);
  });

  test("her pay moves everything", async () => {
    const page = await open();
    await page.click("#edit");
    await page.fill("#wage", "22");
    assert.match(await page.textContent("#household-text"), /\$22 an hour/);
    assert.equal(await option(page, "+$2/hr").count(), 1);
    assert.match(await option(page, "+$2/hr").textContent(), /\$24/);
  });

  test("it won't close over a wrong answer, and fixing one field leaves the other's error", async () => {
    const page = await open();
    await page.click("#edit");
    await page.fill("#wage", "abc");
    await page.fill("#hours-a-week", "39");
    assert.match(await page.textContent("#wage-error"), /hourly pay/);
    await page.click("#setup-done");
    assert.ok(await page.isVisible("#setup"));
    assert.equal(await focusedId(page), "wage");
  });

  test("a heavy week that stops being heavy goes back to today", async () => {
    const page = await open("#helper&pay=heavy");
    await page.click("#edit");
    await page.fill("#heavy-hours", "");
    assert.match(await headline(page), /^At \$18\.27 an hour she keeps/);
    const direct = await open("#helper&pay=heavy&heavy=30");
    assert.match(await headline(direct), /^At \$18\.27 an hour she keeps/);
    assert.deepEqual([...page.problems, ...direct.problems], []);
  });

  test("hours that aren't whole still get their own row", async () => {
    const page = await open("#helper&hours=37.5");
    await page.click("#hours summary");
    assert.equal(await page.locator("#hours tbody th", { hasText: "37.5, now" }).count(), 1);
  });

  test("saying she gets WIC counts it, and stops suggesting it", async () => {
    const page = await open();
    await page.click("#edit");
    await page.check("#gets-wic");
    assert.match(await headline(page), /\$3,898/);
    assert.equal(await page.locator(".bm-band--offer").count(), 0);
  });

  test("Medicare stops the answer; continuing keeps the warning", async () => {
    const page = await open();
    await page.click("#edit");
    await page.check('[name="medicare"][value="yes"]');
    assert.match(await headline(page), /can’t count help/);
    assert.ok(await page.isHidden("#compare"));
    await page.click("#continue-anyway");
    assert.match(await headline(page), /\$3,837/);
    assert.match(await page.textContent("main"), /Not counted here/);
  });

  test("an answer this mock can't use goes back to what the figures are about", async () => {
    const page = await open();
    await page.click("#edit");
    const zip = page.getByLabel("ZIP code");
    await zip.fill("10001");
    await zip.blur();
    assert.equal(await zip.inputValue(), "80909");
  });
});

describe("the address", { concurrency: true }, () => {
  test("holds every answer", async () => {
    const page = await open("#maria&pay=heavy&wage=20&hours=35");
    assert.match(await headline(page), /^If every week were 50 hours at \$20, you’d/);
  });

  test("keeps the answers through the story page and the logo", async () => {
    const page = await open("#maria&wage=20&hours=35&pay=23");
    const before = await headline(page);
    await page.click("#to-story");
    await page.click("text=Back to the calculator");
    await page.waitForFunction((title) => document.querySelector("main h1").textContent === title, before);
    await page.click("#home");
    assert.equal(await headline(page), before);
  });

  test("the story has its own address and shows no household", async () => {
    const page = await open("#story");
    for (const id of ["#household", "#views", "#compare", "#to-story"]) assert.ok(await page.isHidden(id), id);
  });
});

test("the words keep the product's promises", async () => {
  for (const hash of ["#helper", "#maria&pay=26.5"]) {
    const page = await open(hash);
    const text = await page.evaluate(() => document.querySelector(".bm-page").innerText);
    assert.match(text, /Español/);
    assert.match(text, /We don’t save what you type/);
    assert.match(text, /may qualify/);
    assert.doesNotMatch(text, /eligib|redetermin|portal|verify|\bSMI\b|gross test|You qualify/i);
  }
});

test("the hours marker stays on its bar, in ink", async () => {
  const page = await open("#helper&hours=80&wage=10");
  await page.click("#hours summary");
  const { bar, marker, color } = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
    return {
      bar: box(".bm-hours"),
      marker: box(".bm-hours__now"),
      color: getComputedStyle(document.querySelector(".bm-hours__now")).borderLeftColor,
    };
  });
  assert.ok(marker.left >= bar.left && marker.left <= bar.right);
  assert.equal(color, "rgb(26, 22, 19)");
});
