import { evaluatedStateCurve } from "../model/index.js";

/** Same $2,000 tuition and $900 subsidy. The provider may collect only
 * $1,000 in CO and DC. Keep the original non-care amounts in each curve. */
export function careFixture(code: "CO" | "DC" | "TX") {
  const curve = evaluatedStateCurve(code, "single-2");
  const points = curve.points.map(p => {
    const childcare = p.earnings > 0 && p.earnings <= 60000 ? 10800 : 0;
    const balanceBillingSaved = childcare && code !== "TX" ? 12000 : undefined;
    const childcareBill = 24000 - (balanceBillingSaved ?? 0);
    const beforeCare = p.netIncome + (p.childcareBill ?? 0) - p.programs.childcare;
    return { ...p, childcareBill, balanceBillingSaved, programs: { ...p.programs, childcare },
      netIncome: beforeCare - childcareBill + childcare };
  });
  return { ...curve, points };
}
