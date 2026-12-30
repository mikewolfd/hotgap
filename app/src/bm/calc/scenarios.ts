import { HOUSEHOLD_INPUT_FLAGS, IMMIGRATION_STATUSES, PAY_UNITS, type HouseholdFlagName, type HouseholdFlags } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { money, payInUnit, quotedPrice, shortList, unitFigure } from "../../lib/format.js";
import { localProgramName } from "../../lib/names.js";
import type { BmTranslator } from "../model/index.js";

export type Diff = { [K in HouseholdFlagName]?: HouseholdFlags[K] | null };
const names = Object.keys(HOUSEHOLD_INPUT_FLAGS) as HouseholdFlagName[];

export function diffFlags(base: HouseholdFlags, next: HouseholdFlags): Diff {
  return Object.fromEntries(names.filter(key => base[key] !== next[key]).map(key => [key, next[key] ?? null]));
}

export function applyDiff(base: HouseholdFlags, diff: Diff): HouseholdFlags {
  const result = { ...base };
  for (const key of names) {
    const value = diff[key];
    if (value === null || value === false) delete result[key];
    else if (value !== undefined) Object.assign(result, { [key]: value });
  }
  return result;
}

export const sameDiff = (a: Diff, b: Diff) => names.every(key => a[key] === b[key]);

export function statusLabel(status: string, t: BmTranslator = bmT): string {
  return IMMIGRATION_STATUSES.some(id => id === status) ? t("setup.status." + status) : status;
}

const labels: Record<HouseholdFlagName, string> = {
  state: "stateLabel", zip: "zipLabel", county: "q1Title", age: "more.age", married: "adultsLabel",
  "spouse-age": "more.spouseAge", kids: "kidsCountLabel", "kids-disabled": "more.childDisabled",
  disabled: "more.youDisabled", "spouse-disabled": "more.spouseDisabled", rent: "rentBillLabel",
  childcare: "childcareBillLabel", pay: "payAmountLabel", earnings: "payAmountLabel", unit: "payUnitLabel",
  hours: "hoursLabel", "heavy-hours": "heavyHoursLabel", "spouse-earnings": "more.spousePay",
  "spouse-pay": "spousePayLabel", "spouse-unit": "spouseUnitLabel", "spouse-hours": "spouseHoursLabel",
  ssdi: "more.ssdi", "child-support": "more.childSupport", unemployment: "more.unemployment",
  "head-start": "more.headStart", housing: "helpHousing", "childcare-subsidy": "helpChildcare",
  "energy-assistance": "more.energyAssistance", "heat-in-rent": "more.heatInRent", "self-employed": "more.selfEmployed",
  savings: "more.savings", status: "more.youStatus", "spouse-status": "more.spouseStatus",
  "years-in-us": "more.yearsInUs", "spouse-years-in-us": "more.yearsInUs", "no-snap": "helpSnap",
  "no-tanf": "helpTanf", "no-medicaid": "helpMedicaid", "no-wic": "helpWic", "employer-coverage": "more.employerCoverage",
  "employer-plan-cost": "more.planCost",
  "medicare-stop": "q3Title", "continue-anyway": "stop.continueAnyway", "ccdf-enrolled": "more.ccdfEnrolled",
};
const inverted = new Set(["no-snap", "no-tanf", "no-medicaid", "no-wic"]);
const monthly = new Set(["rent", "childcare", "ssdi", "child-support", "unemployment"]);
const unitOf = (f: HouseholdFlags, key: "unit" | "spouse-unit" = "unit") => PAY_UNITS.find(unit => unit === f[key]) ?? "hour";

function label(key: HouseholdFlagName, flags: HouseholdFlags, t: BmTranslator, num = 1): string {
  if (key === "continue-anyway") return t(labels[key]);
  const program = key === "childcare-subsidy" ? "childcare" : inverted.has(key) && key !== "no-wic" ? key.slice(3) : null;
  return t("setup." + labels[key], program ? { name: localProgramName(flags.state ?? "US", program) }
    : key === "kids-disabled" ? { num } : undefined);
}

// Show the entered pay and schedule once, without repeating the derived annual total.
function changedInputs(diff: Diff) {
  const hasSpouseInputs = diff["spouse-pay"] !== undefined || diff["spouse-unit"] !== undefined || diff["spouse-hours"] !== undefined;
  return names.filter(key => diff[key] !== undefined && !(key === "spouse-earnings" && hasSpouseInputs));
}

export function whatIfTag(diff: Diff, flags: HouseholdFlags, t = bmT): string {
  const moved = diff.state ?? diff.zip;
  if (moved) return moved.toUpperCase();
  const [key] = changedInputs(diff);
  if (!key) return "";
  if (key === "married") return t(diff.married ? "setup.twoAdults" : "setup.oneAdult");
  if (key === "pay" && diff.pay) return unitFigure(Number(diff.pay), unitOf(flags));
  if (key === "earnings" && diff.earnings) return unitFigure(Number(diff.earnings), "year");
  return label(key, flags, t);
}

export function whatIfLabel(diff: Diff, flags: HouseholdFlags, t = bmT): string {
  const moved = diff.state ?? diff.zip;
  const parts = moved ? [moved.toUpperCase()] : [];
  const yesNo = (yes: boolean) => t(yes ? "setup.yes" : "setup.no");
  for (const key of changedInputs(diff)) {
    const value = diff[key];
    if (moved && (key === "zip" || key === "state")) continue;
    if (key === "spouse-unit" && diff["spouse-pay"]) continue;
    if (key === "married") {
      parts.push(t(value ? "setup.twoAdults" : "setup.oneAdult"));
      continue;
    }
    if (key === "kids-disabled" && diff[key]) {
      diff[key].split(",").forEach((v, i) => parts.push(`${label(key, flags, t, i + 1)}: ${yesNo(v === "1")}`));
      continue;
    }
    let text = String(value);
    if (HOUSEHOLD_INPUT_FLAGS[key].type === "boolean") text = yesNo(inverted.has(key) ? !value : !!value);
    else if (value === null) text = "–";
    else if (key === "pay") text = payInUnit(Number(value), unitOf(flags));
    else if (key === "spouse-pay") text = payInUnit(Number(value), unitOf(flags, "spouse-unit"));
    else if (key === "earnings") text = payInUnit(Number(value), "year");
    else if (key === "employer-plan-cost") text = quotedPrice(Number(value));
    else if (monthly.has(key) || key === "spouse-earnings" || key === "savings") text = money(Number(value));
    else if (key === "kids") text = shortList(text.split(","));
    else if (key === "unit" || key === "spouse-unit") text = t("setup.units." + unitOf(flags, key));
    else if (key === "status" || key === "spouse-status") text = statusLabel(text, t);
    parts.push(`${label(key, flags, t)}: ${text}`);
  }
  return parts.join(", ");
}
