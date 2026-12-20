// The small pieces of HTML that the calculator and the reporters' page both use.
import { HIGHEST_YEARLY_PAY, money, thousands } from "./facts.js";

export const when = (condition, html) => (condition ? html : "");
export const each = (list, render) => list.map(render).join("\n");
export const forScreenReaders = (text) => `<span class="bm-sr-only">${text}</span>`;
/** Short for the eye, a whole phrase for the ear. */
export const twice = (seen, said) => `<span aria-hidden="true">${seen}</span>${forScreenReaders(said)}`;
export const highestPay = money(HIGHEST_YEARLY_PAY);
/** Where a pay sits on the whole scale, from 0 to 100. */
export const onScale = (yearly) => +((yearly / HIGHEST_YEARLY_PAY) * 100).toFixed(2);

/** Lets a keyboard scroll a table that is wider than its space, as any comparison is with doubled text on a phone. */
export const scrollRegion = (label) => ` role="region" aria-label="${label}" tabindex="0"`;

export const disclosure = (id, title, body) => `
<details class="bm-disclosure" id="${id}">
  <summary class="bm-disclosure__summary"><h2 class="bm-disclosure__title">${title}</h2></summary>
  <div class="bm-disclosure__body">${body}</div>
</details>`;

export const card = (title, body, { note = "", actions = "" } = {}) => `
<section class="bm-card">
  <header class="bm-card__header">
    <h2 class="bm-card__title">${title}</h2>
    ${when(note, `<p class="bm-card__note" aria-hidden="true">${note}</p>`)}
    ${when(actions, `<div class="bm-row">${actions}</div>`)}
  </header>
  ${body}
</section>`;

export const explainedButton = (id, label, explanation, variant = "") => `
<button class="bm-button bm-button--explained${when(variant, ` ${variant}`)}" id="${id}" type="button">${label}<span class="bm-button__detail">${explanation}</span></button>`;

// ---- parts of a chart ----

const PLOT = { width: 1000, height: 300 };
/** A line through `places`, each [across, down] from 0 to 100. */
export const linePath = (places) =>
  places.map(([x, y], i) => `${i ? "L" : "M"}${((x / 100) * PLOT.width).toFixed(1)},${((y / 100) * PLOT.height).toFixed(1)}`).join(" ");
/** A money scale from $0 that has room for every amount: where one sits, and the lines to draw across. */
export function moneyScale(amounts, atLeast = 0) {
  const step = 2500;
  const highest = Math.max(step, atLeast, Math.ceil(Math.max(...amounts) / step) * step);
  const yOf = (amount) => +(100 - (amount / highest) * 100).toFixed(2);
  return { highest, yOf, marks: Array.from({ length: highest / step + 1 }, (_, i) => highest - i * step) };
}
export const gridlines = ({ marks, yOf }) =>
  each(
    marks,
    (amount) =>
      `<span class="bm-chart__gridline" style="--y:${yOf(amount)}" aria-hidden="true"><span class="bm-chart__gridline-label">${money(amount)}</span></span>`,
  );
export const dropLine = (yearly, variant = "") => {
  const x = ((yearly / HIGHEST_YEARLY_PAY) * PLOT.width).toFixed(1);
  return `<line class="bm-chart__drop${variant}" x1="${x}" y1="0" x2="${x}" y2="${PLOT.height}"></line>`;
};
export const plotSvg = (label, shapes) =>
  `<svg class="bm-chart__svg" viewBox="0 0 ${PLOT.width} ${PLOT.height}" preserveAspectRatio="none" role="img" aria-label="${label}">${shapes}</svg>`;
export const listOf = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);

/** The pay scale under a chart. The ends always show; the marks between them go when there is no room. */
export const payTicks = (pays) =>
  pays
    .map((pay, i) => {
      const isBetween = i > 0 && i < pays.length - 1;
      return `<span class="bm-chart__tick${when(isBetween, " bm-chart__optional")}" style="--x:${onScale(pay)}">${thousands(pay)}</span>`;
    })
    .join("\n    ");
