import {
  ccdfContinuingSupport, childcareMonthlyFor, DEFAULT_HOURS, FIPS_TO_USPS, IMMIGRATION_STATUSES, isLegacyCtCounty, PAY_UNITS, readData, type StateDefaults,
} from "@hotgap/core";
import { bmT, locale, withLang } from "../../lib/copy.js";
import { money, payInUnit, shortList } from "../../lib/format.js";
import { countyWords, localProgramName, stateName } from "../../lib/names.js";
import { basicHealthPlanName, estimatedPlanMonthly, renderMessage, type BmTranslator, type CalcSurface, type ProvenanceEntry, type SetupProvenance,
  type SetupState, type SetupValidationError } from "../model/index.js";
import { each, esc, when } from "../shared/html.js";
import { statusLabel } from "./scenarios.js";

type Option = { code: string; name: string };
export interface RenderSetupOptions {
  setup: SetupState;
  provenance: SetupProvenance;
  errors?: readonly SetupValidationError[];
  defaults?: StateDefaults | null;
  stateOptions: readonly Option[];
  surface?: CalcSurface;
  locale?: "en" | "es-US";
  drawerOpen?: boolean;
  isFirstVisit?: boolean;
  hasPrefilled?: boolean;
  userTouched?: boolean;
  headingLevel?: 1 | 2;
  t?: BmTranslator;
}

const placeName = (s: SetupState, t: BmTranslator) => s.state === "DC" ? t("setup.washington") : [s.countyName && countyWords(s.countyName), stateName(s.state)].filter(Boolean).join(", ");

/** Escaped inline text for the header and the identified printout. */
export function renderHouseholdSummary(s: SetupState, t = bmT): string {
  const ages = s.childAges.filter(age => age !== null).map(String);
  return esc([
    placeName(s, t), t(s.married ? "setup.twoAdults" : "setup.oneAdult"),
    ages.length && t("places.children", { n: ages.length, ages: shortList(ages) }),
    s.payAmount && payInUnit(Number(s.payAmount), s.payUnit),
    s.payUnit === "hour" && `${s.hoursPerWeek ?? DEFAULT_HOURS}h`,
    s.married && s.spouseAnnualEarnings > 0 && t("setup.spouseSummary", { amount: money(s.spouseAnnualEarnings) }),
  ].filter(Boolean).join(", "));
}

function countyOptions(state: string, currentFips?: string | null): Option[] {
  const table = readData<Record<string, string>>("county-names.json") ?? {};
  return Object.entries(table)
    .filter(([code]) => FIPS_TO_USPS[code.slice(0, 2)] === state && (state !== "CT" || !isLegacyCtCounty(code) || code === currentFips))
    .map(([code, name]) => ({ code, name: countyWords(name) })).sort((a, b) => a.name.localeCompare(b.name));
}

export function estimatedCare(s: SetupState, defaults?: StateDefaults | null): number | null {
  if (!defaults || s.childAges.some(age => age === null || !Number.isInteger(age) || age < 0 || age > 17)) return null;
  return s.childAges.reduce<number>((sum, age) => sum + childcareMonthlyFor(defaults, age!), 0);
}

export function hasBasis(
  key: "hours" | "rent" | "childcare",
  s: SetupState,
  provenance: SetupProvenance,
  defaults?: StateDefaults | null,
): boolean {
  const entry = provenance[key];
  if (entry.tag === "entered") return true;
  if (!entry.basis) return false;
  return key !== "childcare" || estimatedCare(s, defaults) !== null;
}

function basisChip(tag: ProvenanceEntry["tag"], label: string) {
  return `<span class="bm-chip ${tag === "entered" ? "bm-chip--entered" : "bm-chip--estimate"}">${esc(label)}</span>`;
}

export function renderBasis({ tag, basis }: ProvenanceEntry, t = bmT, text = ""): string {
  return `${basisChip(tag, t("provenance." + tag))} ${esc(basis ? renderMessage(basis, t) : text)}`;
}

export function renderPlanBasis(s: SetupState, t = bmT): string {
  return s.employerPlanMonthly === null
    ? `${basisChip("estimate", t("provenance.estimate"))} ${esc(t(s.married || s.childCount ? "setup.more.planEstimateFamily" : "setup.more.planEstimate", { amount: money(estimatedPlanMonthly(s)) }))}`
    : `${basisChip("entered", t("setup.more.planEntered"))} ${esc(t("setup.more.planEnteredHint"))}`;
}

export function renderSetupSection(opts: RenderSetupOptions): string {
  const { setup: s, provenance, errors = [], defaults, stateOptions, surface = "citizen", t = bmT } = opts;
  const helper = surface === "helper";
  const lang = opts.locale ?? (locale() === "es-US" ? "es-US" : "en");
  const copy = (key: string) => t("setup." + key);
  const caption = (text: string) => `<p class="bm-caption">${esc(text)}</p>`;
  const fieldError = (key: keyof SetupState, id: string, index?: number) => {
    const error = errors.find(e => e.field === key && e.index === index);
    return {
      attrs: when(error, ` aria-invalid="true" aria-describedby="err-${id}"`),
      html: `<p class="bm-error" id="err-${id}" role="alert">${error ? esc(renderMessage(error.message, t)) : ""}</p>`,
    };
  };
  const placeError = fieldError(s.zip ? "zip" : "state", "place");
  const input = (id: string, key: keyof SetupState, title: string, value: string | number | null,
    attrs = 'inputmode="numeric"', index?: number) => {
    const errorKey = key === "spousePayAmount" ? "spouseAnnualEarnings" : key;
    const error = key === "zip" ? placeError : fieldError(errorKey, id, index);
    const description = error.attrs || when(key === "employerPlanMonthly", ' aria-describedby="basis-plan"');
    return `<label class="bm-field">${esc(title)}
      <input class="bm-field__input" id="setup-${id}" name="${key}" ${attrs} value="${esc(Number.isNaN(value) ? "" : value ?? "")}"${description}>
      ${key === "zip" ? "" : error.html}</label>`;
  };
  const select = (id: string, key: keyof SetupState, title: string, options: readonly Option[]) => {
    const error = key === "state" ? placeError : fieldError(key, id);
    return `<label class="bm-field">${esc(title)}
      <select class="bm-field__input" id="setup-${id}" name="${key}"${error.attrs}>
        ${each(options, ({ code, name }) => `<option value="${esc(code)}"${when(String(s[key]) === code, " selected")}>${esc(name)}</option>`)}
      </select>${key === "state" ? "" : error.html}</label>`;
  };
  const check = (id: string, key: keyof SetupState, title: string, index?: number) =>
    `<label class="bm-choice"><input class="bm-choice__input" id="setup-${id}" type="checkbox" name="${key}"${when(index === undefined ? s[key] : s.childDisabled[index], " checked")}>${esc(title)}</label>`;
  const basis = (key: keyof SetupProvenance, text = "") => {
    const show = key === "hours" || key === "rent" || key === "childcare"
      ? hasBasis(key, s, provenance, defaults)
      : true;
    return `<p class="bm-caption" id="basis-${key}"${when(!show, " hidden")}>${show ? renderBasis(provenance[key], t, text) : ""}</p>`;
  };
  const blankLanding = !!opts.isFirstVisit && !opts.hasPrefilled;
  const headingLevel = opts.headingLevel ?? 1;
  const cardHeading = headingLevel === 1 ? "h2" : "h3";
  const question = (titleKey: string, body: string, asFieldset = false) => {
    const title = `<${cardHeading} class="bm-card__title">${esc(copy(titleKey))}</${cardHeading}>`;
    return asFieldset
      ? `<fieldset class="bm-card"><legend class="bm-card__legend">${title}</legend><div class="bm-card__body">${body}</div></fieldset>`
      : `<section class="bm-card"><div class="bm-card__body">${title}${body}</div></section>`;
  };
  const row = (...items: string[]) => `<div class="bm-row">${items.join("")}</div>`;
  const decimal = 'inputmode="decimal"';
  const place = question(helper ? "q1TitleHelper" : "q1Title", row(
    input("zip", "zip", copy("zipLabel"), s.zip, 'inputmode="numeric" autocomplete="postal-code" maxlength="5"'),
    select("state", "state", copy("stateLabel"), [{ code: "", name: copy("statePlaceholder") }, ...stateOptions]),
  ) + placeError.html + when(s.state, basis("place", placeName(s, t))));
  const medicareError = fieldError("medicareStop", "medicare");
  const medicareInline = when(s.medicareStop === true, `<div class="bm-notice calc-medicare-inline" id="medicare-inline-help" role="note">
    <p>${esc(copy("medicareInlineNote"))}</p>
    <div class="bm-row">
      <a class="bm-button bm-button--text" href="tel:18669687842">${esc(t("stop.wipa"))}</a>
      <a class="bm-button bm-button--text" href="https://www.shiphelp.org" rel="noopener noreferrer">${esc(t("stop.ship"))}</a>
      <a class="bm-button bm-button--text" href="tel:18007721213">${esc(t("stop.ssaRetirement"))}</a>
    </div></div>`);
  const medicareGate = `<fieldset class="calc-medicare-gate">
    <legend class="bm-choice-group__legend">${esc(copy("q3Title"))}</legend>
    ${caption(copy(helper ? "q3HintHelper" : "q3Hint"))}
    ${row(...["no", "yes"].map(value =>
      `<label class="bm-choice"><input class="bm-choice__input" id="setup-medicare-${value}" type="radio" name="medicare-stop" value="${value}"${when(s.medicareStop === (value === "yes"), " checked")}${medicareError.attrs}>${esc(copy(value))}</label>`))}
    ${medicareError.html}${medicareInline}</fieldset>`;
  const family = question("q2Title", row(
    select("married", "married", copy("adultsLabel"), [
      { code: "false", name: copy("oneAdult") }, { code: "true", name: copy("twoAdults") },
    ]),
    select("kids-count", "childCount", copy("kidsCountLabel"), Array.from({ length: 7 }, (_, i) => ({ code: String(i), name: String(i) }))),
  ) + caption(copy(helper ? "coParentHintHelper" : "coParentHint")) + (s.childCount ? row(...s.childAges.map((age, i) =>
    input(`kid-age-${i}`, "childAges", t("setup.kidAgeLabel", { num: i + 1 }), age,
      `inputmode="numeric" placeholder="${esc(copy("kidAgePlaceholder"))}"`, i))) + caption(copy("kidsHint")) : "") + medicareGate);
  const hourly = s.payUnit === "hour";
  const showsOvertime = hourly && ((s.hoursPerWeek ?? DEFAULT_HOURS) > 40 || (s.heavyHours !== null && s.heavyHours > 40));
  const payLabelKey = s.married
    ? (helper ? "payAmountLabelMarriedHelper" : "payAmountLabelMarried")
    : "payAmountLabel";
  const spousePayValue = s.spousePayAmount || (s.spouseAnnualEarnings > 0 ? String(s.spouseAnnualEarnings) : "");
  const spousePayBlock = when(s.married, `<div class="calc-spouse-pay">${row(
    input("spouse-earnings", "spousePayAmount", copy(helper ? "spousePayLabelHelper" : "spousePayLabel"), spousePayValue, decimal + ' placeholder="0"'),
    select("spouse-unit", "spousePayUnit", copy("payUnitLabel"), PAY_UNITS.map(code => ({ code, name: copy("units." + code) }))),
    when(s.spousePayUnit === "hour", input("spouse-hours", "spouseHoursPerWeek", copy("spouseHoursLabel"), s.spouseHoursPerWeek)),
  )}${when(s.spousePayUnit === "hour" && !s.userEnteredSpouseHours, `<span id="basis-spouse-hours" class="bm-chip bm-chip--estimate">${esc(t("provenance.estimate"))}</span>`)}${caption(copy(helper ? "spousePayHintHelper" : "spousePayHint"))}</div>`);
  const pay = question("q4Title", row(
    input("pay", "payAmount", copy(payLabelKey), s.payAmount, decimal),
    select("unit", "payUnit", copy("payUnitLabel"), PAY_UNITS.map(code => ({ code, name: copy("units." + code) }))),
  ) + (hourly || s.hoursPerWeek !== null ? row(
    input("hours", "hoursPerWeek", copy("hoursLabel"), s.hoursPerWeek ?? DEFAULT_HOURS, decimal),
    when(hourly, input("heavy-hours", "heavyHours", copy("heavyHoursLabel"), s.heavyHours)),
  ) + when(showsOvertime, check("overtime", "overtime", copy("overtimeLabel")))
    + basis("hours") + when(hourly, caption(copy(helper ? "heavyHoursHintHelper" : "heavyHoursHint"))) : "") + spousePayBlock
    + check("employer-coverage", "hasEmployerCoverage", t(s.married ? "levers.eitherPlan" : "levers.plan"))
    + when(s.hasEmployerCoverage, input("employer-plan-cost", "employerPlanMonthly", copy("more.planCost"),
      s.employerPlanMonthly, `${decimal} placeholder="${estimatedPlanMonthly(s)}"`)
      + `<p class="bm-caption" id="basis-plan" aria-live="polite">${renderPlanBasis(s, t)}</p>`));
  const local = (key: string, program: string) => s.state
    ? t("setup." + key, { name: localProgramName(s.state, program, lang) })
    : copy(key + "Generic");
  const bhp = basicHealthPlanName(s.state, t);
  const health = bhp
    ? t("setup.helpMedicaidWithBhp", { medicaid: localProgramName(s.state, "medicaid", lang), bhp })
    : local("helpMedicaid", "medicaid");
  const helpError = fieldError("confirmedCurrentHelp", "help");
  const helpTitleKey = helper ? "q5TitleHelper" : "q5Title";
  const careHint = s.state && ccdfContinuingSupport(s.state).status === "entry_only_model_gap"
    ? t("setup.q5ChildcareGapHint", { state: stateName(s.state) })
    : copy(s.state ? "q5ChildcareContinuing" : "q5ChildcareHint");
  const help = question(helpTitleKey, caption(copy(helper ? "q5HintHelper" : "q5Hint"))
    + `<div class="bm-row calc-setup__checks" role="group" aria-label="${esc(copy(helpTitleKey))}"${helpError.attrs}>` +
    check("gets-snap", "getsSnap", local("helpSnap", "snap")) +
    check("gets-childcare", "getsChildcareSubsidy", local("helpChildcare", "childcare")) +
    check("gets-medicaid", "getsMedicaid", health) +
    check("gets-wic", "getsWic", copy("helpWic")) + check("gets-housing", "getsHousing", copy("helpHousing")) +
    check("gets-tanf", "getsTanf", local("helpTanf", "tanf")) + "</div>" + caption(careHint) + helpError.html, true);
  const showCare = s.getsChildcareSubsidy || s.paysForCare || s.childAges.some(age => age === null || age < 13);
  const careGate = `<fieldset class="calc-care-gate">
    <legend class="bm-choice-group__legend">${esc(copy(helper ? "careQuestionHelper" : "careQuestion"))}</legend>
    ${row(...["no", "yes"].map(value =>
      `<label class="bm-choice"><input class="bm-choice__input" id="setup-care-${value}" type="radio" name="paysForCare" value="${value}"${when((s.paysForCare || s.getsChildcareSubsidy) === (value === "yes"), " checked")}>${esc(copy(value === "yes" ? "yes" : "noCare"))}</label>`))}
    ${s.getsChildcareSubsidy ? caption(copy("noCareHint")) : ""}
    </fieldset>`;
  const bills = question("q6Title", (showCare ? careGate + (s.paysForCare || s.getsChildcareSubsidy
    ? input("childcare", "monthlyChildcare", copy(s.getsChildcareSubsidy ? "childcareBillSubsidizedLabel" : "childcareBillLabel"),
      s.monthlyChildcare ?? estimatedCare(s, defaults), decimal) + basis("childcare") : "") : "")
    + input("rent", "monthlyRent", copy("rentBillLabel"), s.monthlyRent ?? defaults?.monthlyRent ?? null, decimal)
    + basis("rent") + caption(copy(s.childCount
      ? (helper ? "rentNotSubtractedHelper" : "rentNotSubtracted")
      : (helper ? "rentNotSubtractedNoKidsHelper" : "rentNotSubtractedNoKids"))));

  const more = (key: string) => copy("more." + key);
  const statuses = IMMIGRATION_STATUSES.map(code => ({ code, name: statusLabel(code, t) }));
  const status = (spouse: boolean) => {
    const key = spouse ? "spouseStatus" : "youStatus";
    const labelKey = spouse ? "spouseStatus" : (helper ? "youStatusHelper" : "youStatus");
    const years = spouse ? "spouseYearsInUs" : "youYearsInUs";
    const prefix = spouse ? "spouse-" : "";
    return select(prefix + "status", key, more(labelKey), statuses) +
      when(s[key] !== "citizen", input(prefix + "years-in-us", years, more("yearsInUs"), s[years]));
  };
  const counties = s.state ? countyOptions(s.state, s.countyFips) : [];
  const drawer = `<details class="bm-drawer calc-setup__drawer" id="setup-more"${when(opts.drawerOpen, " open")}>
    <summary class="bm-drawer__summary"><span class="calc-step">
      <span class="calc-step__kicker">${esc(copy("moreDetailsStep"))}</span>
      <strong>${esc(copy("moreDetailsSummary"))}</strong>
      <span class="bm-caption">${esc(copy("moreDetailsList"))}</span>
    </span></summary>
    <div class="bm-drawer__body">
      <div class="bm-grid">
      ${counties.length ? select("county", "countyFips", t("setup.county"), counties) : ""}
      ${input("age", "age", more(helper ? "ageHelper" : "age"), s.age)}
      ${s.married ? input("spouse-age", "spouseAge", more("spouseAge"), s.spouseAge ?? 30) : ""}
      ${input("child-support", "childSupportMonthly", more("childSupport"), s.childSupportMonthly, decimal)}
      ${input("unemployment", "unemploymentMonthly", more("unemployment"), s.unemploymentMonthly, decimal)}
      ${input("savings", "savings", more("savings"), s.savings, decimal)}
      ${status(false)}${s.married ? status(true) : ""}
    </div>${row(
      check("self-employed", "selfEmployed", more("selfEmployed")),
      check("head-start", "getsHeadStart", more("headStart")),
      check("energy-assistance", "getsEnergyAssistance", more("energyAssistance")),
      check("heat-in-rent", "heatInRent", more("heatInRent")),
      when(s.getsChildcareSubsidy, check("ccdf-enrolled", "ccdfEnrolled", more("ccdfEnrolled"))),
      check("disabled", "youDisabled", more(helper ? "youDisabledHelper" : "youDisabled")),
      when(s.married, check("spouse-disabled", "spouseDisabled", more("spouseDisabled"))),
      each(s.childAges, (_, i) => check(`kid-disabled-${i}`, "childDisabled", t("setup.more.childDisabled", { num: i + 1 }), i)),
    )}</div></details>`;
  const titleTag = headingLevel === 1 ? "h1" : "h2";
  const headingText = copy(blankLanding ? (helper ? "helperWelcomeTitle" : "welcomeTitle") : "title");
  const validPrefillState = stateOptions.some(o => o.code === s.state);
  const validPrefillAges = s.childAges.filter((age): age is number => age !== null && Number.isInteger(age) && age >= 0 && age <= 17);
  const prefillLanding = !!opts.isFirstVisit && !!opts.hasPrefilled && !opts.userTouched && validPrefillState && !s.payAmount && validPrefillAges.length === s.childCount;
  const prefillKids = validPrefillAges.length ? t("places.children", { n: validPrefillAges.length, ages: shortList(validPrefillAges.map(String)) }) : "";
  const introText = blankLanding
    ? copy(helper ? "helperWelcomeIntro" : "welcomeIntro")
    : prefillLanding
    ? t(helper ? "setup.prefilledCueHelper" : "setup.prefilledCue", {
      place: s.state === "DC" ? copy("washington") : stateName(s.state),
      adults: copy(s.married ? "twoAdults" : "oneAdult"),
      hasKids: prefillKids ? "yes" : "no",
      kids: prefillKids,
    })
    : copy("intro");
  const sampleQuery = withLang(new URLSearchParams(helper
    ? "state=CO&zip=80903&county=08041&kids=3,7&pay=18.27&hours=40&childcare-subsidy=1&ccdf-enrolled=1&no-tanf=1&no-wic=1&compare=20.27&pin=19.27&pin=23.27"
    : "state=CO&zip=80903&county=08041&kids=3,7&pay=18.27&hours=40&childcare-subsidy=1&ccdf-enrolled=1&no-tanf=1&no-wic=1&compare=25"));
  const sampleBase = helper ? "/caseworker" : "/";
  const sampleLink = when(blankLanding, `<a class="bm-button bm-button--text calc-sample-link" id="try-sample" href="${sampleBase}?${esc(sampleQuery.toString())}">${esc(copy("trySample"))}</a>`);
  return `<section class="calc-setup" id="setup" aria-labelledby="setup-title">
    <${titleTag} class="bm-page-title" id="setup-title" tabindex="-1">${esc(headingText)}</${titleTag}>
    <div class="calc-setup__intro-row"><p class="calc-setup__intro">${esc(introText)}</p>${sampleLink}</div>
    <form novalidate id="setup-form"><div class="bm-grid calc-setup__cards">${place}${family}${pay}${help}${bills}</div>
      ${drawer}<div class="bm-row calc-setup__actions"><button class="bm-button bm-button--primary" id="setup-submit" type="submit">${esc(copy("submit"))}</button></div>
    </form></section>`;
}
