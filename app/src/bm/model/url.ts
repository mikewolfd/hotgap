import { ARCHETYPES, DEFAULT_ARCHETYPE, flagsFromSearchParams, HOUSEHOLD_FLAGS, searchParamsFromFlags, STATE_CODES } from "@hotgap/core";
import type { HouseholdFlags } from "@hotgap/core";

export type ComparePick =
  | { kind: "pay"; amount: number }
  | { kind: "heavy" }
  | { kind: "schedule"; hours: number; amount?: number };

export interface CalcUrlState {
  flags: HouseholdFlags;
  compare: ComparePick | null;
  pins: readonly ComparePick[];
  whatIfs: readonly Record<string, string | boolean | null>[];
  anonymousHandout: boolean;
  overtime: boolean;
  excludedHandoutUnclaimed: readonly ("snap" | "tanf" | "medicaid" | "wic")[];
}

export interface PlacesRaiseRange {
  from: number;
  to: number;
}

export const PLACES_BENEFITS = ["all", "childcare", "medicaid", "snap", "aca", "credits"] as const;
export type PlacesBenefit = typeof PLACES_BENEFITS[number];

export function placesBenefit(value: string | null | undefined, family: string): PlacesBenefit {
  if (value === "childcare") {
    const a = ARCHETYPES.find(a => a.id === family);
    if (!a?.childAges.length || (a.married && !a.spouseWorks) || a.subsidy === false) return "all";
  }
  return PLACES_BENEFITS.find(id => id === value) ?? "all";
}

export interface PlacesUrlState {
  states: readonly string[];
  family: string;
  benefit: PlacesBenefit;
  raise: PlacesRaiseRange;
  view: "overview" | "profile";
}

export type Diff = Record<string, string | boolean | null>;
export const DEFAULT_STORY_RAISE: PlacesRaiseRange = { from: 40_000, to: 60_000 };

function legacyDiff(text: string): Diff {
  const params = new URLSearchParams(text);
  const diff: Diff = {};
  for (const [key, flag] of Object.entries(HOUSEHOLD_FLAGS)) {
    const v = params.get(key);
    if (v !== null) diff[key] = flag.type === "string" ? v || null : v && v !== "0" && v !== "false" ? true : null;
  }
  return diff;
}

function parsePick(raw: string | null): ComparePick | null {
  if (raw === "heavy") return { kind: "heavy" };
  return raw && /^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)) ? { kind: "pay", amount: Number(raw) } : null;
}

function schedule(raw: string | null, pay: ComparePick | null): ComparePick | null {
  if (!raw || !/^\d+$/.test(raw) || Number(raw) > 80 || pay?.kind === "heavy") return pay;
  return { kind: "schedule", hours: Number(raw), ...(pay ? { amount: pay.amount } : {}) };
}

// Keep each pinned schedule together even if the other pin is a legacy pay or heavy week.
function parsePin(raw: string): ComparePick | null {
  const parts = /^(\d+)h(?:@(\d+(?:\.\d+)?))?$/.exec(raw);
  return parts ? schedule(parts[1], parsePick(parts[2])) : parsePick(raw);
}

function encodePick(pick: ComparePick): string {
  if (pick.kind === "schedule") return pick.hours + "h" + (pick.amount === undefined ? "" : "@" + pick.amount);
  return pick.kind === "heavy" ? "heavy" : String(pick.amount);
}

const offers = ["snap", "tanf", "medicaid", "wic"] as const;

export function parseCalcUrl(search: string): CalcUrlState {
  const q = new URLSearchParams(search);
  const flags = flagsFromSearchParams(q);
  if (!flags["medicare-stop"]) delete flags["continue-anyway"];
  const hidden = new Set(q.getAll("hide-unclaimed").flatMap(v => v.split(",")));
  return {
    flags, compare: schedule(q.get("compare-hours"), parsePick(q.get("compare"))),
    pins: q.getAll("pin").map(parsePin).filter((p): p is ComparePick => p !== null).slice(0, 2),
    whatIfs: q.getAll("whatif").map(legacyDiff).filter(diff => Object.keys(diff).length > 0),
    anonymousHandout: q.get("anon") === "1", overtime: q.get("overtime") === "1",
    excludedHandoutUnclaimed: offers.filter(id => hidden.has(id)),
  };
}

function href(path: string, params: URLSearchParams, langParams?: URLSearchParams): string {
  const lang = langParams?.get("lang");
  if (lang === "es-US" || lang === "qps-ploc") params.set("lang", lang);
  const query = params.toString();
  return query ? path + "?" + query : path;
}

type Surface = "citizen" | "helper";
const calcPath = (surface: Surface) => surface === "helper" ? "/caseworker" : "/";

export function buildCalcHref(surface: Surface, state: CalcUrlState, langParams?: URLSearchParams): string {
  const q = searchParamsFromFlags(state.flags);
  if (!state.flags["medicare-stop"]) q.delete("continue-anyway");
  if (state.compare?.kind === "schedule") {
    q.set("compare-hours", String(state.compare.hours));
    if (state.compare.amount !== undefined) q.set("compare", String(state.compare.amount));
  } else if (state.compare) q.set("compare", encodePick(state.compare));
  if (state.overtime) q.set("overtime", "1");
  if (surface === "helper") {
    for (const pin of state.pins.slice(0, 2)) q.append("pin", encodePick(pin));
    if (state.anonymousHandout) q.set("anon", "1");
    if (state.excludedHandoutUnclaimed.length) q.set("hide-unclaimed", state.excludedHandoutUnclaimed.join(","));
  }
  return href(calcPath(surface), q, langParams);
}

export function buildBlankCalcHref(surface: Surface, langParams?: URLSearchParams): string {
  return href(calcPath(surface), new URLSearchParams(), langParams);
}

export function validRaise({ from, to }: PlacesRaiseRange): boolean {
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 10_000 && to > from &&
    from % 10_000 === 0 && to % 10_000 === 0;
}

export function parsePlacesUrl(search: string, domain: { states: readonly string[]; families: readonly string[] }): PlacesUrlState {
  const q = new URLSearchParams(search);
  const first = q.get("state")?.toUpperCase(), second = q.get("with")?.toUpperCase();
  const states = first && domain.states.includes(first) ? [first] : [];
  if (states.length && second && first !== second && domain.states.includes(second)) states.push(second);
  const requested = q.get("family") ?? q.get("household");
  const family = requested && domain.families.includes(requested) ? requested : DEFAULT_ARCHETYPE;
  const span = /^(\d+)[,:-](\d+)$/.exec(q.get("raise") ?? "");
  const raise = { from: Number(span?.[1]), to: Number(span?.[2]) };
  return {
    states, family, benefit: placesBenefit(q.get("benefit"), family),
    raise: validRaise(raise) ? raise : { ...DEFAULT_STORY_RAISE },
    view: states.length === 1 && q.get("view") === "profile" ? "profile" : "overview",
  };
}

/** Only the selected public states and story controls cross this boundary. */
export function buildPlacesHref(state: PlacesUrlState, langParams?: URLSearchParams): string {
  const q = new URLSearchParams();
  const [first, second] = state.states;
  if (STATE_CODES.includes(first)) {
    q.set("state", first);
    if (second !== first && STATE_CODES.includes(second)) q.set("with", second);
  }
  q.set("family", ARCHETYPES.some(a => a.id === state.family) ? state.family : DEFAULT_ARCHETYPE);
  const benefit = placesBenefit(state.benefit, q.get("family")!);
  if (benefit !== "all") q.set("benefit", benefit);
  const { from, to } = validRaise(state.raise) ? state.raise : DEFAULT_STORY_RAISE;
  q.set("raise", `${from}-${to}`);
  if (q.has("state") && !q.has("with") && state.view === "profile") q.set("view", "profile");
  return href("/places", q, langParams);
}

export function buildTryItHref(opts: { state?: string; family?: string; langParams?: URLSearchParams; blank?: boolean } = {}): string {
  const flags: HouseholdFlags = {};
  if (!opts.blank) {
    if (opts.state && STATE_CODES.includes(opts.state)) flags.state = opts.state;
    const shape = ARCHETYPES.find(a => a.id === opts.family);
    if (shape) {
      flags.married = shape.married;
      flags.kids = shape.childAges.join(",");
    }
  }
  return href("/", searchParamsFromFlags(flags), opts.langParams);
}
