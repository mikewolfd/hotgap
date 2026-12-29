# The Benefits Meter: design system

Plain HTML and CSS, with no framework and no JavaScript. [See it in Claude Design](https://claude.ai/artifact/T9acnnV2rxrHE1fMr1RhgN), or start with the [brand book](claude-design/project/README.md), which covers how to use it.

This page is for changing it.

```bash
cd design/system
npm install
npm run build
npm test
```

The tests open a real browser. If Playwright says it has none, run `npx playwright install chromium`.

## Using the package

Once the consuming project links `@hotgap/design-system`, import `@hotgap/design-system/styles.css` and put `bm-root` on the page or section that uses it. Vite resolves the four local font files relative to the stylesheet. The same Paper tokens are available as `@hotgap/design-system/tokens.json`.

## One place for each thing

| To change | Edit | It reaches |
| --- | --- | --- |
| A color, size or space | `claude-design/project/tokens.json` | everything |
| How a component looks | `claude-design/project/components/bundle.css` | everything |
| How a component is used | `claude-design/project/components/<Name>/README.md` | its preview, which is the README's own example |
| A sentence, or how a figure is worked out | `design/ultimate/src/facts.js` | the mock, the handout, the pattern previews |
| The calculator's markup | `design/ultimate/src/views.js` | the same |
| The reporters' page | `design/ultimate/src/story-facts.js` and `story-views.js` | the same |
| What's in the system, and the order | `catalog.mjs` | the previews |

The figures come from `pricing/families.json`: one family in every state, worked out as already getting child care help. `pricing/price.mts` makes it with the pipeline's own code and a local copy of PolicyEngine, and takes about two minutes. The live site's data, `app/public/data/states`, prices a family applying for the first time, so it supplies only where that family would be cut off. `extract-states.mjs` puts the two together in `states.json`.

After the figures are refreshed, expect failing tests: they point at every sentence and figure in the docs that is now out of date. Correct those by hand, so someone reads them again.

`npm run build` writes everything else: `benefits-meter.css`, every `preview.html`, `states.json`, and the mock at `design/ultimate/index.html`. Don't edit those. `npm test` builds first.

## Adding a component

1. Style it in `bundle.css`, named `bm-block`, `bm-block__part` or `bm-block--variant`.
2. Write `components/<Name>/README.md`. Copy the shape of [Button](claude-design/project/components/Button/README.md).
3. Add it to `catalog.mjs`.
4. Run `npm run measure`, which records how tall its preview is and rebuilds. Then run `npm test`.

The tests fail if a class has no documentation, an example uses a class that doesn't exist, or a color, type size, space or corner skips the tokens.

## What the tests cover

| File | What it holds to |
| --- | --- |
| `stylesheet.test.mjs` | Naming, nothing leaking out, tokens everywhere, no repeats, every contrast ratio |
| `exports.test.mjs` | Both package imports, the complete stylesheet and the local font files |
| `mock/primitives.test.mjs` | Setup, timing, evidence, notices and profile cards at different widths and text sizes, plus longer pay scales |
| `docs.test.mjs` | The docs match the stylesheet. Every dollar figure in them, and every sentence with one, is something the product shows |
| `data.test.mjs` | The figures are the model's own, read from `pricing/families.json`. And the model is right where the law can be worked out by hand: taxes, the earned income credit and the coverage limits |
| `mock/system.test.mjs` | The stylesheet by itself: it leaves a host page alone, states look different, combined classes stay readable |
| `mock/accessibility.test.mjs` | axe, text size, 44px targets, headings, high contrast colors |
| `mock/layout.test.mjs` | Six screen sizes, doubled text, wider spacing, no label cut off or run into another, nothing covered by what's pinned |
| `mock/behavior.test.mjs` | Every control, the setup answers, the address |
| `mock/numbers.test.mjs` | 6,000 random households: headline, chart, table and handout agree |
| `mock/print.test.mjs` | One page, and the anonymous one says nothing about her |
| `mock/listen.test.mjs` | What a virtual screen reader says. Transcripts land in `test/mock/shots` |

What they can't tell you: whether it looks right, whether the words make sense to a family, and how it works with a real screen reader or a thumb. Those need people.

## Updating Claude Design

`claude-design/project/` is what it holds. Claude Design makes its own `tokens.css` from `tokens.json`, so there isn't one here. Someone may have edited the live copy, so compare it before sending changes. Take away what is no longer here, too, or a retired component stays on show.
