import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { provideData, readData } from "./data.js";
import { reachPercentile, type ReachLadder } from "./reach.js";
import { evidenceBadge, loadStateEmpirical, stateEmpiricalFor } from "./stateEmpirical.js";
import { STATE_CODES } from "./states.js";

const file = loadStateEmpirical()!;
const records = Object.values(file.states);
const reach = readData<{
  source: { pums1yr: string; pums5yr: string };
  states: Record<string, Record<string, ReachLadder | null>>;
}>("reach.json")!;

describe("state empirical data access", () => {
  it("looks up all 51 jurisdictions and rejects unknown or inherited keys", () => {
    expect(records).toHaveLength(51);
    expect(Object.keys(file.states).sort()).toEqual([...STATE_CODES].sort());
    for (const state of STATE_CODES) expect(stateEmpiricalFor(state)?.state).toBe(state);
    expect(stateEmpiricalFor(" co ")).toBe(file.states.CO);
    for (const key of ["", "ZZ", "PR", "US", "constructor", "__proto__"]) expect(stateEmpiricalFor(key)).toBeNull();
  });

  it("uses readData even after the first lookup and tolerates an unavailable file", () => {
    try {
      provideData({ "state-empirical.json": null });
      expect(loadStateEmpirical()).toBeNull();
      expect(stateEmpiricalFor("CO")).toBeNull();
      const provided = { ...file, states: { DC: file.states.DC } };
      provideData({ "state-empirical.json": provided });
      expect(loadStateEmpirical()).toBe(provided);
      expect(stateEmpiricalFor("CO")).toBeNull();
      expect(stateEmpiricalFor("DC")).toBe(provided.states.DC);
    } finally {
      provideData({ "state-empirical.json": file });
    }
  });

  it("keeps JSON out of module imports and em dashes out of the source and data", () => {
    const source = readFileSync(new URL("./stateEmpirical.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'][^"']*\.json/);
    expect(source).toContain('readData<StateEmpiricalFile>("state-empirical.json")');
    const raw = readFileSync(new URL("../data/state-empirical.json", import.meta.url), "utf8");
    for (const text of [source, raw]) expect(text).not.toMatch(/\u2014|\\u2014/i);
  });

  it("uses the profile's three evidence badges", () => {
    expect(evidenceBadge("known")).toBe("We know");
    expect(evidenceBadge("partial")).toBe("Partly");
    expect(evidenceBadge("not_yet")).toBe("Not yet");
  });
});

describe("provenance and scope", () => {
  it("sources every published observation and explains each missing value", () => {
    const data = [
      ...Object.values(file.national),
      ...records.flatMap(row => [
        row.eitcParticipation, row.snapTakeUp, row.ccdfTakeUp, row.ccdfWaitlist, row.ccdfWaitlistCost,
        row.basicNeedsBudget, row.ccdfModelEvidence, row.reach.totalWorkingAgeHouseholds,
        row.reach.single2Below200Fpl, row.reach.single2Below200Fpl.threshold, ...Object.values(row.reach.cells),
      ]),
    ];
    for (const datum of data) {
      if (datum.status === "suppressed") continue;
      if (datum.status === "not_yet") {
        expect(datum).toMatchObject({ value: null, sourceName: null, sourceUrl: null, vintage: null });
        expect(datum.note).toMatch(/\S/);
      } else {
        expect(["known", "partial"]).toContain(datum.status);
        expect(datum.sourceUrl).toMatch(/^https:\/\/[^/]+\//);
        expect(datum.vintage).toMatch(/\S/);
        expect(datum.sourceName).toMatch(/\S/);
        if ("value" in datum) expect(datum.value).toBeTypeOf("number");
      }
    }
  });

  it("keeps the IRS state comparison separate from the reported national CPS estimate", () => {
    expect(file.national.eitcParticipation.value).toBe(82.2);
    expect(file.national.eitcReportedCps.value).toBe(79.7);
    for (const row of [...records, file.national]) {
      expect(row.eitcParticipation).toMatchObject({
        status: "known", vintage: "TY2023", verifiedOn: "2026-12-29",
        sourceUrl: "https://www.irs.gov/tax-professionals/eitc-central/eitc-participation-rate-by-state",
      });
      expect(row.eitcParticipation.value).toBeGreaterThan(0);
      expect(row.eitcParticipation.value).toBeLessThanOrEqual(100);
    }
    expect(file.states.CO.eitcParticipation.value).toBe(82.4);
    expect(file.states.DC.eitcParticipation.value).toBe(77.3);
    expect(file.states.RI.eitcParticipation.value).toBe(87.8);
  });

  it("retains USDA's FY2022 participation rates, bounds and caution about capped estimates", () => {
    expect(file.national.snapTakeUp).toMatchObject({ value: 88, confidenceInterval90: [86, 89] });
    expect(file.states.AR.snapTakeUp).toMatchObject({ value: 59, confidenceInterval90: [54, 63] });
    expect(file.states.DC.snapTakeUp).toMatchObject({ value: 100, confidenceInterval90: [90, 100] });
    for (const { snapTakeUp: rate } of records) {
      expect(rate).toMatchObject({ status: "known", vintage: "FY2022", verifiedOn: "2026-12-29" });
      expect(new URL(rate.sourceUrl!).hostname).toBe("www.fns.usda.gov");
      const [low, high] = rate.confidenceInterval90;
      expect(low).toBeGreaterThanOrEqual(0);
      expect(rate.value).toBeGreaterThanOrEqual(low);
      expect(rate.value).toBeLessThanOrEqual(high);
      expect(high).toBeLessThanOrEqual(100);
      if (rate.value === 100) expect(rate.note).toContain("caps");
    }
  });

  it("confines the budget hearing to Colorado and leaves unverified budgets empty everywhere", () => {
    const co = file.states.CO;
    const hearing = "https://content.leg.colorado.gov/sites/default/files/FY2027-28_earhrg_0.pdf";
    expect(co.ccdfTakeUp).toMatchObject({
      status: "partial", value: 100 * (20_099 / 230_466), childrenServed: 20_099, incomeEligibleChildren: 230_466,
      sourceUrl: hearing, vintage: "FY2025-26",
    });
    expect(co.ccdfWaitlist).toMatchObject({ value: 14_517, vintage: "2026-11-01", sourceUrl: hearing });
    expect(co.ccdfWaitlistCost).toMatchObject({ value: 117_000_000, vintage: "FY2026-27", sourceUrl: hearing });
    for (const row of records) {
      expect(row.basicNeedsBudget).toMatchObject({ status: "not_yet", value: null });
      if (row.state === "CO") continue;
      for (const datum of [row.ccdfTakeUp, row.ccdfWaitlist, row.ccdfWaitlistCost]) {
        expect(datum).toMatchObject({ status: "not_yet", value: null });
      }
      expect(JSON.stringify(row)).not.toMatch(/colorado|CCCAP|incomeEligibleChildren|childrenServed/i);
    }
  });

  it("distinguishes entry-only model gaps from single and dual income rules", () => {
    for (const { state, ccdfModelStatus, ccdfModelEvidence } of records) {
      expect(ccdfModelEvidence.sourceName).toContain("PolicyEngine US 2.294.0");
      expect(ccdfModelEvidence.sourceUrl).toContain("/variables/gov/states/" + state.toLowerCase() + "/");
      if (state === "NC" || state === "WV") {
        expect(ccdfModelStatus).toBe("entry_only_model_gap");
        expect(ccdfModelEvidence.status).toBe("partial");
      } else {
        expect(["dual_threshold", "single_limit"]).toContain(ccdfModelStatus);
      }
    }
    expect(file.states.CO.ccdfModelStatus).toBe("dual_threshold");
    expect(file.states.CA.ccdfModelStatus).toBe("single_limit");
    expect(file.states.NM.ccdfModelEvidence.note).toContain("no income limit");
  });
});

describe("working-age households", () => {
  it("matches all 558 published cells, including zero-variance medians and mixed-vintage sums", () => {
    let published = 0;
    for (const { state, reach: summary } of records) {
      const raw = reach.states[state];
      expect(Object.keys(summary.cells).sort()).toEqual(Object.keys(raw).sort());
      let total = 0;
      const vintages = new Set<string>();
      for (const [id, cell] of Object.entries(raw)) {
        if (!cell) continue;
        published++;
        total += cell.households;
        vintages.add(cell.vintage);
        const earnings = cell.ladder[10];
        const margin = cell.moe[10];
        expect(summary.cells[id], state + " " + id).toMatchObject({
          status: margin === 0 ? "partial" : "known",
          households: cell.households, n: cell.n, vintage: cell.vintage, seZero: cell.seZero ?? false,
          sourceUrl: cell.vintage === "2024-1yr" ? reach.source.pums1yr : reach.source.pums5yr,
          medianEarnings: earnings, medianMoe90: margin,
          medianBounds90: margin === 0 ? null : [earnings - margin, earnings + margin],
        });
      }
      expect(summary.totalWorkingAgeHouseholds).toMatchObject({
        value: total, vintage: [...vintages].sort().join(" + "),
        status: vintages.size > 1 || summary.suppressedCells.length ? "partial" : "known",
      });
    }
    expect(published).toBe(558);
  });

  it("lists all three suppressed cells and preserves nulls throughout each one", () => {
    const suppressed: string[] = [];
    for (const { state, reach: summary } of records) {
      const missing = Object.keys(reach.states[state]).filter(id => reach.states[state][id] === null);
      expect(summary.suppressedCells).toEqual(missing);
      for (const id of missing) {
        suppressed.push(state + " " + id);
        expect(summary.cells[id]).toMatchObject({
          status: "suppressed", households: null, n: null, vintage: null,
          medianEarnings: null, medianMoe90: null, medianBounds90: null, seZero: null,
        });
      }
    }
    expect(suppressed.sort()).toEqual(["DC married-2", "DC single-3", "ME single-3"]);
  });

  it("interpolates at the local 2026 three-person threshold and brackets it with earnings margins", () => {
    for (const { state, reach: summary } of records) {
      const share = summary.single2Below200Fpl;
      const line = 2 * (state === "AK" ? 34_150 : state === "HI" ? 31_420 : 27_320);
      const cell = reach.states[state]["single-2"]!;
      expect(share.threshold).toMatchObject({ vintage: "2026", value: line });
      expect(share).toMatchObject({ status: "partial", derivedFrom: "reach.json", vintage: cell.vintage });
      expect(share.value).toBeCloseTo(reachPercentile(cell.ladder, line), 10);
      const [low, high] = share.sensitivityRange!;
      expect(share.value).toBeGreaterThanOrEqual(low);
      expect(share.value).toBeLessThanOrEqual(high);
      expect(cell.ladder[low / 5] + cell.moe[low / 5]).toBeLessThan(line);
      expect(cell.ladder[high / 5] - cell.moe[high / 5]).toBeGreaterThanOrEqual(line);
    }
    expect(file.states.CO.reach.single2Below200Fpl.sensitivityRange).toEqual([40, 65]);
  });
});
