import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadSummary, stateDefaults, stateEmpiricalFor } from "@hotgap/core";
import { bind, bmT, loadCatalog } from "../../lib/copy.js";
import { dayWords, money } from "../../lib/format.js";
import { buildStateProfileViewModel, evaluatedStateCurve } from "../model/index.js";
import { renderProfileCard, renderProfileMain } from "./profileViews.js";
import { careFixture } from "./careFixtures.js";

const summary = loadSummary();
const rulesMeta = { date: summary.generated.slice(0, 10), version: summary.model?.version ?? null };
function profile(code: string, familyId = "single-2", empirical = stateEmpiricalFor(code)) {
  return buildStateProfileViewModel({ familyId, curve: evaluatedStateCurve(code, familyId), monthlyRent: stateDefaults(code).monthlyRent,
    empirical, rulesMeta, t: bmT });
}
const dirty = "?state=AK&hours=10&kids=3&rent=999&pin=heavy&wage=12#secret";
const opts = { tryItHref: "/" + dirty, seeAllHref: "/places" + dirty, t: bmT };
const css = readFileSync(new URL("../../../../design/system/benefits-meter.css", import.meta.url), "utf8");

it("renders all seven questions in order, with exception badges only, modeled stamps only on modeled cards, and story exports", () => {
  const vm = profile("CO");
  const html = renderProfileMain(vm, opts);
  const cards = [...html.matchAll(/<section class="bm-card bm-profile-card[^"]*" data-question="([^"]+)">([\s\S]*?)<\/section>/g)];
  expect(cards.map(c => c[1])).toEqual(["enough_to_live_on", "what_help_adds", "better_off_with_more_pay", "how_help_ends",
    "who_actually_gets_it", "how_many_families_touched", "who_can_change_and_cost"]);
  for (const [i, [section, , body]] of cards.entries()) {
    const q = vm.questions[i];
    expect(body).toContain(`<h2 class="bm-card__title">${bmT(q.question.key)}</h2>`);
    expect(body).not.toMatch(/bm-chip--(?:known|partial)/);
    expect(section.includes("places-profile-card--wide")).toBe(i >= 4);
    const footer = body.split('<footer class="bm-card__footnote bm-caption">')[1];
    if (i === 4 || i === 5) {
      expect(footer).not.toContain("PolicyEngine US");
    } else {
      expect(footer).toContain(dayWords(rulesMeta.date));
      expect(footer).toContain(rulesMeta.version);
      expect(footer).toContain("Colorado");
    }
    for (const source of q.citations) expect(footer).toContain(source.label);
  }
  expect(html).toContain('data-places-view="profile" aria-pressed="true"');
  expect(html).toContain('id="print-profile"');
  expect(html).toContain('id="cite"');
  expect(html).toContain('id="download"');
  expect(html).toContain("20,099");
  expect(html).toContain('class="places-callout"');
  expect(html).toContain("$117,000,000");
  const whoTable = cards[6][2].split("</table>")[0];
  expect(whoTable).not.toContain("$117,000,000");
  expect(html).not.toContain("places-missing");
  const reach = cards[5][2];
  expect(reach).toContain(vm.reach!.households!.toLocaleString("en-US"));
  expect(reach).toContain(bmT("profile.recordsNote", { count: vm.reach!.n!.toLocaleString("en-US") }));
  for (const n of vm.reach!.medianBounds90!) expect(reach).toContain(money(n));
});

it.each([["AK", "$34,150", "$175k"], ["HI", "$31,420", "$165k"], ["CO", "$27,320", "$150k"]])(
  "uses the exact 2026 federal poverty line in %s and keeps the two endpoints visible", (code, line, top) => {
    const html = renderProfileMain(profile(code), opts);
    expect(html).toContain(line);
    expect(html).toContain('fill="var(--bm-warn-fill)"');
    expect(html.match(/bm-chart__tick--second-line/g)).toHaveLength(1);
    expect(html).toContain('class="bm-chart__tick" style="--x:0">$0<');
    expect(html).toContain(`class="bm-chart__tick" style="--x:100">${top}<`);
    expect(html).toContain("places-plot--short");
    for (const color of ["compare", "bar", "accent", "warn"]) expect(html).toContain(`fill="var(--bm-${color})"`);
    expect(html.indexOf("Health coverage")).toBeGreaterThan(html.indexOf("places-plot--short"));
    expect(html).toContain("var(--bm-bar-off)");
    expect(html).not.toMatch(/\u2014|hotgap|\bhg\x2d|#[\da-f]{3,8}\b|\brgba?\(|\b(eligibility|portal|verify|compliance|case)\b|\bNaN\b|undefined/i);
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      expect(href).not.toMatch(/hours=|rent=|pin=|wage=|secret/);
      const url = new URL(href.replaceAll("&amp;", "&"), "https://example.org");
      if (url.searchParams.has("kids")) {
        expect(url.pathname).toBe("/");
        expect(Object.fromEntries(url.searchParams)).toEqual({ state: code, kids: "3,7" });
      }
    }
    expect(html).toContain(`data-run-state="${code}"`);
    for (const cls of new Set(html.match(/\bbm-[\w-]+/g))) {
      if (!html.includes("var(--" + cls + ")")) expect(css).toMatch(new RegExp("\\." + cls + "(?![\\w-])"));
    }
  });

it.each([["DC", "single-3"], ["DC", "married-2"], ["ME", "single-3"]])("never presents suppressed Census data as zero in %s %s", (code, id) => {
  const vm = profile(code, id);
  const html = renderProfileCard(vm.questions[5], bmT, vm);
  expect(vm.reach?.status).toBe("suppressed");
  expect(html).toContain("places-profile-card--unknown");
  expect(html).toContain('class="bm-chip bm-chip--unknown">Sample too small</span>');
  expect(html).not.toContain("Not yet");
  expect(html).toContain("Small sample in Census records");
  expect(html).not.toMatch(/bm-profile-card__figure|places-bar-amount|>\s*\$?0\s*</);
});

it("shows the North Carolina entry limit only for profiles that count child care help", () => {
  for (const familyId of ["single-0", "married-0", "married-1", "married-2", "married-3", "single-2-nosub"]) {
    expect(renderProfileMain(profile("NC", familyId), opts)).not.toContain("entry limit");
  }
  expect(renderProfileMain(profile("NC", "single-2"), opts)).toContain("entry limit");
});

it("explains the copay while help lasts in CO and DC and the price gap in TX", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  for (const code of ["DC", "CO", "TX"] as const) {
    const vm = buildStateProfileViewModel({ curve: careFixture(code), familyId: "single-2", monthlyRent: 1800, rulesMeta });
    for (const t of [bmT, es]) {
      const html = renderProfileCard(vm.questions[0], t, vm);
      const key = code === "TX" ? "careCapNote" : code === "DC" ? "careCappedNoteDc" : "careCappedNote";
      expect(html).toContain(t("places." + key));
      expect(html.includes(t("places.careCapNote"))).toBe(code === "TX");
    }
  }
});

it("keeps the rent shortfall and hours explanations for samples that charged full tuition before help", () => {
  // The cap can remove the cash shortfall or change which drop leads the page.
  // Recreate the older bill in memory so those explanations remain exercised.
  const original = (code: string, familyId: string) => {
    const curve = evaluatedStateCurve(code, familyId);
    const points = curve.points.map(({ balanceBillingSaved = 0, ...p }) => ({
      ...p, childcareBill: (p.childcareBill ?? 0) + balanceBillingSaved, netIncome: p.netIncome - balanceBillingSaved,
    }));
    return renderProfileMain(buildStateProfileViewModel({ familyId, curve: { ...curve, points },
      monthlyRent: stateDefaults(code).monthlyRent, rulesMeta, t: bmT }), opts);
  };
  const co = original("CO", "single-2");
  expect(co).toContain("places-profile-answer-detail");
  expect(co).toContain("/mo averaged from yearly tax credits");
  expect(co).toContain("34 to 40 hours/week at Colorado's $15.16/hr minimum wage (to $31,533/yr, adding $399/mo in prorated child care costs)");
  expect(original("DC", "single-3")).toContain("net of the child care help change");
});

it("lists all missing participation measures together when state data is unavailable", () => {
  const card = profile("NC", "single-2", null).questions[4];
  const html = renderProfileCard(card);
  expect(html).toContain("Federal earned income tax credit (EITC), Food assistance (SNAP), and Child care assistance");
  expect(html.match(/No state data yet/g)).toHaveLength(1);
});

it("uses the translated question to label the policy table region", () => {
  const card = profile("CO").questions[6];
  const question = "¿Quién fija estas reglas y cuánto cuestan las listas de espera?";
  const html = renderProfileCard(card, (key, params) => key === card.question.key ? question : bmT(key, params));
  expect(html).toContain(`<h2 class="bm-card__title">${question}</h2>`);
  expect(html).toContain(`role="region" aria-label="${question}"`);
});

it("keeps known participation without filler badges, unknown child care with No state data yet, and missing waitlist costs distinct outside Colorado", () => {
  const vm = profile("TX");
  const participation = renderProfileCard(vm.questions[4]);
  expect(participation).not.toContain("bm-chip--known");
  expect(participation).toContain("irs.gov");
  expect(participation).toContain("Child care assistance <span class=\"bm-chip bm-chip--unknown\">No state data yet");
  expect(participation).toContain("Waitlist funding costs are not yet compiled");
  const cost = renderProfileCard(vm.questions[6]);
  expect(cost).not.toContain("places-missing");
  expect(participation + cost).not.toMatch(/20,099|14,517|117,000,000|117 million|colorado\.gov/i);
  expect(renderProfileMain(profile("AK", "married-3"), opts)).toContain("$230k");
  expect(renderProfileMain(profile("WV"), opts)).toContain("entry limit");
  // DC uses District/DC Council wording rather than state agencies/legislatures, surfaces Healthy DC Plan (BHP) & WIC, and ISO dates format cleanly.
  const dcWho = renderProfileCard(profile("DC").questions[6]);
  expect(dcWho).toContain("Congress and DC Council");
  expect(dcWho).toContain("Federal law (Congress)");
  expect(dcWho).toContain("across the District");
  expect(dcWho).toContain("Healthy DC Plan (Basic Health Program)");
  expect(dcWho).toContain("WIC");
  expect(dcWho).toContain("Congress and DC Council");
  expect(dcWho).toContain("free/reduced lunch; universal breakfast above");
  expect(dcWho).not.toContain("state legislatures");
  expect(dcWho).not.toContain("statewide");
  const dcReach = renderProfileCard(profile("DC").questions[4]);
  expect(dcReach).toContain("District-wide participation across all qualifying households");
  expect(dcReach).toContain("capped by annual budgets rather than guaranteed to every qualifying family");
  expect(dcReach).not.toContain("Statewide participation");
  const dcSingle3 = renderProfileMain(profile("DC", "single-3"), opts);
  expect(dcSingle3).toContain("Healthy DC Plan (Basic Health Program)");
  expect(dcSingle3).toContain("$46k–$66k");
  expect(dcSingle3).toContain("<th>WIC</th>".replace("<th>", '<th scope="row">'));
  const dcPoints = evaluatedStateCurve("DC", "single-3").points;
  const fullChange = Math.round(dcPoints[67].netIncome / 12) - Math.round(dcPoints[38].netIncome / 12);
  expect(dcSingle3).toContain(`Once at 40 hours ($38,000 to $67,000, with full-time child care fixed), the monthly change is ${fullChange > 0 ? "+" : ""}${money(fullChange)}.`);
  expect(dcSingle3).not.toContain("monthly change would be −$9");
  expect(dcSingle3).toContain("Print District brief");
  expect(dcSingle3).toContain("working-age single-adult households with 3 children under 18 (any ages) in Washington, DC (2024 ACS)");
  const single0 = renderProfileMain(profile("CO", "single-0"), opts);
  expect(single0).toContain("typical 2-bedroom rent");
  expect(single0).toContain("ABAWD");
  expect(single0).toContain("age 30");
  expect(single0).toContain("400% poverty-line");
  expect(single0).toContain("minus taxes and health premiums.");
  expect(single0).not.toContain("minus taxes, health premiums, and child care");
  expect(single0).not.toContain("No child care help");
  expect(single0).toContain("Rent, groceries beyond food aid");
  expect(single0).not.toContain("is bundled");
  expect(single0).not.toContain("the family falls");
  expect(profile("CO", "single-0").questions[0].rows.some(r => r.segments.some(([, , tone]) => tone === "drop"))).toBe(false);
  const coVm = profile("CO");
  expect(coVm.questions[0].rows.every(r => r.marker !== undefined)).toBe(true);
  expect(profile("DC", "single-3").questions[3].rows.every(r => r.strong === true)).toBe(true);
  const coProfile = renderProfileMain(coVm, opts);
  expect(coProfile).not.toMatch(/2026-\d{2}-\d{2}/);
  expect(coProfile).toContain("Net:");
  expect(coProfile).toContain("Net drop/mo");
  expect(coProfile).not.toContain("mostly above the provider cap");
  expect(coProfile).toContain("Once at 40 hours ($32,000 to $56,000, with full-time child care fixed), the monthly change is");
  expect(coProfile).toContain("places-bar-mark");
  expect(coProfile).toContain(bmT("places.careCappedNote"));
  expect(coProfile).not.toContain(bmT("places.careCapNote"));
  const figHtml = coProfile.split("<div class=\"bm-profile-grid\">")[0];
  expect(figHtml.split(bmT("method.assumes"))).toHaveLength(2);
  expect(coProfile).toContain("(also $67k–$72k, adult-only plan)");
  expect(coProfile).toContain("non-refundable Child Tax Credit continues in taxes to $200k");
  expect(coProfile).toContain("Congress and state legislature");
  expect(coProfile).not.toContain("Congress and state legislatures");
  expect(coProfile).toContain("Print state brief");
  expect(coProfile).toContain("Left after rent");
  expect(coProfile).toContain("Working-age single-adult households with 2 children under 18 (any ages)");
  expect(coProfile).toContain("Congress and state law");
  expect(coProfile).toContain("(2× poverty line)");
  expect(coProfile).toContain("Conservative survey-margin bound (from Census percentiles):");
  expect(coProfile).toContain("Statewide participation across all qualifying households");
  expect(coProfile).toContain("34 to 40 hours/week here, adding $225/mo in prorated child care costs");
  expect(coProfile).not.toContain("from part-time to full-time");
  expect(coProfile).not.toContain("adds one $1,000 step");
  // TX Card 7 uses "Federal law (Congress)" for Refundable tax credits and surfaces the non-expansion coverage gap ($5k–$26k) on BOTH Adults' Medicaid and APTC.
  const txWho = renderProfileCard(vm.questions[6], bmT, vm);
  expect(txWho.match(/\(coverage gap \$5k–\$26k\)/g)).toHaveLength(2);
  expect(txWho).toContain("Federal law (Congress)");
  expect(txWho).not.toContain("state legislature");
  // DC single-3 Card 4 surfaces co-occurring SNAP ($67k) and WIC ($107k) drops.
  const dc3Ends = renderProfileCard(profile("DC", "single-3").questions[3]);
  expect(dc3Ends).toContain("+ SNAP ends");
  expect(dc3Ends).toContain("+ WIC ends");
  // Childless Card 4 sorts ascending by cutoff with lowercase mid-sentence credits and accurate Medicaid wording.
  expect(single0).toContain("Instead of a sudden net drop, help phases out or shifts as pay rises");
  expect(single0).toContain("Refundable tax credits end by $20,000, adults' Medicaid ends by $23,000, SNAP ends by $32,000, and Marketplace credits end by $57,000.");
  expect(single0).not.toContain("credits ends");
  expect(single0).not.toContain("200% FPL");
  expect(single0).toContain("SNAP here is modeled with that 2-bedroom rent, which can raise SNAP");
  // Health coverage caption explains unsubsidized Marketplace gaps across single-span, multi-span, 1-child, single-step, dual-earner, and 3-span curves.
  const mn3 = renderProfileMain(profile("MN", "single-3"), opts);
  expect(mn3).toContain("Between $67k and $92k, the Marketplace plan for adults costs less than the federal affordability cap, so premium credits start at $93k when some children leave public coverage and join the plan.");
  expect(coProfile).toContain("Between $67k and $72k, the Marketplace plan for adults costs less than the federal affordability cap, so premium credits return at $73k when children leave public coverage and join the plan.");
  const ca1 = renderProfileMain(profile("CA", "single-1"), opts);
  expect(ca1).toContain("when the child leaves public coverage and joins the plan.");
  const nm2 = renderProfileMain(profile("NM", "single-2"), opts);
  expect(nm2).toMatch(/At \$\d+k, the Marketplace plan for adults costs less than the federal affordability cap/);
  const nm3 = renderProfileMain(profile("NM", "single-3"), opts);
  expect(nm3).toContain("Between $73k and $80k, the Marketplace plan for adults costs less than the federal affordability cap, so premium credits return at $81k when some children leave public coverage and join the plan.");
  expect(nm3).toContain("Between $95k and $100k, the Marketplace plan costs less than the federal affordability cap, so premium credits return at $101k when more children leave public coverage and join the plan.");
  const dcDual3 = renderProfileMain(profile("DC", "married-dual-3"), opts);
  expect(dcDual3).toContain("Between $102k and $110k, the Marketplace plan for adults costs less than the federal affordability cap, so premium credits return at $111k when children leave public coverage and join the plan.");
  // Adult Medicaid exit coinciding with Medicaid->CHIP transfer (PA) or CHIP premium (LA, MO) must NOT trigger "more children".
  for (const [st, fam] of [["PA", "single-2"], ["LA", "single-3"], ["MO", "married-3"]] as const) {
    const html = renderProfileMain(profile(st, fam), opts);
    expect(html, `${st} ${fam}`).toContain("the Marketplace plan for adults costs less than the federal affordability cap");
    expect(html, `${st} ${fam}`).toContain("when children leave public coverage and join the plan.");
    expect(html, `${st} ${fam}`).not.toContain("when more children leave public coverage");
  }
  expect(single0).not.toContain("leave public coverage");
  // Places state brief teaser uses plain "part-time to full-time" phrasing rather than "hours ramp to 40h".
  expect(bmT("places.briefTeaserClimb", { dir: "loss", amount: "1¢", from: "$27k", to: "$56k", ramp: "yes" }))
    .toBe("1¢ lost per extra dollar ($27k–$56k, part-time to full-time)");
});

it("keeps definite articles and ascending order on Spanish childless Card 4 phase-outs", async () => {
  const es = bind((await loadCatalog("es-US")).bm);
  const coEs = renderProfileMain(buildStateProfileViewModel({
    familyId: "single-0", curve: evaluatedStateCurve("CO", "single-0"), monthlyRent: stateDefaults("CO").monthlyRent,
    empirical: stateEmpiricalFor("CO"), rulesMeta, t: es,
  }), { ...opts, t: es });
  expect(coEs).toContain("Los créditos fiscales reembolsables terminan al llegar a $20,000, Medicaid para adultos termina al llegar a $23,000, SNAP termina al llegar a $32,000 y los créditos del Mercado terminan al llegar a $57,000.");
  const caEs = renderProfileMain(buildStateProfileViewModel({
    familyId: "single-0", curve: evaluatedStateCurve("CA", "single-0"), monthlyRent: stateDefaults("CA").monthlyRent,
    empirical: stateEmpiricalFor("CA"), rulesMeta, t: es,
  }), { ...opts, t: es });
  expect(caEs).toContain("los créditos fiscales reembolsables terminan");
  expect(caEs).not.toContain(": Créditos fiscales reembolsables");
});

it("does not emit private query strings or executable links from citations", () => {
  const q = profile("CO").questions[0];
  const html = renderProfileCard({ ...q, citations: [
    { label: 'Source <&>', url: "https://example.org/report" + dirty }, { label: "Other", url: "javascript:alert(1)" },
  ] });
  expect(html).toContain('href="https://example.org/report"');
  expect(html).toContain("Source &lt;&amp;&gt;");
  expect(html).not.toMatch(/secret|hours=|javascript:/);
});
