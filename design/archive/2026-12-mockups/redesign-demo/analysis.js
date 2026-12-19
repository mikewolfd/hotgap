function getPointAt(curve, earnings) {
  const maxEarnings = curve[curve.length - 1].earnings;
  const snapped = Math.max(0, Math.min(maxEarnings, Math.round(earnings / 1000) * 1000));
  return curve.find((pt) => pt.earnings === snapped) || curve[0];
}

function findCliffs(curve) {
  const cliffs = [];
  for (let i = 1; i < curve.length; i++) {
    const prev = curve[i - 1];
    const curr = curve[i];
    const drop = prev.netCash - curr.netCash;
    if (drop >= 300) {
      const causes = [];
      if (prev.childcareSub - curr.childcareSub > 500) causes.push("childcare");
      if (prev.snap - curr.snap > 350 && curr.snap === 0) causes.push("snap");
      else if (prev.snap - curr.snap > 1000) causes.push("snap");
      if (prev.tanf - curr.tanf > 300) causes.push("tanf");
      if (prev.wic - curr.wic > 200) causes.push("wic");
      if (curr.medPremium - prev.medPremium > 400) {
        causes.push(prev.medicaid > 0 && curr.medicaid < prev.medicaid * 0.7 ? "medicaid" : "aca");
      }
      if (prev.chip > 0 && curr.chip === 0) causes.push("chip");
      if (!causes.length && prev.taxCredits - curr.taxCredits > 300) causes.push("eitc");
      if (!causes.length) causes.push("aca");
      const deferred = causes.includes("chip") && causes.length === 1;
      cliffs.push({
        fromEarnings: prev.earnings,
        atEarnings: curr.earnings,
        drop,
        prev,
        curr,
        causes,
        deferred,
      });
    }
  }
  return cliffs;
}

function findDropZone(curve, currentEarnings) {
  const currentPoint = getPointAt(curve, currentEarnings);
  let peak = currentPoint;
  for (const pt of curve) {
    if (pt.earnings > currentEarnings) break;
    if (pt.netCash > peak.netCash) peak = pt;
  }

  let dipStart = null;
  let peakTarget = peak.netCash;
  let exitPoint = null;

  if (currentPoint.netCash < peak.netCash - 200) {
    dipStart = peak.earnings;
    exitPoint = curve.find((pt) => pt.earnings > currentEarnings && pt.netCash >= peak.netCash) || null;
  } else {
    let runningPeak = currentPoint;
    for (const pt of curve) {
      if (pt.earnings <= currentEarnings) continue;
      if (pt.netCash > runningPeak.netCash) {
        runningPeak = pt;
      } else if (runningPeak.netCash - pt.netCash >= 500) {
        dipStart = runningPeak.earnings;
        peakTarget = runningPeak.netCash;
        exitPoint = curve.find((p2) => p2.earnings > pt.earnings && p2.netCash >= runningPeak.netCash) || null;
        break;
      }
    }
  }

  return { dipStart, peakTarget, exitPoint };
}
