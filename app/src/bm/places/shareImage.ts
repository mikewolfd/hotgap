import { bmT } from "../../lib/copy.js";
import { listOf, money } from "../../lib/format.js";
import { formatOfADollar, lastPay, renderMessage, type BmTranslator, type StoryViewModel } from "../model/index.js";
import { each, esc, onScale, payTickValues, when } from "../shared/html.js";
import {
  centsExample, chartTitle, cleanPlaces, dropSummary, familyLabel, helpPath, keptMethodKey, layOut, scopeAssumptions,
  mapNote, mapSeries, raiseScale, rulesLine, thousands,
} from "./storyViews.js";
import { coverageShape, TILES } from "./tiles.js";
import { coverageStatus, hasKids, healthFacts, programDrop, programFacts, rankAmount, rankDetail, rankTitle } from "./benefitViews.js";

export interface ShareSvgResult { svg: string; width: number; height: number }
export interface BuildShareSvgOptions { site?: string; raiseOnly?: boolean; t?: BmTranslator }

const width = 1200;
type Anchor = "start" | "middle" | "end";
function text(x: number, y: number, size: number, words: string, anchor: Anchor = "start", tone = "ink", weight = 600, mono = false) {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="var(--bm-${tone})" font-family="var(--font-bm-${mono ? "mono" : "sans"})">${esc(words)}</text>`;
}

function wrap(words: string, length: number): string[] {
  const lines: string[] = [];
  for (const word of words.split(/\s+/)) {
    const last = lines.at(-1);
    if (last && last.length + word.length < length) lines[lines.length - 1] += " " + word;
    else for (let i = 0; i < word.length; i += length) lines.push(word.slice(i, i + length));
  }
  return lines;
}

function publicAddress(vm: StoryViewModel, site = vm.provenance.canonicalHref): string {
  const href = cleanPlaces(vm.provenance.canonicalHref, vm.shown.map(s => s.code), vm.familyId, vm.raise.range, vm.benefit);
  if (!site || site.startsWith("/")) return href;
  try {
    const absolute = /^https?:\/\//i.test(site);
    const url = new URL(absolute ? site : "https://" + site);
    return (absolute ? url.origin : url.host) + href;
  } catch { return href; }
}

function mapPicture(vm: StoryViewModel, top: number, t: BmTranslator) {
  const series = mapSeries(vm, t);
  const gapCodes = vm.countsCare
    ? new Set(vm.allStates.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code))
    : new Set<string>();
  const shapes = each(vm.allStates, s => {
    const [row, col] = TILES[s.code];
    const x = 74 + (col - 1) * 88, y = top + (row - 1) * 112;
    const { value, second, shares, scaleTop } = series.get(s.code)!;
    const limit = vm.benefit === "childcare" ? s.help.cutOffSoonerAnnual : null;
    const mark = limit === null || limit > scaleTop ? "" : `<rect x="${x + 5 + onScale(limit, scaleTop) * 0.72}" y="${y + 34}" width="2" height="40" fill="var(--bm-card)"/>`;
    const codeLabel = gapCodes.has(s.code) ? s.code + "*" : s.code;
    const color = (vm.benefit === "aca" || vm.benefit === "credits") && s.series!.extraPeakAnnual > 0 ? "compare" : "bar";
    const height = second ? 30 : 40;
    const shape = vm.benefit === "medicaid" ? coverageShape(s.coverage, scaleTop, hasKids(vm), x + 6, y + 33, 72, height)
      : `<path d="${helpPath(shares, x + 6, y + 33, 72, height)}" fill="var(--bm-${color})"/>`;
    const size = Math.min(second ? 17 : 20, 120 / Math.max(value.length, second.length));
    return `<rect x="${x}" y="${y}" width="84" height="108" rx="6" fill="var(--bm-card)" stroke="var(--bm-line)" stroke-width="2"/>
      <rect x="${x + 6}" y="${y + 33}" width="72" height="${height}" fill="var(--bm-fill)"/>
      ${shape}${mark}
      ${text(x + 42, y + 27, 25, codeLabel, "middle", "ink", 700)}${text(x + 42, y + (second ? 82 : 99), size, value, "middle")}${second ? text(x + 42, y + 102, size, second, "middle") : ""}`;
  });
  return { shapes, bottom: top + 8 * 112 };
}

function programRanks(vm: StoryViewModel, top: number, t: BmTranslator) {
  const kids = vm.benefit === "medicaid" && hasKids(vm);
  const count = Math.ceil(vm.ranked.length / 2);
  const max = Math.max(1, ...vm.ranked.map(s => Math.max(s.rankValue ?? 0, kids ? lastPay(s.coverage.kids) ?? 0 : 0)));
  const key = wrap(t(kids ? "places.medicaidRankKids" : `places.${vm.benefit}RankNote`), 76);
  const start = top + key.length * 32 + 48;
  const details = vm.ranked.map(s => wrap(rankDetail(vm, s, t), 51));
  const rowHeight = 44 + 22 * Math.max(...details.map(lines => lines.length));
  const lines = each(vm.ranked, (s, i) => {
    const x = i < count ? 66 : 620, y = start + i % count * rowHeight;
    const name = s.name + (vm.countsCare && s.ccdfModelStatus === "entry_only_model_gap" ? "*" : "");
    const child = lastPay(s.coverage.kids);
    const value = rankAmount(vm, s, t) + (kids ? " / " + (child === null ? t("places.none") : money(child)) : "");
    const tone = vm.benefit === "medicaid" && !s.coverage.expanded ? "warn" : "bar";
    const bar = (n: number | null, line: number, color: string) =>
      `<rect x="${x + 200}" y="${line}" width="${onScale(n ?? 0, max)}" height="7" fill="var(--bm-${color})"/>`;
    return text(x, y, Math.min(21, 285 / name.length), name) +
      bar(s.rankValue, y - 15, tone) + (kids ? bar(child, y - 5, "compare") : "") +
      text(x + 510, y, Math.min(20, 300 / value.length), value, "end", "ink", 600, true) +
      each(details[i], (line, j) => text(x, y + 24 + 22 * j, 16, line, "start", "text-soft", 500));
  });
  return { shapes: each(key, (words, i) => text(66, top + 24 + i * 32, 23, words)) + lines, bottom: start + count * rowHeight };
}

function coveragePicture(vm: StoryViewModel, top: number, t: BmTranslator) {
  const axis = Math.max(...vm.shown.map(s => s.axisTop));
  let y = top;
  const shapes = each(vm.shown, s => {
    const header = text(66, y + 42, 30, s.name) + text(1134, y + 42, 26, coverageStatus(s, t), "end");
    y += 60;
    return header + each(healthFacts(vm, s, t), ({ label, value, bands, tone }) => {
      y += 85;
      return text(66, y - 46, 24, label) + text(1134, y - 46, 24, value, "end") +
        `<rect x="66" y="${y - 30}" width="1068" height="18" fill="var(--bm-fill)"/>` +
        each(bands, b => `<rect x="${66 + onScale(b.from, axis) * 10.68}" y="${y - 30}" width="${Math.max(1, onScale(b.through - b.from, axis) * 10.68)}" height="18" fill="var(--bm-${tone})"/>`);
    });
  });
  return { shapes, bottom: y };
}

function raisePicture(vm: StoryViewModel, top: number, t: BmTranslator) {
  const { rows, range } = vm.raise;
  const scale = raiseScale(rows), count = Math.ceil(rows.length / 2);
  const dot = (x: number, y: number, tone: string, solid: boolean) =>
    `<circle cx="${x}" cy="${y}" r="${solid ? 4 : 8}" fill="var(--bm-${solid ? tone : "paper"})" stroke="var(--bm-${tone})" stroke-width="3"/>`;
  const key = dot(74, top + 20, "bar", false) + text(95, top + 28, 24, t("places.imageMonthly", { pay: money(range.from) })) +
    dot(444, top + 20, "bar", true) + text(464, top + 28, 24, t("places.imageMonthly", { pay: money(range.to) })) +
    text(1135, top + 28, 24, t("places.keptPerDollar"), "end");
  const gapCodes = vm.countsCare
    ? new Set(vm.allStates.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code))
    : new Set<string>();
  const lines = each(rows, (r, i) => {
    const left = i < count ? 66 : 620, y = top + 82 + i % count * 36;
    const from = left + 213 + scale(r.beforeMonthly) * 90, to = left + 213 + scale(r.afterMonthly) * 90;
    const tone = r.isLoss ? "drop" : "bar";
    const rowName = gapCodes.has(r.code) ? r.name + "*" : r.name;
    return text(left, y, Math.min(23, 300 / rowName.length), rowName, "start", "ink", 500) +
      `<line x1="${from}" x2="${to}" y1="${y - 8}" y2="${y - 8}" stroke="var(--bm-${tone})" stroke-width="4"/>` +
      dot(from, y - 8, tone, false) + dot(to, y - 8, tone, true) +
      text(left + 416, y, 22, money(r.afterMonthly), "end", "ink", 500, true) +
      text(left + 514, y, 22, formatOfADollar(r.shareOfExtraDollar), "end", r.isLoss ? "bad" : "good", 700, true);
  });
  return { shapes: key + lines, bottom: top + 72 + count * 36 };
}

function chartPicture(vm: StoryViewModel, top: number, t: BmTranslator) {
  const { lines, scale, drops } = layOut(vm, t);
  const { shown, chartAxisTop } = vm;
  const color = (i: number) => i ? "compare" : "ink";
  const labels = shown.flatMap((s, i) => wrap(vm.benefit === "all" ? dropSummary(s, t)
    : [s.name, ...programFacts(vm, s, t), ...(vm.benefit === "aca" || vm.benefit === "credits" ? [programDrop(s, t)] : [])].join(" · "), 62)
    .map(words => ({ words, i })));
  const header = text(66, top + 24, 27, chartTitle(vm, t)) + each(labels, ({ words, i }, j) =>
    text(66, top + 66 + j * 34, 24, words, "start", color(i)));
  const y = top + 96 + labels.length * 34, height = Math.max(360, scale.marks.length * 48);
  const foot = y + height;
  const across = (pct: number) => +(196 + pct * 9.36).toFixed(1);
  const down = (pct: number) => +(y + pct * height / 100).toFixed(1);
  const grid = each(scale.marks, amount => {
    const row = down(scale.yOf(amount));
    return `<path d="M196 ${row}H1132" stroke="var(--bm-line)" stroke-width="2"/>` +
      text(182, row + 9, 24, money(amount), "end", "text-soft", 500, true);
  });
  const curves = lines.map((line, i) => {
    const at = drops[i];
    const path = line.map(([x, y], k) => `${k ? "L" : "M"}${across(x)},${down(y)}`).join(" ");
    return (at === null ? "" : `<path d="M${across(at)} ${y}V${foot}" stroke="var(--bm-${color(i)})" stroke-width="3" stroke-dasharray="9 7"/>`) +
      `<path d="${path}" fill="none" stroke="var(--bm-${color(i)})" stroke-width="6" stroke-linejoin="round"${when(i, ' stroke-dasharray="18 10"')}/>`;
  }).reverse().join("");
  const ticks = each(payTickValues(chartAxisTop), pay => text(across(onScale(pay, chartAxisTop)), foot + 38, 24, thousands(pay),
    !pay ? "start" : pay === chartAxisTop ? "end" : "middle", "text-soft", 500, true));
  return { shapes: header + grid + curves + ticks + text(664, foot + 78, 25, t("places.axis"), "middle"), bottom: foot + 96 };
}

export function buildShareSvg(vm: StoryViewModel, opts: BuildShareSvgOptions = {}): ShareSvgResult {
  const { t = bmT } = opts;
  const country = vm.mode === "country", raise = country && opts.raiseOnly, map = country && !raise;
  const title = raise && vm.benefit !== "all" ? rankTitle(vm, t) : renderMessage(raise ? vm.raise.title : vm.finding.title, t);
  const family = familyLabel(vm.familyId, t);
  const site = publicAddress(vm, opts.site);
  const states = country ? vm.allStates : vm.shown;
  const gaps = states.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.name);
  const rules = rulesLine(vm.provenance, t);
  const about = [family, country ? t("places.counties") : listOf(states.map(s => s.where)),
    map ? mapNote(vm, t) : !country && vm.benefit === "medicaid" ? chartTitle(vm, t) : vm.mode === "pair" ? t("places.lines", { first: states[0].name, second: states[1].name }) : ""].filter(Boolean).join(" · ");
  const howToRead = t("places.howToRead") + (vm.nationalCounts.cutOffSoonerCount > 0 ? " " + t("places.howToReadNewLimit") : "");
  const notes = [map && vm.benefit === "childcare" ? howToRead : vm.benefit === "all" ? t(keptMethodKey(vm.familyId))
      : map && vm.benefit === "medicaid" ? t(hasKids(vm) ? "places.healthKey" : "places.adultKey") : renderMessage(vm.finding.detail, t),
    scopeAssumptions(vm, t, states.length === 1 ? states[0] : undefined),
    vm.countsCare && (country || !gaps.length) && t("method.careLimit"), gaps.length > 0 && vm.countsCare && (map || raise ? "*" : "") + t(gaps.length > 1 ? "programs.ccdfModelGapMulti" : "programs.ccdfModelGap", { state: listOf(gaps) }),
    raise && centsExample(vm.raise, t), t("places.imageEstimate"), rules].filter(Boolean).join(" ");
  const titles = wrap(title, 40), context = wrap(about, 64), footnotes = wrap(notes, 74);
  const aboutY = 132 + titles.length * 56;
  const picture = map ? mapPicture : raise ? (vm.benefit === "all" ? raisePicture : programRanks)
    : vm.benefit === "medicaid" ? coveragePicture : chartPicture;
  const { shapes, bottom } = picture(vm, aboutY + context.length * 38, t);
  const height = Math.ceil(bottom + 68 + footnotes.length * 34);
  const svg = `<svg class="bm-share-image" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(title + " " + rules)}">
    <desc>${esc(family + ". " + notes + " " + site)}</desc>
    <rect width="${width}" height="${height}" fill="var(--bm-paper)"/>
    <path d="M66 68h28v-18" fill="none" stroke="var(--bm-brand)" stroke-width="6"/>
    ${text(108, 70, 30, t("brand.name"), "start", "ink", 800)}
    ${text(1134, site.length > 94 ? 98 : 70, Math.min(24, (site.length > 94 ? 1650 : 1140) / site.length), site, "end", "text-soft", 500, true)}
    ${each(titles, (line, i) => text(66, 144 + i * 56, 44, line, "start", "ink", 800))}
    ${each(context, (line, i) => text(66, aboutY + i * 38, 27, line, "start", "ink", 500))}
    ${shapes}
    ${each(footnotes, (line, i) => text(66, bottom + 48 + i * 34, 24, line, "start", "text-soft", 500))}
  </svg>`;
  return { svg, width, height };
}

export async function renderSvgToPng(drawing: ShareSvgResult, filename: string): Promise<File> {
  // An SVG loaded as an image cannot load external fonts, even from the same origin.
  async function inlineFont(rule: CSSFontFaceRule, base: string) {
    const src = rule.style.getPropertyValue("src");
    const match = /url\(["']?([^"')]+)/.exec(src);
    if (!match || match[1].startsWith("data:")) return rule.cssText;
    const url = new URL(match[1], base);
    if (url.origin !== location.origin) return "";
    const response = await fetch(url);
    if (!response.ok) return "";
    const bytes = new Uint8Array(await response.arrayBuffer());
    const encoded = btoa(Array.from(bytes, n => String.fromCharCode(n)).join(""));
    return rule.cssText.replace(match[1], "data:font/woff2;base64," + encoded);
  }

  const styles: (string | Promise<string>)[] = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSFontFaceRule && /Libre Franklin|IBM Plex Mono/.test(rule.style.fontFamily)) {
          styles.push(inlineFont(rule, sheet.href ?? document.baseURI).catch(() => ""));
        } else if (rule instanceof CSSStyleRule && rule.selectorText === ":root" && rule.cssText.includes("--bm-")) {
          styles.push(rule.cssText);
        }
      }
    } catch { continue; }
  }
  const css = (await Promise.all(styles)).join("\n");
  const svg = drawing.svg.replace("<rect", () => `<style>${esc(css)}</style><rect`);
  const picture = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = drawing.width;
    canvas.height = drawing.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(picture, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("PNG unavailable");
    return new File([blob], filename, { type: "image/png" });
  } finally { URL.revokeObjectURL(url); }
}

export async function saveSharePng(drawing: ShareSvgResult, filename: string): Promise<"shared" | "downloaded"> {
  const file = await renderSvgToPng(drawing, filename);
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return "shared";
  }
  const link = document.createElement("a");
  link.download = filename;
  link.href = URL.createObjectURL(file);
  try { link.click(); } finally { setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
  return "downloaded";
}
