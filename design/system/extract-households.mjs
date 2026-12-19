// Copies the mock's one family out of the live site's own data, so no figure here is typed in.
//
//   app/public/data/states/{CO,TX}.json  ->  design/ultimate/src/households.json
import { readFileSync, writeFileSync } from "node:fs";

const FAMILY = "single-2"; // one parent, kids 3 and 7
const readState = (code) => JSON.parse(readFileSync(new URL(`../../app/public/data/states/${code}.json`, import.meta.url), "utf8"));

/** One yearly pay, in the words the mock uses. Every amount is yearly. */
function household({ earnings, netIncome, medicalOOP, childcareBill, programs, childPrograms, stateCredits }) {
  const credits = programs.eitc + programs.ctc + stateCredits;
  const help = programs.snap + programs.wic + programs.tanf + programs.schoolmeals + programs.childcare;
  return {
    pay: earnings,
    net: netIncome,
    taxes: earnings + credits + help - medicalOOP - childcareBill - netIncome, // the model gives the total, not the taxes
    credits,
    snap: programs.snap,
    wic: programs.wic,
    cash: programs.tanf,
    meals: programs.schoolmeals,
    childcareHelp: programs.childcare,
    premium: medicalOOP,
    childcareBill,
    premiumHelp: programs.aca,
    ownCoverage: programs.medicaid - childPrograms.medicaid,
    kidsCoverage: childPrograms.medicaid + childPrograms.chip,
  };
}

const [colorado, texas] = ["CO", "TX"].map(readState);
const list = ({ archetypes }) => archetypes[FAMILY].points.map((point) => `    ${JSON.stringify(household(point))}`).join(",\n");
const rules = JSON.stringify({ date: colorado.generated.slice(0, 10), version: colorado.model.version });

writeFileSync(
  new URL("../ultimate/src/households.json", import.meta.url),
  `{\n  "rules": ${rules},\n  "colorado": [\n${list(colorado)}\n  ],\n  "texas": [\n${list(texas)}\n  ]\n}\n`,
);
