// What the design system contains, in the order it is shown.
// A component's preview is the HTML in its README. A pattern's preview is the product's own markup.
import { readFileSync } from "node:fs";
import { HOME } from "../ultimate/src/facts.js";
import {
  helpBand,
  hoursStrip,
  moneyCurve,
  moneyTable,
  payPills,
  programBars,
  shareButtons,
  stopCard,
  twoStateChart,
  verdictBand,
} from "../ultimate/src/views.js";

const shell = readFileSync(new URL("../ultimate/src/index.html", import.meta.url), "utf8");
/** A part of the product's page, marked there with <!-- example:name --> … <!-- /example:name -->. */
const fromPage = (name, parts = {}) => {
  const [, html] = shell.match(new RegExp(`<!-- example:${name} -->([\\s\\S]*?)<!-- /example:${name} -->`));
  return html.replace(/<!-- build:(\w+) -->/g, (_, part) => parts[part]);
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
  Disclosure: { group: "Containers" },
  Table: { group: "Containers" },
  Chip: { group: "Details" },
  Legend: { group: "Details" },
  Drops: { group: "Details" },
  Chart: { group: "Figures" },
  ProgramBars: { group: "Figures" },
  HoursStrip: { group: "Figures" },
  Wordmark: { group: "Brand" },
  Footer: { group: "Brand" },

  Verdict: {
    group: "Patterns",
    render: () =>
      stack(
        verdictBand(HOME),
        verdictBand(comparing(20.27)),
        verdictBand(comparing(26.5)),
        verdictBand(comparing(26.3)),
        verdictBand(comparing(51.38, { ...HOME, wage: 11.38 })),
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
    render: () => `<div class="bm-card">${moneyTable({ ...comparing(20.27), pins: [{ kind: "pay", wage: 26.5 }] })}</div>`,
  },
  WhereProgramsEnd: { group: "Patterns", render: () => narrow(programBars(HOME)) },
  BestHours: { group: "Patterns", render: () => narrow(stack(hoursStrip(HOME))) },
  TwoStates: { group: "Patterns", render: () => stack(twoStateChart()) },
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
