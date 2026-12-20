// What happens when someone uses it.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test, { describe } from "node:test";
import { HOME, NEARLY, money, thousands, weeks } from "../../../ultimate/src/facts.js";
import { PAY, USUAL_RAISE, asCsv, findState, finding, raiseByState, raiseFinding } from "../../../ultimate/src/story-facts.js";
import { stateChart } from "../../../ultimate/src/story-views.js";
import { hoursCurve } from "../../../ultimate/src/views.js";
import { focusedId, headline, open, option, phone, shots } from "./browser.mjs";

const announced = (page) => page.textContent("#announcer");

describe("comparing pays", { concurrency: true }, () => {
  test("opens on today, with nothing compared or announced", async () => {
    const page = await open();
    assert.equal(await headline(page), "At $18.27 an hour she keeps about $3,008 a month, plus $9,976 at tax time");
    assert.equal(await option(page, "Now").getAttribute("aria-pressed"), "true");
    assert.equal(await announced(page), "");
  });

  test("picking a raise answers it, announces it, and says to report it", async () => {
    const page = await open();
    await option(page, "+$2/hr").click();
    assert.match(await headline(page), /^At \$20\.27 an hour she’d keep about \$107 a month more/);
    assert.match(await announced(page), /\$20\.27/);
    assert.match(await page.textContent("main"), /within 10 days/);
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
    await page.click("text=For me");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $19.50 an hour you"));
  });

  test("a pay it can't answer keeps its explanation when the view changes", async () => {
    const page = await open();
    await page.fill("#other-pay", "500");
    await page.press("#other-pay", "Enter");
    await page.waitForSelector('#other-pay[aria-invalid="true"]');
    await page.click("text=For me");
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
    const page = await open("#maria&pay=23.27", { viewport: phone });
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
    assert.match(await headline(page), /\$3,069/);
    assert.equal(await page.locator(".bm-band--offer").count(), 0);
  });

  test("Medicare stops the answer; continuing keeps the warning", async () => {
    const page = await open();
    await page.click("#edit");
    await page.check('[name="medicare"][value="yes"]');
    assert.match(await headline(page), /can’t count help/);
    assert.ok(await page.isHidden("#compare"));
    await page.click("#continue-anyway");
    assert.match(await headline(page), /\$3,008/);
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
    await page.click("#to-calculator");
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
  for (const hash of ["#helper", "#maria&pay=50.25"]) {
    const page = await open(hash);
    const text = await page.evaluate(() => document.querySelector(".bm-page").innerText);
    assert.match(text, /Español/);
    assert.match(text, /We don’t save what you type/);
    assert.match(text, /may qualify/);
    assert.doesNotMatch(text, /eligib|redetermin|portal|verify|\bSMI\b|gross test|You qualify/i);
  }
});

test("the hours curve falls at a drop, and names every week that keeps nearly as much as the best", () => {
  for (const wage of [12, 18.27, 22, 40, 49.75]) {
    const state = { ...HOME, wage };
    const { list, best, near } = weeks(state);
    assert.ok(near.from <= best.hours && best.hours <= near.to, `${wage}`);
    for (const { hours, keeps } of list) {
      if (hours >= near.from && hours <= near.to) assert.ok(best.keeps - keeps <= NEARLY, `${wage}: ${hours} hours`);
      if (hours === near.from - 1 || hours === near.to + 1) assert.ok(best.keeps - keeps > NEARLY, `${wage}: ${hours} hours is as good`);
    }
  }
  const beside = hoursCurve({ ...HOME, wage: 49.75 });
  const places = [...beside.matchAll(/[ML]([\d.]+),/g)].map(([, x]) => x);
  assert.ok(new Set(places).size < places.length, "no straight fall beside the drop");
  assert.match(beside, /40h now: \$[\d,]+ or \$[\d,]+</);
});

describe("the reporters' page", { concurrency: true }, () => {
  const shown = (...codes) => codes.map(findState);

  test("opens on the whole country, with no state picked for anyone", async () => {
    const page = await open("#story");
    assert.equal(await headline(page), finding([]).title);
    assert.ok(await page.isHidden("#second-state"));
    assert.equal(await page.locator("#map [data-state]").count(), 51);
    const whole = await page
      .locator("#map [data-state] path")
      .evaluateAll((shapes) => shapes.filter((shape) => shape.getBBox().width === 150).length);
    assert.equal(whole, 51, "every square runs the whole pay scale");
    assert.doesNotMatch(await page.textContent("main"), /Maria/);
  });

  test("a square opens its state, Back returns to the map", async () => {
    const page = await open("#story");
    await page.click('#map [data-state="OH"]');
    await page.waitForFunction((title) => document.querySelector("main h1").textContent === title, finding(shown("OH")).title);
    assert.match(page.url(), /#story&state=OH/);
    assert.equal(await page.inputValue("#first-state"), "OH");
    await page.goBack();
    await page.waitForFunction((title) => document.querySelector("main h1").textContent === title, finding([]).title);
  });

  test("the menus do the same by keyboard, keep the focus, and say the finding", async () => {
    const page = await open("#story");
    await page.focus("#first-state");
    await page.selectOption("#first-state", "MD");
    assert.equal(await headline(page), finding(shown("MD")).title);
    assert.equal(await focusedId(page), "first-state");
    assert.ok((await announced(page)).startsWith(finding(shown("MD")).title));
    await page.selectOption("#second-state", "VA");
    assert.equal(await headline(page), finding(shown("MD", "VA")).title);
    assert.match(page.url(), /state=MD&with=VA/);
    await page.selectOption("#second-state", "MD"); // the same state twice is one state
    assert.equal(await headline(page), finding(shown("MD")).title);
    await page.selectOption("#first-state", "");
    assert.equal(await headline(page), finding([]).title);
  });

  test("no link to a reporters' page carries the calculator's answers, and they are still there on the way back", async () => {
    const page = await open("#maria&wage=21.5&hours=32&wic=1&pay=23");
    await page.evaluate(() => {
      window.copied = [];
      navigator.clipboard.writeText = async (words) => void window.copied.push(words);
    });
    await page.click("#to-story");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $60,000"));
    await page.locator('#map [data-state="OH"]').click();
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("In Ohio"));
    await page.click("#cite");
    await page.waitForFunction(() => window.copied.length);
    const links = await page.evaluate(() => [location.hash, window.copied[0], document.querySelector("#see-all").href]);
    for (const link of links) assert.doesNotMatch(link, /wage|hours=|wic|pay=/);
    assert.match(links[1], /#story&state=OH&from=maria$/);
    await page.click("#to-calculator");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $23 an hour you"));
    assert.match(page.url(), /#maria&wage=21.5&hours=32&wic=1&pay=23$/);
  });

  test("a state's own link opens on it", async () => {
    const page = await open("#story&state=CO&with=TX&from=maria");
    assert.equal(await headline(page), finding(shown("CO", "TX")).title);
    await page.click("#to-calculator");
    await page.waitForFunction(() => document.querySelector("main h1").textContent.startsWith("At $18.27 an hour you"));
    const nowhere = await open("#story&state=ZZ&with=TX");
    assert.deepEqual(nowhere.problems, []);
  });

  test("every figure in a finding is on its chart", () => {
    for (const codes of [["CO"], ["CO", "TX"], ["MA", "SD"], ["VT", "IL"], ["MD", "TN"]]) {
      const chart = stateChart(shown(...codes));
      for (const figure of finding(shown(...codes)).title.match(/\$[\d,]+/g))
        assert.ok(
          [figure, thousands(Number(figure.replace(/\D/g, "")))].some((said) => chart.includes(said)) || figure === money(PAY),
          `${codes}: ${figure}`,
        );
    }
  });

  test("the reader picks the raise: the finding, the rows and the address follow, and the focus stays", async () => {
    const page = await open("#story");
    const title = () => page.textContent("#raise h2");
    assert.equal(await title(), raiseFinding(USUAL_RAISE).title);
    const count = (selector) => page.locator(selector).count();
    assert.equal(await count("#raise-bars .bm-gains__row"), 51);
    assert.equal(
      await count("#raise-bars .bm-gains__row--loss"),
      raiseByState(USUAL_RAISE).filter(({ before, after }) => after < before).length,
    );

    await page.focus("#raise-to");
    await page.selectOption("#raise-to", "90000");
    assert.equal(await title(), raiseFinding({ from: 40000, to: 90000 }).title);
    assert.equal(await focusedId(page), "raise-to");
    assert.equal(await announced(page), raiseFinding({ from: 40000, to: 90000 }).title);
    assert.match(page.url(), /raise=40000-90000/);

    await page.selectOption("#raise-from", "100000"); // past the other one: a raise goes up
    assert.equal(await title(), raiseFinding({ from: 100000, to: 110000 }).title);
    const bad = await open("#story&raise=90000-20000");
    assert.equal(await bad.textContent("#raise h2"), raiseFinding(USUAL_RAISE).title);
    assert.deepEqual([...page.problems, ...bad.problems], []);
  });

  test("a row opens its state", async () => {
    const page = await open("#story");
    await page.locator('#raise-bars [data-state="NV"]').click();
    await page.waitForFunction((expected) => document.querySelector("main h1").textContent === expected, finding(shown("NV")).title);
  });

  test("phone: every state is there in alphabetical order, with its figures, big enough to tap", async () => {
    const page = await open("#story", { viewport: phone });
    const squares = await page.locator("#map [data-state]").evaluateAll((tiles) =>
      tiles.map((tile) => {
        const { top, left, width, height } = tile.getBoundingClientRect();
        const value = tile.querySelector(".bm-map__value");
        return { code: tile.dataset.state, top, left, width, height, says: value.innerText };
      }),
    );
    const asRead = [...squares].sort((a, b) => a.top - b.top || a.left - b.left).map(({ code }) => findState(code).name);
    assert.deepEqual(
      asRead,
      [...asRead].sort((a, b) => a.localeCompare(b)),
    );
    for (const { code, width, height, says } of squares) {
      assert.ok(width >= 44 && height >= 44, `${code} is ${width} by ${height}`);
      const { ends } = findState(code).help;
      assert.equal(says, ends ? thousands(ends) : "$150k+");
    }
    await page.locator('#map [data-state="OH"]').click();
    await page.waitForFunction((expected) => document.querySelector("main h1").textContent === expected, finding(shown("OH")).title);
  });

  test("phone: a row is too thin to aim for, so a tap on the list goes to the menu", async () => {
    const page = await open("#story", { viewport: phone });
    await page.locator("#raise-bars").click();
    assert.equal(await focusedId(page), "first-state");
    assert.equal(await headline(page), finding([]).title);
  });

  test("saves each page as a picture with something in every part of it", async () => {
    for (const [name, hash, button] of [
      ["map", "#story", "#save-image"],
      ["raise", "#story", "#save-raise"],
      ["chart", "#story&state=CO&with=TX", "#save-image"],
    ]) {
      const page = await open(hash);
      const [download] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
      const png = readFileSync(await download.path());
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      writeFileSync(`${shots}share image, ${name}.png`, png);
      const bands = await page.evaluate(
        async (data) => {
          const picture = await createImageBitmap(await (await fetch(data)).blob());
          const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
          context.drawImage(picture, 0, 0);
          const inked = (top, height) => {
            const { data: pixels } = context.getImageData(64, top, 1072, height);
            let dark = 0;
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 420) dark += 1;
            return dark / (pixels.length / 4);
          };
          return {
            title: inked(110, 130),
            middle: inked(Math.round(picture.height / 2) - 100, 200),
            notes: inked(picture.height - 160, 140),
          };
        },
        `data:image/png;base64,${png.toString("base64")}`,
      );
      for (const [part, share] of Object.entries(bands)) assert.ok(share > 0.01, `${name}: ${part} is empty`);
    }
  });

  test("gives a citation that stands alone, and data in the page's own monthly figures", async () => {
    const page = await open("#story&state=CO&with=TX", { permissions: ["clipboard-read", "clipboard-write"] });
    await page.click("#cite");
    const cited = await page.evaluate(() => navigator.clipboard.readText());
    for (const part of [
      finding(shown("CO", "TX")).title,
      "El Paso County, Colorado",
      "Harris County, Texas",
      "Rules as of",
      "state=CO&with=TX",
    ])
      assert.ok(cited.includes(part), part);

    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    assert.equal(download.suggestedFilename(), "benefits-meter-colorado-and-texas.csv");
    const [head, ...rows] = readFileSync(await download.path(), "utf8").split("\n");
    const columns = head.split(",");
    assert.equal(rows.length, 302);
    const keptAt = (pay) =>
      Number(rows.map((row) => row.split(",")).find((row) => row[0] === "Colorado" && row[2] === pay)[columns.indexOf("kept_a_month")]);
    assert.equal(keptAt("103000") - keptAt("104000"), findState("CO").drop.loss);
    assert.match(rows[0], /2026-\d\d-\d\d,PolicyEngine US [\d.]+$/); // where it came from goes with the file
    assert.equal(asCsv([]).split("\n").length, 52);
  });
});
