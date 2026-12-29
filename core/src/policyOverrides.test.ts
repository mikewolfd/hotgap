import { describe, it, expect, vi } from "vitest";
import { answersFor, archetypeById } from "./archetypes.js";
import { BHP_EXPANDED_STATES, policyOverridesFor } from "./policyOverrides.js";
import { buildCurvePayload, curveCacheKey, fetchCurve } from "./client.js";

describe("sourced PolicyEngine overrides", () => {
  const single = (state: string) => answersFor(state, archetypeById("single-2"));
  it.each(["TX", "MS", "GA", "FL", "WY", "SC"])("uses the model's parent limits in %s", (state) => {
    expect(buildCurvePayload(single(state))).not.toHaveProperty("policy");
  });

  it("leaves other states and childless parent pathways alone, and scopes NY's list override", () => {
    expect(policyOverridesFor(single("CA"))).toEqual({});
    expect(policyOverridesFor({ ...single("TX"), childAges: [] })).toEqual({});
    expect(policyOverridesFor(single("NY"))).toEqual({ [BHP_EXPANDED_STATES]: { "2026-01-01.2026-12-31": [] } });
    expect(buildCurvePayload(single("CA"))).not.toHaveProperty("policy");
  });

  it("invalidates cached curves when a parameter or list changes", async () => {
    const a = single("NY");
    const policy = policyOverridesFor(a);
    expect(await curveCacheKey(a)).toBe(await curveCacheKey(a, policy));
    expect(await curveCacheKey(a, {})).not.toBe(await curveCacheKey(a));
    const key = Object.keys(policy)[0];
    expect(await curveCacheKey(a, { [key]: { "2026-01-01.2026-12-31": 1 } })).not.toBe(await curveCacheKey(a));
    expect(await curveCacheKey(single("NY"), { [BHP_EXPANDED_STATES]: { "2026-01-01.2026-12-31": ["NY"] } })).not.toBe(await curveCacheKey(single("NY")));
  });

  it("sends the overrides on both sides of the SSDI splice", async () => {
    const a = { ...single("NY"), ssdiMonthly: 1500 };
    const payloads: any[] = [];
    const fetchImpl = (async (_url: unknown, init: RequestInit) => {
      payloads.push(JSON.parse(init.body as string));
      return new Response("{}", { status: 400 });
    }) as typeof fetch;
    await expect(fetchCurve(a, { fetchImpl })).rejects.toThrow();
    expect(payloads).toHaveLength(2);
    for (const payload of payloads) expect(payload.policy).toEqual(policyOverridesFor(a));
  });

  it("allows time for the upstream reform build and honors caller timeouts", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetchImpl = (async () => new Response("{}", { status: 400 })) as typeof fetch;
    try {
      await expect(fetchCurve(single("NY"), { fetchImpl })).rejects.toThrow();
      expect(timeout).toHaveBeenLastCalledWith(90000);
      await expect(fetchCurve(single("CA"), { fetchImpl })).rejects.toThrow();
      expect(timeout).toHaveBeenLastCalledWith(25000);
      await expect(fetchCurve(single("NY"), { fetchImpl, timeoutMs: 1234 })).rejects.toThrow();
      expect(timeout).toHaveBeenLastCalledWith(1234);
    } finally {
      timeout.mockRestore();
    }
  });
});
