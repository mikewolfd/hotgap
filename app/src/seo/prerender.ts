import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CurvePoint, StateFileJson, SummaryJson } from "@hotgap/core";
import en from "../i18n/en.json" with { type: "json" };
import {
  ALL_STATE_ENTRIES,
  CANONICAL_ORIGIN,
  canonicalUrl,
  CORE_SEO_PAGES,
  englishStateName,
  FORBIDDEN_SEO_COPY,
  GUIDE_ENTRIES,
  STATE_NEIGHBORS,
  statePagePath,
  stateSlug,
  type CoreSeoPage,
  type SeoFaqItem,
} from "./catalog.js";
import { buildAllGuides, guideSchemaJsonLd, type GuideBuildContext, type RenderedGuideSpec } from "./guides.js";

type SummaryMetrics = SummaryJson["states"][string][string];

const REPOSITORY_URL = "https://github.com/mikewolfd/hotgap";
const ISSUES_URL = `${REPOSITORY_URL}/issues`;

/** States without a broad individual state income tax. */
const NO_INCOME_TAX_STATES = new Set(["AK", "FL", "NV", "NH", "SD", "TN", "TX", "WA", "WY"]);

/** Basic Health Programs (200% FPL, or 250% FPL in NY) sitting between adult Medicaid and ACA Marketplace. */
const BHP_INFO: Readonly<Record<string, { name: string; ceilingPct: number }>> = {
  DC: { name: "Healthy DC Plan", ceilingPct: 200 },
  MN: { name: "MinnesotaCare", ceilingPct: 200 },
  NY: { name: "Essential Plan", ceilingPct: 250 },
  OR: { name: "OHP Bridge", ceilingPct: 200 },
};

interface ProgramNameEntry {
  officialName: string;
  shortName?: string;
  plainName: string;
  statutoryRegister: string;
  sourceUrl: string;
  verifiedOn: string;
}

interface ProgramNamesTable {
  federal: Record<string, ProgramNameEntry>;
  states: Record<string, Record<string, ProgramNameEntry>>;
}

interface LocalOfficeEntry {
  agencyName?: string;
  phone?: string;
  phoneLabel?: string;
  url?: string;
  sourceUrl?: string;
  verifiedOn?: string;
}

interface LocalOfficesTable {
  states: Record<string, LocalOfficeEntry>;
}

interface StateDefaultEntry {
  countyFips: string;
  monthlyRent: number;
  monthlyChildcareInfant?: number;
  monthlyChildcareToddler?: number;
  monthlyChildcarePreschool?: number;
  monthlyChildcareSchoolAge?: number;
}

interface StateDefaultsFile {
  states: Record<string, StateDefaultEntry>;
}

interface ReportingRuleEntry {
  scope?: string;
  triggerSummary?: string;
  stateNote?: string;
  citation?: string;
  verifiedOn?: string;
}

interface ReportingRulesFile {
  federal: Record<string, ReportingRuleEntry>;
  states: Record<string, Record<string, ReportingRuleEntry>>;
}

interface EmpiricalValue {
  status: string;
  value: number | null;
  vintage?: string | null;
}

interface StateEmpiricalEntry {
  ccdfModelStatus?: string;
  eitcParticipation?: EmpiricalValue;
  snapTakeUp?: EmpiricalValue;
  ccdfTakeUp?: EmpiricalValue;
  ccdfWaitlist?: EmpiricalValue;
}

interface CcdfBalanceEntry {
  policy: string;
  sourceNote?: string;
}

interface UnclaimedRuleEntry {
  snapGrossLimitPctFpl: number;
  snapEarnedLimitPctFpl?: number;
  snapCareLimitPctFpl?: number;
  snapAssetTestWaived: boolean;
  medicaidExpansion: boolean;
  adultMedicaidLimitPctFpl: number | null;
  parentMedicaidLimitPctFpl: number | null;
}

interface StateDataBundle {
  summary: SummaryJson;
  programNames: ProgramNamesTable;
  localOffices: LocalOfficesTable;
  stateDefaults: Record<string, StateDefaultEntry>;
  countyNames: Record<string, string>;
  reportingRules: ReportingRulesFile;
  ccdfBalance: { states: Record<string, CcdfBalanceEntry> };
  empirical: Record<string, StateEmpiricalEntry>;
  unclaimedRules: Record<string, UnclaimedRuleEntry>;
  stateFiles: Record<string, StateFileJson>;
}

export interface EffectiveDrop {
  loss: number;
  at: number | null;
  programLabels: readonly string[];
  rawPrograms: readonly string[];
}

const FEATURED_STATE_CODES = ["CA", "TX", "FL", "NY", "OH", "MA", "VA", "NC", "IL", "DC"] as const;

const esc = (s: string): string =>
  s.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Safe JSON-LD script serialization that escapes closing script tags and HTML angle brackets. */
const jsonLdScript = (obj: unknown): string =>
  `<script type="application/ld+json">${JSON.stringify(obj).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026")}</script>`;

const usd = (n: number | null | undefined): string =>
  n == null ? "" : `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

const monthlyUsd = (annual: number | null | undefined): string =>
  annual == null ? "" : `$${Math.round(Math.abs(annual) / 12).toLocaleString("en-US")}/mo`;

const hourlyUsd = (annual: number | null | undefined): string =>
  annual == null ? "" : `$${Math.round(Math.abs(annual) / 2080)}/hr`;

const payRangeWords = (lo: number | null | undefined, hi: number | null | undefined): string => {
  if (lo == null || hi == null) return "the modeled pay range";
  return `${hourlyUsd(lo)} to ${hourlyUsd(hi)} full time, or ${usd(lo)} to ${usd(hi)}/yr`;
};

const dropAmountWords = (drop: number, at: number | null | undefined): string =>
  at == null
    ? `${monthlyUsd(drop)} (${usd(drop)}/yr)`
    : `${monthlyUsd(drop)} (${usd(drop)}/yr) near ${hourlyUsd(at)} (${usd(at)}/yr)`;

const dropClause = (drop: number, at: number | null | undefined, programs: string): string =>
  at == null
    ? `${monthlyUsd(drop)} (${usd(drop)}/yr) drop from ${programs}`
    : `${monthlyUsd(drop)} (${usd(drop)}/yr) drop from ${programs} near ${hourlyUsd(at)} (${usd(at)}/yr)`;

/** Choose natural English indefinite article ("a" vs "an") before a program name. */
export function withArticle(phrase: string): string {
  const trimmed = phrase.trim();
  if (!trimmed) return "a";
  if (/^(?:uni|use|eur|one|once)/i.test(trimmed)) return `a ${trimmed}`;
  if (/^[aeiou]/i.test(trimmed)) return `an ${trimmed}`;
  return `a ${trimmed}`;
}

/** Natural-English clause without stutter or singular/plural bugs. */
export function keepClause(rate: number | null | undefined): string {
  if (rate == null) return "varies across pay levels";
  const cents = Math.round(rate * 100);
  const absCents = Math.abs(cents);
  const unit = absCents === 1 ? "cent" : "cents";
  if (cents < 0) return `loses ${absCents} ${unit} for each extra dollar`;
  if (cents === 0) return "keeps about 0 cents of each extra dollar";
  if (cents >= 100) return `keeps $${rate.toFixed(2)} for each extra dollar`;
  return `keeps ${cents} ${unit} of each extra dollar`;
}

const keepTableCell = (rate: number | null | undefined): string => {
  if (rate == null) return "Varies";
  const cents = Math.round(rate * 100);
  if (cents < 0) return `Loses ${Math.abs(cents)}¢ per $1`;
  if (cents >= 100) return `$${rate.toFixed(2)} per $1`;
  return `${cents}¢ per $1`;
};

const isoDay = (iso: string): string => iso.slice(0, 10);

const niceDate = (iso: string): string => {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime())
    ? isoDay(iso)
    : new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
};

/** Clean bureaucratic words without breaking grammar (phrase-first). */
export function sanitizeCopy(text: string, isDC = false): string {
  let out = text
    .replaceAll("\u2014", " - ")
    .replace(/\bChild care eligibility\b/g, "Child care help")
    .replace(/\bchild care eligibility\b/g, "child care help")
    .replace(/\beligibility period\b/gi, "certification period")
    .replace(/\beligibility\b/gi, "qualification")
    .replace(/\bportal\b/gi, "site")
    .replace(/\bverify\b/gi, "confirm")
    .replace(/\bcompliance\b/gi, "rules")
    .replace(/\bcase\b/gi, "situation");
  if (isDC) {
    out = out.replace(/\bstate median income\b/gi, "District median income (SMI)");
  }
  return out;
}

function localNameFor(table: ProgramNamesTable, state: string, program: string): string {
  const key = program === "schoolmeals" ? "schoolMeals" : program === "headstart" ? "headStart" : program;
  const entry = table.states[state]?.[key] ?? table.federal[key];
  if (!entry) return program.toUpperCase();
  const raw = entry.shortName || entry.officialName || entry.plainName;
  return sanitizeCopy(raw, state === "DC");
}

function joinList(items: readonly string[]): string {
  const uniq = [...new Set(items.filter(Boolean))];
  if (!uniq.length) return "taxes and benefit phase-outs";
  if (uniq.length === 1) return uniq[0]!;
  if (uniq.length === 2) return `${uniq[0]} and ${uniq[1]}`;
  return `${uniq.slice(0, -1).join(", ")}, and ${uniq.at(-1)}`;
}

function formatProgramList(table: ProgramNamesTable, state: string, programs: readonly string[]): string {
  if (!programs.length) return "taxes and benefit phase-outs";
  return joinList(programs.map(p => localNameFor(table, state, p)));
}

/** Infer program cause directly from two adjacent curve points when summary attribution is empty or filtered. */
function inferDropPrograms(
  code: string,
  table: ProgramNamesTable,
  prev: CurvePoint,
  curr: CurvePoint,
): { rawPrograms: string[]; labels: string[] } {
  const raw: string[] = [];
  const labels: string[] = [];
  const prevPrograms = (prev.programs ?? {}) as Record<string, number>;
  const currPrograms = (curr.programs ?? {}) as Record<string, number>;
  const progKeys = new Set([...Object.keys(prevPrograms), ...Object.keys(currPrograms)]);
  for (const key of progKeys) {
    const diff = (currPrograms[key] ?? 0) - (prevPrograms[key] ?? 0);
    if (diff <= -400) {
      raw.push(key);
      labels.push(localNameFor(table, code, key));
    }
  }
  const cbDiff = (curr.childcareBill ?? 0) - (prev.childcareBill ?? 0);
  if (cbDiff >= 500 && !raw.includes("childcare")) {
    raw.push("childcare");
    labels.push(localNameFor(table, code, "childcare"));
  }
  const spaDiff = (curr.statePremiumAssistance ?? 0) - (prev.statePremiumAssistance ?? 0);
  if (spaDiff <= -500) {
    raw.push("statePremiumAssistance");
    labels.push(code === "MA" ? "ConnectorCare" : `${englishStateName(code)} premium assistance`);
  }
  const medOopDiff = (curr.medicalOOP ?? 0) - (prev.medicalOOP ?? 0);
  if (labels.length === 0 && medOopDiff >= 1000 && BHP_INFO[code]) {
    raw.push("bhp");
    labels.push(BHP_INFO[code]!.name);
  }
  return { rawPrograms: raw, labels };
}

/**
 * Resolve the true headline drop for a state/archetype:
 * - Filters out transient 1-2 point sub-minimum-wage PolicyEngine CCDF oscillations
 *   (LA/OK at $13k-$15k where CCDF immediately bounces back >50% within 3 steps) so
 *   state pages report the real persistent exit cliff instead of a $6-$7/hr glitch.
 * - Attributes previously unattributed drops (CO single-1 CCCAP cap, DC/MN/OR BHP exit, MA ConnectorCare).
 */
export function resolveEffectiveDrop(
  code: string,
  metric: SummaryMetrics | undefined,
  points: readonly CurvePoint[] | undefined,
  table: ProgramNamesTable,
): EffectiveDrop {
  if (!metric) return { loss: 0, at: null, programLabels: [], rawPrograms: [] };
  const pts = points ?? [];

  const isTransientLowWageCcdfGlitch = (): boolean => {
    if (!pts.length || metric.biggestLoss < 500 || metric.biggestLossAt == null || metric.biggestLossAt >= 16000) {
      return false;
    }
    if (!metric.biggestLossPrograms.includes("childcare")) return false;
    const idx = pts.findIndex(p => p.earnings === metric.biggestLossAt);
    if (idx < 0 || idx + 1 >= pts.length) return false;
    const before = pts[idx]!.programs.childcare ?? 0;
    const after = pts[idx + 1]!.programs.childcare ?? 0;
    if (before <= 0 || after >= before * 0.5) return false;
    // If childcare bounces back above 50% of its pre-drop value within the next 3 steps, it's a transient grid toggle.
    for (let j = idx + 2; j <= Math.min(pts.length - 1, idx + 4); j++) {
      if ((pts[j]!.programs.childcare ?? 0) >= before * 0.5) return true;
    }
    return false;
  };

  if (isTransientLowWageCcdfGlitch()) {
    let bestLoss = 0;
    let bestAt: number | null = null;
    let bestRaw: string[] = [];
    let bestLabels: string[] = [];
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1]!;
      const curr = pts[i]!;
      if (curr.earnings < 18000) continue;
      const loss = prev.netIncome - curr.netIncome;
      if (loss > bestLoss) {
        bestLoss = loss;
        bestAt = prev.earnings;
        const inferred = inferDropPrograms(code, table, prev, curr);
        bestRaw = inferred.rawPrograms;
        bestLabels = inferred.labels;
      }
    }
    return { loss: bestLoss, at: bestAt, rawPrograms: bestRaw, programLabels: bestLabels };
  }

  if (metric.biggestLoss >= 500 && metric.biggestLossPrograms.length === 0 && metric.biggestLossAt != null && pts.length) {
    const idx = pts.findIndex(p => p.earnings === metric.biggestLossAt);
    if (idx >= 0 && idx + 1 < pts.length) {
      const inferred = inferDropPrograms(code, table, pts[idx]!, pts[idx + 1]!);
      if (inferred.labels.length > 0) {
        return {
          loss: metric.biggestLoss,
          at: metric.biggestLossAt,
          rawPrograms: inferred.rawPrograms,
          programLabels: inferred.labels,
        };
      }
    }
  }

  return {
    loss: metric.biggestLoss,
    at: metric.biggestLossAt,
    rawPrograms: metric.biggestLossPrograms,
    programLabels: metric.biggestLossPrograms.map(p => localNameFor(table, code, p)),
  };
}

/** Find the largest real post-$18k child care drop on a voucher curve (for states whose #1 drop is ACA/SNAP). */
function findRealChildcareDrop(points: readonly CurvePoint[] | undefined): { loss: number; at: number } | null {
  if (!points?.length) return null;
  let best: { loss: number; at: number } | null = null;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    if (curr.earnings < 18000) continue;
    const netLoss = prev.netIncome - curr.netIncome;
    const ccDrop = (prev.programs.childcare ?? 0) - (curr.programs.childcare ?? 0);
    const cbJump = (curr.childcareBill ?? 0) - (prev.childcareBill ?? 0);
    if (netLoss >= 2000 && (ccDrop >= 500 || cbJump >= 500)) {
      if (!best || netLoss > best.loss) best = { loss: netLoss, at: prev.earnings };
    }
  }
  return best;
}

function stateTitle(name: string, snap: string, medicaid: string): string {
  const distinct = [snap, medicaid].filter((v, i, arr) => v && arr.indexOf(v) === i);
  const localTag = distinct.length === 2 && (snap !== "SNAP" || medicaid !== "Medicaid")
    ? `${distinct[0]} & ${distinct[1]}`
    : "SNAP, Medicaid & Child Care";
  const candidates = [
    `${name} Benefits Cliff Calculator (2026): ${localTag}`,
    `${name} Benefits Cliff Calculator (2026) | Benefits Meter`,
    `${name} Benefits Cliff (2026) | Benefits Meter`,
  ];
  return candidates.find(t => t.length <= 64) ?? candidates.at(-1)!;
}

function stateDescription(
  name: string,
  snap: string,
  medicaid: string,
  childcare: string,
  noVoucherDrop: EffectiveDrop,
): string {
  const localList = [...new Set([snap, medicaid, childcare])].join(", ");
  const dropNote = noVoucherDrop.loss >= 500 && noVoucherDrop.at != null
    ? ` Unassisted parent cliff: ${monthlyUsd(noVoucherDrop.loss)} near ${hourlyUsd(noVoucherDrop.at)}.`
    : "";
  const full = `2026 ${name} benefits cliff calculator for ${localList}, ACA credits, and taxes.${dropNote} Free, private, no login.`;
  if (full.length <= 160) return full;
  const shorter = `2026 ${name} benefits cliff calculator for ${localList}, ACA credits, and taxes. Free PolicyEngine estimates, no login.`;
  if (shorter.length <= 160) return shorter;
  return `2026 ${name} benefits cliff calculator for SNAP, Medicaid, child care, and ACA credits. Free PolicyEngine estimates, no login.`;
}

function organizationNode() {
  return {
    "@type": "Organization",
    "@id": `${CANONICAL_ORIGIN}/#organization`,
    name: "The Benefits Meter",
    url: `${CANONICAL_ORIGIN}/`,
    logo: {
      "@type": "ImageObject",
      url: `${CANONICAL_ORIGIN}/icon-512.png`,
      width: 512,
      height: 512,
    },
    sameAs: [REPOSITORY_URL],
  };
}

function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${CANONICAL_ORIGIN}/#website`,
    url: `${CANONICAL_ORIGIN}/`,
    name: "The Benefits Meter",
    description: "Free, private 2026 benefits cliff calculator for all 50 US states and DC.",
    inLanguage: "en-US",
    publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
  };
}

function faqNode(idPrefix: string, faqs: readonly SeoFaqItem[]) {
  return {
    "@type": "FAQPage",
    "@id": `${idPrefix}#faq`,
    mainEntity: faqs.map(item => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

function breadcrumbNode(idPrefix: string, crumbs: readonly { name: string; url: string }[]) {
  return {
    "@type": "BreadcrumbList",
    "@id": `${idPrefix}#breadcrumb`,
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url,
    })),
  };
}

function headMetaBlock(opts: {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  ogImageAlt: string;
  ogType?: string;
  robots?: string;
  jsonLd?: unknown;
}): string {
  const ogType = opts.ogType ?? "website";
  const robots = opts.robots ?? "index, follow, max-image-preview:large";
  const lines = [
    `<title>${esc(opts.title)}</title>`,
    `<meta name="description" content="${esc(opts.description)}">`,
    `<meta name="robots" content="${esc(robots)}">`,
    `<link rel="canonical" href="${esc(opts.canonical)}">`,
    `<link rel="icon" href="/favicon.ico" sizes="32x32">`,
    `<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`,
    `<meta property="og:locale" content="en_US">`,
    `<meta property="og:site_name" content="The Benefits Meter">`,
    `<meta property="og:type" content="${esc(ogType)}">`,
    `<meta property="og:title" content="${esc(opts.title)}">`,
    `<meta property="og:description" content="${esc(opts.description)}">`,
    `<meta property="og:url" content="${esc(opts.canonical)}">`,
    `<meta property="og:image" content="${esc(opts.ogImage)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:alt" content="${esc(opts.ogImageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(opts.title)}">`,
    `<meta name="twitter:description" content="${esc(opts.description)}">`,
    `<meta name="twitter:url" content="${esc(opts.canonical)}">`,
    `<meta name="twitter:image" content="${esc(opts.ogImage)}">`,
    `<meta name="twitter:image:alt" content="${esc(opts.ogImageAlt)}">`,
  ];
  if (opts.jsonLd) lines.push(jsonLdScript(opts.jsonLd));
  return lines.join("\n  ");
}

function renderHeaderHtml(current: "citizen" | "caseworker" | "places" | "guide" | "state" | "none"): string {
  const navItem = (page: "citizen" | "caseworker" | "places", href: string, label: string) => {
    const isExact = page === current;
    const cls = page === "places" && current === "state"
      ? "bm-pill bm-pill--view seo-nav-parent"
      : "bm-pill bm-pill--view";
    return `<a class="${cls}" href="${href}"${isExact ? ' aria-current="page"' : ""}>${esc(label)}</a>`;
  };
  return `<header class="bm-page__header">
    <a class="bm-wordmark" href="/"><span>The Benefits Meter <span class="bm-wordmark__tagline">Run it before you say yes.</span></span></a>
    <nav class="bm-row seo-nav" data-bm-nav="" data-bm-no-print="" aria-label="View">
      ${navItem("citizen", "/", "For me")}
      ${navItem("caseworker", "/caseworker", "Helping someone")}
      ${navItem("places", "/places", "By state")}
    </nav>
  </header>`;
}

function renderFooterHtml(summary: SummaryJson, includePlacesLink: boolean, includeMethodologyLink = true): string {
  const dateText = niceDate(summary.generated);
  const version = summary.model?.version;
  const rulesText = version
    ? `Rules as of ${dateText}, from PolicyEngine US ${version}.`
    : `Rules as of ${dateText}, from PolicyEngine US.`;
  return `<footer class="bm-footer" data-bm-no-print="" aria-label="About The Benefits Meter">
    <p><strong>About The Benefits Meter</strong> For working families: food, cash, health, child care. Doesn't cover Medicare, SSI, SSDI, or Social Security retirement.</p>
    <p>${esc(en.bm.footer.privacy)}</p>
    <p>${esc(en.bm.footer.estimate)}</p>
    <p>${esc(rulesText)}</p>
    <p>${esc(en.bm.footer.openSource)}</p>
    ${includePlacesLink ? '<a href="/places">By state</a>' : ""}
    ${includeMethodologyLink ? '<a href="/methodology">Methodology &amp; guides</a>' : ""}
    <a href="${REPOSITORY_URL}" rel="noopener">See the code</a>
    <a href="${ISSUES_URL}" rel="noopener">Report a problem or ask a question</a>
  </footer>`;
}

function renderFaqSection(heading: string, faqs: readonly SeoFaqItem[]): string {
  return `<section class="bm-stack" aria-labelledby="seo-faq-heading">
    <h2 id="seo-faq-heading" class="bm-card__title">${esc(heading)}</h2>
    ${faqs.map(f => `<details class="bm-disclosure" open>
      <summary class="bm-disclosure__summary"><span class="bm-disclosure__title">${esc(f.question)}</span></summary>
      <div class="bm-disclosure__body"><p>${esc(f.answer)}</p></div>
    </details>`).join("\n    ")}
  </section>`;
}

function renderGuideLinksCard(heading: string, excludeId?: string): string {
  const S = en.bm.seo;
  const items = GUIDE_ENTRIES.filter(g => g.id !== excludeId);
  return `<section class="bm-card" aria-labelledby="seo-guides-heading">
    <div class="bm-card__body bm-stack">
      <h2 id="seo-guides-heading" class="bm-card__title">${esc(heading)}</h2>
      <p class="bm-row">
        ${items.map(g => `<a class="bm-pill seo-pill-link" href="${g.path}">${esc(S[g.navLabelKey])}</a>`).join("\n        ")}
      </p>
    </div>
  </section>`;
}

function renderCorePrerenderedBody(page: CoreSeoPage, data: StateDataBundle): string {
  const stateLinks = page.id === "places"
    ? ALL_STATE_ENTRIES
    : ALL_STATE_ENTRIES.filter(s => (FEATURED_STATE_CODES as readonly string[]).includes(s.code));

  const stateGridHeading = page.id === "places"
    ? "All 50 states and Washington, DC (2026 benefits cliff summaries)"
    : "Browse 2026 benefits cliffs by state";

  const extraCard = page.id === "caseworker"
    ? `<section class="bm-card" aria-labelledby="seo-partners-heading">
      <div class="bm-card__body bm-stack">
        <h2 id="seo-partners-heading" class="bm-card__title">For nonprofits, legal aid groups, and food banks</h2>
        <p>Link straight to any state summary (such as <a href="/places/california">California</a>, <a href="/places/texas">Texas</a>, or <a href="/places/ohio">Ohio</a>) or open the calculator pre-selected for your state (for example <a href="/?state=CA">California calculator</a>). There is no login, no client data stored, and print mode produces one Letter-sized handout with an option to leave out personal details and pay for privacy.</p>
      </div>
    </section>`
    : page.id === "citizen"
      ? `<section class="bm-card" aria-labelledby="seo-programs-heading">
      <div class="bm-card__body bm-stack">
        <h2 id="seo-programs-heading" class="bm-card__title">What this 2026 calculator checks together</h2>
        <p>Instead of checking one program at a time, The Benefits Meter runs SNAP (food stamps), Medicaid, CHIP, ACA Marketplace health credits, Child Care Assistance (CCDF), TANF cash help, WIC, housing vouchers, school meals, EITC, Child Tax Credit, and federal and state taxes together. Compare your usual week against a raise, a heavy overtime week, 1099 self-employment, a spouse starting work, or a job health plan quote.</p>
      </div>
    </section>`
      : `<section class="bm-card" aria-labelledby="seo-method-heading">
      <div class="bm-card__body bm-stack">
        <h2 id="seo-method-heading" class="bm-card__title">Open 2026 PolicyEngine state sweep</h2>
        <p>Every state summary is built from 2026 PolicyEngine US ${esc(data.summary.model?.version ?? "")} rules, HUD FY2026 Fair Market Rents, and Census county population benchmarks across 12 family types, showing families both without and with a rationed child care voucher. Read the full <a href="/methodology">2026 methodology</a> or open any state page below.</p>
      </div>
    </section>`;

  return `<a class="bm-skip-link" href="#main">Skip to the answer</a>
  <div class="bm-page">
    ${renderHeaderHtml(page.id)}
    <main id="main" class="bm-page__main bm-stack" tabindex="-1">
      <section class="bm-stack">
        <h1 class="bm-page-title">${esc(page.h1)}</h1>
        <p>${esc(page.lead)}</p>
        ${page.scopeLine ? `<p class="bm-caption">${esc(page.scopeLine)}</p>` : ""}
        <noscript><p class="bm-caption">Turn on JavaScript to run interactive household calculations, or browse any static state summary or guide below.</p></noscript>
      </section>
      ${extraCard}
      ${renderFaqSection("Common questions", page.faqs)}
      ${renderGuideLinksCard("2026 decision guides and methodology")}
      <section class="bm-card" aria-labelledby="seo-states-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="seo-states-heading" class="bm-card__title">${esc(stateGridHeading)}</h2>
          <p class="bm-row">
            ${stateLinks.map(s => `<a class="bm-pill" href="${s.path}">${esc(s.name)}</a>`).join("\n            ")}
            ${page.id !== "places" ? '<a class="bm-pill" href="/places">Compare all 50 states and DC</a>' : ""}
          </p>
        </div>
      </section>
    </main>
    ${renderFooterHtml(data.summary, page.id !== "places", false)}
  </div>`;
}

function buildCoreJsonLd(page: CoreSeoPage, data: StateDataBundle): unknown {
  const url = canonicalUrl(page.path);
  const graph: unknown[] = [organizationNode(), websiteNode()];

  if (page.id === "places") {
    graph.push(
      {
        "@type": "CollectionPage",
        "@id": `${url}#webpage`,
        url,
        name: page.title,
        description: page.description,
        inLanguage: "en-US",
        isPartOf: { "@id": `${CANONICAL_ORIGIN}/#website` },
        about: { "@id": `${CANONICAL_ORIGIN}/#organization` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "Dataset",
        "@id": `${url}#dataset`,
        name: "The Benefits Meter 2026 US Benefits Cliff Dataset (50 States and DC)",
        description: page.description,
        url,
        license: "https://www.gnu.org/licenses/agpl-3.0.en.html",
        temporalCoverage: data.summary.year,
        spatialCoverage: "United States",
        dateModified: isoDay(data.summary.generated),
        creator: { "@id": `${CANONICAL_ORIGIN}/#organization` },
      },
      breadcrumbNode(url, [
        { name: "Home", url: `${CANONICAL_ORIGIN}/` },
        { name: "By state", url },
      ]),
      faqNode(url, page.faqs),
    );
  } else {
    graph.push({
      "@type": "WebApplication",
      "@id": `${url}#app`,
      name: page.id === "caseworker" ? "The Benefits Meter for Caseworkers" : "The Benefits Meter Benefits Cliff Calculator",
      url,
      description: page.description,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Any",
      inLanguage: "en-US",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
    });
    if (page.id === "caseworker") {
      graph.push(breadcrumbNode(url, [
        { name: "Home", url: `${CANONICAL_ORIGIN}/` },
        { name: "Helping someone", url },
      ]));
    }
    graph.push(faqNode(url, page.faqs));
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

/**
 * Shared inline CSS for all static SEO pages (/places/*, /methodology, /guides/*, /404.html).
 * Reuses .bm-page / .bm-page__header / .bm-page__main gutters from the design system and
 * ensures clean wrapping at 320px width + 200% WCAG text zoom with zero horizontal overflow.
 */
const STATIC_PAGE_INLINE_CSS = `
.seo-static-page { overflow-wrap: anywhere; }
.seo-static-page .bm-page__main,
.seo-static-page section,
.seo-static-page .bm-card,
.seo-static-page .bm-card__body { min-width: 0; max-width: 100%; }
.seo-static-page .bm-pill,
.seo-static-page .bm-button { white-space: normal; text-align: center; text-decoration: none; max-width: 100%; }
.seo-static-page [data-bm-nav] [aria-current="page"],
.seo-static-page [data-bm-nav] .seo-nav-parent { border-color: var(--bm-accent); background: var(--bm-accent); color: var(--bm-on-accent); }
.seo-crumb { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; font-size: 0.9rem; color: var(--bm-text-muted); padding: 0.35rem var(--bm-gutter) 0; }
.seo-crumb a { color: var(--bm-accent); min-width: 44px; min-height: 44px; padding-inline: 0.25rem; display: inline-flex; align-items: center; }
.seo-static-page main :is(p, li, dd, th, td) a:not(.bm-pill):not(.bm-button) { display: inline-flex; align-items: center; min-height: 44px; color: var(--bm-accent); }
.seo-static-page .bm-disclosure__summary { min-height: 44px; }
.seo-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 0.5rem; }
.seo-actions a { min-height: 44px; display: inline-flex; align-items: center; }
.seo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr)); gap: 0.85rem; }
.seo-stat { background: var(--bm-card); border: 1px solid var(--bm-line); border-radius: 12px; padding: 1rem; min-width: 0; }
.seo-stat__label { font-size: 0.85rem; color: var(--bm-text-muted); margin: 0 0 0.35rem; }
.seo-stat__value { font-size: 1.35rem; font-weight: 700; margin: 0; color: var(--bm-ink); font-family: "IBM Plex Mono", monospace; }
.seo-stat__detail { font-size: 0.875rem; color: var(--bm-text-muted); margin: 0.35rem 0 0; }
.seo-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; min-width: 0; }
.seo-table { width: 100%; border-collapse: collapse; min-width: 28rem; background: var(--bm-card); }
.seo-table th, .seo-table td { text-align: left; padding: 0.75rem 0.85rem; border-bottom: 1px solid var(--bm-line); vertical-align: top; font-size: 0.95rem; }
.seo-table th { font-weight: 700; background: var(--bm-paper); color: var(--bm-ink); }
.seo-table td.num, .seo-table th.num { font-family: "IBM Plex Mono", monospace; }
.seo-dl { display: grid; grid-template-columns: minmax(min(10rem, 100%), 14rem) minmax(0, 1fr); gap: 0.6rem 1.25rem; margin: 0; }
.seo-dl dt { font-weight: 700; color: var(--bm-ink); }
.seo-dl dd { margin: 0; color: var(--bm-ink); min-width: 0; }
.seo-pill-link { min-height: 44px; display: inline-flex; align-items: center; }
.seo-list { margin: 0; padding-left: 1.25rem; display: grid; gap: 0.5rem; }
@media (max-width: 640px) { .seo-dl { grid-template-columns: 1fr; gap: 0.25rem; } .seo-dl dd { margin-bottom: 0.75rem; } }
@media (forced-colors: active) {
  .seo-static-page [data-bm-nav] [aria-current="page"],
  .seo-static-page [data-bm-nav] .seo-nav-parent { border-color: Highlight; background: Highlight; color: HighlightText; forced-color-adjust: none; }
}
`;

interface StateSummaryRecord {
  code: string;
  name: string;
  slug: string;
  path: string;
  snapName: string;
  medicaidName: string;
  childcareName: string;
  monthlyRent: number;
  countyName: string;
  noVoucherDrop: EffectiveDrop;
  noVoucherKeepRate: number | null;
  voucherDrop: EffectiveDrop;
  realChildcareDrop: { loss: number; at: number } | null;
  isUniversalChildcare: boolean;
  isEntryGap: boolean;
}

function renderStatePage(code: string, cssHref: string, data: StateDataBundle): { html: string; summary: StateSummaryRecord } {
  const name = englishStateName(code);
  const slug = stateSlug(code);
  const path = statePagePath(code);
  const url = canonicalUrl(path);
  const isDC = code === "DC";
  const isNM = code === "NM";
  const jurisdictionNoun = isDC ? "District" : "state";
  const officialSiteLabel = isDC ? "Visit official Washington, DC site" : `Visit official ${name} state site`;
  const localOfficeNoun = isDC ? "District benefits office" : `${name} state or county benefits office`;

  const metrics = data.summary.states[code] ?? {};
  const archPts = data.stateFiles[code]?.archetypes ?? {};
  const single2 = metrics["single-2"];
  const single2NoSub = metrics["single-2-nosub"];
  const single1 = metrics["single-1"];
  const single0 = metrics["single-0"];

  const noVoucherDrop = resolveEffectiveDrop(code, single2NoSub, archPts["single-2-nosub"]?.points, data.programNames);
  const voucherDrop = resolveEffectiveDrop(code, single2, archPts["single-2"]?.points, data.programNames);
  const realChildcareDrop = voucherDrop.rawPrograms.includes("childcare")
    ? null
    : findRealChildcareDrop(archPts["single-2"]?.points);

  const snapName = localNameFor(data.programNames, code, "snap");
  const medicaidName = localNameFor(data.programNames, code, "medicaid");
  const chipName = localNameFor(data.programNames, code, "chip");
  const sameMedChip = medicaidName.toLowerCase() === chipName.toLowerCase();
  const childcareName = localNameFor(data.programNames, code, "childcare");
  const tanfName = localNameFor(data.programNames, code, "tanf");
  const acaName = localNameFor(data.programNames, code, "aca");
  const bhp = BHP_INFO[code];

  const title = stateTitle(name, snapName, medicaidName);
  const description = stateDescription(name, snapName, medicaidName, childcareName, noVoucherDrop);

  const defaults = data.stateDefaults[code];
  if (!defaults) throw new Error(`prerenderSeoDist: missing state-defaults entry for ${code}`);
  const county = data.countyNames[defaults.countyFips] ?? "";
  const twoKidChildcareMo = (defaults.monthlyChildcarePreschool ?? 0) + (defaults.monthlyChildcareSchoolAge ?? 0);

  const office = data.localOffices.states[code];
  const emp = data.empirical[code];
  const rules = data.unclaimedRules[code];
  if (!rules) throw new Error(`prerenderSeoDist: missing unclaimed-rules entry for ${code}`);
  const isEntryGap = emp?.ccdfModelStatus === "entry_only_model_gap";
  const ccdfBalance = data.ccdfBalance.states[code];

  const noVoucherPrograms = joinList(noVoucherDrop.programLabels);
  const voucherPrograms = joinList(voucherDrop.programLabels);

  const sameHeadlineCliff =
    noVoucherDrop.loss >= 500 &&
    voucherDrop.loss >= 500 &&
    noVoucherDrop.at === voucherDrop.at &&
    noVoucherPrograms === voucherPrograms &&
    Math.abs(noVoucherDrop.loss - voucherDrop.loss) <= 50;

  const sameSnapLimitSmaller =
    !sameHeadlineCliff &&
    noVoucherDrop.loss >= 500 &&
    voucherDrop.loss >= 500 &&
    noVoucherDrop.at === voucherDrop.at &&
    noVoucherDrop.rawPrograms.includes("snap") &&
    voucherDrop.rawPrograms.includes("snap") &&
    voucherDrop.loss < noVoucherDrop.loss;

  // Match core/src/parse.ts (`providerBill`) exactly: only the 11 prohibited states cap family cost at the copay.
  const ccdfPolicyNote = ccdfBalance?.policy === "prohibited"
    ? `${name} prohibits child care providers from charging subsidized families above the ${jurisdictionNoun} reimbursement cap, so this model counts only the published copay while help lasts and full market child care costs once help ends.`
    : `In ${name}, child care providers may charge families the difference between the local market rate and the ${jurisdictionNoun} reimbursement cap; this model includes any gap above the cap while help lasts and counts full market child care costs once help ends.`;

  const ccdfGapNote = isEntryGap
    ? `Note: ${name}'s continuing-enrollment limit for ${childcareName} is modeled conservatively from the entry limit for new applicants; already-enrolled families can often earn more.`
    : "";

  const medChipListLine = sameMedChip
    ? `${medicaidName} (covers both adults and children under one program name).`
    : `${medicaidName} (adults and children) and ${chipName} (children).`;

  const snapLimitLine = rules.snapEarnedLimitPctFpl && rules.snapCareLimitPctFpl
    ? `${rules.snapEarnedLimitPctFpl}% of the federal poverty line for working households (${rules.snapCareLimitPctFpl}% with child or dependent care costs; ${rules.snapGrossLimitPctFpl}% otherwise)`
    : `${rules.snapGrossLimitPctFpl}% of the federal poverty line gross income limit for most working households`;

  const snapRulesDetail = `${snapName}: ${snapLimitLine}; ${
    rules.snapAssetTestWaived ? "bank-savings asset limit waived for most households" : "bank-savings asset limit applies"
  }; rent and utility deductions lower countable income.`;

  const medicaidBrandWord = medicaidName.toLowerCase().startsWith(name.toLowerCase()) ? "Medicaid" : medicaidName;
  const bhpClause = bhp
    ? ` Between adult Medicaid and ${acaName}, ${name} runs ${bhp.name} (Basic Health Program) up to ${bhp.ceilingPct}% of the federal poverty line.`
    : "";

  const coverageGapNote = rules.medicaidExpansion
    ? sameMedChip
      ? `${name} expanded adult ${medicaidBrandWord} under the ACA (up to 138% of the federal poverty line).${bhpClause} Households above public adult coverage move into ${acaName} health plan credits while children keep ${medicaidName} at higher incomes.`
      : `${name} expanded adult ${medicaidBrandWord} under the ACA (up to 138% of the federal poverty line).${bhpClause} Households above public adult coverage move into ${acaName} health plan credits while children often keep ${chipName} at higher incomes.`
    : rules.adultMedicaidLimitPctFpl != null && rules.adultMedicaidLimitPctFpl >= 100
      ? `${name} has not expanded adult Medicaid under the ACA, but covers both childless adults and parents up to ${rules.adultMedicaidLimitPctFpl}% of the federal poverty line under ${medicaidName}, avoiding a below-poverty coverage gap before ${acaName} credits begin.`
      : rules.parentMedicaidLimitPctFpl != null && rules.parentMedicaidLimitPctFpl >= 100
        ? `${name} has not expanded adult Medicaid under the ACA. Parents are covered up to ${rules.parentMedicaidLimitPctFpl}% of the federal poverty line before ${acaName} credits begin, while childless working-age adults without a qualifying disability face a coverage gap below 100% of the federal poverty line.`
        : code === "GA"
          ? `Georgia has not expanded adult Medicaid under the ACA (standard parent Medicaid ends near ${rules.parentMedicaidLimitPctFpl ?? 29}% of the federal poverty line; Georgia Pathways covers adults up to 100% FPL only with 80 hours a month of documented work or qualifying activity), leaving many low-income adults in a coverage gap below 100% of the federal poverty line where ${acaName} credits begin.`
          : `${name} has not expanded adult Medicaid under the ACA (parent Medicaid ends near ${rules.parentMedicaidLimitPctFpl ?? 20}% of the federal poverty line, and childless working-age adults without a qualifying disability are not covered), leaving an adult coverage gap below 100% of the federal poverty line where ${acaName} credits begin.`;

  const localTaxCreditsLine = isDC
    ? "Earned Income Tax Credit (EITC), Child Tax Credit (CTC), and Washington, DC local tax credits and income taxes"
    : NO_INCOME_TAX_STATES.has(code)
      ? code === "WA"
        ? "Federal Earned Income Tax Credit (EITC), Child Tax Credit (CTC), Washington Working Families Tax Credit, and no state income tax"
        : code === "AK"
          ? "Federal Earned Income Tax Credit (EITC), Child Tax Credit (CTC), no state income tax (Alaska also pays a separate Permanent Fund Dividend)"
          : `Federal Earned Income Tax Credit (EITC), Child Tax Credit (CTC), and no ${name} state income tax`
      : `Earned Income Tax Credit (EITC), Child Tax Credit (CTC), and ${name} state tax credits and income taxes`;

  const kidsCoverageFaqAnswer = sameMedChip
    ? `Often no. Federal law gives children under 19 continuous 12-month coverage on ${medicaidName} even when parent pay rises, and children's ${medicaidName} income limits are much higher than adult limits. ${coverageGapNote}`
    : `Often no. Federal law gives children under 19 continuous 12-month coverage on ${medicaidName} and ${chipName} even when parent pay rises, and ${chipName} income limits are much higher than adult ${medicaidName} limits. ${coverageGapNote}`;

  const stateRep = data.reportingRules.states[code] ?? {};
  const hasStateVerifiedReporting = Object.values(stateRep).some(r => r.scope === "state_verified");
  const snapRule = stateRep.snap ?? data.reportingRules.federal.snap;
  const medRule = stateRep.medicaid ?? data.reportingRules.federal.medicaid;
  const careRule = stateRep.childcare ?? data.reportingRules.federal.childcare;
  const reportingScopeCaption = hasStateVerifiedReporting
    ? `${name}-checked reporting rules (${niceDate(snapRule?.verifiedOn ?? data.summary.generated)}). Confirm exact dates on your approval letter.`
    : `Federal baseline reporting rules. Your ${localOfficeNoun} or approval letter may set a shorter reporting deadline.`;

  // Honest voucher sentence tailored to the state's actual curve behavior.
  const voucherSentence = (() => {
    if (isNM && voucherDrop.loss < 500) {
      return `New Mexico offers ${childcareName} with no sharp child care cliff in the modeled pay range.`;
    }
    if (sameHeadlineCliff) {
      if (realChildcareDrop) {
        return `Families with ${withArticle(childcareName)} voucher${isEntryGap ? " (modeled at the new-applicant entry limit)" : ""} face the same ${dropClause(voucherDrop.loss, voucherDrop.at, voucherPrograms)} as their largest single drop, plus a separate ${dropClause(realChildcareDrop.loss, realChildcareDrop.at, childcareName)}.`;
      }
      return `Families with ${withArticle(childcareName)} voucher face the same ${dropClause(voucherDrop.loss, voucherDrop.at, voucherPrograms)} as their largest single drop, with gradual ${childcareName} phase-outs.`;
    }
    if (sameSnapLimitSmaller) {
      return `Families with ${withArticle(childcareName)} voucher see a smaller ${dropClause(voucherDrop.loss, voucherDrop.at, snapName)} (lower out-of-pocket child care reduces the ${snapName} dependent-care deduction), with gradual ${childcareName} copay step-ups beyond it.`;
    }
    if (voucherDrop.loss >= 500) {
      const extraCc = realChildcareDrop
        ? ` alongside a ${dropClause(realChildcareDrop.loss, realChildcareDrop.at, childcareName)}`
        : "";
      const verb = voucherDrop.rawPrograms.includes("childcare") ? "face a separate" : "face their largest drop from";
      return `Families who hold ${withArticle(childcareName)} voucher${isEntryGap ? " (modeled at the new-applicant entry limit)" : ""} ${verb === "face a separate" ? `face a separate ${dropClause(voucherDrop.loss, voucherDrop.at, voucherPrograms)}` : `face their largest single ${dropClause(voucherDrop.loss, voucherDrop.at, voucherPrograms)}`}${extraCc}.`;
    }
    return "";
  })();

  const leadParts: string[] = [];
  if (single2NoSub) {
    const climb = payRangeWords(single2NoSub.roadLo, single2NoSub.roadHi);
    const noVoucherQualifier = isNM ? "without child care assistance" : "paying for child care without a voucher (most qualifying families)";
    const basePart = noVoucherDrop.loss >= 500
      ? `In ${name}, a single parent with two young children ${noVoucherQualifier} ${keepClause(single2NoSub.keepRate)} between 100% and 200% of the poverty line (${climb}), with a ${dropClause(noVoucherDrop.loss, noVoucherDrop.at, noVoucherPrograms)}.`
      : `In ${name}, a single parent with two young children ${noVoucherQualifier} ${keepClause(single2NoSub.keepRate)} between 100% and 200% of the poverty line (${climb}).`;
    leadParts.push(basePart);
  }
  if (voucherSentence) leadParts.push(voucherSentence);
  leadParts.push("Enter your own hourly pay, rent, and hours to check your exact monthly bottom line: free, private, and no login.");

  const faq1Answer = (single2NoSub && single2
    ? [
        `A single parent with two young children ${isNM ? "without child care assistance" : "without a rationed child care voucher"} ${keepClause(single2NoSub.keepRate)} between 100% and 200% of the poverty line (${payRangeWords(single2NoSub.roadLo, single2NoSub.roadHi)})` +
          (noVoucherDrop.loss >= 500 ? `, with the sharpest ${dropClause(noVoucherDrop.loss, noVoucherDrop.at, noVoucherPrograms)}.` : "."),
        voucherSentence,
      ].filter(Boolean).join(" ")
    : `Use the calculator to test your exact ${name} household pay, rent, and hours across SNAP, Medicaid, child care, ACA credits, and taxes.`).trim();

  const stateFaqs: SeoFaqItem[] = [
    {
      question: `What are the main benefits cliffs in ${name} in 2026?`,
      answer: faq1Answer,
    },
    {
      question: `When do I have to report a raise to ${snapName} in ${name}?`,
      answer: hasStateVerifiedReporting && snapRule?.triggerSummary
        ? `${sanitizeCopy(snapRule.triggerSummary, isDC)} Always confirm your exact deadline on your ${name} approval letter.`
        : `Under federal simplified reporting rules for ${snapName}, most working households report a raise by the 10th of the next month once gross monthly pay passes 130% of the federal poverty line for their family size. Always confirm exact deadlines on your ${name} approval letter.`,
    },
    {
      question: `Will my kids lose health coverage in ${name} if I earn too much for ${medicaidName}?`,
      answer: kidsCoverageFaqAnswer,
    },
    {
      question: `Is this ${name} calculator private, free, and for working families?`,
      answer: `Yes. The Benefits Meter is free, needs no login, and never saves what you type. It models 2026 working-family programs (food, cash, health, child care, taxes) via PolicyEngine US and does not cover Medicare, SSI, SSDI, or Social Security retirement.`,
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      organizationNode(),
      websiteNode(),
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: title,
        description,
        inLanguage: "en-US",
        isPartOf: { "@id": `${CANONICAL_ORIGIN}/#website` },
        about: { "@id": `${CANONICAL_ORIGIN}/#organization` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "Dataset",
        "@id": `${url}#dataset`,
        name: `2026 ${name} Benefits Cliff Data (${snapName}, ${medicaidName}, ${childcareName})`,
        description,
        url,
        license: "https://www.gnu.org/licenses/agpl-3.0.en.html",
        temporalCoverage: data.summary.year,
        spatialCoverage: name,
        dateModified: isoDay(data.summary.generated),
        creator: { "@id": `${CANONICAL_ORIGIN}/#organization` },
      },
      breadcrumbNode(url, [
        { name: "Home", url: `${CANONICAL_ORIGIN}/` },
        { name: "By state", url: `${CANONICAL_ORIGIN}/places` },
        { name, url },
      ]),
      faqNode(url, stateFaqs),
    ],
  };

  const entryTag = isEntryGap ? " (entry limit)" : "";
  const familyRows: readonly { id: string; label: string }[] = [
    { id: "single-0", label: "Single adult, no children" },
    { id: "single-1", label: `Single parent, 1 child (age 3), with ${isNM ? "Universal Child Care" : `child care voucher${entryTag}`}` },
    { id: "single-2-nosub", label: "Single parent, 2 children (ages 3 & 7), no child care voucher" },
    { id: "single-2", label: `Single parent, 2 children (ages 3 & 7), with ${isNM ? "Universal Child Care" : `child care voucher${entryTag}`}` },
    {
      id: "married-dual-2",
      label: `Married couple, 2 children (one spouse at $15,080/yr; pay shown is the second earner's), with ${isNM ? "Universal Child Care" : `child care voucher${entryTag}`}`,
    },
  ];

  const rowsHtml = familyRows.map(fam => {
    const m = metrics[fam.id];
    if (!m) return "";
    const eff = resolveEffectiveDrop(code, m, archPts[fam.id]?.points, data.programNames);
    const hasSharpCliff = eff.loss >= 500;
    const dropLabel = hasSharpCliff
      ? `${dropAmountWords(eff.loss, eff.at)} (${joinList(eff.programLabels)})`
      : "No sharp cliff (gradual phase-out)";
    const exitLabel = !hasSharpCliff || m.safeExit === 0
      ? "None"
      : m.safeExit == null
        ? "Above modeled range"
        : `${hourlyUsd(m.safeExit)} (${usd(m.safeExit)}/yr)`;
    return `<tr>
      <th scope="row">${esc(fam.label)}</th>
      <td class="num">${esc(`${hourlyUsd(m.roadLo)} to ${hourlyUsd(m.roadHi)}`)}<br>${esc(`${usd(m.roadLo)} to ${usd(m.roadHi)}/yr`)}</td>
      <td>${esc(keepTableCell(m.keepRate))}</td>
      <td>${esc(dropLabel)}</td>
      <td class="num">${esc(exitLabel)}</td>
    </tr>`;
  }).join("\n");

  const neighbors = (STATE_NEIGHBORS[code] ?? []).map(nCode => ({
    code: nCode,
    name: englishStateName(nCode),
    path: statePagePath(nCode),
  }));

  const h1Programs = [snapName, medicaidName, childcareName].filter((v, i, arr) => v && arr.indexOf(v) === i).slice(0, 3).join(", ");
  const h1 = `${name} benefits cliff calculator (2026): ${h1Programs}`;

  const empiricalNotes: string[] = [];
  if (emp?.snapTakeUp?.status === "known" && emp.snapTakeUp.value != null) {
    if (emp.snapTakeUp.value >= 100) {
      empiricalNotes.push(`nearly all qualifying ${name} residents participate in ${snapName} (USDA caps published estimates at 100%)`);
    } else {
      empiricalNotes.push(`${emp.snapTakeUp.value}% of qualifying ${name} residents participate in ${snapName}`);
    }
  }
  if (emp?.eitcParticipation?.status === "known" && emp.eitcParticipation.value != null) {
    empiricalNotes.push(`${emp.eitcParticipation.value}% claim the EITC`);
  }
  if (emp?.ccdfTakeUp?.status === "known" && emp.ccdfTakeUp.value != null) {
    empiricalNotes.push(`about ${emp.ccdfTakeUp.value.toFixed(1)}% of qualifying children receive ${childcareName}`);
  }

  const safeOfficeUrl = office?.url && /^https?:\/\//i.test(office.url) ? office.url : null;
  const officeBlock = office
    ? `<p><strong>Official ${esc(name)} office:</strong> ${esc(sanitizeCopy(office.agencyName ?? `Official ${name} agency`, isDC))}` +
      (office.phone ? ` · Phone: <a href="tel:${esc(office.phone.replace(/[^0-9+]/g, ""))}">${esc(office.phone)}</a>` : "") +
      (safeOfficeUrl ? ` · <a href="${esc(safeOfficeUrl)}" rel="noopener">${esc(officialSiteLabel)}</a>` : "") +
      (office.verifiedOn ? ` (checked ${esc(niceDate(office.verifiedOn))})` : "") +
      `.</p>`
    : `<p>Confirm final amounts directly with your ${esc(localOfficeNoun)}.</p>`;

  const voucherCardLabel = isNM
    ? `With ${childcareName}`
    : `With ${withArticle(childcareName)} voucher${entryTag}`;
  const voucherCardValue = voucherDrop.loss >= 500
    ? monthlyUsd(realChildcareDrop && sameHeadlineCliff ? realChildcareDrop.loss : voucherDrop.loss)
    : "Gradual";
  const voucherCardDetail = (() => {
    if (isNM && voucherDrop.loss < 500) {
      return `No sharp child care cliff in the modeled pay range; ${keepClause(single2?.keepRate)} from 100% to 200% FPL.`;
    }
    if (sameHeadlineCliff && realChildcareDrop) {
      return `${childcareName} drop (${usd(realChildcareDrop.loss)}/yr) near ${hourlyUsd(realChildcareDrop.at)} (${usd(realChildcareDrop.at)}/yr)${isEntryGap ? " at the new-applicant entry limit" : ""}; largest overall drop is still ${dropAmountWords(voucherDrop.loss, voucherDrop.at)} from ${voucherPrograms}.`;
    }
    if (voucherDrop.loss >= 500) {
      const extraCc = realChildcareDrop
        ? ` Separate ${childcareName} drop of ${dropAmountWords(realChildcareDrop.loss, realChildcareDrop.at)}.`
        : "";
      return `Drop (${usd(voucherDrop.loss)}/yr) near ${hourlyUsd(voucherDrop.at)} (${usd(voucherDrop.at)}/yr) from ${voucherPrograms}${isEntryGap ? " (new-applicant entry limit)" : ""}.${extraCc}`;
    }
    return "No single sharp drop in the modeled pay range.";
  })();

  const childcareCostClause = twoKidChildcareMo > 0
    ? ` and ${usd(twoKidChildcareMo)}/mo full-time market child care (ages 3 & 7)`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light">
  <style>html { color-scheme: only light; } @media screen { html { background: #faf8f5; } }${STATIC_PAGE_INLINE_CSS}</style>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%231a1613'/%3E%3Cpath d='M5 24 L14 14 V20 L27 7' fill='none' stroke='%23faf8f5' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  ${headMetaBlock({
    title,
    description,
    canonical: url,
    ogImage: `${CANONICAL_ORIGIN}/og/places.png`,
    ogImageAlt: `2026 ${name} benefits cliff calculator and summary on The Benefits Meter`,
    jsonLd,
  })}
  <link rel="stylesheet" crossorigin href="${esc(cssHref)}">
</head>
<body class="bm-root">
  <a class="bm-skip-link" href="#main">Skip to main content</a>
  <div class="bm-page seo-static-page">
    ${renderHeaderHtml("state")}
    <nav class="seo-crumb" aria-label="Breadcrumb">
      <a href="/">Home</a>
      <span aria-hidden="true">/</span>
      <a href="/places">By state</a>
      <span aria-hidden="true">/</span>
      <span aria-current="page">${esc(name)}</span>
    </nav>
    <main id="main" class="bm-page__main bm-stack" tabindex="-1">
      <section class="bm-stack">
        <h1 class="bm-page-title">${esc(h1)}</h1>
        <p>${esc(leadParts.join(" "))}</p>
        <p class="bm-caption">Built for working families (food, cash, health, child care, taxes). Does not cover Medicare, SSI, SSDI, or Social Security retirement.</p>
        <div class="seo-actions">
          <a class="bm-button bm-button--primary" href="/?state=${esc(code)}">Run your ${esc(name)} numbers</a>
          <a class="bm-button" href="/caseworker?state=${esc(code)}">Caseworker handout (${esc(name)})</a>
          <a class="bm-button" href="/places?state=${esc(code)}">Interactive ${esc(name)} chart</a>
        </div>
      </section>

      ${single2 && single2NoSub ? `<section class="bm-stack" aria-labelledby="state-highlights-heading">
        <h2 id="state-highlights-heading" class="bm-card__title">${esc(name)} 2026 at a glance (single parent, 2 young children)</h2>
        <div class="seo-grid">
          <div class="seo-stat">
            <p class="seo-stat__label">${isNM ? "Without child care assistance" : "Without a child care voucher (most families)"}</p>
            <p class="seo-stat__value">${noVoucherDrop.loss >= 500 ? esc(monthlyUsd(noVoucherDrop.loss)) : esc(keepTableCell(single2NoSub.keepRate))}</p>
            <p class="seo-stat__detail">${noVoucherDrop.loss >= 500
              ? esc(`Drop (${usd(noVoucherDrop.loss)}/yr) near ${hourlyUsd(noVoucherDrop.at)} (${usd(noVoucherDrop.at)}/yr) from ${noVoucherPrograms}; the family ${keepClause(single2NoSub.keepRate)} from 100% to 200% FPL.`)
              : esc(`From 100% to 200% of the 2026 poverty line (${payRangeWords(single2NoSub.roadLo, single2NoSub.roadHi)}).`)}</p>
          </div>
          <div class="seo-stat">
            <p class="seo-stat__label">${esc(voucherCardLabel)}</p>
            <p class="seo-stat__value">${esc(voucherCardValue)}</p>
            <p class="seo-stat__detail">${esc(voucherCardDetail)}</p>
          </div>
          <div class="seo-stat">
            <p class="seo-stat__label">Baseline rent and child care modeled</p>
            <p class="seo-stat__value">${esc(`${usd(defaults.monthlyRent)}/mo`)}</p>
            <p class="seo-stat__detail">${esc(county ? `${county} HUD FY2026 rent${childcareCostClause}.` : `HUD FY2026 rent${childcareCostClause}.`)} Enter your own ZIP, rent, and child care bill in the calculator.</p>
          </div>
        </div>
      </section>` : ""}

      <section class="bm-card" aria-labelledby="state-table-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="state-table-heading" class="bm-card__title">2026 ${esc(name)} benefits cliffs by family type</h2>
          <p class="bm-caption">Modeled with PolicyEngine US ${esc(data.summary.model?.version ?? "")} (${esc(niceDate(data.summary.generated))}) using ${esc(`${usd(defaults.monthlyRent)}/mo rent${childcareCostClause}`)}${county ? ` (${esc(county)})` : ""}. Hourly rates assume 40 hours a week (2,080 hours a year). Pay ranges cover 100% to 200% of the 2026 federal poverty line for each family size; the married row holds one spouse at $15,080/yr ($7.25/hr full time) and shows the second earner's pay.</p>
          <div class="bm-table-scroll seo-table-wrap" tabindex="0">
            <table class="seo-table">
              <thead>
                <tr>
                  <th scope="col">Family type</th>
                  <th scope="col" class="num">100% to 200% poverty line</th>
                  <th scope="col">Net pay kept</th>
                  <th scope="col">Largest drop</th>
                  <th scope="col" class="num">Pay to clear cliff</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
          ${single0 && single1 ? `<p class="bm-caption">A single adult with no children in ${esc(name)} ${esc(keepClause(single0.keepRate))} from ${esc(payRangeWords(single0.roadLo, single0.roadHi))}; a single parent with one 3-year-old receiving ${esc(childcareName)} ${esc(keepClause(single1.keepRate))} from ${esc(payRangeWords(single1.roadLo, single1.roadHi))}.${empiricalNotes.length ? ` Participation context: ${esc(empiricalNotes.join("; "))}.` : ""}</p>` : ""}
        </div>
      </section>

      <section class="bm-card" aria-labelledby="state-programs-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="state-programs-heading" class="bm-card__title">${esc(name)} program names and key rules</h2>
          <dl class="seo-dl">
            <dt>Food assistance (SNAP)</dt>
            <dd>${esc(snapRulesDetail)}</dd>
            <dt>Health coverage (Medicaid &amp; CHIP)</dt>
            <dd>${esc(medChipListLine)} ${esc(coverageGapNote)}</dd>
            <dt>Child care assistance (CCDF)</dt>
            <dd>${esc(childcareName)}. ${esc(ccdfPolicyNote)}${ccdfGapNote ? ` ${esc(ccdfGapNote)}` : ""}</dd>
            <dt>Cash assistance (TANF)</dt>
            <dd>${esc(tanfName)}</dd>
            <dt>Marketplace health credits</dt>
            <dd>${esc(acaName)} (ACA premium tax credits for households above adult public coverage limits)</dd>
            <dt>Federal &amp; local tax credits</dt>
            <dd>${esc(localTaxCreditsLine)}</dd>
          </dl>
        </div>
      </section>

      <section class="bm-card" aria-labelledby="state-reporting-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="state-reporting-heading" class="bm-card__title">Reporting a raise and official ${esc(name)} contacts</h2>
          <p class="bm-caption">${esc(reportingScopeCaption)}</p>
          <p><strong>${esc(snapName)}:</strong> ${esc(sanitizeCopy(snapRule?.triggerSummary ?? "Under simplified reporting, report by the 10th of the next month after gross monthly pay passes 130% of the federal poverty line.", isDC))}</p>
          <p><strong>${esc(sameMedChip ? medicaidName : `${medicaidName} & ${chipName}`)}:</strong> ${esc(sanitizeCopy(medRule?.triggerSummary ?? "Report income changes promptly. Children under 19 generally keep 12-month continuous coverage.", isDC))}</p>
          <p><strong>${esc(childcareName)}:</strong> ${esc(sanitizeCopy(careRule?.triggerSummary ?? "Child care help generally lasts at least 12 months unless family income exceeds 85% of state median income.", isDC))}</p>
          ${officeBlock}
        </div>
      </section>

      ${renderFaqSection(`Common questions in ${name}`, stateFaqs)}
      ${renderGuideLinksCard("Related 2026 guides")}

      <section class="bm-card" aria-labelledby="state-neighbors-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="state-neighbors-heading" class="bm-card__title">Compare nearby and peer states</h2>
          <p class="bm-row">
            ${neighbors.map(n => `<a class="bm-pill seo-pill-link" href="${n.path}">${esc(n.name)}</a>`).join("\n            ")}
            <a class="bm-pill seo-pill-link" href="/places">All 50 states and DC</a>
          </p>
        </div>
      </section>
    </main>
    ${renderFooterHtml(data.summary, true)}
  </div>
</body>
</html>
`;

  return {
    html,
    summary: {
      code,
      name,
      slug,
      path,
      snapName,
      medicaidName,
      childcareName,
      monthlyRent: defaults.monthlyRent,
      countyName: county,
      noVoucherDrop,
      noVoucherKeepRate: single2NoSub?.keepRate ?? null,
      voucherDrop,
      realChildcareDrop,
      isUniversalChildcare: isNM,
      isEntryGap,
    },
  };
}

function renderGuidePage(spec: RenderedGuideSpec, cssHref: string, data: StateDataBundle, ctx: GuideBuildContext): string {
  const url = canonicalUrl(spec.meta.path);
  const jsonLd = guideSchemaJsonLd(spec, ctx);
  const isMethod = spec.meta.id === "methodology";
  const featuredStates = ALL_STATE_ENTRIES.filter(s => (FEATURED_STATE_CODES as readonly string[]).includes(s.code));

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light">
  <style>html { color-scheme: only light; } @media screen { html { background: #faf8f5; } }${STATIC_PAGE_INLINE_CSS}</style>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%231a1613'/%3E%3Cpath d='M5 24 L14 14 V20 L27 7' fill='none' stroke='%23faf8f5' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  ${headMetaBlock({
    title: spec.meta.title,
    description: spec.meta.description,
    canonical: url,
    ogImage: spec.meta.ogImage,
    ogImageAlt: spec.meta.ogImageAlt,
    ogType: isMethod ? "website" : "article",
    jsonLd,
  })}
  <link rel="stylesheet" crossorigin href="${esc(cssHref)}">
</head>
<body class="bm-root">
  <a class="bm-skip-link" href="#main">Skip to main content</a>
  <div class="bm-page seo-static-page">
    ${renderHeaderHtml("guide")}
    <nav class="seo-crumb" aria-label="Breadcrumb">
      <a href="/">Home</a>
      <span aria-hidden="true">/</span>
      ${isMethod ? `<span aria-current="page">Methodology</span>` : `<a href="/methodology">Methodology &amp; guides</a><span aria-hidden="true">/</span><span aria-current="page">${esc(en.bm.seo[spec.meta.navLabelKey])}</span>`}
    </nav>
    <main id="main" class="bm-page__main bm-stack" tabindex="-1">
      <section class="bm-stack">
        <h1 class="bm-page-title">${esc(spec.meta.h1)}</h1>
        <p>${esc(spec.lead)}</p>
        <p class="bm-caption">Updated ${esc(ctx.updatedDateLong)} · PolicyEngine US ${esc(ctx.modelVersion)} · Built for working families (excludes Medicare, SSI, SSDI, and Social Security retirement).</p>
        <div class="seo-actions">
          <a class="bm-button bm-button--primary" href="${esc(spec.ctaHref)}">${esc(spec.ctaLabel)}</a>
          <a class="bm-button" href="${esc(spec.secondaryHref)}">${esc(spec.secondaryLabel)}</a>
        </div>
      </section>

      ${spec.sections.map(s => `<section class="bm-card" aria-labelledby="${esc(s.id)}">
        <div class="bm-card__body bm-stack">
          <h2 id="${esc(s.id)}" class="bm-card__title">${esc(s.heading)}</h2>
          ${s.html}
        </div>
      </section>`).join("\n\n      ")}

      ${renderFaqSection("Common questions", spec.faqs)}
      ${renderGuideLinksCard("More 2026 guides and methodology", spec.meta.id)}

      <section class="bm-card" aria-labelledby="guide-states-heading">
        <div class="bm-card__body bm-stack">
          <h2 id="guide-states-heading" class="bm-card__title">Explore 2026 rules by state</h2>
          <p class="bm-row">
            ${featuredStates.map(s => `<a class="bm-pill seo-pill-link" href="${s.path}">${esc(s.name)}</a>`).join("\n            ")}
            <a class="bm-pill seo-pill-link" href="/places">All 50 states and DC</a>
          </p>
        </div>
      </section>
    </main>
    ${renderFooterHtml(data.summary, true)}
  </div>
</body>
</html>
`;
}

function renderNotFoundPage(cssHref: string, data: StateDataBundle): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light">
  <style>html { color-scheme: only light; } @media screen { html { background: #faf8f5; } }${STATIC_PAGE_INLINE_CSS}</style>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%231a1613'/%3E%3Cpath d='M5 24 L14 14 V20 L27 7' fill='none' stroke='%23faf8f5' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  ${headMetaBlock({
    title: "Page Not Found | The Benefits Meter",
    description: "This page could not be found on The Benefits Meter. Open the benefits cliff calculator, compare all 50 states and DC, or read our 2026 guides.",
    canonical: `${CANONICAL_ORIGIN}/`,
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "The Benefits Meter: 2026 benefits cliff calculator",
    robots: "noindex, follow",
  })}
  <link rel="stylesheet" crossorigin href="${esc(cssHref)}">
</head>
<body class="bm-root">
  <a class="bm-skip-link" href="#main">Skip to main content</a>
  <div class="bm-page seo-static-page">
    ${renderHeaderHtml("none")}
    <main id="main" class="bm-page__main bm-stack" tabindex="-1">
      <section class="bm-stack">
        <h1 class="bm-page-title">We could not find that page</h1>
        <p>Check the web address or jump straight into the 2026 benefits cliff calculator, state comparisons, or guides below.</p>
        <div class="seo-actions">
          <a class="bm-button bm-button--primary" href="/">Open the calculator</a>
          <a class="bm-button" href="/places">Compare all 50 states and DC</a>
          <a class="bm-button" href="/methodology">Methodology &amp; guides</a>
        </div>
      </section>
    </main>
    ${renderFooterHtml(data.summary, true)}
  </div>
</body>
</html>
`;
}

function buildSitemapXml(lastmod: string): string {
  const urls = [
    canonicalUrl("/"),
    canonicalUrl("/caseworker"),
    canonicalUrl("/places"),
    ...GUIDE_ENTRIES.map(g => canonicalUrl(g.path)),
    ...ALL_STATE_ENTRIES.map(s => canonicalUrl(s.path)),
  ];
  const entries = urls
    .map(loc => `  <url>\n    <loc>${esc(loc)}</loc>\n    <lastmod>${esc(lastmod)}</lastmod>\n  </url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

function buildLlmsTxt(data: StateDataBundle, stateSummaries: readonly StateSummaryRecord[]): string {
  const version = data.summary.model?.version ?? "";
  const updated = isoDay(data.summary.generated);
  const lines = [
    "# The Benefits Meter",
    "",
    "> A free, nonpartisan, zero-PII 2026 benefits cliff calculator for all 50 US states and Washington, DC. It shows how a raise, new job, overtime, 1099 gig work, marriage, or child support affects SNAP, Medicaid, CHIP, ACA Marketplace credits, Child Care Assistance (CCDF), TANF, WIC, housing help, tax credits, and monthly take-home pay.",
    "",
    `The Benefits Meter is open source (AGPL-3.0, ${REPOSITORY_URL}) and not a government agency. It is built for working families and does not cover Medicare, SSI, SSDI, or Social Security retirement. It asks for no account, login, name, email, or Social Security number, stores no user inputs, and uses no cookies or cross-site tracking. Estimates are computed from published ${data.summary.year} federal and state rules via PolicyEngine US${version ? ` ${version}` : ""} (data updated ${updated}) paired with HUD FY2026 Fair Market Rents and Census county estimates. Only a state or county agency makes official benefit decisions.`,
    "",
    "## Core Tools",
    "",
    `- [Benefits Cliff Calculator (For individuals & families)](${canonicalUrl("/")}): Compare your current pay, a raise, or a heavy overtime week across SNAP, Medicaid, child care, ACA health credits, and taxes in any US state or DC.`,
    `- [Caseworker & Navigator Workbench](${canonicalUrl("/caseworker")}): Side-by-side pinning of up to 2 pay offers beside current pay, unclaimed benefit checks, reporting rules, and a single-page printable Letter handout with an option to leave out personal details and pay for privacy.`,
    `- [2026 Benefits Cliffs by State (All 50 States & DC)](${canonicalUrl("/places")}): Interactive 51-jurisdiction comparison across 12 family types (both without and with a child care voucher) with open UTF-8 CSV exports and copyable citations.`,
    "",
    "## Methodology & Decision Guides",
    "",
    ...GUIDE_ENTRIES.map(g => `- [${g.title}](${canonicalUrl(g.path)}): ${g.description}`),
    "",
    "## 2026 State & DC Benefits Cliff Pages",
    "",
    ...stateSummaries.map(s => {
      const programs = [...new Set([s.snapName, s.medicaidName, s.childcareName])].join(", ");
      const noVProg = joinList(s.noVoucherDrop.programLabels);
      const vProg = joinList(s.voucherDrop.programLabels);
      const noV = s.noVoucherDrop.loss >= 500
        ? `no-voucher parent ${dropClause(s.noVoucherDrop.loss, s.noVoucherDrop.at, noVProg)}`
        : `no-voucher parent ${keepClause(s.noVoucherKeepRate)} from 100% to 200% FPL`;
      let withV = "";
      if (s.isUniversalChildcare && s.voucherDrop.loss < 500) {
        withV = "; Universal Child Care (no sharp voucher cliff)";
      } else if (
        s.noVoucherDrop.loss >= 500 &&
        s.voucherDrop.loss >= 500 &&
        s.noVoucherDrop.at === s.voucherDrop.at &&
        noVProg === vProg &&
        Math.abs(s.noVoucherDrop.loss - s.voucherDrop.loss) <= 50
      ) {
        withV = s.realChildcareDrop
          ? `; child care voucher ${dropClause(s.realChildcareDrop.loss, s.realChildcareDrop.at, s.childcareName)}${s.isEntryGap ? " (entry limit)" : ""}`
          : `; voucher holders share the same ${vProg} cliff`;
      } else if (s.voucherDrop.loss >= 500) {
        withV = `; with child care voucher: ${dropClause(s.voucherDrop.loss, s.voucherDrop.at, vProg)}${s.isEntryGap ? " (entry limit)" : ""}`;
        if (s.realChildcareDrop) {
          withV += ` plus ${dropClause(s.realChildcareDrop.loss, s.realChildcareDrop.at, s.childcareName)}`;
        }
      }
      return `- [${s.name}](${canonicalUrl(s.path)}): ${programs}; ${usd(s.monthlyRent)}/mo baseline rent (${s.countyName}); ${noV}${withV}.`;
    }),
    "",
  ];
  return lines.join("\n");
}

function loadStateData(repoRoot: string): StateDataBundle {
  const dataDir = resolve(repoRoot, "core/data");
  const readJson = <T>(rel: string): T => JSON.parse(readFileSync(resolve(dataDir, rel), "utf8")) as T;
  const summary = readJson<SummaryJson>("summary.json");
  const programNames = readJson<ProgramNamesTable>("program-names.json");
  const localOffices = readJson<LocalOfficesTable>("local-offices.json");
  const stateDefaultsFile = readJson<StateDefaultsFile>("state-defaults.json");
  const countyNames = readJson<Record<string, string>>("county-names.json");
  const reportingRules = readJson<ReportingRulesFile>("reporting-rules.json");
  const ccdfBalance = readJson<{ states: Record<string, CcdfBalanceEntry> }>("ccdf-balance-billing.json");
  const stateEmpirical = readJson<{ states: Record<string, StateEmpiricalEntry> }>("state-empirical.json");
  const unclaimedFile = readJson<{ states: Record<string, UnclaimedRuleEntry> }>("unclaimed-rules.json");

  const stateFiles: Record<string, StateFileJson> = {};
  for (const { code } of ALL_STATE_ENTRIES) {
    stateFiles[code] = readJson<StateFileJson>(`states/${code}.json`);
  }

  return {
    summary,
    programNames,
    localOffices,
    stateDefaults: stateDefaultsFile.states,
    countyNames,
    reportingRules,
    ccdfBalance,
    empirical: stateEmpirical.states,
    unclaimedRules: unclaimedFile.states,
    stateFiles,
  };
}

function assertCleanCopy(html: string, label: string): void {
  const visibleText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  if (FORBIDDEN_SEO_COPY.test(visibleText)) {
    const m = visibleText.match(FORBIDDEN_SEO_COPY);
    throw new Error(`prerenderSeoDist: forbidden copy ${JSON.stringify(m?.[0])} on ${label}`);
  }
}

/**
 * Post-build prerenderer called by Vite `closeBundle` in app/vite.config.ts:
 * - Enriches index.html, caseworker.html, and places.html with full SEO metadata,
 *   JSON-LD @graph, and prerendered semantic HTML inside #bm-app.
 * - Generates 51 static state pages in dist/places/{slug}.html (served cleanly at /places/{slug}).
 * - Generates dist/methodology.html, 5 decision guides in dist/guides/{slug}.html, and dist/404.html.
 * - Generates dist/sitemap.xml (60 URLs) and dist/llms.txt.
 */
export function prerenderSeoDist(distDir: string, repoRoot: string): {
  corePages: number;
  statePages: number;
  guidePages: number;
  sitemapUrls: number;
} {
  const data = loadStateData(repoRoot);
  const lastmod = isoDay(data.summary.generated);

  const builtIndex = readFileSync(resolve(distDir, "index.html"), "utf8");
  const cssMatches = [...builtIndex.matchAll(/<link\s+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m => m[1]!);
  const designCssHref = cssMatches.find(h => /\/assets\/html-[^"]+\.css$/.test(h)) ?? cssMatches[0];
  if (!designCssHref) {
    throw new Error("prerenderSeoDist: could not locate built stylesheet href in dist/index.html");
  }

  // 1. Enrich the 3 core HTML shells (index.html, caseworker.html, places.html).
  // Use callback replacers so literal "$1"/"$2"/"$&" in dollar-amount copy is never expanded as regex backreferences.
  for (const page of CORE_SEO_PAGES) {
    const filePath = resolve(distDir, page.file);
    let html = readFileSync(filePath, "utf8");
    const meta = headMetaBlock({
      title: page.title,
      description: page.description,
      canonical: canonicalUrl(page.path),
      ogImage: page.ogImage,
      ogImageAlt: page.ogImageAlt,
      jsonLd: buildCoreJsonLd(page, data),
    });
    if (!/<title>[^<]*<\/title>/.test(html)) {
      throw new Error(`prerenderSeoDist: missing <title> in ${page.file}`);
    }
    html = html.replace(/<title>[^<]*<\/title>/, () => meta);
    const bodyMarkup = renderCorePrerenderedBody(page, data);
    const rootRe = /(<div id="bm-app"[^>]*>)[\s\S]*?(<\/div>)/;
    if (!rootRe.test(html)) {
      throw new Error(`prerenderSeoDist: missing #bm-app mount element in ${page.file}`);
    }
    html = html.replace(rootRe, (_m, open: string, close: string) => `${open}\n${bodyMarkup}\n  ${close}`);
    assertCleanCopy(html, page.path);
    writeFileSync(filePath, html, "utf8");
  }

  // 2. Generate 51 static state pages in dist/places/{slug}.html.
  const placesDir = resolve(distDir, "places");
  mkdirSync(placesDir, { recursive: true });
  const stateSummaries: StateSummaryRecord[] = [];
  for (const entry of ALL_STATE_ENTRIES) {
    const { html, summary } = renderStatePage(entry.code, designCssHref, data);
    assertCleanCopy(html, entry.path);
    writeFileSync(resolve(placesDir, `${entry.slug}.html`), html, "utf8");
    stateSummaries.push(summary);
  }

  // 3. Generate /methodology and 5 decision guides in dist/guides/{slug}.html.
  const guidesDir = resolve(distDir, "guides");
  mkdirSync(guidesDir, { recursive: true });
  const coverageGapStates = Object.entries(data.unclaimedRules)
    .filter(([, r]) => !r.medicaidExpansion && (r.adultMedicaidLimitPctFpl == null || r.adultMedicaidLimitPctFpl < 100))
    .map(([k]) => k)
    .sort();
  const guideCtx: GuideBuildContext = {
    summary: data.summary,
    coverageGapStates,
    modelVersion: data.summary.model?.version ?? "",
    updatedDateLong: niceDate(data.summary.generated),
    updatedIso: lastmod,
  };
  const guides = buildAllGuides(guideCtx);
  for (const spec of guides) {
    const html = renderGuidePage(spec, designCssHref, data, guideCtx);
    assertCleanCopy(html, spec.meta.path);
    writeFileSync(resolve(distDir, spec.meta.file), html, "utf8");
  }

  // 4. Generate static 404.html for Cloudflare Workers Assets (`not_found_handling = "404-page"`).
  const notFoundHtml = renderNotFoundPage(designCssHref, data);
  assertCleanCopy(notFoundHtml, "/404.html");
  writeFileSync(resolve(distDir, "404.html"), notFoundHtml, "utf8");

  // 5. Emit dist/sitemap.xml and dist/llms.txt.
  writeFileSync(resolve(distDir, "sitemap.xml"), buildSitemapXml(lastmod), "utf8");
  writeFileSync(resolve(distDir, "llms.txt"), buildLlmsTxt(data, stateSummaries), "utf8");

  return {
    corePages: CORE_SEO_PAGES.length,
    statePages: stateSummaries.length,
    guidePages: guides.length,
    sitemapUrls: CORE_SEO_PAGES.length + stateSummaries.length + guides.length,
  };
}
