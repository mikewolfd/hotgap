import "@hotgap/design-system/styles.css";
import "./page.css";
import {
  countyName, DEFAULT_HOURS, fromAnnual, localOfficeFor, STATE_CODES, stateDefaults, zipToCounty, zipToState,
  type HouseholdEvaluation, type HouseholdFlags, type ImmigrationStatus, type PayUnit, type SummaryJson,
} from "@hotgap/core";
import { evaluate } from "../../editor/api.js";
import { hydrateCivicData } from "../../lib/civicData.js";
import { bmT as t, locale, withLang } from "../../lib/copy.js";
import { h } from "../../lib/dom.js";
import { mountBmFooter } from "../../lib/footer.js";
import { money } from "../../lib/format.js";
import { languageSwitch } from "../../lib/lang.js";
import { stateName } from "../../lib/names.js";
import { bmWordmark, siteNav } from "../../lib/nav.js";
import { watchScrollEdges } from "../../lib/scroll.js";
import { loadSummary } from "../../lib/summary.js";
import {
  buildBlankCalcHref, buildCalcHref, buildVerdictFacts, emptySetup, isCompleteUrlFlags, parseCalcUrl, renderMessage,
  setupFromFlags, setupProvenance, spouseAnnualFrom, validateSetup, withChildCount, withChildcareSubsidy,
  type CalcSurface, type ComparePick, type SetupState, type SetupValidationError, type VerdictFacts,
} from "../model/index.js";
import { renderHandout } from "./handout.js";
import { estimatedCare, hasBasis, renderBasis, renderHouseholdSummary, renderSetupSection } from "./setupView.js";
import { renderCalculatorMain, renderCompareStrip, renderErrorState, renderLoadingState, renderStopCard } from "./views.js";

export interface MountCalcOptions {
  surface?: CalcSurface;
  initialSearch?: string;
}

const langParams = () => withLang(new URLSearchParams());
const stateOptions = STATE_CODES.map(code => ({ code, name: stateName(code) })).sort((a, b) => a.name.localeCompare(b.name));
const defaultsFor = (state: string) => {
  if (!STATE_CODES.includes(state)) return null;
  try { return stateDefaults(state); } catch { return null; }
};
function looksLikeCompleteUrl(flags: HouseholdFlags): boolean {
  if (isCompleteUrlFlags(flags)) return true;
  const hasPay = Boolean((flags.pay ?? flags.earnings)?.trim());
  const hasPlace = Boolean(flags.state?.trim() || /^\d{5}$/.test((flags.zip ?? "").trim()));
  return hasPay && hasPlace;
}
const samePick = (a: ComparePick, b: ComparePick) => a.kind === b.kind && (a.kind === "heavy" || b.kind === "pay" && a.amount === b.amount);

function needsHeavyEvaluation(s: SetupState): boolean {
  const usual = s.hoursPerWeek ?? DEFAULT_HOURS;
  return s.payUnit === "hour" && s.heavyHours !== null && s.heavyHours > usual &&
    (s.state === "MA" || s.hasEmployerCoverage && usual < 30 && s.heavyHours >= 30);
}

function changeAnswer(s: SetupState, control: HTMLInputElement | HTMLSelectElement, autoOvertime = true): SetupState {
  const { name, value, id } = control;
  const checked = control instanceof HTMLInputElement && control.checked;
  const n = value.trim() ? Number(value) : null;
  const index = Number(id.split("-").at(-1));
  switch (name) {
    case "zip":
    case "state": {
      const zip = name === "zip" ? value : "";
      const state = name === "state" ? value : zipToState(zip) ?? "";
      const fromZip = zipToCounty(zip, state);
      const fips = fromZip ?? defaultsFor(state)?.countyFips ?? null;
      return { ...s, zip, state, countyFips: fips, countyName: fips ? countyName(fips) : null, userEnteredCounty: !!fromZip };
    }
    case "countyFips": return { ...s, countyFips: value, countyName: countyName(value), userEnteredCounty: true };
    case "married": return { ...s, married: value === "true", spouseAge: s.spouseAge ?? 30 };
    case "childCount": {
      const next = withChildCount(s, Number(value));
      return next.childCount ? next : { ...next, monthlyChildcare: null, userEnteredChildcare: false };
    }
    case "childAges": s.childAges[index] = n; break;
    case "childDisabled": s.childDisabled[index] = checked; break;
    case "medicare-stop": return { ...s, medicareStop: value === "yes", continueAnyway: false, ...(value === "no" ? { ssdiMonthly: 0 } : {}) };
    case "payAmount": s.payAmount = value; break;
    case "payUnit": return { ...s, payUnit: value as PayUnit, heavyHours: value === "hour" ? s.heavyHours : null, overtime: value === "hour" ? s.overtime : false };
    case "hoursPerWeek": {
      const had = (s.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (s.heavyHours !== null && s.heavyHours > 40);
      const next = { ...s, hoursPerWeek: n, userEnteredHours: n !== null };
      const has = (next.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (next.heavyHours !== null && next.heavyHours > 40);
      if (!has) next.overtime = false;
      else if (autoOvertime && s.payUnit === "hour" && !had) next.overtime = true;
      return next;
    }
    case "heavyHours": {
      const had = (s.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (s.heavyHours !== null && s.heavyHours > 40);
      const next = { ...s, heavyHours: n };
      const has = (next.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (next.heavyHours !== null && next.heavyHours > 40);
      if (!has) next.overtime = false;
      else if (autoOvertime && s.payUnit === "hour" && !had) next.overtime = true;
      return next;
    }
    case "monthlyRent": return { ...s, monthlyRent: n, userEnteredRent: n !== null };
    case "monthlyChildcare": return { ...s, monthlyChildcare: n, userEnteredChildcare: n !== null };
    case "getsChildcareSubsidy": return withChildcareSubsidy(s, checked);
    case "youStatus": return { ...s, youStatus: value as ImmigrationStatus, youYearsInUs: null };
    case "spouseStatus": return { ...s, spouseStatus: value as ImmigrationStatus, spouseYearsInUs: null };
    case "youYearsInUs":
    case "spouseYearsInUs": s[name] = n; break;
    case "age":
    case "spouseAge": s[name] = n ?? NaN; break;
    case "spousePayAmount":
      return { ...s, spousePayAmount: value, spouseAnnualEarnings: spouseAnnualFrom(value, s.spousePayUnit) };
    case "spousePayUnit": {
      const unit = value as PayUnit;
      return { ...s, spousePayUnit: unit, spouseAnnualEarnings: spouseAnnualFrom(s.spousePayAmount, unit) };
    }
    case "spouseAnnualEarnings":
      return { ...s, spouseAnnualEarnings: n ?? 0, spousePayAmount: value, spousePayUnit: "year" };
    case "childSupportMonthly":
    case "unemploymentMonthly":
    case "ssdiMonthly":
    case "savings": s[name] = n ?? 0; break;
    default:
      if (control.type === "checkbox" && Object.hasOwn(s, name)) return { ...s, [name]: checked };
  }
  return s;
}

export function mountCalcApp(root: HTMLElement, opts: MountCalcOptions = {}): { destroy: () => void } {
  const surface = opts.surface ?? ((root.dataset.bmSurface ?? root.dataset.surface) === "helper" ? "helper" : "citizen");
  const helper = surface === "helper";
  const url = parseCalcUrl(opts.initialSearch ?? location.search);
  const href = () => buildCalcHref(surface, url, langParams());
  const blank = buildBlankCalcHref(surface, langParams());
  const abort = new AbortController();
  const { signal } = abort;
  const body = document.body;
  const prior = { print: body.dataset.print, title: document.title, bm: body.classList.contains("bm-root") };
  body.classList.add("bm-root", "calc-root");
  body.dataset.print = "view";
  document.title = t("brand.name");

  const header = h("header", { class: "bm-page__header calc-header" });
  const content = h("div", { class: "calc-result" });
  const formHost = h("div", { class: "calc-form" });
  const main = h("main", { id: "main", tabindex: -1 }, formHost, content);
  const toast = h("p", { class: "calc-toast", id: "toast", role: "status" });
  const announcer = h("p", { class: "bm-sr-only", id: "announcer", role: "status" });
  const handout = h("article", { id: "handout", class: "calc-handout" });
  const page = h("div", { class: "bm-page calc-page" }, header, main);
  root.replaceChildren(h("a", { class: "bm-skip-link", href: "#main" }, t("brand.skipToAnswer")), page, toast, announcer, handout);
  const byId = (id: string) => root.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  const summaryP = loadSummary();
  const footer = mountBmFooter(null, page, helper ? "caseworker" : "citizen");
  let setup = emptySetup(), editing = false, ready = false, evaluated = false, userTouched = false, pendingSubmit = false, overtimeManual = false;
  let summary: SummaryJson | null = null;
  let evaluation: HouseholdEvaluation | null = null, heavyEvaluation: HouseholdEvaluation | null = null;
  let facts: VerdictFacts | null = null;
  let seq = 0, typingTimer = 0, toastTimer = 0;
  let typedValue = "", typedError = "";
  let errors: readonly SetupValidationError[] = [];
  let compareObserver: ResizeObserver | null = null;
  let payRowObserver: ResizeObserver | null = null;

  function notify(text: string) {
    window.clearTimeout(toastTimer);
    toast.textContent = text;
    toastTimer = window.setTimeout(() => { toast.textContent = ""; }, 4000);
  }

  function syncAddress() {
    try { history.replaceState(null, "", href()); } catch { /* Embedded previews can prohibit history writes. */ }
  }

  function drawHeader() {
    const nav = siteNav(helper ? "caseworker" : "citizen", {
      householdParams: new URL(buildCalcHref("citizen", url), location.origin).searchParams,
    });
    nav.classList.add("calc-views");
    for (const link of nav.querySelectorAll("a")) link.className = "bm-pill bm-pill--view";
    const lang = languageSwitch();
    lang.classList.add("calc-language");
    const household = h("div", { class: "calc-household", hidden: !evaluated && !editing });
    if (!editing && evaluated) household.innerHTML = `<span>${renderHouseholdSummary(setup)}</span>`;
    const edit = h("button", { id: "edit", type: "button", class: "bm-button", "aria-controls": "setup",
      "aria-expanded": String(editing), hidden: !evaluated }, t(editing ? "nav.done" : "nav.editAnswers"));
    household.append(edit);
    header.replaceChildren(bmWordmark(blank), household, nav, lang);
  }

  function drawSetup(focusInvalid = false) {
    const drawerOpen = root.querySelector<HTMLDetailsElement>("#setup-more")?.open;
    const defaults = defaultsFor(setup.state);
    const raw = editing && !formHost.hidden ? formHost.querySelectorAll<HTMLInputElement>("input[data-typed]") : [];
    formHost.innerHTML = renderSetupSection({ setup, defaults, errors, stateOptions, surface, drawerOpen,
      provenance: setupProvenance(setup, defaults, surface), isFirstVisit: !evaluated, hasPrefilled: Object.keys(url.flags).length > 0,
      headingLevel: editing && !content.innerHTML ? 1 : 2 });
    formHost.hidden = !editing;
    byId("setup")!.hidden = !editing;
    // Keep a partially entered decimal or invalid value intact during dynamic field changes.
    for (const { id, value } of raw) {
      const el = byId(id);
      if (el instanceof HTMLInputElement && value) {
        el.value = value;
        el.dataset.typed = "";
      }
    }
    if (focusInvalid) {
      const invalid = formHost.querySelector<HTMLElement>('[aria-invalid="true"]');
      const drawer = invalid?.closest("details");
      if (drawer) drawer.open = true;
      invalid?.focus();
    }
  }

  function clearResult() {
    window.clearTimeout(typingTimer);
    compareObserver?.disconnect();
    payRowObserver?.disconnect();
    facts = evaluation = heavyEvaluation = null;
    typedError = typedValue = "";
    byId("compare")?.remove();
    content.replaceChildren();
    handout.replaceChildren();
    footer.setSummary(summary);
    body.dataset.print = "view";
  }

  function openSetup(focus = "setup-title") {
    seq++;
    clearResult();
    editing = true;
    drawSetup();
    drawHeader();
    if (focus) byId(focus)?.focus();
  }

  function draw(announce = true) {
    if (!evaluation || signal.aborted) return;
    const focus = document.activeElement;
    const id = focus instanceof HTMLElement && root.contains(focus) ? focus.id : "";
    const caret = focus instanceof HTMLInputElement && focus.id === "other-pay" ? focus.selectionStart : null;
    const scroll = byId("pay-row")?.scrollLeft ?? 0;
    const open = [...content.querySelectorAll<HTMLDetailsElement>("details[open]")].map(d => d.id).filter(Boolean);
    // The sweep's version only identifies its stored curves. The live API
    // returns a rules year but no engine version.
    const sweep = evaluation.source === "archetype" ? summary : null;
    facts = buildVerdictFacts({
      evaluation, heavyEvaluation, setup, surface, locale: locale() === "es-US" ? "es-US" : "en", stateName: stateName(setup.state), t,
      pick: url.compare, pins: url.pins, overtime: url.overtime, anonymousHandout: helper && url.anonymousHandout,
      excludedHandoutUnclaimed: helper ? url.excludedHandoutUnclaimed : [],
      rulesMeta: sweep ? { date: sweep.generated, version: sweep.model?.version ?? null } : undefined,
    });
    footer.setRules({ date: facts.meta.rulesDate, version: facts.meta.modelVersion });
    const compared = facts.compared;
    url.compare = compared?.pick ?? null;
    // The model omits the active column from pinned columns to avoid displaying it twice.
    const pinned = facts.pinned;
    url.pins = helper ? url.pins.filter((pin, i, all) =>
      all.findIndex(p => samePick(p, pin)) === i &&
      (compared && samePick(pin, compared.pick) || pinned.some(c => samePick(pin, c.pick)))) : [];
    if (compared && url.pins.some(pin => samePick(pin, compared.pick))) compared.isPinned = true;
    const customActive = Boolean(compared?.pick.kind === "pay" && !facts.compareOptions.some(o => o.active));
    if (customActive && !typedValue) {
      typedValue = String(compared!.pick.kind === "pay" ? compared!.pick.amount : "");
    }
    syncAddress();
    drawHeader();
    compareObserver?.disconnect();
    payRowObserver?.disconnect();
    byId("compare")?.remove();
    main.insertAdjacentHTML("beforebegin", renderCompareStrip(facts, { typedValue, typedError, unit: setup.payUnit, customActive }));
    content.innerHTML = renderCalculatorMain(facts);
    handout.innerHTML = renderHandout(facts, setup);
    body.dataset.print = "handout";
    for (const key of open) {
      const d = byId(key);
      if (d instanceof HTMLDetailsElement) d.open = true;
    }
    watchScrollEdges();
    const compareStrip = byId("compare");
    if (compareStrip && typeof ResizeObserver === "function") {
      const syncCompareHeight = () => {
        const isSticky = getComputedStyle(compareStrip).position === "sticky";
        const h = isSticky ? Math.round(compareStrip.getBoundingClientRect().height) : 0;
        const hosts = content.querySelectorAll<HTMLElement>(".calc-money-card, #money");
        for (const host of hosts) {
          const scrollEl = host.id === "money"
            ? host.querySelector<HTMLElement>(":scope > .bm-disclosure__body > .bm-table-scroll")
            : host.querySelector<HTMLElement>(":scope > .bm-table-scroll");
          const tableEl = scrollEl?.querySelector<HTMLElement>(":scope > .bm-table");
          if (scrollEl && tableEl) {
            host.classList.remove("calc-money-card--scroll-x");
            const overflows = tableEl.scrollWidth > scrollEl.clientWidth + 1;
            host.classList.toggle("calc-money-card--scroll-x", overflows);
            for (const th of tableEl.querySelectorAll<HTMLElement>(":scope > thead th")) {
              th.style.top = overflows ? "0px" : `${h}px`;
            }
          }
        }
      };
      compareObserver = new ResizeObserver(syncCompareHeight);
      compareObserver.observe(compareStrip);
      for (const host of content.querySelectorAll<HTMLElement>(".calc-money-card, #money")) {
        compareObserver.observe(host);
        if (host instanceof HTMLDetailsElement) host.addEventListener("toggle", syncCompareHeight);
      }
      syncCompareHeight();
    }
    const scrollPayItemIntoView = (row: HTMLElement, active: HTMLElement) => {
      const pad = 32;
      const rowRect = row.getBoundingClientRect();
      const actRect = active.getBoundingClientRect();
      if (!rowRect.width || !actRect.width) return;
      const left = actRect.left - rowRect.left + row.scrollLeft;
      const right = left + actRect.width;
      const prev = row.scrollLeft;
      if (right > row.scrollLeft + row.clientWidth - pad) row.scrollLeft = right - row.clientWidth + pad;
      else if (left < row.scrollLeft + 4) row.scrollLeft = Math.max(0, left - 4);
      if (row.scrollLeft !== prev) row.dispatchEvent(new Event("scroll"));
    };
    const row = byId("pay-row");
    if (row) {
      row.scrollLeft = scroll;
      const findActive = () => (id === "other-pay" ? row.querySelector<HTMLElement>(".bm-pill-input") : null)
        ?? row.querySelector<HTMLElement>('[aria-pressed="true"]')
        ?? (customActive || typedValue ? row.querySelector<HTMLElement>(".bm-pill-input") : null);
      const syncActivePill = () => {
        const active = findActive();
        if (active) scrollPayItemIntoView(row, active);
      };
      syncActivePill();
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(syncActivePill);
      if (typeof ResizeObserver === "function") {
        payRowObserver = new ResizeObserver(() => syncActivePill());
        payRowObserver.observe(row);
      }
    }
    let target = id ? byId(id) : null;
    if (!target && id === "pin") target = byId("clear-pins") ?? main;
    if (!target && id === "clear-pins") target = byId("pin") ?? main;
    if (!target && id.startsWith("unpin-")) target = byId("pin") ?? byId("clear-pins") ?? main;
    if (target) {
      target.focus({ preventScroll: true });
      if (caret !== null && target instanceof HTMLInputElement) target.setSelectionRange(caret, caret);
    }
    if (announce) announcer.textContent = [facts.headline.title, facts.headline.detail, ...facts.headline.additionalDetails]
      .map(msg => renderMessage(msg, t)).join(" ");
  }

  async function runEvaluate(fromLink = false) {
    const request = ++seq;
    const validated = validateSetup(setup);
    if (!validated.ok) {
      clearResult();
      errors = validated.errors;
      editing = true;
      drawSetup(true);
      drawHeader();
      return;
    }
    errors = [];
    clearResult();
    evaluated = true;
    editing = false;
    if (!fromLink) {
      url.compare = null;
      url.pins = [];
    }
    url.flags = validated.flags;
    url.overtime = setup.overtime;
    syncAddress();
    drawSetup();
    drawHeader();
    if ((setup.medicareStop || setup.ssdiMonthly > 0) && !setup.continueAnyway) {
      const office = localOfficeFor(setup.state, setup.countyFips);
      content.innerHTML = `<div class="bm-page__main calc-narrow">${renderStopCard({ office, hasChildren: setup.childCount > 0 })}</div>`;
      main.focus();
      return;
    }
    content.innerHTML = renderLoadingState();
    if (!fromLink) main.focus();
    // Send the bills validated by the model. Leaving these out of url.flags
    // preserves the difference between a default and an explicitly entered zero.
    const flags: HouseholdFlags = { ...validated.flags };
    if (setup.continueAnyway) delete flags.ssdi;
    const { countyFips, monthlyRent, monthlyChildcare } = validated.answers;
    if (countyFips && !flags.county) flags.county = countyFips;
    if (monthlyRent !== null) flags.rent = String(monthlyRent);
    if (monthlyChildcare !== null) flags.childcare = String(monthlyChildcare);
    const [res, heavy] = await Promise.all([
      evaluate(flags), needsHeavyEvaluation(setup) ? evaluate({ ...flags, hours: String(setup.heavyHours) }) : null,
    ]);
    if (request !== seq || signal.aborted) return;
    if (!res.ok) {
      content.innerHTML = renderErrorState(res.error, res);
      if (res.error === "bad_input") {
        editing = true;
        drawSetup();
        drawHeader();
        main.prepend(content);
        byId("setup-title")?.focus();
      }
      return;
    }
    evaluation = res.evaluation;
    heavyEvaluation = heavy?.ok ? heavy.evaluation : null;
    if (heavy && !heavy.ok) notify(`${t("compare.heavyWeeks")}: ${t("errors.other")}`);
    draw();
  }

  function submit() {
    setup.confirmedCurrentHelp = true;
    void runEvaluate();
  }

  function compareTyped(field: HTMLInputElement, immediate: boolean) {
    window.clearTimeout(typingTimer);
    const compare = () => {
      if (!facts || !field.isConnected) return;
      typedValue = field.value;
      const value = typedValue.trim().replace(/^\$/, "");
      const max = setup.payUnit === "hour" ? facts.highestValidHourlyWage : Math.floor(fromAnnual(facts.axisTop, setup.payUnit));
      const valid = /^\d+(?:\.\d*)?$/.test(value) && Number(value) >= 1 && Number(value) <= max;
      typedError = typedValue.trim() && !valid ? t("setup.errors.payRange", {
        min: money(1), max: money(max), unit: setup.payUnit, axisTop: money(facts.axisTop),
      }) : "";
      url.compare = valid ? { kind: "pay", amount: Number(value) } : null;
      draw(!typedError);
    };
    if (immediate) compare();
    else typingTimer = window.setTimeout(compare, 600);
  }

  async function copy(answers: boolean) {
    const link = new URL(answers ? href() : blank, location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      if (!signal.aborted) notify(t(answers ? "share.copiedAnswers" : "share.copiedBlank"));
    } catch {
      if (!signal.aborted) window.prompt(t(answers ? "share.copyWithAnswers" : "share.copyBlank"), link);
    }
  }

  root.addEventListener("submit", event => {
    event.preventDefault();
    if (!editing) return;
    userTouched = true;
    if (!ready) {
      const check = validateSetup({ ...setup, confirmedCurrentHelp: true });
      const pendingZip = /^\d{5}$/.test(setup.zip.trim()) && !setup.state;
      const filtered = check.ok ? [] : check.errors.filter(err => !(pendingZip && (err.field === "zip" || err.field === "state")));
      if (filtered.length) {
        errors = filtered;
        drawSetup(true);
        return;
      }
      errors = [];
      pendingSubmit = true;
      drawSetup();
      content.innerHTML = renderLoadingState();
      return;
    }
    submit();
  }, { signal });
  root.addEventListener("input", event => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    if (el instanceof HTMLInputElement && el.id === "other-pay") return compareTyped(el, false);
    if (el.id === "anonymous" && el instanceof HTMLInputElement) {
      url.anonymousHandout = el.checked;
      draw(false);
      return;
    }
    if ((el.id === "hours-overtime" || el.dataset.overtimeToggle === "1") && el instanceof HTMLInputElement) {
      overtimeManual = true;
      url.overtime = setup.overtime = el.checked;
      draw(el.id === "verdict-overtime");
      return;
    }
    if (!editing || !formHost.contains(el)) return;
    userTouched = true;
    if (el.name === "overtime") overtimeManual = true;
    else if (el.name === "payUnit" && el.value !== "hour") overtimeManual = false;
    const previous = setup;
    setup = changeAnswer(setup, el, !overtimeManual);
    const typing = el instanceof HTMLInputElement && el.type === "text";
    if (typing && !["zip", "payAmount"].includes(el.name)) el.dataset.typed = "";
    // Keep the focused field and the phone keyboard in place while typing.
    const defaults = defaultsFor(setup.state);
    const prov = setupProvenance(setup, defaults, surface);
    const updateBasis = (key: "hours" | "rent" | "childcare") => {
      const node = byId("basis-" + key);
      if (!node) return;
      const show = hasBasis(key, setup, prov, defaults);
      node.hidden = !show;
      node.innerHTML = show ? renderBasis(prov[key]) : "";
    };
    if (el.name === "childAges" && !setup.userEnteredChildcare) {
      const bill = byId("setup-childcare");
      if (bill instanceof HTMLInputElement) bill.value = String(estimatedCare(setup, defaults) ?? "");
      updateBasis("childcare");
    }
    const basis = previous.userEnteredHours !== setup.userEnteredHours ? "hours"
      : previous.userEnteredRent !== setup.userEnteredRent ? "rent"
      : previous.userEnteredChildcare !== setup.userEnteredChildcare ? "childcare" : null;
    if (basis) updateBasis(basis);
    const hadOvertime = (previous.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (previous.heavyHours !== null && previous.heavyHours > 40);
    const hasOvertime = (setup.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (setup.heavyHours !== null && setup.heavyHours > 40);
    const redraw = el instanceof HTMLSelectElement || el.name === "getsChildcareSubsidy" ||
      el.name === "medicare-stop" || hadOvertime !== hasOvertime ||
      el.name === "zip" && (setup.state !== previous.state || el.value.length === 5);
    if (redraw) {
      const pos = typing ? el.selectionStart : null;
      const id = el.id;
      drawSetup();
      const field = byId(id);
      field?.focus({ preventScroll: true });
      if (pos !== null && field instanceof HTMLInputElement) field.setSelectionRange(pos, pos);
    }
  }, { signal });

  root.addEventListener("focusin", event => {
    const field = event.target;
    if (field instanceof HTMLInputElement && field.id === "other-pay") {
      const row = byId("pay-row");
      const wrap = field.closest<HTMLElement>(".bm-pill-input");
      if (row && wrap) {
        const pad = 32;
        const rowRect = row.getBoundingClientRect();
        const actRect = wrap.getBoundingClientRect();
        const left = actRect.left - rowRect.left + row.scrollLeft;
        const right = left + actRect.width;
        if (right > row.scrollLeft + row.clientWidth - pad) row.scrollLeft = right - row.clientWidth + pad;
        else if (left < row.scrollLeft + 4) row.scrollLeft = Math.max(0, left - 4);
      }
    }
  }, { signal });

  root.addEventListener("keydown", event => {
    const field = event.target;
    if (field instanceof HTMLInputElement && field.id === "other-pay" && event.key === "Enter") {
      event.preventDefault();
      compareTyped(field, true);
    }
  }, { signal });

  root.addEventListener("click", event => {
    const el = event.target instanceof Element && event.target.closest("button");
    if (!el || signal.aborted) return;
    if (el.id === "edit") return editing ? submit() : openSetup();
    if (el.id === "retry") {
      if (!ready) location.reload();
      else if (editing) submit();
      else void runEvaluate(true);
      return;
    }
    if (el.id === "change-medicare") return openSetup("setup-medicare-yes");
    if (el.id === "continue-anyway") {
      setup.continueAnyway = true;
      void runEvaluate(true);
      return;
    }
    if (!facts) return;
    if (el.dataset.option !== undefined) {
      window.clearTimeout(typingTimer);
      typedValue = typedError = "";
      url.compare = facts.compareOptions[Number(el.dataset.option)].pick;
      draw();
    } else if (el.id === "enable-ccdf-enrolled") {
      setup = { ...setup, ccdfEnrolled: true };
      url.flags["ccdf-enrolled"] = true;
      void runEvaluate(true);
    } else if (el.id === "jump-hours") {
      const hoursDrawer = byId("hours");
      if (hoursDrawer instanceof HTMLDetailsElement) {
        hoursDrawer.open = true;
        const scrollToHours = () => {
          hoursDrawer.scrollIntoView({ behavior: "auto", block: "start" });
          hoursDrawer.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
        };
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(scrollToHours);
        else scrollToHours();
      }
    } else if (el.id === "copy-answers" || el.id === "copy-blank") {
      void copy(el.id === "copy-answers");
    } else if (helper && el.id === "pin" && facts.compared && !facts.compared.isPinned && url.pins.length < 2) {
      url.pins = [...url.pins, facts.compared.pick];
      draw(false);
      notify(t("helper.pinnedToast"));
    } else if (helper && el.id === "clear-pins") {
      url.pins = [];
      draw(false);
    } else if (helper && el.dataset.unpin !== undefined) {
      const key = el.dataset.unpin;
      const targetPick = key === "active" ? facts.compared?.pick : facts.pinned[Number(key)]?.pick;
      if (targetPick) {
        url.pins = url.pins.filter(p => !samePick(p, targetPick));
        draw(false);
      }
    } else if (helper && el.dataset.toggleUnclaimed) {
      const offer = facts.unclaimed.find(item => item.program === el.dataset.toggleUnclaimed);
      if (!offer) return;
      const excluded = url.excludedHandoutUnclaimed;
      url.excludedHandoutUnclaimed = offer.onHandout ? [...excluded, offer.program] : excluded.filter(p => p !== offer.program);
      draw(false);
      notify(`${offer.displayName}: ${t(offer.onHandout ? "unclaimed.addToHandout" : "unclaimed.onHandout")}`);
    } else if (helper && el.id === "print") {
      body.dataset.print = facts.stopped ? "view" : "handout";
      window.print();
    }
  }, { signal });

  // A Letter sheet with half-inch margins leaves ten CSS inches. Use the
  // natural size when it fits, and scale the entire page for longer reports.
  window.addEventListener("beforeprint", () => {
    if (body.dataset.print !== "handout") return;
    handout.style.removeProperty("zoom");
    handout.classList.add("calc-measure");
    const height = handout.offsetHeight;
    handout.classList.remove("calc-measure");
    if (height > 952) handout.style.setProperty("zoom", String(952 / height));
  }, { signal });

  async function boot() {
    setup = { ...setupFromFlags(url.flags, defaultsFor), overtime: url.overtime };
    drawHeader();
    if (looksLikeCompleteUrl(url.flags)) content.innerHTML = renderLoadingState();
    else openSetup("");
    const [loaded, meta] = await Promise.all([hydrateCivicData("calc"), summaryP]);
    if (signal.aborted) return;
    if (["state-defaults", "program-names", "local-offices", "reporting-rules", "unclaimed-rules"].some(name => !loaded[name + ".json"])) {
      editing = false;
      formHost.hidden = true;
      drawHeader();
      content.innerHTML = renderErrorState("network");
      return;
    }
    summary = meta;
    if (!facts) footer.setSummary(summary);
    if (!userTouched) setup = { ...setupFromFlags(url.flags, defaultsFor), overtime: url.overtime };
    else if (setup.zip || setup.state) {
      const state = setup.state || zipToState(setup.zip) || "";
      const fromZip = setup.zip ? zipToCounty(setup.zip, state) : null;
      const fips = fromZip ?? setup.countyFips ?? defaultsFor(state)?.countyFips ?? null;
      setup = { ...setup, state, countyFips: fips, countyName: fips ? countyName(fips) : null, userEnteredCounty: setup.userEnteredCounty || !!fromZip };
    }
    ready = true;
    if (isCompleteUrlFlags(url.flags)) await runEvaluate(true);
    else if (pendingSubmit) {
      pendingSubmit = false;
      submit();
    } else if (!userTouched) {
      openSetup("");
    } else if (editing) {
      const active = document.activeElement instanceof HTMLElement && formHost.contains(document.activeElement) ? document.activeElement : null;
      const activeId = active?.id ?? "";
      const pos = active instanceof HTMLInputElement && active.type === "text" ? active.selectionStart : null;
      drawSetup();
      const restored = activeId ? byId(activeId) : null;
      restored?.focus({ preventScroll: true });
      if (pos !== null && restored instanceof HTMLInputElement) restored.setSelectionRange(pos, pos);
    }
  }
  void boot();
  return { destroy() {
    abort.abort();
    compareObserver?.disconnect();
    payRowObserver?.disconnect();
    seq++;
    window.clearTimeout(typingTimer);
    window.clearTimeout(toastTimer);
    root.replaceChildren();
    body.classList.remove("calc-root");
    if (!prior.bm) body.classList.remove("bm-root");
    if (prior.print === undefined) delete body.dataset.print;
    else body.dataset.print = prior.print;
    document.title = prior.title;
  } };
}

const el = typeof document !== "undefined" ? document.getElementById("bm-app") : null;
if (el) mountCalcApp(el);
