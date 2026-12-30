// ZIP -> county FIPS from the committed Census ZCTA→county crosswalk
// (data/zip5-county.json, built by scripts/build-zip-county.mjs). County
// sharpens PolicyEngine's ACA rating-area premium; null means "state only",
// which is exactly the pre-county behavior. County FIPS -> name is the
// companion table, covering both the 2020 counties and Connecticut's
// planning regions used in the 2024 population estimates.
import { readData } from "./data.js";
import { FIPS_TO_USPS } from "./states.js";

// For each 2022 planning region, the 2020 county with the most land in it.
// Sum AREALAND_PART by the first five digits of GEOID_COUSUB_22 and
// GEOID_BLKGRP_20 in the Census Connecticut relationship file:
// https://www2.census.gov/geo/docs/maps-data/data/rel2022/acs22_cousub22_blkgrp20_st09.txt
// Regions can span counties. Keep a ZIP's actual 2020 county when known.
export const CT_PLANNING_REGION_TO_LEGACY_COUNTY: Readonly<Record<string, string>> = Object.freeze({
  "09110": "09003", // Capitol → Hartford
  "09120": "09001", // Greater Bridgeport → Fairfield
  "09130": "09007", // Lower Connecticut River Valley → Middlesex
  "09140": "09009", // Naugatuck Valley → New Haven
  "09150": "09015", // Northeastern Connecticut → Windham
  "09160": "09005", // Northwest Hills → Litchfield
  "09170": "09009", // South Central Connecticut → New Haven
  "09180": "09011", // Southeastern Connecticut → New London
  "09190": "09001", // Western Connecticut → Fairfield
});

/** Use a legacy county for PolicyEngine and DOL childcare lookups. Display names use the original FIPS. */
export function ctRegionToLegacyCounty(fips: string): string {
  return Object.hasOwn(CT_PLANNING_REGION_TO_LEGACY_COUNTY, fips) ? CT_PLANNING_REGION_TO_LEGACY_COUNTY[fips] : fips;
}

/** True for Connecticut's 8 abolished 2020 counties (09001–09015), superseded by 9 planning regions in 2022. */
export function isLegacyCtCounty(fips: string): boolean {
  return fips.startsWith("090");
}

/**
 * County FIPS for a 5-digit ZIP, or null. When `state` is given, a county
 * whose FIPS prefix says it lies in a different state is dropped: a few
 * border ZCTAs straddle a state line, and the ZIP's own state must win.
 */
export function zipToCounty(zip: string, state?: string): string | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const county = readData<Record<string, string>>("zip5-county.json")?.[zip] ?? null;
  if (county === null) return null;
  return state === undefined || FIPS_TO_USPS[county.slice(0, 2)] === state ? county : null;
}

/** The county's name as the Census gazetteer gives it ("El Paso County", "Orleans Parish"), or null when the table has none. */
export function countyName(fips: string): string | null {
  return readData<Record<string, string>>("county-names.json")?.[fips] ?? null;
}
