import { readData } from "./data.js";
import { FIPS_TO_USPS } from "./states.js";

interface Source {
  sourceUrl: string;
  verifiedOn: string;
}

export interface StatePortal extends Source {
  agencyName: string;
  agencySourceUrl?: string;
  url: string;
}

export interface CountyOffice extends Source {
  name: string;
  phone: string | null;
  directoryUrl: string;
}

interface OfficeTable {
  states: Record<string, StatePortal>;
  counties: Record<string, CountyOffice>;
  fallback: Source & { name: "211"; phone: "211"; url: string; note: string };
}

export type LocalOfficeResult = {
  statePortal: StatePortal | null;
  fallback: Pick<OfficeTable["fallback"], "name" | "phone" | "url" | "note">;
} & (
  | { countyVerified: true; countyOffice: CountyOffice }
  | { countyVerified: false; countyOffice: null }
);

/** Accept only full county FIPS codes belonging to the requested state. */
export function localOfficeFor(state: string, countyFips?: string | null): LocalOfficeResult {
  const data = readData<OfficeTable>("local-offices.json");
  if (!data) throw new Error("Missing local-offices.json");
  const code = state.trim().toUpperCase();
  const statePortal = data.states[code] ?? null;
  const { name, phone, url, note } = data.fallback;
  const result = { statePortal, fallback: { name, phone, url, note } };
  const office = countyFips && /^\d{5}$/.test(countyFips) && FIPS_TO_USPS[countyFips.slice(0, 2)] === code
    ? data.counties[countyFips] : undefined;
  return office
    ? { ...result, countyVerified: true, countyOffice: office }
    : { ...result, countyVerified: false, countyOffice: null };
}
