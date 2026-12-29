// Run with Node 22.18+ from any directory. The published tables below are pinned
// so a rebuild needs only the checkout. Refresh by state name (DC is District of
// Columbia), retaining the year, units and footnotes for each series.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { REACH_PERCENTILES, reachPercentile } from "../core/src/reach.ts";
import { STATE_CODES } from "../core/src/states.ts";

const dataDir = new URL("../core/data/", import.meta.url);
const reach = JSON.parse(readFileSync(new URL("reach.json", dataDir), "utf8"));
const verifiedOn = "2026-12-29";

const irs = {
  vintage: "TY2023",
  sourceName: "IRS, EITC participation rate by state",
  sourceUrl: "https://www.irs.gov/tax-professionals/eitc-central/eitc-participation-rate-by-state",
  verifiedOn,
};
const usda = {
  vintage: "FY2022",
  sourceName: "USDA Food and Nutrition Service, SNAP participation rates, tables III.1 and III.3",
  sourceUrl: "https://www.fns.usda.gov/sites/default/files/resource-files/ear-SNAP-Participation-Rates-2022.pdf",
  verifiedOn,
};

// Percentages: IRS state table, TY2023 column (ACS), then USDA FY2022
// participation estimate and both limits of its approximate 90% interval.
// Cross-checked against page 4 of USDA's Reaching Those in Need, FY2022.
// US is the published national row of each table, never a mean of state rates.
const rates = {
  AL: [81.5, 90, 84, 96],
  AK: [78.0, 73, 66, 79],
  AZ: [79.9, 77, 72, 83],
  AR: [82.7, 59, 54, 63],
  CA: [78.3, 81, 77, 85],
  CO: [82.4, 100, 93, 100],
  CT: [81.4, 98, 92, 100],
  DE: [78.1, 91, 85, 98],
  DC: [77.3, 100, 90, 100],
  FL: [83.2, 81, 76, 85],
  GA: [81.9, 92, 86, 98],
  HI: [85.6, 81, 73, 88],
  ID: [82.5, 73, 68, 78],
  IL: [83.2, 100, 93, 100],
  IN: [84.6, 89, 83, 95],
  IA: [84.3, 98, 91, 100],
  KS: [82.6, 79, 72, 86],
  KY: [84.3, 75, 69, 81],
  LA: [82.0, 99, 93, 100],
  ME: [81.6, 94, 87, 100],
  MD: [81.9, 85, 77, 93],
  MA: [81.2, 100, 92, 100],
  MI: [82.9, 100, 94, 100],
  MN: [85.0, 93, 86, 100],
  MS: [85.2, 74, 69, 78],
  MO: [81.5, 92, 85, 99],
  MT: [80.1, 75, 69, 81],
  NE: [82.1, 93, 86, 100],
  NV: [80.7, 98, 92, 100],
  NH: [84.1, 82, 75, 90],
  NJ: [82.8, 91, 85, 98],
  NM: [82.8, 100, 90, 100],
  NY: [84.8, 91, 86, 96],
  NC: [81.3, 95, 89, 100],
  ND: [77.8, 81, 75, 88],
  OH: [83.8, 99, 92, 100],
  OK: [78.8, 98, 92, 100],
  OR: [81.0, 100, 92, 100],
  PA: [86.0, 100, 93, 100],
  RI: [87.8, 100, 93, 100],
  SC: [83.6, 76, 70, 82],
  SD: [87.2, 84, 76, 92],
  TN: [82.6, 84, 78, 90],
  TX: [81.4, 74, 70, 77],
  UT: [79.7, 76, 70, 82],
  VT: [86.8, 99, 92, 100],
  VA: [82.5, 83, 77, 90],
  WA: [80.1, 100, 93, 100],
  WV: [83.9, 98, 92, 100],
  WI: [83.3, 100, 92, 100],
  WY: [82.7, 63, 55, 70],
  US: [82.2, 88, 86, 89],
};

function participation(code) {
  const [eitc, snap, low, high] = rates[code];
  assert(eitc > 0 && eitc <= 100 && 0 <= low && low <= snap && snap <= high && high <= 100, code);
  return {
    eitcParticipation: {
      status: "known", value: eitc, ...irs,
      note: "Percent of eligible taxpayers receiving the credit. The 2023 American Community Survey uses experimental weights that limit comparisons across years.",
    },
    snapTakeUp: {
      status: "known", value: snap, confidenceInterval90: [low, high], ...usda,
      note: "Estimated percent of eligible people receiving food assistance. USDA caps estimates at 100%, so 100% does not establish that everyone participated.",
    },
  };
}

// Classification of the December 2026 income tests in policyengine-us 2.294.0.
// These are model capabilities, independent of the version in summary.json.
// Review the linked state formulas when changing this revision or policy month.
const revision = "870b8f2726f849f1392ed7687770e2c51b665bf6";
const model = {
  AK: ["single_limit", "ak/dpa/ccap/income/ak_ccap_income_eligible.py"],
  AL: ["dual_threshold", "al/dhr/ccsp/eligibility/al_ccsp_income_eligible.py"],
  AR: ["single_limit", "ar/ade/oec/sra/eligibility/is_ar_sra_income_eligible.py"],
  AZ: ["dual_threshold", "az/hhs/ccap/income/az_ccap_income_limit.py"],
  CA: ["single_limit", "ca/cdss/child_care/common/ca_child_care_income_eligible.py"],
  CO: ["dual_threshold", "co/ccap/co_ccap_eligible.py"],
  CT: ["dual_threshold", "ct/oec/c4k/eligibility/ct_c4k_income_eligible.py"],
  DC: ["dual_threshold", "dc/dhs/ccsp/eligibility/dc_ccsp_income_eligible.py"],
  DE: ["dual_threshold", "de/dss/poc/eligibility/de_poc_income_eligible.py"],
  FL: ["dual_threshold", "fl/doe/sr/eligibility/is_fl_sr_income_eligible.py"],
  GA: ["dual_threshold", "ga/decal/caps/eligibility/ga_caps_income_eligible.py"],
  HI: ["single_limit", "hi/bessd/ccap/eligibility/hi_ccap_income_eligible.py"],
  IA: ["dual_threshold", "ia/hhs/cca/_minor_parent_application.py"],
  ID: ["dual_threshold", "id/dhw/iccp/eligibility/id_iccp_income_eligible.py"],
  IL: ["dual_threshold", "il/dhs/ccap/eligibility/il_ccap_income_eligible.py"],
  IN: ["dual_threshold", "in/fssa/ccdf/eligibility/in_ccdf_income_eligible.py"],
  KS: ["single_limit", "ks/dcf/ccap/eligibility/ks_ccap_income_eligible.py"],
  KY: ["single_limit", "ky/dcbs/ccap/eligibility/ky_ccap_income_eligible.py"],
  LA: ["single_limit", "la/ldoe/ccap/eligibility/la_ccap_income_eligible.py"],
  MA: ["dual_threshold", "ma/eec/ccfa/eligibility/ma_ccfa_income_eligible.py"],
  MD: ["dual_threshold", "md/msde/ccs/md_ccs_income_eligible.py"],
  ME: ["single_limit", "me/dhhs/ccap/eligibility/me_ccap_income_eligible.py"],
  MI: ["dual_threshold", "mi/mdhhs/ccap/eligibility/mi_ccap_income_eligible.py"],
  MN: ["dual_threshold", "mn/dcyf/ccap/eligibility/mn_ccap_income_eligible.py"],
  MO: ["dual_threshold", "mo/dese/ccs/eligibility/mo_ccs_income_eligible.py"],
  MS: ["single_limit", "ms/dhs/ccpp/eligibility/ms_ccpp_income_eligible.py"],
  MT: ["dual_threshold", "mt/dphhs/ccap/eligibility/mt_ccap_income_eligible.py"],
  NC: ["entry_only_model_gap", "nc/ncdhhs/scca/nc_scca_child_income_eligible.py"],
  ND: ["dual_threshold", "nd/dhs/ccap/eligibility/nd_ccap_income_eligible.py"],
  NE: ["dual_threshold", "ne/dhhs/child_care_subsidy/eligibility/ne_child_care_subsidy_income_eligible.py"],
  NH: ["single_limit", "nh/dhhs/ccap/eligibility/nh_ccap_income_eligible.py"],
  NJ: ["dual_threshold", "nj/njdhs/ccap/eligibility/nj_ccap_income_eligible.py"],
  NM: ["single_limit", "nm/ececd/ccap/eligibility/nm_ccap_income_eligible.py"],
  NV: ["dual_threshold", "nv/dwss/ccdp/eligibility/nv_ccdp_income_eligible.py"],
  NY: ["single_limit", "ny/ocfs/ccap/ny_ccap_income_eligible.py"],
  OH: ["dual_threshold", "oh/dcy/ccap/eligibility/oh_ccap_income_eligible.py"],
  OK: ["dual_threshold", "ok/dhs/ccs/eligibility/ok_ccs_income_eligible.py"],
  OR: ["dual_threshold", "or/delc/erdc/eligibility/or_erdc_income_eligible.py"],
  PA: ["dual_threshold", "pa/dhs/ccw/eligibility/pa_ccw_income_eligible.py"],
  RI: ["dual_threshold", "ri/dhs/ccap/eligibility/ri_ccap_income_eligible.py"],
  SC: ["dual_threshold", "sc/dss/ccap/eligibility/sc_ccap_income_eligible.py"],
  SD: ["dual_threshold", "sd/dss/cca/eligibility/sd_cca_income_eligible.py"],
  TN: ["dual_threshold", "tn/dhs/ccap/eligibility/tn_ccap_income_eligible.py"],
  TX: ["single_limit", "tx/twc/ccs/eligibility/tx_ccs_income_eligible.py"],
  UT: ["dual_threshold", "ut/dwf/ccap/eligibility/ut_ccap_income_eligible.py"],
  VA: ["dual_threshold", "va/dss/ccsp/eligibility/va_ccsp_income_eligible.py"],
  VT: ["single_limit", "vt/dcf/ccfap/eligibility/vt_ccfap_income_eligible.py"],
  WA: ["dual_threshold", "wa/dcyf/wccc/eligibility/wa_wccc_smi_rate.py"],
  WI: ["dual_threshold", "wi/dcf/shares/eligibility/wi_shares_income_eligible.py"],
  WV: ["entry_only_model_gap", "wv/dhhr/ccap/eligibility/wv_ccap_income_eligible.py"],
  WY: ["dual_threshold", "wy/dfs/ccap/eligibility/wy_ccap_income_eligible.py"],
};

function childcareModel(state) {
  const [ccdfModelStatus, path] = model[state];
  const notes = {
    dual_threshold: "The model distinguishes the income test for new applicants from the test for families continuing care.",
    single_limit: "The model uses the same income rule for new applicants and families continuing care.",
    entry_only_model_gap: "The model checks entry only. It cannot tell when a family already receiving help will lose it.",
  };
  return {
    ccdfModelStatus,
    ccdfModelEvidence: {
      status: ccdfModelStatus === "entry_only_model_gap" ? "partial" : "known",
      vintage: "2026-12",
      sourceName: "PolicyEngine US 2.294.0, child care income eligibility",
      sourceUrl: `https://github.com/PolicyEngine/policyengine-us/blob/${revision}/policyengine_us/variables/gov/states/${path}`,
      verifiedOn,
      // One common treatment in 2026. Historical entry and continuation caps are disabled.
      note: state === "NM"
        ? "Since November 2025, the model has applied no income limit to new or continuing families."
        : notes[ccdfModelStatus],
    },
  };
}

function missing(note) {
  return { status: "not_yet", value: null, vintage: null, sourceName: null, sourceUrl: null, note };
}

// Only the measures cited in design/state-profile/profile.mjs. Questions 4,
// 7, 8 and 10 of the hearing distinguish children, families and fiscal years.
function childcareEvidence(state) {
  if (state !== "CO") {
    return {
      ccdfTakeUp: missing("We have not verified how many eligible children receive child care assistance here."),
      ccdfWaitlist: missing("We have not verified how many children face a waiting list or an enrollment freeze here."),
      ccdfWaitlistCost: missing("We have not verified the cost of serving those children here."),
    };
  }
  const hearing = {
    sourceName: "Colorado Department of Early Childhood, December 3, 2026 budget hearing",
    sourceUrl: "https://content.leg.colorado.gov/sites/default/files/FY2027-28_earhrg_0.pdf",
    verifiedOn,
  };
  const childrenServed = 20_099;
  const incomeEligibleChildren = 230_466;
  return {
    ccdfTakeUp: {
      status: "partial", value: 100 * (childrenServed / incomeEligibleChildren),
      childrenServed, incomeEligibleChildren, vintage: "FY2025-26", ...hearing,
      note: "Children served by the Colorado Child Care Assistance Program (CCCAP) as a percent of children meeting its income test. The denominator includes children whose families may not need care or meet other requirements.",
    },
    ccdfWaitlist: {
      status: "known", value: 14_517, vintage: "2026-11-01", ...hearing,
      note: "Children on a CCCAP waiting list or affected by an enrollment freeze. Families affected by a freeze still need to establish eligibility.",
    },
    ccdfWaitlistCost: {
      status: "partial", value: 117_000_000, vintage: "FY2026-27", ...hearing,
      note: "Approximate cost in dollars to serve all children waiting or affected by freezes, rounded to the nearest million. Actual enrollment could be lower.",
    },
  };
}

const pums = {
  "2024-1yr": reach.source.pums1yr,
  "2020-2024-5yr": reach.source.pums5yr,
};
const census = "U.S. Census Bureau, American Community Survey public use microdata";
const pumsRoot = new URL("../", reach.source.pums1yr).href;
const median = REACH_PERCENTILES.indexOf(50);

function summarize(cell) {
  if (cell === null) {
    return {
      status: "suppressed", vintage: null, sourceName: census, sourceUrl: pumsRoot,
      households: null, n: null, medianEarnings: null, medianMoe90: null, medianBounds90: null, seZero: null,
    };
  }
  const { households, n, vintage, ladder, moe, seZero = false } = cell;
  assert(pums[vintage] && households > 0 && n > 0);
  assert(ladder.length === REACH_PERCENTILES.length && moe.length === ladder.length);
  const earnings = ladder[median];
  const margin = moe[median];
  assert(earnings > 0 && margin >= 0);
  return {
    status: margin === 0 ? "partial" : "known",
    vintage, sourceName: census, sourceUrl: pums[vintage],
    households, n, medianEarnings: earnings, medianMoe90: margin,
    medianBounds90: margin === 0 ? null : [earnings - margin, earnings + margin],
    seZero,
  };
}

function belowTwicePoverty(state, cell) {
  // The profile uses the current three-person guideline. The marketplace
  // uses an earlier table. HHS publishes exact 200% amounts on pages 1, 3 and 5.
  const threshold = {
    status: "known", value: { AK: 68_300, HI: 62_840 }[state] ?? 54_640,
    vintage: "2026", sourceName: "HHS, 200% of the annual poverty guideline for three people",
    sourceUrl: "https://aspe.hhs.gov/sites/default/files/documents/b1bfa16b20ae9b89d525bc35de7c1643/detailed-guidelines-2026.pdf",
    verifiedOn,
  };
  const basis = { derivedFrom: "reach.json", threshold };
  if (cell === null) {
    return { ...missing("The earnings distribution for this group is suppressed."), ...basis, sensitivityRange: null };
  }
  const { ladder, moe, vintage } = cell;
  // Invert only the published points whose margins lie wholly on one side.
  // Independently shifted ladders need not be monotone. Zero variance gives
  // no usable margin, and 0 and 100 are the natural limits of a share.
  let low = 0;
  let high = 100;
  for (const [i, percentile] of REACH_PERCENTILES.entries()) {
    if (moe[i] === 0) continue;
    if (ladder[i] + moe[i] < threshold.value) low = percentile;
    if (ladder[i] - moe[i] >= threshold.value) high = Math.min(high, percentile);
  }
  const value = reachPercentile(ladder, threshold.value);
  assert(low <= value && value <= high, state);
  return {
    status: "partial", value, ...basis, vintage, sourceName: census, sourceUrl: pums[vintage],
    sensitivityRange: [low, high],
    note: "Estimated percent below the earnings threshold, interpolated between survey percentiles. The range shows how earnings margins affect the estimate. A confidence interval for the share would require the underlying survey records.",
  };
}

function summarizeState(state) {
  const raw = reach.states[state];
  assert.deepEqual(Object.keys(raw).sort(), archetypes, state);
  const cells = Object.fromEntries(Object.entries(raw).map(([id, cell]) => [id, summarize(cell)]));
  const suppressedCells = Object.keys(raw).filter(id => raw[id] === null);
  const published = Object.values(raw).filter(cell => cell !== null);
  const vintages = [...new Set(published.map(cell => cell.vintage))].sort();
  assert(published.length > 0, state);
  return {
    cells, suppressedCells,
    totalWorkingAgeHouseholds: {
      status: suppressedCells.length || vintages.length > 1 ? "partial" : "known",
      value: published.reduce((sum, cell) => sum + cell.households, 0),
      vintage: vintages.join(" + "), sourceName: census,
      sourceUrl: vintages.length === 1 ? pums[vintages[0]] : pumsRoot,
    },
    single2Below200Fpl: belowTwicePoverty(state, raw["single-2"]),
  };
}

const archetypes = Object.keys(reach.states.AL).sort();
assert.equal(archetypes.length, 11);
assert.equal(reach.year, "2026");
assert.deepEqual(reach.percentiles, REACH_PERCENTILES);
assert.deepEqual(Object.keys(reach.states).sort(), [...STATE_CODES].sort());

const file = {
  national: {
    ...participation("US"),
    eitcReportedCps: {
      ...irs, status: "known", value: 79.7,
      note: "IRS footnote 3 reports this national percentage from the Current Population Survey. Use the American Community Survey national row for state comparisons.",
    },
  },
  reachMethod: {
    basis: reach.basis,
    cellDefinition: reach.cellDefinition,
    households: "Sum of weighted households with a householder aged 18 to 64 across published cells. Suppressed groups are excluded. Some sums combine survey periods. These counts do not measure benefit receipt or losses.",
    suppression: "A group needs at least 30 survey households, positive median earnings and a 90% margin of error no greater than half the median. A suppressed group has no publishable estimate.",
    uncertainty: "The 90% earnings margin uses 80 replicate weights. A zero margin means uncertainty is unmeasured. The seZero flag covers any interior percentile, including ones other than the median.",
    single2Below200Fpl: "Linear interpolation on the single-2 earnings ladder at twice the three-person guideline. The range runs from the last percentile wholly below to the first wholly at or above it after applying each earnings margin. Points with zero margins are skipped.",
  },
  states: Object.fromEntries(STATE_CODES.map(state => [state, {
    state,
    ...participation(state),
    ...childcareEvidence(state),
    basicNeedsBudget: missing("We have not verified a basic-needs budget for this household here."),
    ...childcareModel(state),
    reach: summarizeState(state),
  }])),
};

const json = JSON.stringify(file, null, 2) + "\n";
assert(!json.includes("\u2014"));
writeFileSync(new URL("state-empirical.json", dataDir), json);
console.log(`Built state-empirical.json for ${STATE_CODES.length} jurisdictions.`);
