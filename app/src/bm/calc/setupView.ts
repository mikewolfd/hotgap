import {
  childcareMonthlyFor, DEFAULT_HOURS, FIPS_TO_USPS, IMMIGRATION_STATUSES, isLegacyCtCounty, PAY_UNITS, readData, type StateDefaults,
} from "@hotgap/core";
import { bmT, locale } from "../../lib/copy.js";
import { payInUnit, shortList } from "../../lib/format.js";
import { countyWords, localProgramName, stateName } from "../../lib/names.js";
import { renderMessage, type BmTranslator, type ProvenanceEntry, type SetupProvenance,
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
  locale?: "en" | "es-US";
  drawerOpen?: boolean;
  isFirstVisit?: boolean;
  hasPrefilled?: boolean;
  headingLevel?: 1 | 2;
  t?: BmTranslator;
}

const placeName = (s: SetupState) => [s.countyName && countyWords(s.countyName), stateName(s.state)].filter(Boolean).join(", ");

/** Escaped inline text for the header and the identified printout. */
export function renderHouseholdSummary(s: SetupState, t = bmT): string {
  const ages = s.childAges.filter(age => age !== null).map(String);
  return esc([
    placeName(s), t(s.married ? "setup.twoAdults" : "setup.oneAdult"),
    ages.length && t("places.children", { n: ages.length, ages: shortList(ages) }),
    s.payAmount && payInUnit(Number(s.payAmount), s.payUnit),
    s.payUnit === "hour" && `${s.hoursPerWeek ?? DEFAULT_HOURS}h`,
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

export function renderBasis({ tag, basis }: ProvenanceEntry, t = bmT, text = ""): string {
  return `<span class="bm-chip ${tag === "entered" ? "bm-chip--entered" : "bm-chip--estimate"}">${esc(t("provenance." + tag))}</span> ${esc(basis ? renderMessage(basis, t) : text)}`;
}

export function renderSetupSection(opts: RenderSetupOptions): string {
  const { setup: s, provenance, errors = [], defaults, stateOptions, t = bmT } = opts;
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
    const error = key === "zip" ? placeError : fieldError(key, id, index);
    return `<label class="bm-field">${esc(title)}
      <input class="bm-field__input" id="setup-${id}" name="${key}" ${attrs} value="${esc(Number.isNaN(value) ? "" : value ?? "")}"${error.attrs}>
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
  const question = (n: number, body: string) => {
    const title = `<${cardHeading} class="bm-card__title">${esc(copy(`q${n}Title`))}</${cardHeading}>`;
    return n === 3 || n === 5
      ? `<fieldset class="bm-card"><legend class="bm-card__legend">${title}</legend><div class="bm-card__body">${body}</div></fieldset>`
      : `<section class="bm-card"><div class="bm-card__body">${title}${body}</div></section>`;
  };
  const row = (...items: string[]) => `<div class="bm-row">${items.join("")}</div>`;
  const decimal = 'inputmode="decimal"';
  const place = question(1, row(
    input("zip", "zip", copy("zipLabel"), s.zip, 'inputmode="numeric" autocomplete="postal-code" maxlength="5"'),
    select("state", "state", copy("stateLabel"), [{ code: "", name: copy("statePlaceholder") }, ...stateOptions]),
  ) + placeError.html + when(s.state, basis("place", placeName(s))));
  const family = question(2, row(
    select("married", "married", copy("adultsLabel"), [
      { code: "false", name: copy("oneAdult") }, { code: "true", name: copy("twoAdults") },
    ]),
    select("kids-count", "childCount", copy("kidsCountLabel"), Array.from({ length: 7 }, (_, i) => ({ code: String(i), name: String(i) }))),
  ) + caption(copy("coParentHint")) + (s.childCount ? row(...s.childAges.map((age, i) =>
    input(`kid-age-${i}`, "childAges", t("setup.kidAgeLabel", { num: i + 1 }), age,
      `inputmode="numeric" placeholder="${esc(copy("kidAgePlaceholder"))}"`, i))) + caption(copy("kidsHint")) : ""));
  const medicareError = fieldError("medicareStop", "medicare");
  const medicare = question(3, caption(copy("q3Hint")) + row(...["no", "yes"].map(value =>
    `<label class="bm-choice"><input class="bm-choice__input" id="setup-medicare-${value}" type="radio" name="medicare-stop" value="${value}"${when(s.medicareStop === (value === "yes"), " checked")}${medicareError.attrs}>${esc(copy(value))}</label>`))
    + medicareError.html);
  const hourly = s.payUnit === "hour";
  const pay = question(4, row(
    input("pay", "payAmount", copy("payAmountLabel"), s.payAmount, decimal),
    select("unit", "payUnit", copy("payUnitLabel"), PAY_UNITS.map(code => ({ code, name: copy("units." + code) }))),
  ) + (hourly || s.hoursPerWeek !== null ? row(
    input("hours", "hoursPerWeek", copy("hoursLabel"), s.hoursPerWeek ?? DEFAULT_HOURS, decimal),
    when(hourly, input("heavy-hours", "heavyHours", copy("heavyHoursLabel"), s.heavyHours)),
  ) + basis("hours") + when(hourly, caption(copy("heavyHoursHint"))) : ""));
  const local = (key: string, program: string) => t("setup." + key, { name: localProgramName(s.state || "US", program, lang) });
  const helpError = fieldError("confirmedCurrentHelp", "help");
  const help = question(5, caption(copy("q5Hint")) + `<div class="bm-row calc-setup__checks" role="group" aria-label="${esc(copy("q5Title"))}"${helpError.attrs}>` +
    check("gets-snap", "getsSnap", local("helpSnap", "snap")) +
    check("gets-childcare", "getsChildcareSubsidy", local("helpChildcare", "childcare")) +
    check("gets-medicaid", "getsMedicaid", local("helpMedicaid", "medicaid")) +
    check("gets-wic", "getsWic", copy("helpWic")) + check("gets-housing", "getsHousing", copy("helpHousing")) +
    check("gets-tanf", "getsTanf", local("helpTanf", "tanf")) + "</div>" + helpError.html);
  const bills = question(6, (s.childCount ? input("childcare", "monthlyChildcare", copy("childcareBillLabel"),
    s.monthlyChildcare ?? estimatedCare(s, defaults), decimal) + basis("childcare") : "")
    + input("rent", "monthlyRent", copy("rentBillLabel"), s.monthlyRent ?? defaults?.monthlyRent ?? null, decimal)
    + basis("rent") + caption(copy("rentNotSubtracted")));

  const more = (key: string) => copy("more." + key);
  const statuses = IMMIGRATION_STATUSES.map(code => ({ code, name: statusLabel(code, t) }));
  const status = (spouse: boolean) => {
    const key = spouse ? "spouseStatus" : "youStatus";
    const years = spouse ? "spouseYearsInUs" : "youYearsInUs";
    const prefix = spouse ? "spouse-" : "";
    return select(prefix + "status", key, more(key), statuses) +
      when(s[key] !== "citizen", input(prefix + "years-in-us", years, more("yearsInUs"), s[years]));
  };
  const counties = s.state ? countyOptions(s.state, s.countyFips) : [];
  const drawer = `<details class="bm-drawer calc-setup__drawer" id="setup-more"${when(opts.drawerOpen, " open")}>
    <summary class="bm-drawer__summary">${esc(copy("moreDetailsSummary"))}</summary>
    <div class="bm-drawer__body"><div class="bm-grid">
      ${counties.length ? select("county", "countyFips", t("setup.county"), counties) : ""}
      ${input("age", "age", more("age"), s.age)}
      ${s.married ? input("spouse-age", "spouseAge", more("spouseAge"), s.spouseAge ?? 30)
        + input("spouse-earnings", "spouseAnnualEarnings", more("spousePay"), s.spouseAnnualEarnings, decimal) : ""}
      ${input("ssdi", "ssdiMonthly", more("ssdi"), s.ssdiMonthly, decimal)}
      ${input("child-support", "childSupportMonthly", more("childSupport"), s.childSupportMonthly, decimal)}
      ${input("unemployment", "unemploymentMonthly", more("unemployment"), s.unemploymentMonthly, decimal)}
      ${input("savings", "savings", more("savings"), s.savings, decimal)}
      ${status(false)}${s.married ? status(true) : ""}
    </div>${row(
      check("self-employed", "selfEmployed", more("selfEmployed")),
      check("employer-coverage", "hasEmployerCoverage", more("employerCoverage")),
      check("head-start", "getsHeadStart", more("headStart")),
      check("energy-assistance", "getsEnergyAssistance", more("energyAssistance")),
      check("heat-in-rent", "heatInRent", more("heatInRent")),
      when(s.getsChildcareSubsidy, check("ccdf-enrolled", "ccdfEnrolled", more("ccdfEnrolled"))),
      check("disabled", "youDisabled", more("youDisabled")),
      when(s.married, check("spouse-disabled", "spouseDisabled", more("spouseDisabled"))),
      each(s.childAges, (_, i) => check(`kid-disabled-${i}`, "childDisabled", t("setup.more.childDisabled", { num: i + 1 }), i)),
    )}</div></details>`;
  const titleTag = headingLevel === 1 ? "h1" : "h2";
  const headingText = copy(blankLanding ? "welcomeTitle" : "title");
  const introText = copy(blankLanding ? "welcomeIntro" : "intro");
  return `<section class="calc-setup" id="setup" aria-labelledby="setup-title">
    <${titleTag} class="bm-page-title" id="setup-title" tabindex="-1">${esc(headingText)}</${titleTag}>
    <p class="calc-setup__intro">${esc(introText)}</p>
    <form novalidate id="setup-form"><div class="bm-grid calc-setup__cards">${place}${family}${medicare}${pay}${help}${bills}</div>
      ${drawer}<button class="bm-button bm-button--primary" id="setup-submit" type="submit">${esc(copy("submit"))}</button>
    </form></section>`;
}
