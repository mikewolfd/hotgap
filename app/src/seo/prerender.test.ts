import type { CurvePoint } from "@hotgap/core";
import { describe, expect, test } from "vitest";
import { keepClause, resolveEffectiveDrop, sanitizeCopy, withArticle } from "./prerender.js";

const mockPrograms = {
  federal: {
    snap: { officialName: "SNAP", plainName: "Food", statutoryRegister: "SNAP", sourceUrl: "https://example.gov", verifiedOn: "2026-12-29" },
    childcare: { officialName: "Child Care Assistance", plainName: "Care", statutoryRegister: "CCDF", sourceUrl: "https://example.gov", verifiedOn: "2026-12-29" },
  },
  states: {
    CO: {
      childcare: { officialName: "CCCAP", plainName: "Care", statutoryRegister: "CCDF", sourceUrl: "https://example.gov", verifiedOn: "2026-12-29" },
    },
    LA: {
      childcare: { officialName: "Child Care Assistance Program", plainName: "Care", statutoryRegister: "CCDF", sourceUrl: "https://example.gov", verifiedOn: "2026-12-29" },
    },
  },
};

function pt(earnings: number, netIncome: number, programs: Record<string, number>, extra: Partial<CurvePoint> = {}): CurvePoint {
  return {
    earnings,
    netIncome,
    programs,
    taxes: { federalIncome: 0, stateIncome: 0, payroll: 0, federalRefundableCredits: 0, stateRefundableCredits: 0 },
    childcareBill: 0,
    medicalOOP: 0,
    coverageGap: false,
    ...extra,
  } as CurvePoint;
}

describe("prerender helpers", () => {
  test("keepClause handles singular 1 cent, zero, negative, positive, and >=$1 cleanly", () => {
    expect(keepClause(0.01)).toBe("keeps 1 cent of each extra dollar");
    expect(keepClause(-0.01)).toBe("loses 1 cent for each extra dollar");
    expect(keepClause(0.44)).toBe("keeps 44 cents of each extra dollar");
    expect(keepClause(-0.22)).toBe("loses 22 cents for each extra dollar");
    expect(keepClause(0)).toBe("keeps about 0 cents of each extra dollar");
    expect(keepClause(1.25)).toBe("keeps $1.25 for each extra dollar");
    expect(keepClause(null)).toBe("varies across pay levels");
  });

  test("withArticle chooses a vs an naturally including Universal", () => {
    expect(withArticle("Idaho Child Care Program")).toBe("an Idaho Child Care Program");
    expect(withArticle("Employment Related Day Care")).toBe("an Employment Related Day Care");
    expect(withArticle("Universal Child Care")).toBe("a Universal Child Care");
    expect(withArticle("CCCAP")).toBe("a CCCAP");
  });

  test("sanitizeCopy preserves grammar for reporting rules and District terminology", () => {
    expect(sanitizeCopy("Child care eligibility generally lasts at least 12 months.")).toBe(
      "Child care help generally lasts at least 12 months.",
    );
    expect(sanitizeCopy("During the 12-month CCCAP eligibility period, report changes.")).toBe(
      "During the 12-month CCCAP certification period, report changes.",
    );
    expect(sanitizeCopy("Report income exceeding 85% of state median income.", true)).toBe(
      "Report income exceeding 85% of District median income (SMI).",
    );
  });

  test("resolveEffectiveDrop filters transient low-wage CCDF oscillations and recovers the real exit cliff", () => {
    const points = [
      pt(13000, 30000, { childcare: 15000 }),
      pt(14000, 31000, { childcare: 15000 }),
      pt(15000, 16115, { childcare: 0 }),
      pt(16000, 31500, { childcare: 16000 }),
      pt(70000, 58000, { childcare: 11646 }),
      pt(71000, 46946, { childcare: 0 }),
    ];
    const drop = resolveEffectiveDrop(
      "LA",
      {
        biggestLoss: 14885,
        biggestLossAt: 14000,
        biggestLossPrograms: ["childcare"],
        keepRate: 0.2,
        roadLo: 27000,
        roadHi: 56000,
        safeExit: 80000,
      } as never,
      points,
      mockPrograms,
    );
    expect(drop.at).toBe(70000);
    expect(drop.loss).toBe(11054);
    expect(drop.programLabels).toEqual(["Child Care Assistance Program"]);
  });

  test("resolveEffectiveDrop attributes unattributed CO childcareBill and DC BHP drops", () => {
    const coDrop = resolveEffectiveDrop(
      "CO",
      { biggestLoss: 5549, biggestLossAt: 80000, biggestLossPrograms: [] } as never,
      [pt(80000, 62000, {}, { childcareBill: 1000 }), pt(81000, 56451, {}, { childcareBill: 6282 })],
      mockPrograms,
    );
    expect(coDrop.programLabels).toEqual(["CCCAP"]);

    const dcDrop = resolveEffectiveDrop(
      "DC",
      { biggestLoss: 1832, biggestLossAt: 31000, biggestLossPrograms: [] } as never,
      [pt(31000, 26000, {}, { medicalOOP: 0 }), pt(32000, 24168, {}, { medicalOOP: 2160 })],
      mockPrograms,
    );
    expect(dcDrop.programLabels).toEqual(["Healthy DC Plan"]);
  });
});
