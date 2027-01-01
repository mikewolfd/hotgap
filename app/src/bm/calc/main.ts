import "@hotgap/design-system/styles.css";
import "./page.css";
import {
  countyName, DEFAULT_HOURS, reapplyEmployerCoverage, validEmployerPlanMonthly, fromAnnual, resolveLocalOffice, STATE_CODES, stateDefaults, zipToCounty, zipToState,
  type HouseholdEvaluation, type HouseholdFlags, type ImmigrationStatus, type PayUnit, type SummaryJson,
} from "@hotgap/core";
import { evaluate } from "../../editor/api.js";
import { hydrateCivicData } from "../../lib/civicData.js";
import { bmT as t, locale, withLang } from "../../lib/copy.js";
import { h } from "../../lib/dom.js";
import { buildSeoFaqDisclosure, mountBmFooter } from "../../lib/footer.js";
import { money } from "../../lib/format.js";
import { languageSwitch } from "../../lib/lang.js";
import { stateName } from "../../lib/names.js";
import { bmWordmark, siteNav } from "../../lib/nav.js";
import { watchScrollEdges } from "../../lib/scroll.js";
import { loadSummary } from "../../lib/summary.js";
import {
  buildVerdictFacts, effectiveHours, samePick, buildBlankCalcHref, buildCalcHref, canPreviewSpouseShift, emptySetup, flagsFromSetup, isExactSpouseMatch, projectDualEarnerEvaluation, isCompleteUrlFlags, parseCalcUrl, renderMessage,
  setupFromFlags, setupProvenance, spouseAnnualFrom, validateSetup, withChildCount, withChildcareSubsidy,
  type CalcSurface, type SetupValidationResult, type SetupState, type SetupValidationError, type VerdictFacts,
} from "../model/index.js";
import { renderHandout } from "./handout.js";
import { estimatedCare, hasBasis, renderBasis, renderHouseholdSummary, renderPlanBasis, renderSetupSection } from "./setupView.js";
import { renderCalculatorMain, renderCompareStrip, renderErrorState, renderLoadingState, renderStopCard } from "./views.js";

// At phone width two genuine data points can be just three pixels apart.
// Use a hollow ring around the smaller dot there. Never displace a point.
function sizeChartPins(plot: HTMLElement) {
  const dots = plot.querySelectorAll<HTMLElement>(".bm-chart__dot");
  if (dots.length !== 2) return;
  const [now, selected] = dots;
  const delta = (axis: string) => Number(now.style.getPropertyValue(axis)) - Number(selected.style.getPropertyValue(axis));
  const distance = Math.hypot(delta("--x") * plot.clientWidth, delta("--y") * plot.clientHeight) / 100;
  plot.classList.toggle("calc-nested-pins", distance < 6);
  plot.classList.toggle("calc-small-pins", distance >= 6 && distance < 15);
  for (const dot of dots) {
    dot.style.width = dot.style.height = distance >= 6 && distance < 15 ? `${Math.floor(distance) - 1}px` : "";
  }
}

// Keep each label at its bar end unless the text would cross a pay marker.
// The available space varies with the track width, language and text zoom.
function positionProgramLabels(root: HTMLElement) {
  const positions = [];
  for (const el of root.querySelectorAll<HTMLElement>(".bm-programs__end")) {
    const track = el.parentElement!;
    const start = track.clientWidth * Number(el.style.getPropertyValue("--to")) / 100;
    const width = el.offsetWidth;
    const markers = [...track.querySelectorAll<HTMLElement>(".bm-programs__now, .calc-programs__compare")]
      .map(marker => marker.offsetLeft).sort((a, b) => a - b);
    let left = start;
    for (const x of markers) if (left < x + 3 && left + width > x - 1) left = x + 3;
    positions.push({ el, shift: left - start });
  }
  for (const { el, shift } of positions) el.style.marginLeft = shift ? `${shift}px` : "";
}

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
// Zero scheduled hours means no spouse earnings. Keep the entered rate on
// the slider so someone can put the hours back without retyping it.
function forCalculation(s: SetupState): SetupState {
  return s.married && s.spousePayUnit === "hour" && s.spouseHoursPerWeek === 0 && Number(s.spousePayAmount) > 0
    ? { ...s, spousePayAmount: "0", spouseAnnualEarnings: 0 } : s;
}

type Valid = Extract<SetupValidationResult, { ok: true }>;
function householdKey({ answers, flags }: Valid) {
  // A form edit can change any answer. Only the offer and quote are local.
  const { hasEmployerCoverage: _offer, employerPlanMonthly: _quote, ...inputs } = answers;
  return JSON.stringify([inputs, flags["heavy-hours"]]);
}

function matchesHousehold(reply: HouseholdEvaluation, { answers: a }: Valid) {
  if (reply.spousePreview || !!reply.answers.ccdfEnrolled !== !!a.ccdfEnrolled ||
      reply.answers.monthlyChildcare !== a.monthlyChildcare || reply.answers.getsChildcareSubsidy !== a.getsChildcareSubsidy) return false;
  if (!a.married) return !reply.answers.married;
  if (reply.source === "live") return isExactSpouseMatch(reply, a.spouseAnnualEarnings, a.spouseHoursPerWeek ?? null);
  return reply.answers.spouseAnnualEarnings === a.spouseAnnualEarnings &&
    (reply.answers.spouseHoursPerWeek ?? DEFAULT_HOURS) === (a.spouseHoursPerWeek ?? DEFAULT_HOURS);
}

// Send validated bills without making estimated defaults look entered in shared links.
function evaluationFlags(valid: Valid, continuing: boolean) {
  const flags: HouseholdFlags = { ...valid.flags };
  if (continuing) delete flags.ssdi;
  const { countyFips, monthlyRent, monthlyChildcare } = valid.answers;
  if (countyFips && !flags.county) flags.county = countyFips;
  if (monthlyRent !== null) flags.rent = String(monthlyRent);
  if (monthlyChildcare !== null) flags.childcare = String(monthlyChildcare);
  return flags;
}

function needsHeavyEvaluation(s: SetupState): boolean {
  const usual = s.hoursPerWeek ?? DEFAULT_HOURS;
  return s.payUnit === "hour" && s.heavyHours !== null && s.heavyHours > usual && s.state === "MA";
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
    case "married":
      return value === "true"
        ? { ...s, married: true, spouseAge: s.spouseAge ?? 30 }
        : { ...s, married: false, spouseAge: null, spouseDisabled: false, spousePayAmount: "", spousePayUnit: "hour",
            spouseHoursPerWeek: DEFAULT_HOURS, userEnteredSpouseHours: false, spouseAnnualEarnings: 0,
            spouseStatus: "citizen", spouseYearsInUs: null };
    case "childCount": {
      const next = withChildCount(s, Number(value));
      return next.childCount ? next : withChildcareSubsidy(next, false);
    }
    case "childAges": return { ...s, childAges: s.childAges.map((age, i) => i === index ? n : age) };
    case "paysForCare": return value === "yes"
      ? { ...s, paysForCare: true, monthlyChildcare: s.monthlyChildcare || null, userEnteredChildcare: !!s.monthlyChildcare }
      : withChildcareSubsidy(s, false);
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
    case "employerPlanMonthly": return { ...s, employerPlanMonthly: n };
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
      return { ...s, spousePayAmount: value, spouseAnnualEarnings: spouseAnnualFrom(value, s.spousePayUnit, s.spouseHoursPerWeek) };
    case "spouseHoursPerWeek":
      return { ...s, spouseHoursPerWeek: n, userEnteredSpouseHours: true,
        spouseAnnualEarnings: spouseAnnualFrom(s.spousePayAmount, s.spousePayUnit, n) };
    case "spousePayUnit": {
      const unit = value as PayUnit;
      const hours = unit === "hour" ? s.spouseHoursPerWeek ?? DEFAULT_HOURS : null;
      return { ...s, spousePayUnit: unit, spouseHoursPerWeek: hours, userEnteredSpouseHours: false,
        spouseAnnualEarnings: spouseAnnualFrom(s.spousePayAmount, unit, hours) };
    }
    case "spouseAnnualEarnings":
      return { ...s, spouseAnnualEarnings: n ?? 0, spousePayAmount: value, spousePayUnit: "year" };
    case "hasEmployerCoverage":
      return { ...s, hasEmployerCoverage: checked, ...(checked ? {} : { employerPlanMonthly: null }) };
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
  if (locale() !== "en") document.title = t("brand.name");

  const header = h("header", { class: "bm-page__header calc-header" });
  const content = h("div", { class: "calc-result" });
  const formHost = h("div", { class: "calc-form" });
  const main = h("main", { id: "main", tabindex: -1 }, formHost, content);
  const toast = h("p", { class: "calc-toast", id: "toast", role: "status" });
  const announcer = h("p", { class: "bm-sr-only", id: "announcer", role: "status" });
  const handout = h("article", { id: "handout", class: "calc-handout" });
  const seoFaq = buildSeoFaqDisclosure(helper ? "caseworker" : "citizen");
  const page = h("div", { class: "bm-page calc-page" }, header, main, seoFaq);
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

  // Keep results through Edit answers. A new submission keeps only a matching live curve.
  const cache = new Map<string, HouseholdEvaluation>();
  let inFlight = new Map<string, ReturnType<typeof evaluate>>();
  let original = setup, confirmed = setup;
  let baselineEvaluation: HouseholdEvaluation | null = null;
  let latest: HouseholdEvaluation | null = null, latestHeavy: HouseholdEvaluation | null = null;
  let refreshTimer = 0, pending = false;
  const requests: number[] = [];

  function requestCurve(key: string, flags: HouseholdFlags) {
    const active = inFlight;
    const existing = active.get(key);
    if (existing) return existing;
    requests.push(Date.now());
    const request = evaluate(flags).finally(() => active.delete(key));
    active.set(key, request);
    return request;
  }

  function accept(reply: HouseholdEvaluation, heavy: HouseholdEvaluation | null, key: string) {
    cache.set(key, reply);
    if (heavy) cache.set(key + ":heavy", heavy);
    // Keep the response as received. The checkbox and quote share a single
    // cached grid, including when the initial link already selected a plan.
    const offer = { hasEmployerCoverage: setup.hasEmployerCoverage,
      employerPlanMonthly: setup.hasEmployerCoverage ? setup.employerPlanMonthly : null };
    evaluation = latest = reapplyEmployerCoverage(reply, offer);
    heavyEvaluation = latestHeavy = heavy && reapplyEmployerCoverage(heavy, offer);
    confirmed = setup;
    pending = false;
    draw();
  }

  function withCare(s: SetupState, amount: number): SetupState {
    const subsidy = amount > 0 && original.getsChildcareSubsidy;
    return { ...s, paysForCare: amount > 0, monthlyChildcare: amount, userEnteredChildcare: true,
      getsChildcareSubsidy: subsidy, ccdfEnrolled: subsidy && (s.ccdfEnrolled || original.ccdfEnrolled) };
  }

  function syncHousehold() {
    const baselineCare = baselineEvaluation?.answers.monthlyChildcare ?? 0;
    const baselinePlanCost = original.hasEmployerCoverage ? original.employerPlanMonthly : null;
    url.household = {
      ...(setup.married && setup.spouseHoursPerWeek !== original.spouseHoursPerWeek && setup.spouseHoursPerWeek !== null &&
        { spouseHours: setup.spouseHoursPerWeek }),
      ...(setup.married && Number(setup.spousePayAmount) !== Number(original.spousePayAmount) &&
        { spousePay: Number(setup.spousePayAmount) }),
      ...(setup.hasEmployerCoverage !== original.hasEmployerCoverage && { plan: setup.hasEmployerCoverage }),
      ...(setup.hasEmployerCoverage && setup.employerPlanMonthly !== baselinePlanCost && { planCost: setup.employerPlanMonthly }),
      ...(setup.monthlyChildcare !== null && setup.monthlyChildcare !== baselineCare && { childcare: setup.monthlyChildcare }),
      ...(setup.getsChildcareSubsidy && setup.ccdfEnrolled !== original.ccdfEnrolled && { ccdfEnrolled: setup.ccdfEnrolled }),
      ...(setup.overtime !== original.overtime && { overtime: setup.overtime }),
    };
  }

  function refreshHousehold(next: SetupState) {
    if (!latest) return;
    const checked = forCalculation(next);
    const valid = validateSetup(checked);
    if (!valid.ok) {
      notify(renderMessage(valid.errors[0].message, t));
      draw(false);
      return;
    }
    const request = ++seq;
    window.clearTimeout(refreshTimer);
    setup = next;
    const key = householdKey(valid);
    const cached = cache.get(key);
    const needsHeavy = needsHeavyEvaluation(setup);
    if (cached) return accept(cached, cache.get(key + ":heavy") ?? null, key);

    // Approximate spouse pay only while waiting for a new household curve.
    const { spouseAnnualEarnings: annual, spouseHoursPerWeek: hours = null } = valid.answers;
    const preview = canPreviewSpouseShift(checked) && !isExactSpouseMatch(latest, annual, hours);
    evaluation = preview ? { ...projectDualEarnerEvaluation(latest, annual, hours),
      unclaimed: latest.unclaimed, unclaimedCurve: latest.unclaimedCurve } : latest;
    heavyEvaluation = preview && latestHeavy ? projectDualEarnerEvaluation(latestHeavy, annual, hours) : latestHeavy;
    pending = true;
    draw();

    const refresh = async () => {
      // Reserve headroom for editing answers and retrying under the Worker's 20/min limit.
      const now = Date.now();
      while (requests.length && requests[0] <= now - 60_000) requests.shift();
      if (requests.length + (needsHeavy ? 2 : 1) > 16) {
        refreshTimer = window.setTimeout(refresh, requests[0] + 60_001 - now);
        return;
      }
      const flags = evaluationFlags(valid, next.continueAnyway);
      const [res, heavy] = await Promise.all([
        requestCurve(key, flags), needsHeavy ? requestCurve(key + ":heavy", { ...flags, hours: String(next.heavyHours) }) : null,
      ]);
      if (request !== seq || signal.aborted) return;
      if (res.ok && matchesHousehold(res.evaluation, valid) && (!heavy || heavy.ok && matchesHousehold(heavy.evaluation, valid))) {
        accept(res.evaluation, heavy?.ok ? heavy.evaluation : null, key);
      } else {
        setup = { ...confirmed, overtime: setup.overtime };
        evaluation = latest;
        heavyEvaluation = latestHeavy;
        pending = false;
        draw();
        notify(t("levers.failed"));
      }
    };
    refreshTimer = window.setTimeout(refresh, 500);
  }

  function selectSchedule(hours: number, amount: number) {
    if (!facts) return;
    window.clearTimeout(typingTimer);
    typedValue = typedError = "";
    if (setup.payUnit === "hour" && amount * effectiveHours(hours, setup.overtime) * 52 > facts.axisTop) {
      notify(t("levers.limit"));
    } else if (setup.payUnit === "hour" && hours !== facts.levers.youHours) {
      url.compare = { kind: "schedule", hours, ...(amount === facts.levers.youWage ? {} : { amount }) };
    } else {
      url.compare = { kind: "pay", amount };
    }
    draw();
  }

  function leverInput(field: HTMLInputElement) {
    if (!facts) return;
    const n = field.valueAsNumber;
    const selected = facts.levers.selected;
    switch (field.id) {
      case "lever-hours": return selectSchedule(n, selected.wage);
      case "lever-pay": return selectSchedule(selected.hours, n);
      case "lever-coverage": return refreshHousehold({ ...setup, hasEmployerCoverage: field.checked });
      case "lever-plan-cost": {
        const quote = field.value.trim() === "" ? null : Number(field.value);
        const valid = validEmployerPlanMonthly(quote);
        field.setCustomValidity(valid ? "" : t("setup.errors.planCost"));
        if (!field.reportValidity()) return;
        // A quote for a plan reported in setup corrects today's price. A
        // newly offered plan belongs only to the comparison.
        if (original.hasEmployerCoverage && baselineEvaluation) {
          original = { ...original, employerPlanMonthly: quote };
          baselineEvaluation = reapplyEmployerCoverage(baselineEvaluation, original);
          url.flags = flagsFromSetup(original);
          if (confirmed.hasEmployerCoverage) confirmed = { ...confirmed, employerPlanMonthly: quote };
          if (latest?.answers.hasEmployerCoverage) latest = reapplyEmployerCoverage(latest, { hasEmployerCoverage: true, employerPlanMonthly: quote });
          if (latestHeavy?.answers.hasEmployerCoverage) latestHeavy = reapplyEmployerCoverage(latestHeavy, { hasEmployerCoverage: true, employerPlanMonthly: quote });
        }
        return refreshHousehold({ ...setup, employerPlanMonthly: quote });
      }
      case "lever-spouse-pay":
      case "lever-spouse-hours": {
        const changeHours = field.id === "lever-spouse-hours";
        const pay = changeHours ? setup.spousePayAmount || "0" : field.value;
        const hours = changeHours ? n : setup.spouseHoursPerWeek;
        refreshHousehold({ ...setup, spousePayAmount: pay, spouseHoursPerWeek: hours,
          userEnteredSpouseHours: changeHours || setup.userEnteredSpouseHours,
          spouseAnnualEarnings: spouseAnnualFrom(pay, setup.spousePayUnit, hours) });
      }
    }
  }

  // A range loses pointer capture if its node leaves the page. Replace the
  // surrounding results while keeping all slider nodes and their labels in place.
  function showResults(html: string) {
    const panel = byId("levers");
    if (!panel) {
      content.innerHTML = html;
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    const next = template.content.querySelector<HTMLElement>("#levers")!;
    for (const input of panel.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
      const replacement = next.querySelector<HTMLInputElement>("#" + input.id)!;
      for (const attr of ["min", "max", "step", "aria-valuetext"]) input.setAttribute(attr, replacement.getAttribute(attr)!);
      if (input.value !== replacement.value) input.value = replacement.value;
      input.previousElementSibling!.textContent = replacement.previousElementSibling!.textContent;
    }
    // Keep the live input connected so the keyboard, selection and decimal
    // point survive every keystroke. Only the results below it change.
    const quote = panel.querySelector<HTMLInputElement>("#lever-plan-cost");
    const nextQuote = next.querySelector<HTMLInputElement>("#lever-plan-cost");
    const editingQuote = quote && nextQuote && document.activeElement === quote;
    if (editingQuote) {
      quote.placeholder = nextQuote.placeholder;
      quote.parentElement?.classList.toggle("calc-field--paused", !!nextQuote.parentElement?.classList.contains("calc-field--paused"));
    }
    const section = editingQuote ? "#lever-results" : ".calc-lever-body";
    panel.querySelector(section)!.replaceWith(next.querySelector(section)!);
    while (panel.previousElementSibling) panel.previousElementSibling.remove();
    while (panel.nextElementSibling) panel.nextElementSibling.remove();
    while (next.previousElementSibling) panel.before(next.parentElement!.firstElementChild!);
    while (next.nextElementSibling) panel.after(next.parentElement!.lastElementChild!);
  }

  function highlightGuide() {
    const links = [...content.querySelectorAll<HTMLAnchorElement>(".calc-guide a")];
    if (!links.length || !links[0].offsetWidth) return;
    const top = (byId("compare")?.offsetHeight ?? 0) + 40;
    const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
    let active = links[0], nearest = -Infinity;
    for (const a of links) {
      const section = byId(a.hash.slice(1))!;
      const { top: y, bottom } = section.getBoundingClientRect();
      // Short sections near the footer cannot scroll all the way to the top.
      // Prefer the focused destination there, then the last visible section.
      if (atEnd && bottom > top && section.contains(document.activeElement)) {
        active = a;
        break;
      }
      if (y <= (atEnd ? window.innerHeight : top) && y > nearest) { active = a; nearest = y; }
    }
    for (const a of links) {
      if (a === active) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    }
  }
  window.addEventListener("scroll", highlightGuide, { signal, passive: true });
  window.addEventListener("resize", highlightGuide, { signal });

  function notify(text: string) {
    window.clearTimeout(toastTimer);
    toast.textContent = text;
    toastTimer = window.setTimeout(() => { toast.textContent = ""; }, 4000);
  }

  function syncAddress(hash = "") {
    try { history.replaceState(null, "", href() + hash); } catch { /* Embedded previews can prohibit history writes. */ }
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
    if (!editing && evaluated) household.innerHTML = `<span>${renderHouseholdSummary(original)}</span>`;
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
      provenance: setupProvenance(setup, defaults, surface), isFirstVisit: !evaluated, hasPrefilled: Object.keys(url.flags).length > 0, userTouched,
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
    window.clearTimeout(refreshTimer);
    pending = false;
    inFlight = new Map();
    latest = latestHeavy = null;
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
    const leverTop = id.startsWith("lever-") ? byId(id)?.getBoundingClientRect().top : undefined;
    syncHousehold();
    facts = buildVerdictFacts({
      baseline: { setup: original, evaluation: baselineEvaluation! },
      evaluation, heavyEvaluation, setup, surface, locale: locale() === "es-US" ? "es-US" : "en", stateName: stateName(setup.state), t,
      pick: url.compare, pins: url.pins, overtime: setup.overtime, anonymousHandout: helper && url.anonymousHandout,
      excludedHandoutUnclaimed: helper ? url.excludedHandoutUnclaimed : [],
      rulesMeta: sweep ? { date: sweep.generated, version: sweep.model?.version ?? null } : undefined,
    });
    footer.setRules({ date: facts.meta.rulesDate, version: facts.meta.modelVersion });
    const compared = facts.compared;
    url.compare = compared && !(compared.pick.kind === "pay" && compared.pick.amount === facts.levers.youWage)
      ? compared.pick : null;
    // The model omits the active column from pinned columns to avoid displaying it twice.
    const pinned = facts.pinned;
    url.pins = helper ? url.pins.filter((pin, i, all) =>
      all.findIndex(p => samePick(p, pin)) === i &&
      (compared && samePick(pin, compared.pick) || pinned.some(c => samePick(pin, c.pick)))) : [];
    if (compared && url.pins.some(pin => samePick(pin, compared.pick))) compared.isPinned = true;
    const customActive = Boolean(!facts.levers.householdChanged && compared?.pick.kind === "pay" && !facts.compareOptions.some(o => o.active));
    if (customActive && !typedValue) {
      typedValue = String(compared!.pick.kind === "pay" ? compared!.pick.amount : "");
    }
    syncAddress();
    drawHeader();
    compareObserver?.disconnect();
    payRowObserver?.disconnect();
    byId("compare")?.remove();
    main.insertAdjacentHTML("beforebegin", renderCompareStrip(facts, { typedValue, typedError, unit: setup.payUnit, customActive }));
    showResults(renderCalculatorMain(facts, t, {
      pending, employerCoverage: setup.hasEmployerCoverage, spouseHours: setup.spouseHoursPerWeek,
      planCost: String(setup.employerPlanMonthly ?? ""),
      spousePay: Number(setup.spousePayAmount), spouseBase: Number(original.spousePayAmount), payBase: Number(original.payAmount),
    }));
    handout.innerHTML = renderHandout(facts, original, t, pending);
    body.dataset.print = "handout";
    for (const key of open) {
      const d = byId(key);
      if (d instanceof HTMLDetailsElement) d.open = true;
    }
    highlightGuide();
    watchScrollEdges();
    const compareStrip = byId("compare");
    if (compareStrip && typeof ResizeObserver === "function") {
      const plot = content.querySelector<HTMLElement>("#chart .bm-chart__plot");
      const syncCompareHeight = () => {
        if (plot) sizeChartPins(plot);
        positionProgramLabels(content);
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
      if (plot) compareObserver.observe(plot);
      const programs = byId("programs");
      if (programs) compareObserver.observe(programs);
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
      const findActive = () => (id === "other-pay" || customActive ? row.querySelector<HTMLElement>(".bm-pill-input") : null)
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
    if (!target && id === "lever-zero-care") target = byId("lever-care");
    if (!target && id === "pin") target = byId("clear-pins") ?? main;
    if (!target && id === "clear-pins") target = byId("pin") ?? main;
    if (!target && id.startsWith("unpin-")) target = byId("pin") ?? byId("clear-pins") ?? main;
    if (target) {
      target.focus({ preventScroll: true });
      if (leverTop !== undefined && getComputedStyle(byId("levers")!).position !== "sticky") {
        window.scrollBy(0, target.getBoundingClientRect().top - leverTop);
      }
      if (caret !== null && target instanceof HTMLInputElement) target.setSelectionRange(caret, caret);
    }
    if (announce) announcer.textContent = [facts.headline.title, facts.headline.detail, ...facts.headline.additionalDetails]
      .map(msg => renderMessage(msg, t)).join(" ");
  }

  async function runEvaluate(fromLink = false) {
    const request = ++seq;
    const validated = validateSetup(forCalculation(setup));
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
      url.household = {};
    }
    original = structuredClone(setup);
    url.careEstimate = setup.paysForCare && !setup.getsChildcareSubsidy && !setup.userEnteredChildcare;
    url.flags = flagsFromSetup(setup);
    url.overtime = setup.overtime;
    syncAddress();
    drawSetup();
    drawHeader();
    if ((setup.medicareStop || setup.ssdiMonthly > 0) && !setup.continueAnyway) {
      const office = resolveLocalOffice(setup.state, setup.countyFips);
      content.innerHTML = `<div class="bm-page__main calc-narrow">${renderStopCard({ office, hasChildren: setup.childCount > 0 })}</div>`;
      main.focus();
      return;
    }
    if (!fromLink) main.focus();
    const key = householdKey(validated);
    const cached = cache.get(key), cachedHeavy = cache.get(key + ":heavy");
    cache.clear();
    if (!fromLink && cached?.source === "live" && (!needsHeavyEvaluation(setup) || cachedHeavy?.source === "live")) {
      baselineEvaluation = reapplyEmployerCoverage(cached, validated.answers);
      return accept(baselineEvaluation, cachedHeavy ?? null, key);
    }
    content.innerHTML = renderLoadingState(t, needsHeavyEvaluation(setup));
    const flags = evaluationFlags(validated, setup.continueAnyway);
    const [res, heavy] = await Promise.all([
      requestCurve(key, flags), needsHeavyEvaluation(setup) ? requestCurve(key + ":heavy", { ...flags, hours: String(setup.heavyHours) }) : null,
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
    if (heavy && !heavy.ok) notify(`${t("compare.heavyWeeks")}: ${t("errors.other")}`);
    const saved = url.household;
    baselineEvaluation = res.evaluation;
    accept(res.evaluation, heavy?.ok ? heavy.evaluation : null, key);
    if (saved && Object.keys(saved).length) {
      let next = { ...original, hasEmployerCoverage: saved.plan ?? original.hasEmployerCoverage,
        employerPlanMonthly: saved.planCost === undefined ? original.employerPlanMonthly : saved.planCost,
        overtime: saved.overtime ?? original.overtime };
      if (original.married && (saved.spousePay !== undefined || saved.spouseHours !== undefined)) {
        const pay = saved.spousePay?.toString() ?? original.spousePayAmount;
        const hours = saved.spouseHours ?? original.spouseHoursPerWeek;
        next = { ...next, spouseHoursPerWeek: hours, spousePayAmount: pay,
          spouseAnnualEarnings: spouseAnnualFrom(pay, original.spousePayUnit, hours) };
      }
      if (saved.childcare !== undefined && original.childCount) next = withCare(next, saved.childcare);
      if (next.getsChildcareSubsidy && saved.ccdfEnrolled !== undefined) next.ccdfEnrolled = saved.ccdfEnrolled;
      refreshHousehold(next);
    }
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
      if (!signal.aborted) window.prompt(t(answers ? (helper ? "share.copyWithAnswersHelper" : "share.copyWithAnswers") : "share.copyBlank"), link);
    }
  }

  root.addEventListener("submit", event => {
    event.preventDefault();
    if (!editing) return;
    userTouched = true;
    if (!ready) {
      const check = validateSetup({ ...forCalculation(setup), confirmedCurrentHelp: true });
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
      content.innerHTML = renderLoadingState(t, needsHeavyEvaluation(setup));
      return;
    }
    submit();
  }, { signal });
  root.addEventListener("input", event => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    if (el instanceof HTMLInputElement && el.id.startsWith("lever-")) return leverInput(el);
    if (el instanceof HTMLInputElement && el.id === "other-pay") return compareTyped(el, false);
    if (el.id === "anonymous" && el instanceof HTMLInputElement) {
      url.anonymousHandout = el.checked;
      draw(false);
      return;
    }
    if ((el.id === "hours-overtime" || el.dataset.overtimeToggle === "1") && el instanceof HTMLInputElement) {
      overtimeManual = true;
      setup = { ...setup, overtime: el.checked };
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
    if (el.name === "spouseHoursPerWeek") byId("basis-spouse-hours")?.remove();
    if (el.name === "employerPlanMonthly" && (previous.employerPlanMonthly === null) !== (setup.employerPlanMonthly === null)) {
      byId("basis-plan")!.innerHTML = renderPlanBasis(setup);
    }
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
    const needsCareGate = (s: SetupState) => s.childAges.some(age => age === null || age < 13);
    const redraw = el.name === "hasEmployerCoverage" || el.name === "paysForCare" || needsCareGate(previous) !== needsCareGate(setup) || el instanceof HTMLSelectElement || el.name === "getsChildcareSubsidy" ||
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
    const jump = event.target instanceof Element && event.target.closest<HTMLAnchorElement>(".calc-guide a");
    if (jump && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      const section = byId(jump.hash.slice(1));
      if (!section) return;
      event.preventDefault();
      const disclosure = section instanceof HTMLDetailsElement;
      if (disclosure) section.open = true;
      const target = disclosure ? section.querySelector("summary")! : section;
      target.focus({ preventScroll: true });
      section.scrollIntoView({ block: "start" });
      syncAddress(jump.hash);
      highlightGuide();
      return;
    }
    const el = event.target instanceof Element && event.target.closest("button");
    if (!el || signal.aborted) return;
    if (el.id === "edit") {
      if (editing) return submit();
      setup = structuredClone(original);
      return openSetup();
    }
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
    if (el.id === "lever-best" && facts.levers.shortcut) {
      selectSchedule(facts.levers.shortcut.hours, facts.levers.shortcut.wage);
    } else if (el.id === "compare-custom") {
      (byId("lever-hours") ?? byId("lever-pay"))?.focus();
    } else if (el.id === "lever-reset" || el.dataset.option !== undefined && !facts.compareOptions[Number(el.dataset.option)].pick) {
      window.clearTimeout(typingTimer);
      typedValue = typedError = "";
      url.compare = null;
      url.overtime = original.overtime;
      refreshHousehold({ ...original });
    } else if (el.id === "edit-care") {
      const care = byId("lever-care-details");
      if (care instanceof HTMLDetailsElement) care.open = true;
      byId("lever-care")?.focus();
    } else if (el.id === "lever-apply-care" || el.id === "lever-zero-care") {
      const field = byId("lever-care") as HTMLInputElement;
      if (el.id === "lever-apply-care" && !field.reportValidity()) return;
      const amount = el.id === "lever-zero-care" ? 0 : field.valueAsNumber;
      const same = amount === (baselineEvaluation?.answers.monthlyChildcare ?? 0);
      refreshHousehold(same ? { ...setup, paysForCare: original.paysForCare, monthlyChildcare: original.monthlyChildcare,
        userEnteredChildcare: original.userEnteredChildcare, getsChildcareSubsidy: original.getsChildcareSubsidy,
        ccdfEnrolled: original.ccdfEnrolled } : withCare(setup, amount));
    } else if (el.id === "update-plan") {
      const plan = byId("lever-plan-cost") ?? byId("lever-coverage");
      plan?.focus({ preventScroll: true });
      plan?.scrollIntoView({ block: "center" });
    } else if (el.dataset.option !== undefined) {
      window.clearTimeout(typingTimer);
      typedValue = typedError = "";
      url.compare = facts.compareOptions[Number(el.dataset.option)].pick;
      draw();
    } else if (el.id === "enable-ccdf-enrolled") {
      refreshHousehold({ ...setup, ccdfEnrolled: true });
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
    const plot = handout.querySelector<HTMLElement>(".bm-chart__plot");
    if (plot) sizeChartPins(plot);
    const height = handout.offsetHeight;
    handout.classList.remove("calc-measure");
    if (height > 952) handout.style.setProperty("zoom", String(952 / height));
  }, { signal });

  async function boot() {
    // Shared links keep the wage even when a spouse is trying zero hours.
    // Validate the no-earnings schedule, then restore the rate for the controls.
    const flags = url.flags;
    const pausedRate = flags.married && (flags["spouse-unit"] ?? "hour") === "hour" &&
      flags["spouse-hours"] === "0" && Number(flags["spouse-pay"]) > 0 ? flags["spouse-pay"] : null;
    const initial = pausedRate ? { ...flags, "spouse-pay": "0" } : flags;
    const readSetup = () => ({ ...setupFromFlags(initial, defaultsFor), overtime: url.overtime,
      ...(url.careEstimate && initial.kids ? { paysForCare: true } : {}),
      ...(pausedRate ? { spousePayAmount: pausedRate } : {}) });
    setup = readSetup();
    drawHeader();
    if (looksLikeCompleteUrl(initial)) content.innerHTML = renderLoadingState(t, needsHeavyEvaluation(setup));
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
    if (!userTouched) setup = readSetup();
    else if (setup.zip || setup.state) {
      const state = setup.state || zipToState(setup.zip) || "";
      const fromZip = setup.zip ? zipToCounty(setup.zip, state) : null;
      const fips = fromZip ?? setup.countyFips ?? defaultsFor(state)?.countyFips ?? null;
      setup = { ...setup, state, countyFips: fips, countyName: fips ? countyName(fips) : null, userEnteredCounty: setup.userEnteredCounty || !!fromZip };
    }
    ready = true;
    if (isCompleteUrlFlags(initial)) await runEvaluate(true);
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
    window.clearTimeout(refreshTimer);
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
