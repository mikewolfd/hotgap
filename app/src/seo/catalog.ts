import en from "../i18n/en.json" with { type: "json" };

/** Canonical public origin for metadata, canonicals, sitemap, JSON-LD, and llms.txt. */
export const CANONICAL_ORIGIN = "https://benefitsmeter.org";

/**
 * Shared public-copy guardrail (mirrors app/src/lib/copy.test.ts and app/e2e/support.ts):
 * no legacy product names, no em-dashes, and no bureaucratic jargon words.
 */
export const FORBIDDEN_SEO_COPY = /\u2014|HotGap|\b(eligibility|portal|verify|compliance|case)\b/i;

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface CoreSeoPage {
  id: "citizen" | "caseworker" | "places";
  file: "index.html" | "caseworker.html" | "places.html";
  path: "/" | "/caseworker" | "/places";
  title: string;
  description: string;
  ogImage: string;
  ogImageAlt: string;
  h1: string;
  lead: string;
  scopeLine?: string;
  faqs: readonly SeoFaqItem[];
}

export interface StaticGuideMeta {
  id: "methodology" | "overtime" | "childcare" | "medicaid" | "snap" | "selfEmployed";
  file: string;
  path: string;
  navLabelKey: "guideMethodology" | "guideOvertime" | "guideChildcare" | "guideMedicaid" | "guideSnap" | "guideSelfEmployed";
  title: string;
  description: string;
  h1: string;
  ogImage: string;
  ogImageAlt: string;
  schemaType: "AboutPage" | "Article";
}

const STATE_NAMES = en.shared.state as Record<string, string>;
const STATE_CODES: readonly string[] = Object.keys(STATE_NAMES).sort();
const S = en.bm.seo;

/** Full English name for a 2-letter USPS state or DC code. */
export function englishStateName(code: string): string {
  return STATE_NAMES[code] ?? code;
}

/** Canonical lowercase hyphenated URL slug for a state or DC (e.g. "CA" -> "california", "DC" -> "district-of-columbia"). */
export function stateSlug(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper === "DC") return "district-of-columbia";
  return englishStateName(upper).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const SLUG_TO_CODE = new Map<string, string>(
  STATE_CODES.map(code => [stateSlug(code), code]),
);

/** Resolve a URL slug back to its 2-letter USPS code, or null if unknown. */
export function stateCodeFromSlug(slug: string): string | null {
  return SLUG_TO_CODE.get(slug.trim().toLowerCase()) ?? null;
}

/** Clean canonical path for a state's prerendered SEO page (no trailing slash, matching /caseworker and /places). */
export function statePagePath(code: string): string {
  return `/places/${stateSlug(code)}`;
}

/** Full canonical URL for any site path. */
export function canonicalUrl(path: string): string {
  return path === "/" ? `${CANONICAL_ORIGIN}/` : `${CANONICAL_ORIGIN}${path}`;
}

/** Deterministic list of all 51 jurisdictions sorted alphabetically by name. */
export const ALL_STATE_ENTRIES: readonly { code: string; name: string; slug: string; path: string }[] = STATE_CODES
  .map(code => ({ code, name: englishStateName(code), slug: stateSlug(code), path: statePagePath(code) }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

export const GUIDE_ENTRIES: readonly StaticGuideMeta[] = [
  {
    id: "methodology",
    file: "methodology.html",
    path: "/methodology",
    navLabelKey: "guideMethodology",
    title: "Methodology, 2026 Data & Privacy | The Benefits Meter",
    description:
      "How The Benefits Meter models 2026 taxes and benefits using PolicyEngine US, HUD Fair Market Rents, Census data, and local rules with zero saved inputs.",
    h1: "How The Benefits Meter works: 2026 rules, data sources, and limits",
    ogImage: `${CANONICAL_ORIGIN}/og/places.png`,
    ogImageAlt: "The Benefits Meter methodology, 2026 PolicyEngine sources, and privacy model",
    schemaType: "AboutPage",
  },
  {
    id: "overtime",
    file: "guides/overtime-and-extra-hours.html",
    path: "/guides/overtime-and-extra-hours",
    navLabelKey: "guideOvertime",
    title: "Will Overtime Cut Your SNAP or Medicaid? | Benefits Meter",
    description:
      "How overtime pay, a $2/hr raise, and swinging weekly hours change SNAP, Medicaid, and child care help, and how to compare a usual week with a heavy week.",
    h1: "Will overtime, extra shifts, or a small raise cut your SNAP or Medicaid?",
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "Compare usual and heavy overtime weeks for SNAP, Medicaid, and take-home pay",
    schemaType: "Article",
  },
  {
    id: "childcare",
    file: "guides/childcare-subsidy-cliff.html",
    path: "/guides/childcare-subsidy-cliff",
    navLabelKey: "guideChildcare",
    title: "Child Care Subsidy Cliff (2026): Limits & Copays by State",
    description:
      "Why Child Care Assistance (CCDF) creates the steepest cliff for working parents, how copays rise with pay, and the difference with vs. without a voucher.",
    h1: "The 2026 child care subsidy cliff: vouchers, copays, and pay limits",
    ogImage: `${CANONICAL_ORIGIN}/og/places.png`,
    ogImageAlt: "2026 child care subsidy cliff guide across all 50 US states and DC",
    schemaType: "Article",
  },
  {
    id: "medicaid",
    file: "guides/medicaid-to-aca-and-chip.html",
    path: "/guides/medicaid-to-aca-and-chip",
    navLabelKey: "guideMedicaid",
    title: "Make Too Much for Medicaid? CHIP, ACA & Job Plans (2026)",
    description:
      "What happens when a raise puts you past Medicaid: 12-month child coverage and CHIP, 2026 ACA health credits, employer-plan traps, and coverage-gap states.",
    h1: "Make too much for Medicaid? How CHIP, ACA plans, and job coverage work",
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "Medicaid to CHIP, ACA Marketplace, and employer health plan transition guide",
    schemaType: "Article",
  },
  {
    id: "snap",
    file: "guides/snap-reporting-and-rent.html",
    path: "/guides/snap-reporting-and-rent",
    navLabelKey: "guideSnap",
    title: "How a Raise, Rent & Reporting Rules Affect SNAP (2026)",
    description:
      "How much SNAP drops per dollar earned, how rent and utilities reduce countable income, when you must report a raise (130% FPL), and savings rules.",
    h1: "How a raise, your rent, savings, and reporting rules affect SNAP",
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "2026 guide to SNAP phase-out, rent deductions, savings limits, and reporting",
    schemaType: "Article",
  },
  {
    id: "selfEmployed",
    file: "guides/self-employed-and-marriage.html",
    path: "/guides/self-employed-and-marriage",
    navLabelKey: "guideSelfEmployed",
    title: "1099 Gig Work, Marriage & Child Support: SNAP & Medicaid",
    description:
      "How self-employment (DoorDash, Uber, 1099), getting married, a spouse starting work, child support, and unemployment change SNAP, Medicaid, and child care.",
    h1: "1099 gig work, marriage, a spouse's job, and child support: what changes",
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "How 1099 self-employment, marriage, and child support change SNAP and Medicaid",
    schemaType: "Article",
  },
];

/**
 * Geographic/regional peer states for internal linking on each state page (6-8 links per state,
 * guaranteeing every state is densely connected in the crawl graph with zero orphan pages).
 */
export const STATE_NEIGHBORS: Readonly<Record<string, readonly string[]>> = {
  AL: ["FL", "GA", "MS", "TN", "LA", "NC"],
  AK: ["WA", "HI", "OR", "CA", "ID", "MT"],
  AZ: ["CA", "CO", "NM", "NV", "UT", "TX"],
  AR: ["LA", "MO", "MS", "OK", "TN", "TX"],
  CA: ["AZ", "NV", "OR", "WA", "TX", "NY"],
  CO: ["AZ", "KS", "NE", "NM", "OK", "UT", "WY"],
  CT: ["MA", "NY", "RI", "NJ", "VT", "NH"],
  DE: ["MD", "NJ", "PA", "VA", "DC", "NY"],
  DC: ["MD", "VA", "DE", "PA", "WV", "NJ"],
  FL: ["AL", "GA", "SC", "NC", "TX", "LA"],
  GA: ["AL", "FL", "NC", "SC", "TN", "VA"],
  HI: ["CA", "AK", "WA", "OR", "NV", "AZ"],
  ID: ["MT", "NV", "OR", "UT", "WA", "WY"],
  IL: ["IA", "IN", "KY", "MO", "WI", "MI"],
  IN: ["IL", "KY", "MI", "OH", "WI", "TN"],
  IA: ["IL", "MN", "MO", "NE", "SD", "WI"],
  KS: ["CO", "MO", "NE", "OK", "IA", "AR"],
  KY: ["IL", "IN", "MO", "OH", "TN", "VA", "WV"],
  LA: ["AR", "MS", "TX", "AL", "OK", "FL"],
  ME: ["NH", "VT", "MA", "CT", "RI", "NY"],
  MD: ["DC", "DE", "PA", "VA", "WV", "NJ"],
  MA: ["CT", "NH", "NY", "RI", "VT", "ME"],
  MI: ["IL", "IN", "OH", "WI", "MN", "PA"],
  MN: ["IA", "ND", "SD", "WI", "MI", "IL"],
  MS: ["AL", "AR", "LA", "TN", "GA", "FL"],
  MO: ["AR", "IA", "IL", "KS", "KY", "NE", "OK", "TN"],
  MT: ["ID", "ND", "SD", "WY", "WA", "CO"],
  NE: ["CO", "IA", "KS", "MO", "SD", "WY"],
  NV: ["AZ", "CA", "ID", "OR", "UT", "CO"],
  NH: ["MA", "ME", "VT", "CT", "RI", "NY"],
  NJ: ["DE", "NY", "PA", "CT", "MD", "VA"],
  NM: ["AZ", "CO", "OK", "TX", "UT", "NV"],
  NY: ["CT", "MA", "NJ", "PA", "VT", "OH"],
  NC: ["GA", "SC", "TN", "VA", "WV", "MD"],
  ND: ["MN", "MT", "SD", "WY", "NE", "IA"],
  OH: ["IN", "KY", "MI", "PA", "WV", "IL"],
  OK: ["AR", "CO", "KS", "MO", "NM", "TX"],
  OR: ["CA", "ID", "NV", "WA", "UT", "CO"],
  PA: ["DE", "MD", "NJ", "NY", "OH", "WV"],
  RI: ["CT", "MA", "NY", "NH", "VT", "NJ"],
  SC: ["GA", "NC", "FL", "TN", "VA", "AL"],
  SD: ["IA", "MN", "MT", "ND", "NE", "WY"],
  TN: ["AL", "AR", "GA", "KY", "MO", "MS", "NC", "VA"],
  TX: ["AR", "LA", "NM", "OK", "CA", "FL"],
  UT: ["AZ", "CO", "ID", "NM", "NV", "WY"],
  VT: ["MA", "NH", "NY", "ME", "CT", "RI"],
  VA: ["DC", "KY", "MD", "NC", "TN", "WV"],
  WA: ["ID", "OR", "CA", "AK", "MT", "NV"],
  WV: ["KY", "MD", "OH", "PA", "VA", "DC"],
  WI: ["IA", "IL", "MI", "MN", "IN", "OH"],
  WY: ["CO", "ID", "MT", "NE", "SD", "UT"],
};

export const CORE_SEO_PAGES: readonly CoreSeoPage[] = [
  {
    id: "citizen",
    file: "index.html",
    path: "/",
    title: "Benefits Cliff Calculator (2026) | The Benefits Meter",
    description:
      "Free, private 2026 benefits cliff calculator for all 50 states and DC. Run a raise, job offer, or heavy week across SNAP, Medicaid, child care, and pay.",
    ogImage: `${CANONICAL_ORIGIN}/og/default.png`,
    ogImageAlt: "The Benefits Meter: 2026 benefits cliff calculator for SNAP, Medicaid, child care, and take-home pay",
    h1: "Run a raise, job offer, or heavy week before you say yes",
    lead: "See what a pay increase or extra hours actually leave you each month after SNAP, Medicaid, CHIP, ACA health plans, child care help, cash help, and taxes across all 50 states and DC. Enter hourly or yearly pay, usual vs. heavy weeks, 1099 self-employment, a spouse's hours, rent, child care, child support, or an employer health quote. Free, private, and no login.",
    scopeLine: "Built for working families: food, cash, health, and child care. Does not cover Medicare, SSI, SSDI, or Social Security retirement.",
    faqs: [
      { question: S.citizenFaqQ1, answer: S.citizenFaqA1 },
      { question: S.citizenFaqQ2, answer: S.citizenFaqA2 },
      { question: S.citizenFaqQ3, answer: S.citizenFaqA3 },
      { question: S.citizenFaqQ4, answer: S.citizenFaqA4 },
      { question: S.citizenFaqQ5, answer: S.citizenFaqA5 },
    ],
  },
  {
    id: "caseworker",
    file: "caseworker.html",
    path: "/caseworker",
    title: "Benefits Cliff Tool for Caseworkers | The Benefits Meter",
    description:
      "Free, private benefits cliff tool for caseworkers and social workers. Pin 2 offers beside current pay across SNAP, Medicaid, and child care, and print 1 page.",
    ogImage: `${CANONICAL_ORIGIN}/og/caseworker.png`,
    ogImageAlt: "The Benefits Meter for helpers: pin pay offers and print a 1-page plain-language client handout",
    h1: "Compare raises side by side and print a 1-page client handout",
    lead: "Built for caseworkers, social workers, legal aid advocates, and benefits navigators across all 50 states and DC. Pin up to two pay offers or schedules beside current pay, spot unclaimed programs, review reporting deadlines and local contacts, and print one clean Letter page. Check Leave out household details and pay (for privacy) to remove personal dollar amounts on paper while keeping public program rules. No login and no saved client details.",
    scopeLine: "Covers working-family programs (SNAP, Medicaid, CHIP, ACA, Child Care Assistance, TANF, WIC, housing, tax credits). Does not cover Medicare, SSI, SSDI, or Social Security retirement.",
    faqs: [
      { question: S.helperFaqQ1, answer: S.helperFaqA1 },
      { question: S.helperFaqQ2, answer: S.helperFaqA2 },
      { question: S.helperFaqQ3, answer: S.helperFaqA3 },
      { question: S.helperFaqQ4, answer: S.helperFaqA4 },
    ],
  },
  {
    id: "places",
    file: "places.html",
    path: "/places",
    title: "2026 Benefits Cliffs by State (All 50 & DC) | Benefits Meter",
    description:
      "Compare 2026 benefits cliffs across all 50 states and DC with PolicyEngine data. Compare families with and without child care vouchers, or export CSV.",
    ogImage: `${CANONICAL_ORIGIN}/og/places.png`,
    ogImageAlt: "2026 Benefits Cliffs by State: compare all 50 US states and DC on The Benefits Meter",
    h1: "2026 benefits cliffs by state: compare all 50 states and DC",
    lead: "Compare how taxes and public benefits change as pay rises in every US state and Washington, DC. Inspect single adults, parents without a rationed child care voucher, parents with a voucher, and two-earner couples across 12 family types, with open UTF-8 CSV downloads and copyable citations.",
    faqs: [
      { question: S.placesFaqQ1, answer: S.placesFaqA1 },
      { question: S.placesFaqQ2, answer: S.placesFaqA2 },
      { question: S.placesFaqQ3, answer: S.placesFaqA3 },
    ],
  },
];
