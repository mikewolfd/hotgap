import { esc } from "../../lib/format.js";

export { esc };
export const PLOT_BOX = { width: 1000, height: 300 } as const;
export const when = (condition: unknown, html: string): string => condition ? html : "";
export const each = <T>(list: readonly T[], render: (item: T, index: number) => string): string =>
  list.map(render).join("\n");

export const forScreenReaders = (text: string) => `<span class="bm-sr-only">${esc(text)}</span>`;
export const twice = (seen: string, said: string) => `<span aria-hidden="true">${esc(seen)}</span>${forScreenReaders(said)}`;
export const scrollRegion = (label: string) => ` role="region" aria-label="${esc(label)}" tabindex="0"`;

export function disclosure(id: string, title: string, bodyHtml: string, opts: { open?: boolean } = {}): string {
  return `<details class="bm-disclosure" id="${esc(id)}"${when(opts.open, " open")}>
  <summary class="bm-disclosure__summary"><h2 class="bm-disclosure__title">${esc(title)}</h2></summary>
  <div class="bm-disclosure__body">${bodyHtml}</div>
</details>`;
}

export function card(title: string, bodyHtml: string, opts: { note?: string; actionsHtml?: string; className?: string } = {}): string {
  return `<section class="bm-card${when(opts.className, " " + esc(opts.className))}">
  <header class="bm-card__header">
    <h2 class="bm-card__title">${esc(title)}</h2>
    ${when(opts.note, `<p class="bm-card__note">${esc(opts.note)}</p>`)}
    ${when(opts.actionsHtml, `<div class="bm-row">${opts.actionsHtml}</div>`)}
  </header>
  ${bodyHtml}
</section>`;
}

export function explainedButton(id: string, label: string, explanation: string, variant = ""): string {
  return `<button class="bm-button bm-button--explained${when(variant, " " + esc(variant))}" id="${esc(id)}" type="button">${esc(label)}<span class="bm-button__detail">${esc(explanation)}</span></button>`;
}

export function onScale(yearly: number, axisTop: number): number {
  return axisTop > 0 ? +Math.min(100, Math.max(0, 100 * yearly / axisTop)).toFixed(2) : 0;
}

export interface MoneyScale {
  highest: number;
  lowest: number;
  step: number;
  yOf: (amount: number) => number;
  marks: number[];
}

export function moneyScale(amounts: readonly number[], atLeast = 0, stepOverride?: number): MoneyScale {
  const peak = Math.max(0, atLeast, ...amounts);
  const step = stepOverride === 0
    ? (peak <= 600 ? 250 : peak <= 1500 ? 500 : peak <= 3500 ? 1000 : 2500)
    : (stepOverride ?? 2500);
  const highest = Math.ceil(Math.max(step, peak) / step) * step;
  const minVal = Math.min(0, ...amounts);
  const lowest = minVal < 0 ? Math.floor(minVal / 500) * 500 : 0;
  const span = highest - lowest;
  const marks: number[] = [];
  for (let v = highest; v >= 0; v -= step) marks.push(v);
  if (lowest <= -1000) marks.push(lowest);
  return {
    highest, lowest, step,
    yOf: amount => +(100 * (highest - amount) / span).toFixed(2),
    marks,
  };
}

export function linePath(places: readonly (readonly [number, number])[]): string {
  return places.map(([x, y], i) =>
    `${i ? "L" : "M"}${(x * PLOT_BOX.width / 100).toFixed(1)},${(y * PLOT_BOX.height / 100).toFixed(1)}`
  ).join(" ");
}

export function gridlines({ marks, yOf }: MoneyScale, formatMoney: (n: number) => string): string {
  return each(marks, amount =>
    `<span class="bm-chart__gridline" style="--y:${yOf(amount)}" aria-hidden="true"><span class="bm-chart__gridline-label">${esc(formatMoney(amount))}</span></span>`);
}

export function dropLine(yearly: number, axisTop: number, variant = ""): string {
  const x = (onScale(yearly, axisTop) * PLOT_BOX.width / 100).toFixed(1);
  return `<line class="bm-chart__drop${esc(variant)}" x1="${x}" y1="0" x2="${x}" y2="${PLOT_BOX.height}"></line>`;
}

export function plotSvg(label: string, shapesHtml: string): string {
  return `<svg class="bm-chart__svg" viewBox="0 0 ${PLOT_BOX.width} ${PLOT_BOX.height}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">${shapesHtml}</svg>`;
}

export function payTickValues(axisTop: number, dense = false): number[] {
  if (!Number.isFinite(axisTop) || axisTop <= 0) return [0];
  const step = dense ? 25_000 : 50_000;
  const ticks = [0];
  // Keep a half-interval clear at the right edge, including on longer axes.
  const gap = Math.min(step / 2, axisTop * 0.15);
  for (let pay = step; pay <= axisTop - gap; pay += step) ticks.push(pay);
  return [...ticks, axisTop];
}

export function payTicks(pays: readonly number[], axisTop: number, formatThousands: (n: number) => string): string {
  return each(pays, (pay, i) => `<span class="bm-chart__tick${when(i > 0 && i < pays.length - 1, " bm-chart__optional")}" style="--x:${onScale(pay, axisTop)}">${esc(formatThousands(pay))}</span>`);
}
