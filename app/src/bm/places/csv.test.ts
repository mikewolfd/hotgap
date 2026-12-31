import { expect, it } from "vitest";
import { loadSummary, STATE_CODES } from "@hotgap/core";
import { buildStoryViewModel, evaluatedStateCurve, perMonth, type PlacesBenefit } from "../model/index.js";
import { CSV_HEADER, csvField, isoLocalDay, storyCountryCsv, storyCsvFilename, storyStateCsv, sweepCsvFilename, sweepCsvFor, sweepRows } from "./csv.js";
import { careFixture } from "./careFixtures.js";

const summary = loadSummary();
const familyId = "single-2";
function story(selectedCodes: string[], benefit: PlacesBenefit = "all", familyId = "single-2") {
  return buildStoryViewModel({ familyId, selectedCodes, benefit, summaryMeta: summary,
    curves: (selectedCodes.length ? selectedCodes : STATE_CODES).map(code => evaluatedStateCurve(code, familyId)),
    canonicalHref: "https://example.org/places?rent=12345&wage=14&kids=7#secret" });
}

// Parse the emitted records independently, including escaped quotes and embedded line breaks.
function records(text: string) {
  expect(text.startsWith("\uFEFF")).toBe(true);
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text).not.toMatch(/(?<!\r)\n|\r(?!\n)|\u2014|hotgap|rent=|wage=|kids=|secret/i);
  const rows: string[][] = [];
  let cells: string[] = [];
  for (const [, quoted, plain, end] of text.slice(1).matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/g)) {
    cells.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end === "\r\n") { rows.push(cells); cells = []; }
  }
  const [head, ...data] = rows;
  expect(new Set(data.map(row => row.length))).toEqual(new Set([head.length]));
  return data.map(row => Object.fromEntries(head.map((key, i) => [key, row[i]])));
}

it("quotes commas, quotes and either line break, and dates downloads in the reader's time zone", () => {
  expect(csvField(null)).toBe("");
  expect(csvField(0)).toBe("0");
  expect(csvField('a "b", c\r\nd')).toBe('"a ""b"", c\r\nd"');
  expect(csvField("line\nbreak")).toBe('"line\nbreak"');
  expect(csvField("line\rbreak")).toBe('"line\rbreak"');
  expect(isoLocalDay("2026-12-29T01:59:00Z")).toBe("2026-12-28");
  expect(isoLocalDay("2026-12-29")).toBe("2026-12-29");
  expect(sweepCsvFilename("1 adult, 2 children (3 and 7)", "2026-12-29T01:59:00Z")).toBe("benefits-meter-1-adult-2-children-3-and-7-2026-12-28.csv");
});

it("stamps all 51 country rows and exports the plotted raise, including the comma in DC", () => {
  const vm = story([]);
  const rows = records(storyCountryCsv(vm));
  expect(rows).toHaveLength(51);
  expect(storyCsvFilename(vm)).toBe(`benefits-meter-every-state-${vm.provenance.rulesDate}.csv`);
  for (const [i, row] of rows.entries()) {
    const s = vm.allStates[i], r = vm.raise.rows.find(r => r.code === s.code)!;
    expect(row).toMatchObject({ state: s.name, county: s.countyName, family_id: familyId, rules_date: vm.provenance.rulesDate,
      model_version: summary.model!.version, ccdf_model_status: s.ccdfModelStatus, source: "The Benefits Meter / PolicyEngine",
      kept_a_month_at_40000: String(r.beforeMonthly), kept_a_month_at_60000: String(r.afterMonthly) });
    expect(row.family).toContain("3 and 7");
    expect(row.assumes).toMatch(/child care/);
  }
  expect(rows.find(r => r.state_code === "DC")?.state).toBe("Washington, DC");
});

it("exports each subsidy share against the actual bill and carries the rule into the download", () => {
  const vm = buildStoryViewModel({ familyId, selectedCodes: ["DC", "TX"], benefit: "childcare",
    curves: [careFixture("DC"), careFixture("TX")], summaryMeta: summary, canonicalHref: "/places" });
  const rows = records(storyStateCsv(vm)).filter(r => r.yearly_pay === "40000");
  expect(rows[0]).toMatchObject({ state_code: "DC", child_care_bill_a_month: "1000", share_of_bill_covered: "0.9" });
  expect(rows[1]).toMatchObject({ state_code: "TX", child_care_bill_a_month: "2000", share_of_bill_covered: "0.45" });
  expect(rows[0].assumes).toMatch(/only the District copay.*full market rate.*waiting list/);
  expect(rows[1].assumes).toMatch(/no health plan through work.*11 places.*other 40 states.*Many counties have waiting lists/);
});

it.each([["AK"], ["CO", "TX"], ["AK", "HI"]].map(codes => ({ codes })))("exports every evaluated pay step for $codes", ({ codes }) => {
  const vm = story(codes);
  const rows = records(storyStateCsv(vm));
  expect(rows.map(r => [r.state, +r.yearly_pay, +r.kept_a_month, +r.childcare_a_month, +r.childcare_bill_a_month]))
    .toEqual(vm.shown.flatMap(s => s.points.map(p => [s.name, p.earnings, perMonth(p.netIncome),
      perMonth(p.programs.childcare ?? 0), perMonth(-(p.childcareBill ?? 0)) || 0])));
  expect(rows.every(r => r.assumes && r.family && r.rules_date && r.model_version && r.ccdf_model_status)).toBe(true);
  if (codes.length === 1) expect(rows).toHaveLength(176);
  if (codes[0] === "CO") expect(storyCsvFilename(vm)).toBe(`benefits-meter-colorado-and-texas-${vm.provenance.rulesDate}.csv`);
});

it("preserves all 49 positions, signed cents, provenance, suppressed blanks and measured zeros", () => {
  const expected = [
    "state,state_name,archetype_id,archetype,biggest_one_step_loss,biggest_loss_at,biggest_loss_programs,danger_zone_width,leap,safe_exit",
    "cliff_count,deferred_cliff_count,leap_is_lower_bound,no_cliff_found,comparable,figures,unmodeled_programs,corrections_applied",
    "childcare_subsidy_footing,liheap_limit,liheap_served_share,county_name,county_fips,rent_vintage,county_vintage,childcare_price_vintage",
    "policy_year,sweep_generated,model_label,model_endpoint,model_version,source,keep_rate_cents,road_lo,road_hi,road_cliff_count",
    "road_worst_drop,road_worst_at,road_worst_programs,road_worst_position,biggest_loss_position,safe_exit_position,families_below_road_top",
    "keep_rate_to_line_cents,net_at_road_lo,net_at_road_hi,keep_rate_wide_cents,road_wide_hi,deepest_fall",
  ].join(",");
  expect(CSV_HEADER).toHaveLength(49);
  expect(CSV_HEADER.join(",")).toBe(expected);
  const inputs = sweepRows(summary, "single-3", ["DC", "ME", "CO", "HI"]);
  const label = 'One adult, "three" children';
  const csv = sweepCsvFor(summary, "single-3", label, inputs);
  expect(csv.split("\r\n")[0]).toBe("\uFEFF" + expected);
  const [dc, me, co, hi] = records(csv);
  for (const row of [dc, me]) {
    expect(row).toMatchObject({ road_worst_position: "", biggest_loss_position: "", safe_exit_position: "", families_below_road_top: "" });
  }
  expect(hi.liheap_served_share).toBe("");
  expect(co).toMatchObject({ state: "CO", archetype: label, county_fips: "08041", source: "The Benefits Meter/PolicyEngine",
    keep_rate_cents: String(Math.round(inputs[2].m.keepRate! * 100)), sweep_generated: summary.generated, model_version: summary.model!.version });
  const [none] = records(sweepCsvFor(summary, familyId, label, [{ ...inputs[2], m: { ...inputs[2].m, cliffCount: 0, deepestFall: 0 } }]));
  expect(none).toMatchObject({ biggest_one_step_loss: "", biggest_loss_at: "", leap: "", danger_zone_width: "", safe_exit: "",
    safe_exit_position: "", biggest_loss_position: "", cliff_count: "0", no_cliff_found: "true", deepest_fall: "0" });
});

it("keeps the combined column layout without assigning care limits to childless families", () => {
  const recordsWithoutCare = records(storyStateCsv(story(["NC", "WV"], "all", "single-0")));
  expect(recordsWithoutCare.every(row => row.benefit === "all" && row.ccdf_model_status === "")).toBe(true);
  expect(recordsWithoutCare[0].assumes).not.toMatch(/child care|entry limit/i);
});

it("exports only yearly pay and coverage indicators for Medicaid, including gaps and restarts", () => {
  const country = records(storyCountryCsv(story([], "medicaid")));
  expect(country).toHaveLength(51);
  expect(country.find(r => r.state_code === "TX")).toMatchObject({ benefit: "medicaid", medicaid_expansion: "false",
    adult_medicaid_pay_bands: "0-4000", child_medicaid_or_chip_pay_bands: "0-56000", adult_coverage_gap_pay_bands: "5000-26000" });
  expect(country.find(r => r.state_code === "NY")?.basic_health_program_pay_bands).toBe("38000-54000");
  const vm = story(["TX", "CO"], "medicaid");
  const text = storyStateCsv(vm);
  expect(text).not.toMatch(/ccdf|child care|kept_a_month|income_tax|monthly|net_income/i);
  const rows = records(text);
  expect(rows).toHaveLength(vm.shown.reduce((n, s) => n + s.points.length, 0));
  expect(rows[5]).toMatchObject({ yearly_pay: "5000", adult_medicaid: "false", child_medicaid_or_chip: "true", adult_coverage_gap: "true" });
  expect(rows[27].adult_coverage_gap).toBe("false");
});

it("uses the last pay with help in both country downloads, matching the child care map", () => {
  const vm = story([], "childcare");
  const combined = records(storyCountryCsv(story([])));
  const care = records(storyCountryCsv(vm));
  for (const s of vm.allStates) {
    const last = String(s.points.filter(p => p.programs.childcare > 0).at(-1)!.earnings);
    expect(combined.find(row => row.state_code === s.code)?.last_yearly_pay_with_child_care_help).toBe(last);
    expect(care.find(row => row.state_code === s.code)?.last_pay_with_help).toBe(last);
  }
});

it("exports monthly and annual program data with benefit-specific components at every pay", () => {
  for (const benefit of ["snap", "childcare", "aca", "credits"] as const) {
    const vm = story(["CO", "NC"], benefit);
    expect(storyCsvFilename(vm)).toContain("-" + benefit + "-");
    const data = records(storyStateCsv(vm));
    const summary = records(storyCountryCsv(story([], benefit)));
    expect(summary).toHaveLength(51);
    const row = summary.find(r => r.state_code === "CO")!;
    expect(row.benefit).toBe(benefit);
    expect(data.map(r => +r[benefit + "_monthly_average"])).toEqual(vm.shown.flatMap(s => s.series!.annual.map(perMonth)));
    expect(data.some(r => r.kept_a_month)).toBe(false);
    if (benefit !== "childcare") expect(row).not.toHaveProperty("ccdf_model_status");
    if (benefit === "aca") {
      expect(row.pay_bands_with_help).toBe("38000-67000 | 73000-106000");
      expect(row.family_premium_a_month).toBe("60");
      for (const code of ["NY", "DC", "MN", "OR"]) {
        expect(summary.find(r => r.state_code === code)).toMatchObject({
          yearly_pay: "40000", aca_monthly_average: "0", basic_health_program: "true", adult_coverage_gap: "false",
        });
      }
      expect(+data[40].state_premium_help_a_month).toBeGreaterThan(0);
    }
    if (benefit === "credits") expect(+data[40].federal_refundable_yearly).toBe(Math.round(vm.shown[0].points[40].taxes!.federalRefundableCredits));
    if (benefit === "snap") expect(row.gross_screen_pct_federal_poverty_line).toBe("200");
    if (benefit === "childcare") expect(data[40].share_of_bill_covered).toBe(String(vm.shown[0].help.covered[40]));
  }
});
