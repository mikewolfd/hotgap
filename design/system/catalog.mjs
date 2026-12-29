// What the design system contains, in the order it is shown.
// A component's preview is the HTML in its README. A pattern's preview is the product's own markup.
import { readFileSync } from "node:fs";
import { HOME } from "../ultimate/src/facts.js";
import { USUAL_RAISE, everyState, findState } from "../ultimate/src/story-facts.js";
import { raiseInEveryState, shareImage, smallCurves, stateChart, stateDrops, stateMap, stateOptions } from "../ultimate/src/story-views.js";
import {
  helpBand,
  hoursCurve,
  moneyCurve,
  moneyTable,
  payPills,
  programBars,
  shareButtons,
  stopCard,
  verdictBand,
} from "../ultimate/src/views.js";

const shell = readFileSync(new URL("../ultimate/src/index.html", import.meta.url), "utf8");
/** A part of the product's page, marked there with <!-- example:name --> … <!-- /example:name -->. */
const fromPage = (name, parts = {}) => {
  const [, html] = shell.match(new RegExp(`<!-- example:${name} -->([\\s\\S]*?)<!-- /example:${name} -->`));
  return html.replace(/<!-- build:([\w-]+) -->/g, (_, part) => parts[part]);
};

const maria = { ...HOME, view: "maria" };
const comparing = (wage, state = HOME) => ({ ...state, pick: { kind: "pay", wage } });
const stack = (...parts) => `<div class="bm-stack">${parts.join("\n")}</div>`;
const narrow = (html) => `<div style="max-width: 45rem">${html}</div>`;

export const catalog = {
  Layout: { group: "Foundations" },
  Button: { group: "Controls" },
  Pill: { group: "Controls" },
  PillInput: { group: "Controls" },
  Field: { group: "Controls" },
  Choice: { group: "Controls" },
  Band: { group: "Containers" },
  Card: { group: "Containers" },
  ProfileCard: { group: "Containers" },
  Disclosure: { group: "Containers" },
  Drawer: { group: "Containers" },
  Notice: { group: "Containers" },
  Table: { group: "Containers" },
  Chip: { group: "Details" },
  Provenance: { group: "Details" },
  Deferral: { group: "Details" },
  Legend: { group: "Details" },
  Drops: { group: "Details" },
  Reports: { group: "Details" },
  Chart: { group: "Figures" },
  ProgramBars: { group: "Figures" },
  HelpShape: { group: "Figures" },
  StateMap: { group: "Figures" },
  Gains: { group: "Figures" },
  SmallCurves: { group: "Figures" },
  Wordmark: { group: "Brand" },
  Footer: { group: "Brand" },

  Verdict: {
    group: "Patterns",
    render: () =>
      stack(
        verdictBand(HOME),
        verdictBand(comparing(20.27)),
        verdictBand(comparing(50.25)),
        verdictBand(comparing(49.75)),
        verdictBand(comparing(51, { ...HOME, wage: 11.07 })),
        verdictBand(comparing(13, { ...HOME, wage: 12, hours: 20 })),
        verdictBand(comparing(12, { ...HOME, wage: 13, hours: 20 })),
        verdictBand({ ...HOME, pick: { kind: "heavy" } }),
      ),
  },
  ComparePays: { group: "Patterns", render: () => fromPage("compare", { pays: payPills(comparing(20.27)) }) },
  MoneyCurve: {
    group: "Patterns",
    render: () =>
      narrow(
        stack(
          moneyCurve(HOME),
          moneyCurve(comparing(20.27)),
          moneyCurve(comparing(23.27)),
          moneyCurve({ ...HOME, wage: 40 }),
          moneyCurve({ ...HOME, wage: 70 }),
        ),
      ),
  },
  MoneyTable: {
    group: "Patterns",
    render: () => `<div class="bm-card">${moneyTable({ ...comparing(20.27), pins: [{ kind: "pay", wage: 50.25 }] })}</div>`,
  },
  WhereProgramsEnd: { group: "Patterns", render: () => narrow(programBars(HOME)) },
  BestHours: { group: "Patterns", render: () => narrow(stack(hoursCurve(HOME), hoursCurve(comparing(49.75)))) },
  EveryState: {
    group: "Patterns",
    render: () => stack(stateMap(), raiseInEveryState(), smallCurves(everyState.slice(0, 12))),
  },
  StateStory: {
    group: "Patterns",
    render: () =>
      stack(
        ...[["CO"], ["MD", "TN"], ["VT", "IL"]]
          .map((codes) => codes.map(findState))
          .flatMap((shown) => [stateChart(shown), stateDrops(shown)]),
      ),
  },
  PickStates: {
    group: "Patterns",
    render: () => fromPage("states", { "first-state": stateOptions("Every state", "CO"), "second-state": stateOptions("Compare with…") }),
  },
  ShareImage: {
    group: "Patterns",
    render: () =>
      `<div class="bm-stack" style="max-width: 37.5rem">${[shareImage([]), shareImage([], { raise: USUAL_RAISE }), shareImage([findState("CO")]), shareImage(["MD", "TN"].map(findState))].map(({ svg }) => svg).join("")}</div>`,
  },
  HelpOffer: { group: "Patterns", render: () => stack(helpBand(HOME), helpBand(maria), helpBand(HOME, { anonymous: true })) },
  SetupCards: {
    group: "Patterns",
    render: () => `<div class="bm-grid">${fromPage("setup")}</div>`,
  },
  StopCard: { group: "Patterns", render: stopCard },
  ShareButtons: {
    group: "Patterns",
    render: () => `<div class="bm-stack" style="max-width: 27rem; gap: var(--bm-space-2)">${shareButtons()}</div>`,
  },
};
