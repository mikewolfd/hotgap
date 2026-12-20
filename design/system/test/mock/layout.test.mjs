// Every screen size, zoom level and text size.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import { everyState, findState } from "../../../ultimate/src/story-facts.js";
import { shareImage, stateChart } from "../../../ultimate/src/story-views.js";
import { blank, open, openEverything, option, phone, shots, views } from "./browser.mjs";

const screens = {
  laptop: { width: 1280, height: 900 },
  tablet: { width: 768, height: 1024 },
  "laptop at 200%": { width: 640, height: 450 },
  phone,
  "small phone": { width: 320, height: 568 },
  "laptop at 400%": { width: 320, height: 256 },
};
const sidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("screens", { concurrency: 4 }, () => {
  for (const [screen, viewport] of Object.entries(screens)) {
    test(`${screen}: no sideways scroll, and nothing pinned covers the page or the focus`, async () => {
      for (const [name, hash] of Object.entries(views)) {
        const page = await open(hash, { viewport });
        await openEverything(page);
        assert.ok((await sidewaysScroll(page)) <= 0, `${name} scrolls sideways`);
        const pinned = await page.evaluate(() => {
          const bar = document.querySelector("#compare");
          return !bar.hidden && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
        });
        assert.ok(pinned / viewport.height < 0.16, `${name}: ${pinned}px pinned`);

        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        for (let i = 0; i < 16; i++) {
          await page.keyboard.press("Shift+Tab");
          const covered = await page.evaluate((height) => {
            const focused = document.activeElement;
            if (focused === document.body || focused.closest("#compare, .page-header, .bm-skip-link")) return null;
            const { top, bottom } = focused.getBoundingClientRect();
            const showing = Math.min(bottom, window.innerHeight) - Math.max(top, height);
            const isTallerThanScreen = bottom - top > window.innerHeight - height - 24;
            const enough = isTallerThanScreen ? 44 : bottom - top - 1;
            return showing < enough ? focused.textContent.trim().slice(0, 40) : null;
          }, pinned);
          assert.equal(covered, null, `${name}: focus is covered`);
        }
        await page.close();
      }
    });
  }
});

describe("larger text and wider spacing", { concurrency: 4 }, () => {
  const settings = {
    "browser text size doubled": "html { font-size: 200% !important }",
    "WCAG 1.4.12 spacing":
      "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }",
  };
  for (const [setting, css] of Object.entries(settings)) {
    for (const viewport of [screens.laptop, phone]) {
      test(`${setting}, ${viewport.width}px: nothing overlaps or is cut off`, async () => {
        for (const [name, hash] of Object.entries(views)) {
          const page = await open(hash, { viewport });
          await openEverything(page);
          await page.addStyleTag({ content: css });
          assert.ok((await sidewaysScroll(page)) <= 0, `${name} scrolls sideways`);
          const collisions = await page.evaluate(() => {
            const labels =
              ".bm-card__title, .bm-chart__tag, .bm-chart__name, .bm-chart__tick, .bm-chart__drop-label, .bm-programs__end, .bm-programs__value, .bm-programs__name";
            const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
            return [...document.querySelectorAll(".bm-chart, .bm-programs__item, #hours")].flatMap((group) => {
              const boxes = [...group.querySelectorAll(labels)]
                .filter((e) => e.getClientRects().length)
                .map((e) => {
                  // The words that can be seen, not the box around them.
                  const seen = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
                  const parts = [];
                  while (seen.nextNode()) {
                    if (seen.currentNode.parentElement.closest(".bm-sr-only") || !seen.currentNode.textContent.trim()) continue;
                    const words = document.createRange();
                    words.selectNodeContents(seen.currentNode);
                    if (words.getClientRects().length) parts.push(words.getBoundingClientRect());
                  }
                  const side = (pick, name) => pick(...parts.map((part) => part[name]));
                  const box = {
                    left: side(Math.min, "left"),
                    right: side(Math.max, "right"),
                    top: side(Math.min, "top"),
                    bottom: side(Math.max, "bottom"),
                  };
                  return [e.innerText.trim().replace(/\s+/g, " "), box];
                });
              const edge = (group.closest(".bm-card") ?? group).getBoundingClientRect();
              const cutOff = boxes.filter(
                ([, box]) =>
                  box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1,
              );
              const overlapping = boxes.flatMap(([text, box], i) =>
                boxes
                  .slice(i + 1)
                  .filter(([, other]) => overlaps(box, other))
                  .map(([other]) => `${text} / ${other}`),
              );
              return [...overlapping, ...cutOff.map(([text]) => `${text} is cut off`)];
            });
          });
          assert.deepEqual(collisions, [], name);
          const unreachable = await page.evaluate(
            () => [...document.querySelectorAll(".bm-table-scroll")].filter((e) => e.scrollWidth > e.clientWidth && e.tabIndex < 0).length,
          );
          assert.equal(unreachable, 0, `${name}: a table scrolls but a keyboard can't reach it`);
          await page.close();
        }
      });
    }
  }
});

test("phone: the whole curve is on the first screen, and Maria's page is under 120 words", async () => {
  const page = await open("#maria", { viewport: phone });
  const { bottom, words } = await page.evaluate(() => {
    const mockNote = document.querySelector(".page-note").offsetHeight;
    return {
      bottom: document.querySelector(".bm-chart__plot").getBoundingClientRect().bottom - mockNote,
      words: document
        .querySelector("main")
        .innerText.split(/\s+/)
        .filter((word) => /[a-z]/i.test(word)).length,
    };
  });
  await page.screenshot({ path: `${shots}phone.png` });
  assert.ok(bottom <= phone.height, `the curve ends at ${bottom}px`);
  assert.ok(words <= 120, `${words} words`);
});

test("every width from a small phone to a laptop: no sideways scroll, and every control and state shows what it holds", async () => {
  for (const hash of ["#helper", "#story", "#story&state=DC&with=NC"]) {
    const page = await open(hash);
    if (hash === "#helper") await page.click("#edit");
    for (let width = 320; width <= 1290; width += width < 480 ? 5 : 45) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok((await sidewaysScroll(page)) <= 0, `${hash} at ${width}px scrolls sideways`);
      const hidden = await page.evaluate(() => {
        const pen = document.createElement("canvas").getContext("2d");
        return [...document.querySelectorAll("select, input.bm-field__input")]
          .filter((control) => control.getClientRects().length)
          .filter((control) => {
            const style = getComputedStyle(control);
            pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const room = control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            return pen.measureText(control.value).width > room;
          })
          .map((control) => control.id || control.value);
      });
      assert.deepEqual(hidden, [], `${hash} at ${width}px`);
      const spilling = await page.evaluate(() => {
        const inkOf = (element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect();
        };
        const tiles = [...document.querySelectorAll(".bm-map__tile")].filter((tile) => {
          const [ink, box] = [inkOf(tile), tile.getBoundingClientRect()];
          return ink.left < box.left || ink.right > box.right || ink.top < box.top || ink.bottom > box.bottom;
        });
        const rows = [...document.querySelectorAll(".bm-gains__row")].filter((row) => {
          const [name, track, ...figures] = [...row.children];
          const last = track.querySelector(".bm-gains__dot--after").getBoundingClientRect();
          return (
            inkOf(name).right > name.getBoundingClientRect().right ||
            last.right > inkOf(figures[0]).left ||
            figures.some((figure) => {
              const [ink, box] = [inkOf(figure), figure.getBoundingClientRect()];
              return ink.left < box.left || ink.right > box.right + 1;
            })
          );
        });
        return [...tiles, ...rows].map((element) => element.textContent);
      });
      assert.deepEqual(spilling, [], `${hash} at ${width}px: state figures`);
    }
  }
});

/** What runs into what, for any drawing on the page: words on a line, words on words, words off the edge. */
function collisions({ frame, words, lines, isSvg }) {
  const problems = [];
  for (const root of document.querySelectorAll(frame)) {
    const edge = root.getBoundingClientRect();
    const points = [...root.querySelectorAll(lines)].flatMap((line) => {
      const length = line.getTotalLength();
      const toScreen = line.getScreenCTM();
      return Array.from({ length: 900 }, (_, i) => line.getPointAtLength((length * i) / 899).matrixTransform(toScreen));
    });
    const boxes = [...root.querySelectorAll(words)].map((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { left, right, top, bottom, height } = range.getBoundingClientRect();
      const trim = isSvg ? height / 4 : 2; // the box is taller than the letters
      return {
        said: element.textContent,
        isPinned: element.matches(".bm-chart__tag, [font-family*=mono]"),
        left,
        right,
        top: top + trim,
        bottom: bottom - trim,
      };
    });
    const name = root.closest("[data-pair]")?.dataset.pair;
    boxes.forEach((a, i) => {
      if (a.left < edge.left - 1 || a.right > edge.right + 1) problems.push(`${name}: ${a.said} runs off`);
      if (!a.isPinned && points.some(({ x, y }) => x > a.left && x < a.right && y > a.top && y < a.bottom))
        problems.push(`${name}: ${a.said} is on a line`);
      for (const b of boxes.slice(i + 1))
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) problems.push(`${name}: ${a.said} / ${b.said}`);
    });
  }
  return problems;
}
// Every state alone, then each state beside the one ten places down the list and the one halfway down it.
const alone = everyState.map(({ code }) => [code]);
const somePairs = everyState.flatMap(({ code }, i) => [10, 25].map((step) => [code, everyState[(i + step) % everyState.length].code]));
const stylesheet = readFileSync(new URL("../../benefits-meter.css", import.meta.url), "utf8");

describe("any state, any pair", { concurrency: true }, () => {
  for (const width of [343, 720]) {
    test(`charts ${width}px wide: every name and label is clear`, async () => {
      const page = await blank();
      const charts = [...alone, ...somePairs].map(
        (codes) => `<div data-pair="${codes}" style="width:${width}px">${stateChart(codes.map(findState))}</div>`,
      );
      await page.setContent(`<!doctype html><style>${stylesheet}</style><body class="bm-root">${charts.join("")}`);
      await page.evaluate(() => document.fonts.ready);
      const problems = await page.evaluate(collisions, {
        frame: ".bm-chart",
        words: ".bm-chart__name, .bm-chart__tag, .bm-chart__drop-label",
        lines: ".bm-chart__line",
      });
      assert.deepEqual(problems, []);
    });
  }

  test("saved pictures: every name and label is clear", async () => {
    const page = await blank();
    const pays = Array.from({ length: 15 }, (_, i) => (i + 1) * 10000);
    const raises = pays.flatMap((from) => pays.filter((to) => to > from).map((to) => ({ from, to })));
    const drawings = [
      ...[[], ...alone, ...somePairs].map((codes) => [codes, shareImage(codes.map(findState), { site: "example.org" })]),
      ...raises.map((raise) => [`raise ${raise.from} to ${raise.to}`, shareImage([], { site: "example.org", raise })]),
    ];
    const pictures = drawings.map(([name, { svg }]) => `<div data-pair="${name}" style="width:1200px">${svg}</div>`);
    await page.setContent(`<!doctype html><style>${stylesheet}</style>${pictures.join("")}`);
    await page.evaluate(() => document.fonts.ready);
    const problems = await page.evaluate(collisions, {
      frame: ".bm-share-image",
      words: "text",
      lines: "path[stroke-linejoin]",
      isSvg: true,
    });
    assert.deepEqual(problems, []);
    const pastTheMargin = await page.evaluate(() =>
      [...document.querySelectorAll(".bm-share-image")].flatMap((picture) => {
        const edge = picture.getBoundingClientRect().left;
        return [...picture.querySelectorAll("text")]
          .filter((words) => words.getBoundingClientRect().left < edge + 63 || words.getBoundingClientRect().right > edge + 1137)
          .map((words) => `${picture.closest("[data-pair]").dataset.pair}: ${words.textContent}`);
      }),
    );
    assert.deepEqual(pastTheMargin, []);
  });
});

test("the pay scale lines up with the plot above it", async () => {
  for (const hash of ["#helper", "#story&state=CO"]) {
    const page = await open(hash);
    const [plot, axis] = await page.evaluate(() =>
      ["plot", "axis"].map((part) => document.querySelector(`main .bm-chart__${part}`).getBoundingClientRect().toJSON()),
    );
    assert.ok(Math.abs(plot.left - axis.left) < 1.5 && Math.abs(plot.right - axis.right) < 1.5, hash);
  }
});

test("phone: the first screen has the finding and the first states, or the whole drop", async () => {
  const onFirstScreen = {
    "#story": ".bm-map__tile:nth-child(12)",
    "#story&state=CO": ".bm-chart__plot",
    "#story&state=CO&with=TX": ".bm-chart__plot",
  };
  for (const [hash, part] of Object.entries(onFirstScreen)) {
    const page = await open(hash, { viewport: phone });
    const bottom = await page.evaluate((selector) => {
      const mockNote = document.querySelector(".page-note").offsetHeight;
      const { top, height } = document.querySelector(`main ${selector}`).getBoundingClientRect();
      return top + height * (selector === ".bm-chart__plot" ? 0.8 : 1) - mockNote; // the foot of Colorado's drop is 80% down
    }, part);
    assert.ok(bottom <= phone.height, `${hash}: ${Math.round(bottom)}px`);
  }
});

test("phone: every pay reached by keyboard can be seen whole", async () => {
  const page = await open("#helper", { viewport: phone });
  await option(page, "Now").focus();
  for (let i = 0; i < 6; i++) {
    const { text, left, right } = await page.evaluate(() => {
      const box = document.activeElement.getBoundingClientRect();
      return { text: document.activeElement.textContent, left: box.left, right: box.right };
    });
    assert.ok(left >= 0 && right <= phone.width, `${text} runs from ${left} to ${right}`);
    await page.keyboard.press("Tab");
  }
});

test("phone: every setup card can be scrolled to", async () => {
  const page = await open("", { viewport: phone });
  await page.click("#edit");
  const hidden = await page.evaluate(
    () =>
      [...document.querySelectorAll("#setup .bm-card")].filter((card) => {
        card.scrollIntoView({ block: "start" });
        return card.getBoundingClientRect().top > window.innerHeight;
      }).length,
  );
  assert.equal(hidden, 0);
});

test("a device set to dark still gets the light page", async () => {
  const page = await open("", { colorScheme: "dark" });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".bm-page")).backgroundColor), "rgb(250, 248, 245)");
});
