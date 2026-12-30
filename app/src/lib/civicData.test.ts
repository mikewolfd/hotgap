import { readFileSync } from "node:fs";
import { answersFor, archetypeById, ccdfBalanceBillingRule, countyName, evaluateOffline, provideData, readData } from "@hotgap/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import { hydrateCivicData, resetCivicDataHydrationForTest } from "./civicData.js";

const calc = [
  "ccdf-balance-billing.json", "program-names.json", "reporting-rules.json", "local-offices.json", "unclaimed-rules.json",
  "county-names.json", "state-defaults.json", "zip3-state.json", "zip5-county.json", "reach.json", "smi.json",
];
const all = [...calc, "state-empirical.json"];
const original = Object.fromEntries(all.map(file => [file, readData(file)]));

afterEach(() => {
  resetCivicDataHydrationForTest();
  provideData(original);
});

describe("browser civic data", () => {
  test.each(["calc", "places"] as const)("%s provides the CCDF source notes without disk access", async set => {
    provideData({ "ccdf-balance-billing.json": null });
    await hydrateCivicData(set, async url => Response.json(original[String(url).slice("/data/".length)]));
    expect(ccdfBalanceBillingRule("CO").sourceNote).toContain("optional activities");
  });

  test("registers each calculator response in core under its file name, leaving state profiles alone", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => Response.json({ url, "09110": "Test region" }));
    const loaded = await hydrateCivicData("calc", fetchImpl);
    expect(Object.keys(loaded).sort()).toEqual([...calc].sort());
    expect(fetchImpl).toHaveBeenCalledTimes(calc.length);
    for (const file of calc) {
      expect(loaded[file]).toBe(true);
      expect(readData(file)).toEqual({ url: `/data/${file}`, "09110": "Test region" });
    }
    expect(countyName("09110")).toBe("Test region");
    expect(readData("state-empirical.json")).toBe(original["state-empirical.json"]);
  });

  test("overlapping loads share in-flight and finished requests, including the extra places table", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => Response.json({ url }));
    const [calculator, places] = await Promise.all([
      hydrateCivicData("calc", fetchImpl), hydrateCivicData("places", fetchImpl),
    ]);
    expect(places).toEqual({ ...calculator, "state-empirical.json": true });
    expect(readData("state-empirical.json")).toEqual({ url: "/data/state-empirical.json" });
    expect(await hydrateCivicData("all", fetchImpl)).toEqual(places);
    expect(fetchImpl.mock.calls.map(([url]) => url).sort()).toEqual(all.map(f => `/data/${f}`).sort());
    resetCivicDataHydrationForTest();
    await hydrateCivicData("all", fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(all.length * 2);
  });

  test("calculator hydration supplies the state median income needed to evaluate a heating benefit", async () => {
    // Block core's Node disk fallback, just as in a browser.
    provideData({ "smi.json": null });
    await hydrateCivicData("calc", async url => Response.json(original[String(url).slice("/data/".length)]));
    const answers = answersFor("MA", archetypeById("single-2"));
    expect(evaluateOffline(answers)?.liheap).toMatchObject({
      limit: { kind: "smi", pct: 60 }, householdIncomeLimit: 83_641,
    });
  });

  test("HTTP, network and JSON failures stay local and preserve existing data", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => {
      if (url === "/data/reporting-rules.json") return new Response("Not found", { status: 404 });
      if (url === "/data/zip3-state.json") throw new TypeError("Offline");
      if (url === "/data/reach.json") return new Response("truncated {");
      if (url === "/data/local-offices.json") return Response.json(null);
      return Response.json({ url });
    });
    const failed = ["reporting-rules.json", "zip3-state.json", "reach.json", "local-offices.json"];
    const results = await hydrateCivicData("calc", fetchImpl);
    for (const file of calc) {
      expect(results[file], file).toBe(!failed.includes(file));
      if (failed.includes(file)) expect(readData(file)).toBe(original[file]);
      else expect(readData(file)).toEqual({ url: `/data/${file}` });
    }
    expect(await hydrateCivicData("calc", fetchImpl)).toEqual(results);
    expect(fetchImpl).toHaveBeenCalledTimes(calc.length);
  });

  test("keeps civic JSON out of static imports", () => {
    const source = readFileSync(new URL("./civicData.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/\b(?:import|export)\s+(?:[^;]*?\s+from\s*)?["'][^"']+\.json["']/);
  });
});
