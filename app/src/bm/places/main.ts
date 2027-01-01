import "@hotgap/design-system/styles.css";
import "./places.css";
import {
  archetypeById, ccdfContinuingSupport, STATE_CODES, YEAR, stateDefaults, stateEmpiricalFor, type StateFileJson, type SummaryJson,
} from "@hotgap/core";
import { hydrateCivicData } from "../../lib/civicData.js";
import { bmT, locale, withLang } from "../../lib/copy.js";
import { h } from "../../lib/dom.js";
import { buildSeoFaqDisclosure, buildStateDirectoryDisclosure, mountBmFooter } from "../../lib/footer.js";
import { money } from "../../lib/format.js";
import { languageSwitch } from "../../lib/lang.js";
import { countyWords, stateName } from "../../lib/names.js";
import { bmWordmark, siteNav } from "../../lib/nav.js";
import { watchScrollEdges } from "../../lib/scroll.js";
import { loadSummary } from "../../lib/summary.js";
import {
  buildPlacesHref, buildStateProfileViewModel, buildStoryViewModel, buildTryItHref, english, evaluatedStateCurve,
  formatOfADollar, parsePlacesUrl, placesBenefit, renderMessage, type EvaluatedCurveFile, type EvaluatedStateCurve, type PlacesUrlState, type StoryViewModel,
} from "../model/index.js";
import {
  isoLocalDay, storyCountryCsv, storyCsvFilename, storyStateCsv, sweepCsvFilename, sweepCsvFor, sweepRows,
} from "./csv.js";
import { renderProfileMain } from "./profileViews.js";
import { buildShareSvg, saveSharePng } from "./shareImage.js";
import { familyLabel, hasCare, publicStory, renderPlacesStrip, renderStoryMain } from "./storyViews.js";
import { tileNeighbor } from "./tiles.js";

export interface MountPlacesOptions { initialSearch?: string }
const CONCURRENCY = 8;
/** Version of the live calculator engine; when the precomputed snapshot lags behind, show a slim version notice. */
const LIVE_MODEL_VERSION = "2.299.4";
const lang = () => withLang(new URLSearchParams());
const address = (state: PlacesUrlState) => buildPlacesHref(state, lang());

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

async function loadEvaluatedCurves(codes: readonly string[], familyId: string, summary: SummaryJson,
  cache: Map<string, EvaluatedStateCurve>, signal: AbortSignal) {
  const targets = codes.length ? codes : STATE_CODES;
  const key = (code: string) => `${code}:${familyId}`;
  const pending = targets.filter(code => !cache.has(key(code)));
  let index = 0;
  async function worker() {
    while (index < pending.length) {
      signal.throwIfAborted();
      const code = pending[index++];
      const [file, evaluated] = await Promise.all([
        getJson<StateFileJson>(`/data/states/${code}.json`, signal),
        getJson<EvaluatedCurveFile>(`/data/curves/${code}.json`, signal),
      ]);
      signal.throwIfAborted();
      if (file.year !== YEAR || file.year !== summary.year) throw new Error(`Mismatched policy year for ${code}`);
      // This model adapter runs evaluateCurve with answersFor and checks every pay and netIncome against the published series.
      const curve = evaluatedStateCurve(code, familyId, { file, evaluated, name: stateName(code) });
      const taxes = evaluated.archetypes[familyId].taxes;
      if (taxes && taxes.length !== curve.points.length) throw new Error(`Mismatched taxes for ${code}`);
      cache.set(key(code), {
        ...curve, countyName: countyWords(curve.countyName),
        ccdfModelStatus: stateEmpiricalFor(code)?.ccdfModelStatus ?? curve.ccdfModelStatus,
        points: taxes ? curve.points.map((p, i) => taxes[i] ? { ...p, taxes: taxes[i]! } : p) : curve.points,
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, worker));
  return targets.map(code => cache.get(key(code))!);
}

function typicalBenchmarks(summary: SummaryJson, family: string) {
  const care = hasCare(family);
  const codes = care
    ? STATE_CODES.filter(code => ccdfContinuingSupport(code).status !== "entry_only_model_gap")
    : STATE_CODES;
  const rows = codes.map(code => ({ code, m: summary.states[code]?.[family] }));
  if (rows.some(({ m }) => m?.netAtRoadLo == null || m.netAtRoadHi == null || m.childcareAtRoadLo == null)) return null;
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return {
    gainMonthly: median(rows.map(({ m }) => (m.netAtRoadHi! - m.netAtRoadLo!) / 12)),
    afterRentMonthly: median(rows.map(({ m, code }) => m.netAtRoadLo! / 12 - stateDefaults(code).monthlyRent)),
    helpMonthly: median(rows.map(({ m }) => m.childcareAtRoadLo! / 12)),
  };
}

function profileFor(curve: EvaluatedStateCurve, familyId: string, summary: SummaryJson) {
  const vm = buildStateProfileViewModel({
    curve, familyId, monthlyRent: stateDefaults(curve.code).monthlyRent, empirical: stateEmpiricalFor(curve.code), t: bmT,
    rulesMeta: { date: isoLocalDay(summary.generated), version: summary.model?.version ?? null },
  });
  // Summary benchmarks cover a different pay interval, and the only help total there is child care.
  // Label them separately instead of comparing that amount with all benefits in the profile.
  const typical = typicalBenchmarks(summary, familyId);
  if (typical) {
    const line = summary.fplYear ? bmT("profile.lineYear", { year: summary.fplYear }) : bmT("profile.line");
    const [rent, help, raise] = vm.questions;
    const gain = Math.round(typical.gainMonthly);
    const change = gain ? bmT(gain < 0 ? "places.less" : "places.more", { amount: money(Math.abs(gain)) })
      : bmT("profile.unchanged");
    const hasKids = archetypeById(familyId).childAges.length > 0;
    if (hasKids) {
      rent.notes = [...rent.notes, english(bmT("profile.medianRent", {
        line, amount: money(Math.abs(typical.afterRentMonthly)), dir: typical.afterRentMonthly < 0 ? "short" : "left",
      }))];
    }
    if (hasCare(familyId)) {
      help.notes = [...help.notes, english(bmT("profile.medianCare", { line, amount: money(typical.helpMonthly) }))];
    }
    raise.notes = [...raise.notes, english(bmT("profile.medianGain", { line, change }))];
  }
  return vm;
}

function download(text: string, filename: string) {
  const href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  try { h("a", { href, download: filename }).click(); } finally { setTimeout(() => URL.revokeObjectURL(href), 1000); }
}

export function mountPlacesApp(root: HTMLElement, opts: MountPlacesOptions = {}): { destroy: () => void } {
  const { body } = document;
  const oldPrint = body.dataset.print, oldTitle = document.title;
  const addedClasses = ["bm-root", "places-root"].filter(name => !body.classList.contains(name));
  body.classList.add("bm-root", "places-root");
  body.dataset.print = "view";
  if (locale() !== "en") document.title = bmT("brand.name");
  const strip = h("section", { id: "states", class: "places-strip places-states", "aria-label": bmT("places.findStateTitle") });
  const main = h("main", { id: "main", tabindex: -1 });
  const announcer = h("p", { id: "announcer", class: "bm-sr-only", role: "status" });
  const toast = h("p", { id: "toast", class: "places-toast", role: "status" });
  const nav = siteNav("places");
  nav.classList.add("places-views");
  const header = h("header", { class: "bm-page__header places-header" }, bmWordmark(), nav);
  const seoFaq = buildSeoFaqDisclosure("places");
  const stateDir = buildStateDirectoryDisclosure();
  const page = h("div", { class: "bm-page" }, header, strip, main, seoFaq, stateDir);
  const footer = mountBmFooter(null, page, "places");
  root.replaceChildren(h("a", { class: "bm-skip-link", href: "#main" }, bmT("brand.skipToAnswer")), page, announcer, toast);
  watchScrollEdges();
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const curveCache = new Map<string, EvaluatedStateCurve>();
  const states = STATE_CODES.map(code => ({ code, name: stateName(code) })).sort((a, b) => a.name.localeCompare(b.name));
  let summary: SummaryJson, current: PlacesUrlState, story: StoryViewModel | undefined;
  let request: { key: string; controller: AbortController; curves: Promise<EvaluatedStateCurve[]> } | undefined;
  let activeTileCode: string | undefined, timer: number | undefined;
  let families: { id: string; label: string }[];
  const read = (search: string) => parsePlacesUrl(search, { states: STATE_CODES, families: families.map(a => a.id) });

  function notify(message: string) {
    if (signal.aborted) return;
    toast.textContent = message;
    clearTimeout(timer);
    timer = window.setTimeout(() => { toast.textContent = ""; }, 4000);
  }

  function loading() {
    main.replaceChildren(h("p", { class: "bm-caption places-loading", role: "status", "aria-live": "polite" }, bmT("places.loading")));
  }

  function failed(error: unknown) {
    console.error(error);
    main.replaceChildren(h("div", { class: "bm-page__main" }, h("p", { class: "bm-error", role: "alert" }, bmT("errors.title")),
      h("button", { id: "retry", type: "button", class: "bm-button" }, bmT("errors.tryAgain"))));
  }

  function controls(state: PlacesUrlState, tryItHref: string) {
    strip.innerHTML = renderPlacesStrip({ states, families, selectedCodes: state.states, selectedFamily: state.family, benefit: state.benefit, activeView: state.view, tryItHref });
    // The shared language switch mirrors the current address. Rebuild even its English return link from public choices.
    const languages = languageSwitch();
    for (const link of languages.querySelectorAll("a")) {
      const href = buildPlacesHref(state, new URLSearchParams({ lang: link.lang }));
      if (link.lang === "en") {
        const url = new URL(href, "https://example.invalid");
        url.searchParams.set("lang", "en");
        link.href = `${url.pathname}${url.search}`;
      } else {
        link.href = href;
      }
    }
    header.querySelector("[data-bm-lang]")?.remove();
    header.append(languages);
  }

  async function draw(next: PlacesUrlState, action: "push" | "replace" | "back", focusId?: string) {
    // A benefit switch can arrive while the first set of states is still loading.
    // Share that work and let only the latest selection update the page.
    const key = [next.family, ...next.states].join(":");
    if (request?.key !== key) {
      request?.controller.abort();
      if (current && current.family !== next.family) curveCache.clear();
      const controller = new AbortController();
      request = { key, controller, curves: loadEvaluatedCurves(next.states, next.family, summary, curveCache, controller.signal) };
    }
    const { controller, curves: pending } = request;
    current = next;
    story = undefined;
    const href = address(next);
    if (action === "push") history.pushState(null, "", href);
    else if (action === "replace" || location.pathname + location.search !== href) history.replaceState(null, "", href);
    const tryItHref = buildTryItHref({ state: next.states[0], langParams: lang() });
    const hrefForStates = (states: readonly string[]) => address({ ...next, states, view: "overview" });
    const raising = focusId?.startsWith("raise-");
    const open = raising ? [...main.querySelectorAll("details[open]")].map(d => d.id) : [];
    controls(next, tryItHref);
    if (!raising && !focusId?.startsWith("benefit-")) loading();
    try {
      const curves = await pending;
      if (controller.signal.aborted || current !== next) return;
      const versionLagNote = summary.model?.version && summary.model.version !== LIVE_MODEL_VERSION
        ? bmT("places.versionLagNote", { snapshot: summary.model.version, live: LIVE_MODEL_VERSION }) : undefined;
      let title: string;
      if (next.view === "profile") {
        const profile = profileFor(curves[0], next.family, summary);
        story = publicStory(buildStoryViewModel({
          curves, selectedCodes: next.states, familyId: next.family, benefit: next.benefit, raise: next.raise, view: "profile", t: bmT,
          summaryMeta: { ...summary, generated: isoLocalDay(summary.generated) }, canonicalHref: location.origin + href,
        }), bmT, profile.lead.title);
        main.innerHTML = renderProfileMain(profile, { tryItHref, seeAllHref: hrefForStates([]), versionLagNote });
        title = renderMessage(profile.lead.title, bmT);
      } else {
        const vm = publicStory(buildStoryViewModel({
          curves, selectedCodes: next.states, familyId: next.family, benefit: next.benefit, raise: next.raise, t: bmT,
          summaryMeta: { ...summary, generated: isoLocalDay(summary.generated) }, canonicalHref: location.origin + href,
        }));
        if (vm.raise.range !== next.raise) {
          next.raise = vm.raise.range;
          history.replaceState(null, "", address(next));
          controls(next, tryItHref);
        }
        story = vm;
        let briefTeaser: string | undefined;
        let briefTeaserMeta: string | undefined;
        if (vm.mode === "single" && vm.benefit === "all" && curves[0]) {
          const profile = buildStateProfileViewModel({
            curve: curves[0], familyId: next.family, monthlyRent: stateDefaults(curves[0].code).monthlyRent,
            empirical: stateEmpiricalFor(curves[0].code), t: bmT,
            rulesMeta: { date: isoLocalDay(summary.generated), version: summary.model?.version ?? null },
          });
          const emp = curves[0].code === "CO" ? stateEmpiricalFor(curves[0].code) : null;
          const loPt = curves[0].points.find(p => p.earnings === profile.lineAnnual);
          const hiPt = curves[0].points.find(p => p.earnings === profile.twiceAnnual);
          const share = loPt && hiPt && profile.twiceAnnual > profile.lineAnnual
            ? (hiPt.netIncome - loPt.netIncome) / (profile.twiceAnnual - profile.lineAnnual)
            : null;
          const hasHoursRamp = !!profile.lead.careHoursNote;
          const parts: string[] = [];
          if (share !== null) {
            parts.push(bmT("places.briefTeaserClimb", {
              dir: Math.round(share * 100) < 0 ? "loss" : "gain",
              amount: formatOfADollar(Math.abs(share)),
              from: `$${Math.round(profile.lineAnnual / 1000)}k`,
              to: `$${Math.round(profile.twiceAnnual / 1000)}k`,
              ramp: hasHoursRamp ? "yes" : "no",
            }));
          }
          if (hasCare(next.family) && emp?.ccdfTakeUp.value != null) {
            parts.push(bmT("places.briefTeaserCare", { pct: +emp.ccdfTakeUp.value.toFixed(1) + "%" }));
          }
          if (hasCare(next.family) && emp?.ccdfWaitlistCost.value != null) {
            const millions = Math.round(emp.ccdfWaitlistCost.value / 1_000_000);
            parts.push(bmT("places.briefTeaserWaitlist", { amount: `$${millions}M` }));
          }
          briefTeaser = bmT(curves[0].code === "DC" ? "places.seeFullBriefActionDc" : "places.seeFullBriefAction", { state: curves[0].name });
          if (parts.length) {
            briefTeaserMeta = bmT("places.seeFullBriefHighlights", { highlights: parts.join(", ") });
          }
        }
        main.innerHTML = renderStoryMain(vm, { hrefForStates, tryItHref, activeTileCode, versionLagNote, briefTeaser, briefTeaserMeta });
        title = renderMessage(vm.finding.title, bmT);
      }
      for (const id of open) main.querySelector("details#" + id)?.setAttribute("open", "");
      announcer.textContent = raising ? main.querySelector("#raise h2")?.textContent ?? title : title;
      if (focusId) root.querySelector<HTMLElement>("#" + focusId)?.focus({ preventScroll: true });
      else if (action === "push") main.focus({ preventScroll: true });
      if (!raising) window.scrollTo(0, 0);
    } catch (error) {
      if (controller.signal.aborted || current !== next) return;
      controller.abort();
      request = undefined;
      failed(error);
    }
  }

  async function boot() {
    loading();
    const [loaded, data] = await Promise.all([hydrateCivicData("places"), loadSummary()]);
    if (signal.aborted) return;
    if (!data || !loaded["smi.json"] || !loaded["county-names.json"] || !loaded["state-defaults.json"]) {
      throw new Error("Required state data unavailable");
    }
    summary = data;
    // Keep the two versions of the same household next to each other.
    families = summary.archetypes.map(({ id }) => ({ id, label: familyLabel(id) }));
    const twin = families.findIndex(a => a.id === "single-2-nosub");
    if (twin !== -1) {
      const [withoutHelp] = families.splice(twin, 1);
      families.splice(families.findIndex(a => a.id === "single-2") + 1, 0, withoutHelp);
    }
    footer.setSummary(summary);
    await draw(read(opts.initialSearch ?? location.search), "replace");
  }

  window.addEventListener("popstate", () => {
    if (summary) void draw(read(location.search), "back");
  }, { signal });

  root.addEventListener("keydown", event => {
    const tile = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("#map [data-state]") : null;
    if (!tile) return;
    const next = tileNeighbor(tile.dataset.state!, event.key);
    if (!next) return;
    event.preventDefault();
    const target = main.querySelector<HTMLButtonElement>(`#map [data-state="${next}"]`)!;
    main.querySelector<HTMLElement>('#map [tabindex="0"]')!.tabIndex = -1;
    target.tabIndex = 0;
    activeTileCode = next;
    target.focus();
  }, { signal });

  function selectBenefit(value: string, id: string) {
    const benefit = placesBenefit(value, current.family);
    if (current.benefit !== benefit) void draw({ ...current, benefit }, "push", id);
  }

  root.addEventListener("change", event => {
    const el = event.target;
    if (!(el instanceof HTMLSelectElement)) return;
    if (el.id === "benefit-select") selectBenefit(el.value, el.id);
    else if (el.closest("#raise") && story) {
      const from = Number(main.querySelector<HTMLSelectElement>("#raise-from")!.value);
      const selected = Number(main.querySelector<HTMLSelectElement>("#raise-to")?.value ?? current.raise.to);
      const to = Math.min(Math.floor(story.chartAxisTop / 10_000) * 10_000, Math.max(selected, from + 10_000));
      void draw({ ...current, raise: { from, to } }, "replace", el.id);
    } else if (el.closest("#states")) {
      const pick = (id: string) => strip.querySelector<HTMLSelectElement>("#" + id)!.value;
      const first = pick("first-state"), second = pick("second-state");
      const codes = first ? [...new Set([first, second].filter(Boolean))] : [];
      const family = pick("family-select");
      void draw({ ...current, states: codes, family, benefit: placesBenefit(current.benefit, family), view: codes.length === 1 ? current.view : "overview" }, "push", el.id);
    }
  }, { signal });

  async function save(id: string, vm: StoryViewModel) {
    const filename = storyCsvFilename(vm);
    if (id === "cite") {
      await navigator.clipboard.writeText(vm.provenance.citationText);
      notify(bmT("places.copied"));
    } else if (id === "download" || id === "download-sweep") {
      if (id === "download-sweep") {
        const label = familyLabel(vm.familyId);
        const rows = sweepRows(summary, vm.familyId, vm.allStates.map(s => s.code));
        download(sweepCsvFor(summary, vm.familyId, label, rows), sweepCsvFilename(label, summary.generated));
      } else download(vm.mode === "country" ? storyCountryCsv(vm) : storyStateCsv(vm), filename);
      notify(bmT("places.downloaded"));
    } else if (id === "save-image" || id === "save-raise") {
      const raiseOnly = id === "save-raise";
      const image = buildShareSvg(vm, { site: location.host, raiseOnly });
      const result = await saveSharePng(image, filename.replace(".csv", raiseOnly ? "-raise.png" : ".png"));
      notify(result === "shared" ? bmT("places.shared") : bmT("places.saved"));
    }
  }

  root.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const el = event.target;
    const button = el.closest("button");
    const code = el.closest<HTMLElement>("[data-state]")?.dataset.state;
    const view = el.closest<HTMLElement>("[data-places-view]")?.dataset.placesView;
    const link = el.closest<HTMLAnchorElement>("a.bm-small-curve, #see-all");
    if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void draw(read(link.search), "push");
    } else if (button?.dataset.benefit) {
      selectBenefit(button.dataset.benefit, button.id);
    } else if (code) {
      activeTileCode = code;
      void draw({ ...current, states: [code], view: "overview" }, "push");
    } else if (view === "overview" || view === "profile") {
      if (view !== current.view) void draw({ ...current, view }, "push");
    } else if (el.closest("[data-open-profile]")) {
      void draw({ ...current, view: "profile" }, "push");
    } else if (el.closest("#map, #raise-bars")) strip.querySelector("select")?.focus();
    else if (el.closest("#retry")) location.reload();
    else if (button?.id === "print-profile") window.print();
    else if (story && button) void save(button.id, story).catch(error => {
      if (error?.name !== "AbortError") notify(bmT("places.saveError"));
    });
  }, { signal });

  void boot().catch(error => { if (!signal.aborted) failed(error); });
  return { destroy() {
    lifetime.abort();
    request?.controller.abort();
    clearTimeout(timer);
    curveCache.clear();
    root.replaceChildren();
    body.classList.remove(...addedClasses);
    if (oldPrint === undefined) delete body.dataset.print;
    else body.dataset.print = oldPrint;
    document.title = oldTitle;
  } };
}

const el = typeof document !== "undefined" ? document.getElementById("bm-app") : null;
if (el) mountPlacesApp(el);
