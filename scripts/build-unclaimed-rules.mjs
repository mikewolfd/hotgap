// Run from the worktree with Node 22.18+. No network or full simulation needed.
// Read the dated model inputs, including midyear amendments, as of the review.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { STATE_CODES } from "../core/src/states.ts";

const repo = process.env.POLICYENGINE_US_DIR ?? "/Users/mikewolfd/Work/policyengine-us";
const version = "2.294.0";
const verifiedOn = "2026-12-29";
const extract = String.raw`
from datetime import date
from importlib.metadata import version
from pathlib import Path
import json, math, sys, tomllib, yaml

expected, as_of, *states = sys.argv[1:]
if (version("policyengine-us") != expected or
    tomllib.loads(Path("pyproject.toml").read_text())["project"]["version"] != expected):
    raise ValueError("Expected policyengine-us " + expected + " in both checkout and venv")

root = Path("policyengine_us/parameters/gov")
def read(path):
    return yaml.safe_load((root / (path + ".yaml")).read_text())

def value(series):
    latest = max(d for d in series if d <= date.fromisoformat(as_of))
    item = series[latest]
    return item["value"] if isinstance(item, dict) else item

def percent(fraction):
    if not math.isfinite(fraction) or fraction <= 0:
        raise ValueError(f"Invalid poverty ratio: {fraction}")
    return round(100 * fraction, 6)

# SNAP's categorical route is modeled as a noncash TANF benefit.
bbce = "hhs/tanf/non_cash/"
gross = read(bbce + "income_limit/gross")
assets = read(bbce + "asset_limit")
regular = value(read("usda/snap/income/limit/gross")["values"])
adult = read("hhs/medicaid/eligibility/categories/adult/income_limit")
parent = read("hhs/medicaid/eligibility/categories/parent/income_limit")
fpg = read("hhs/fpg")
base = value(fpg["first_person"]["CONTIGUOUS_US"])
increment = value(fpg["additional_person"]["CONTIGUOUS_US"])
disregard = value(read("hhs/medicaid/eligibility/categories/parent/fpl_disregard")["values"])

# These non-expansion states override the national parent ratio with a
# household-size schedule in medicaid_parent_income_limit.py. The caller
# supplies the dollar guideline, so key by that exact amount, not an
# inferred or rounded family size. Only include sizes in the source tables.
agencies = {"FL": "dcf", "GA": "dch", "MS": "dom", "TX": "hhs", "WY": "health"}
def parent_schedule(state):
    path = f"states/{state.lower()}/{agencies[state]}/medicaid/parent/"
    amounts = read(path + "income_limit")["amount"]
    if state == "GA":
        amounts = {value(b["threshold"]): b["amount"] for b in amounts["brackets"]}
    if state == "TX":
        two_parents = read(path + "two_parent_income_limit")["amount"]
    limits = {}
    for size in sorted(k for k in amounts if isinstance(k, int) and k >= 2):
        guideline = base + (size - 1) * increment
        monthly = value(amounts[size])
        if state == "TX" and size >= 3:
            # Without marital status, only screen above both possible limits.
            monthly = max(monthly, value(two_parents[size]))
        # Mississippi publishes the amount with the disregard already included.
        if state != "MS":
            monthly += guideline * disregard / 12
        limits[guideline] = math.ceil(round(monthly, 4)) * 12
    return limits

result = {}
for state in states:
    limit = value(gross[state])
    has_bbce = limit != -math.inf
    # Some nonparticipating states have no asset parameter at all.
    asset = value(assets[state]) if has_bbce else None
    if has_bbce and not asset > 0:
        raise ValueError(f"Invalid BBCE asset limit for {state}")
    adult_limit = value(adult[state])
    result[state] = {
        "snapBbce": has_bbce,
        "snapGrossLimitPctFpl": percent(limit if has_bbce else regular),
        "snapAssetTestWaived": asset == math.inf,
        # Wisconsin's 100% pathway does not constitute ACA expansion.
        "medicaidExpansion": adult_limit >= 1.38,
        "adultMedicaidLimitPctFpl": None if adult_limit == -math.inf else percent(adult_limit),
        "parentMedicaidLimitPctFpl": percent(value(parent[state])),
    }
    if state in agencies:
        result[state]["parentAnnualLimitByFpl"] = parent_schedule(state)
    if state == "NY":
        # The context lacks an earned-income split and actual care expenses.
        # Keep all three limits and screen only above the highest possible one.
        for kind, key in [("earned_income", "snapEarnedLimitPctFpl"),
                          ("dependent_care", "snapCareLimitPctFpl")]:
            result[state][key] = percent(value(read(bbce + "income_limit/ny/" + kind)["values"]))
print(json.dumps(result, allow_nan=False))
`;
const extracted = JSON.parse(execFileSync(join(repo, ".venv/bin/python"),
  ["-B", "-c", extract, version, verifiedOn, ...STATE_CODES], { cwd: repo, encoding: "utf8" }));

const states = {};
for (const state of STATE_CODES) {
  states[state] = {
    ...extracted[state],
    housingRationed: true,
    childcareRationed: true,
    // Wave 1 audit of 2.294.0. These are model gaps, not state eligibility rules.
    ccdfModelStatus: state === "NC" || state === "WV" ? "entry_only_model_gap" : "no_known_entry_gap",
    sourceUrl: "https://www.fna.usda.gov/snap/broad-based-categorical-eligibility",
    verifiedOn,
  };
}
const table = {
  model: { name: "policyengine-us", version, asOf: verifiedOn },
  sources: {
    medicaid: "https://www.medicaid.gov/medicaid/program-information/medicaid-and-chip-enrollment-data/report-highlights",
    georgiaPathways: "https://pathways.georgia.gov/eligibility",
    snapRegular: "https://www.ecfr.gov/current/title-7/section-273.9",
    housing: "https://www.hud.gov/helping-americans/housing-choice-vouchers-tenants/",
    childcare: "https://www.gao.gov/assets/gao-25-107754.pdf#page=15",
  },
  states,
};
writeFileSync(new URL("../core/data/unclaimed-rules.json", import.meta.url), JSON.stringify(table, null, 2) + "\n");
console.log(`Wrote ${STATE_CODES.length} jurisdictions from policyengine-us ${version} as of ${verifiedOn}`);
