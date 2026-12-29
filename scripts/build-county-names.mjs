// Keep the full 2020 Gazetteer, including Puerto Rico's municipios, for the
// ZIP crosswalk. Add Connecticut's newer planning regions for population and rent.
// Usage: node scripts/build-county-names.mjs
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

async function gazetteer(year) {
  const url = `https://www2.census.gov/geo/docs/maps-data/data/gazetteer/${year}_Gazetteer/${year}_Gaz_counties_national.zip`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  // Each Census archive contains one tab-separated file.
  const raw = execFileSync("funzip", {
    input: Buffer.from(await res.arrayBuffer()),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const [first, ...rows] = raw.split("\n");
  const header = first.split("\t").map((s) => s.trim());
  const iGeoid = header.indexOf("GEOID");
  const iName = header.indexOf("NAME");
  if (iGeoid < 0 || iName < 0) throw new Error(`${year}: unexpected gazetteer columns`);

  const names = {};
  for (const row of rows) {
    const fields = row.split("\t");
    const fips = fields[iGeoid]?.trim();
    if (!/^\d{5}$/.test(fips)) continue;
    const name = fields[iName]?.trim();
    if (!name || names[fips]) throw new Error(`${year}: missing or duplicate county name for ${fips}`);
    names[fips] = name;
  }
  return names;
}

const [counties, current] = await Promise.all([gazetteer(2020), gazetteer(2024)]);
if (Object.keys(counties).length !== 3221) throw new Error("Expected 3,221 counties and equivalents in the 2020 Gazetteer");
for (let region = 110; region <= 190; region += 10) {
  const fips = `09${region}`;
  if (counties[fips] || !current[fips]?.endsWith(" Planning Region")) {
    throw new Error(`Expected a new Connecticut planning region at ${fips} in the 2024 Gazetteer`);
  }
  counties[fips] = current[fips];
}

const sorted = Object.fromEntries(Object.entries(counties).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL("../core/data/county-names.json", import.meta.url), JSON.stringify(sorted));
console.log(`wrote county-names.json — ${Object.keys(sorted).length} counties and planning regions`);
