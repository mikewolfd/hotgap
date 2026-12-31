import { expect, it } from "vitest";
import { childcareMonthlyFor, HOUSEHOLD_FLAGS, STATE_CODES, stateDefaults } from "@hotgap/core";
import { bind, loadCatalog } from "../../lib/copy.js";
import { localProgramName, stateName } from "../../lib/names.js";
import {
  emptySetup, setupFromFlags, setupProvenance, validateSetup, withChildCount, withChildcareSubsidy, type SetupState,
} from "../model/index.js";
import { renderHouseholdSummary, renderSetupSection, type RenderSetupOptions } from "./setupView.js";

const stateOptions = STATE_CODES.map(code => ({ code, name: stateName(code) }));
function render(setup: SetupState, opts: Partial<RenderSetupOptions> = {}) {
  const defaults = setup.state && STATE_CODES.includes(setup.state) ? stateDefaults(setup.state) : null;
  return renderSetupSection({ setup, defaults, stateOptions, provenance: setupProvenance(setup, defaults), ...opts });
}

it("asks all five numbered cards before submission without filling ages or assuming a Medicare answer, and shows inline counseling when Yes is picked", () => {
  const s = withChildCount(emptySetup(), 2);
  const html = render(s, { isFirstVisit: true });
  expect(html).toContain('<h1 class="bm-page-title" id="setup-title"');
  expect(html).toContain("What a raise or extra hours will really leave you with");
  expect(html).toContain('id="try-sample"');
  expect(html.match(/<h2 class="bm-card__title">[1-5]\./g)).toHaveLength(5);
  expect(html).toContain("unmarried partner");
  expect(html).toContain("benefits household");
  expect(html).toContain("WIC (pregnancy and kids under 5)");
  expect(render(s, { isFirstVisit: false })).toContain("Check 5 things. Fix anything wrong.");
  expect(render(s, { isFirstVisit: true, hasPrefilled: true })).toContain("Check 5 things. Fix anything wrong.");
  expect(html).toContain("More details (optional)");
  expect(html).not.toContain("Optional step 2");
  const fromPlaces = render(setupFromFlags({ state: "MA", kids: "3,7" }), { isFirstVisit: true, hasPrefilled: true });
  expect(fromPlaces).toContain("Started with Massachusetts, 1 adult, and 2 children aged 3 &amp; 7. Adjust anything, enter your pay, and check the help you get now.");
  const fromPlacesHelper = render(setupFromFlags({ state: "MA", kids: "3,7" }), { isFirstVisit: true, hasPrefilled: true, surface: "helper" });
  expect(fromPlacesHelper).toContain("Started with Massachusetts, 1 adult, and 2 children aged 3 &amp; 7. Adjust anything, enter pay, and check the help they get now.");
  const fromPlacesDcNoKids = render(setupFromFlags({ state: "DC" }), { isFirstVisit: true, hasPrefilled: true });
  expect(fromPlacesDcNoKids).toContain("Started with Washington, DC and 1 adult. Adjust anything, enter your pay, and check the help you get now.");
  // Malformed kids, invalid state, invalid pay, or post-edit redraws fall back cleanly to standard intro without NaN or stale claims.
  for (const bad of [
    setupFromFlags({ state: "MA", kids: "abc" }),
    setupFromFlags({ state: "MA", kids: "3,-2" }),
    setupFromFlags({ state: "MA", kids: "3," }),
    setupFromFlags({ state: "XX", kids: "3,7" }),
    setupFromFlags({ state: "MA", kids: "3,7", pay: "abc" }),
  ]) {
    const out = render(bad, { isFirstVisit: true, hasPrefilled: true });
    expect(out).not.toContain("Started with");
    expect(out).not.toContain("NaN");
  }
  expect(render(setupFromFlags({ state: "MA", kids: "3,7" }), { isFirstVisit: true, hasPrefilled: true, userTouched: true }))
    .not.toContain("Started with");
  const helperBlank = render(emptySetup(), { isFirstVisit: true, surface: "helper" });
  expect(helperBlank).toContain("Compare a household's raise or extra hours side by side");
  expect(helperBlank).toContain("1. Where they live");
  expect(helperBlank).toContain("4. Help they get now");
  expect(helperBlank).toContain('id="try-sample"');
  expect(helperBlank).toContain('href="/caseworker?');
  expect(html.match(/id="setup-kid-age-\d"[^>]+value=""/g)).toHaveLength(2);
  expect(html.match(/type="radio" name="medicare-stop"/g)).toHaveLength(2);
  expect(html).not.toMatch(/type="radio" name="medicare-stop"[^>]+checked/);
  expect(html).not.toContain('id="medicare-inline-help"');
  expect(html.indexOf("setup-gets-snap")).toBeLessThan(html.indexOf("setup-submit"));
  expect(html).toContain('autocomplete="postal-code" maxlength="5"');
  expect(render({ ...s, medicareStop: false })).toMatch(/value="no" checked/);
  const yesHtml = render({ ...s, medicareStop: true });
  expect(yesHtml).toMatch(/value="yes" checked/);
  expect(yesHtml).toContain('id="medicare-inline-help"');
  expect(yesHtml).toContain("1-866-968-7842");
  expect(yesHtml).toContain("https://www.shiphelp.org");
});

it("names current help in all 51 jurisdictions, including draft Spanish, and falls back to federal names", async () => {
  const t = bind((await loadCatalog("es-US")).bm);
  for (const state of STATE_CODES) {
    const s = setupFromFlags({ state });
    const html = render(s);
    for (const id of ["snap", "medicaid", "childcare", "tanf"]) {
      expect(html).toContain(localProgramName(state, id).replaceAll("&", "&amp;"));
    }
  }
  expect(render(emptySetup())).toContain("Food help (SNAP)");
  expect(render(setupFromFlags({ state: "CA" }))).toContain("Food help (CalFresh)");
  const co = setupFromFlags({ state: "CO" });
  expect(render(co)).toMatch(/CCCAP.*Health First Colorado/s);
  expect(render(co, { t, locale: "es-US" })).toContain(t("setup.helpSnap", { name: localProgramName("CO", "snap", "es-US") }));
});

it("names both health programs on the checkbox only where a Basic Health Program exists", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  const names = {
    DC: ["DC Medicaid", "Healthy DC Plan"], MN: ["Medical Assistance", "MinnesotaCare"],
    NY: ["New York Medicaid", "Essential Plan"], OR: ["Oregon Health Plan", "OHP Bridge"],
  };
  for (const state of ["", ...STATE_CODES]) {
    const s = state ? setupFromFlags({ state }) : emptySetup();
    const pair = names[state as keyof typeof names];
    const label = (html: string) => html.match(/id="setup-gets-medicaid"[^>]*>([^<]+)<\/label>/)![1];
    const english = pair?.join(" or ") ?? (state ? localProgramName(state, "medicaid") : "Medicaid");
    const spanish = pair?.join(" o ") ?? (state ? localProgramName(state, "medicaid", "es-US") : "Medicaid");
    expect(label(render(s)), state).toBe(`Health coverage (${english})`);
    expect(label(render(s, { t: es, locale: "es-US" })), state).toBe(`Cobertura médica (${spanish})`);
  }
});

it("shows the national price for everyone in the household until a quote is entered, including zero", () => {
  for (const [married, children, estimate] of [[false, 0, 149], [false, 1, 392], [true, 0, 392],
    [false, 2, 601], [true, 1, 601]] as const) {
    const s = withChildCount({ ...emptySetup(), married, hasEmployerCoverage: true }, children);
    const html = render(s);
    expect(html).toMatch(new RegExp(`id="setup-employer-plan-cost"[^>]*placeholder="${estimate}"[^>]*value=""`));
    const family = married || children > 0;
    expect(html).toContain(`Our estimate</span> The national average for ${family ? "a household this size" : "one adult"} is $${estimate}/mo`);
    expect(html.includes("everyone who needs coverage")).toBe(family);
    expect(html.includes("Federal rules test employee-only and family quotes separately")).toBe(family);
    expect(render({ ...s, employerPlanMonthly: 0 })).toMatch(/id="basis-plan"[^>]*><span class="bm-chip bm-chip--entered">Your number/);
  }
});

it("distinguishes estimated rent, care and hours from an explicitly entered zero", () => {
  const s = setupFromFlags({ zip: "80903", kids: "0,7", pay: "18.27" });
  const d = stateDefaults("CO");
  expect(render(s)).toMatch(/id="setup-care-no"[^>]*checked/);
  expect(render(s)).not.toContain('id="setup-childcare"');
  const html = render({ ...s, paysForCare: true });
  expect(html).toContain('class="bm-chip bm-chip--estimate">Our estimate');
  expect(html).toContain("Typical two-bedroom rent for El Paso County");
  expect(html).toContain("Typical child care cost for El Paso County");
  expect(html).toContain("Assumed 40 hours");
  expect(html).toContain(`value="${childcareMonthlyFor(d, 0) + childcareMonthlyFor(d, 7)}"`);
  const entered = render({ ...s, monthlyRent: 0, monthlyChildcare: 0, userEnteredRent: true, userEnteredChildcare: true });
  expect(entered).toMatch(/id="setup-rent"[^>]*value="0"/);
  expect(entered).not.toContain("Typical");
  expect(entered.match(/bm-chip--entered/g)).toHaveLength(2);
  expect(renderHouseholdSummary(s)).toMatch(/El Paso County, Colorado, 1 adult, 2 children aged 0 &amp; 7, \$18\.27 an hour, 40h/);
  const oneKid = setupFromFlags({ zip: "80203", kids: "3", pay: "20" });
  expect(renderHouseholdSummary(oneKid)).toBe("Denver County, Colorado, 1 adult, 1 child aged 3, $20.00 an hour, 40h");
  const blank = render(emptySetup());
  expect(blank).toContain('id="basis-rent" hidden></p>');
  expect(blank).not.toMatch(/id="basis-rent"[^>]*>.*Our estimate/);
});

it("exposes every conditional field, including continuing rules, status years and each child's disability", () => {
  const s = withChildcareSubsidy(setupFromFlags({ state: "CT", county: "09110", married: true,
    status: "lpr", "spouse-status": "tps", kids: "0,7", pay: "19", "employer-coverage": true, "employer-plan-cost": "0" }), true);
  const html = render(s, { drawerOpen: true });
  expect(html).toContain("Capitol Planning Region");
  expect(html).toMatch(/id="setup-employer-plan-cost"[^>]*value="0"/);
  // Connecticut shows only the 9 current Planning Regions, not abolished legacy counties.
  const countySelect = html.split('id="setup-county"')[1].split("</select>")[0];
  expect(countySelect.match(/<option /g)).toHaveLength(9);
  expect(countySelect).not.toContain("Fairfield County");
  expect(html).toMatch(/<details class="bm-drawer [^"]+" id="setup-more" open>/);
  expect(html).toMatch(/id="setup-ccdf-enrolled"[^>]*checked/);
  expect(html.match(/name="childDisabled"/g)).toHaveLength(2);
  const fields = new Set([...html.matchAll(/<(?:input|select) [^>]* name="([^"]+)"/g)].map(m => m[1]));
  expect([...fields].sort()).toEqual([
    "zip", "state", "countyFips", "married", "childCount", "childAges", "medicare-stop", "payAmount", "payUnit",
    "hoursPerWeek", "heavyHours", "spousePayAmount", "spousePayUnit", "spouseHoursPerWeek", "getsSnap", "getsChildcareSubsidy", "getsMedicaid",
    "getsWic", "getsHousing", "getsTanf", "paysForCare", "monthlyChildcare", "monthlyRent", "age", "spouseAge", "childSupportMonthly",
    "unemploymentMonthly", "savings", "selfEmployed", "hasEmployerCoverage", "employerPlanMonthly", "getsHeadStart", "getsEnergyAssistance",
    "heatInRent", "ccdfEnrolled", "youDisabled", "spouseDisabled", "childDisabled", "youStatus", "spouseStatus",
    "youYearsInUs", "spouseYearsInUs",
  ].sort());
  // Spouse pay lives in Card 3 (before Card 4), not duplicated inside More details, and includes a pay-period selector.
  expect(html.indexOf('id="setup-spouse-earnings"')).toBeLessThan(html.indexOf("4. Help you get now"));
  expect(html.match(/id="setup-spouse-earnings"/g)).toHaveLength(1);
  expect(html).toContain('id="setup-spouse-unit"');
  expect(html).toContain("Your pay before taxes (job changing, $)");
  expect(html).toContain('id="setup-spouse-hours" name="spouseHoursPerWeek"');
  expect(render({ ...s, spousePayUnit: "year" })).not.toContain('id="setup-spouse-hours"');
  expect(html).toContain("Spouse's hours a week");
  // One extra count selector and spouse pay-period selector. Legacy earnings uses pay + year, continue-anyway lives on the stop card, and SSDI is screened in Card 2.
  expect(fields.size).toBe(Object.keys(HOUSEHOLD_FLAGS).length + 1); // Paid care is a UI choice.
  expect(html).toContain("Full provider price before assistance");
  expect(render({ ...s, heavyHours: 50 })).toContain('id="setup-overtime"');
  expect(render(emptySetup())).not.toMatch(/setup-(spouse-age|spouse-earnings|spouse-unit|ccdf-enrolled|years-in-us|childcare|overtime)"/);
  expect(renderHouseholdSummary(setupFromFlags({ zip: "80903", married: true, kids: "3", pay: "19", "spouse-earnings": "30000" }))).toContain("spouse $30,000/yr");
});

it("associates submitted errors with invalid controls and escapes raw answers and messages", () => {
  const s = withChildCount({ ...emptySetup(), payAmount: '"><img src=x>', age: 15, state: "CO" }, 2);
  const v = validateSetup(s);
  if (v.ok) throw Error("invalid family accepted");
  const html = render(s, { errors: v.errors });
  for (const id of ["age", "kid-age-0", "kid-age-1", "medicare", "pay"]) {
    expect(html).toContain(`aria-invalid="true" aria-describedby="err-${id}"`);
    expect(html).toMatch(new RegExp(`<p class="bm-error" id="err-${id}" role="alert">[^<]+</p>`));
  }
  expect(html).not.toContain("<img");
  expect(html).toContain("&quot;&gt;&lt;img");
});

it("scopes the entry-only warning to an unknown state or the two states with missing continuing limits", () => {
  expect(render(emptySetup())).toContain("except in NC and WV");
  for (const state of STATE_CODES) {
    const html = render(setupFromFlags({ state }));
    expect(html).not.toContain("except in NC and WV");
    expect(html.includes("only the entry limit for new applicants"), state).toBe(state === "NC" || state === "WV");
  }
});
