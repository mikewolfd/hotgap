// Copies the mock's one family, in every state, into the mock, so no figure here is typed in.
//
//   pricing/families.json, the family priced as already getting child care help }
//   app/public/data/states/*.json, the live site's, which prices a new family   }
//   app/public/data/county-names.json, state-defaults.json                      }
//   app/src/i18n/en.json, for state names                                  }  ->  design/ultimate/src/states.json
//   app/src/places/tiles.ts, for where each state sits on the map          }
import { readFileSync, writeFileSync } from "node:fs";
import { TILES } from "../../app/src/places/tiles.ts";
import { pointsOf } from "./household.mjs";

const FAMILY = "single-2"; // one parent, kids 3 and 7
const STEPS = 151; // $0 to $150,000, every $1,000
const read = (path) => JSON.parse(readFileSync(new URL(`../../app/${path}`, import.meta.url), "utf8"));

const findNames = (node) =>
  node?.AL === "Alabama" ? node : typeof node === "object" ? Object.values(node).map(findNames).find(Boolean) : undefined;
const names = findNames(read("src/i18n/en.json"));
const { states: defaults, childcareBasis: careBasis } = read("public/data/state-defaults.json");
const counties = read("public/data/county-names.json");
/** Connecticut replaced its counties in 2022, after the list of names was made. */
const NEWER_COUNTIES = { "09110": "Capitol Planning Region" };
function countyOf(code) {
  const { countyFips } = defaults[code];
  const name = counties[countyFips] ?? NEWER_COUNTIES[countyFips];
  if (!name) throw new Error(`${code}: county ${countyFips} has no name`);
  return name;
}
/** Whose typical child care price it is: the county’s own, the state’s, or the nation’s when a state has none. */
const careArea = (code) => {
  const [rule] = careBasis.byState[code].preschool.split(" ");
  return { nationalMedian: "nation", stateMedianCounty: "state" }[rule] ?? "county";
};

/** The yearly pay at which a family applying for the first time stops getting child care help, or null when it never does. */
function newFamilyLimit(code) {
  const points = read(`public/data/states/${code}.json`).archetypes[FAMILY].points.slice(0, STEPS);
  const last = points.findLastIndex(({ programs }) => programs.childcare > 0);
  return last < 0 || last === STEPS - 1 ? null : points[last + 1].earnings;
}

const priced = JSON.parse(readFileSync(new URL("pricing/families.json", import.meta.url), "utf8"));
const models = Object.keys(TILES).map((code) => ({ state: code, archetypes: priced.states[code] }));
const states = models
  .map(({ state: code, archetypes }) => {
    const points = pointsOf(archetypes[FAMILY]);
    const columns = Object.fromEntries(Object.keys(points[0]).map((key) => [key, points.map((point) => point[key])]));
    const [row, column] = TILES[code];
    return {
      code,
      name: names[code],
      county: countyOf(code),
      careArea: careArea(code),
      newFamilyLimit: newFamilyLimit(code),
      row,
      column,
      columns,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));
const { generated, model } = priced;

const lines = states.map((state) => `    ${JSON.stringify(state)}`).join(",\n");
writeFileSync(
  new URL("../ultimate/src/states.json", import.meta.url),
  `{\n  "rules": ${JSON.stringify({ date: generated.slice(0, 10), version: model.version })},\n  "states": [\n${lines}\n  ]\n}\n`,
);
