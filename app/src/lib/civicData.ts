import { provideData } from "@hotgap/core";

export type CivicDataSet = "calc" | "places" | "all";

const calcFiles = [
  "program-names.json", "reporting-rules.json", "local-offices.json", "unclaimed-rules.json",
  "county-names.json", "state-defaults.json", "zip3-state.json", "zip5-county.json", "reach.json", "smi.json",
];
const allFiles = [...calcFiles, "state-empirical.json"];
const requests = new Map<string, Promise<boolean>>();

async function loadFile(file: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(`/data/${file}`);
    if (!response.ok) return false;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    provideData({ [file]: data });
    return true;
  } catch {
    // A network error or unreadable file must not prevent other tables from loading.
    return false;
  }
}

/** Share in-flight requests as well as their results for the lifetime of the page. */
export async function hydrateCivicData(set: CivicDataSet, fetchImpl: typeof fetch = fetch): Promise<Record<string, boolean>> {
  const files = set === "calc" ? calcFiles : allFiles;
  const results = await Promise.all(files.map(async file => {
    let request = requests.get(file);
    if (!request) {
      request = loadFile(file, fetchImpl);
      requests.set(file, request);
    }
    return [file, await request] as const;
  }));
  return Object.fromEntries(results);
}

export function resetCivicDataHydrationForTest(): void {
  requests.clear();
}
