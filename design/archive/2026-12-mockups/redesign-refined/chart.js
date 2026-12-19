function renderChart(svg, legendEl, curve, cliffs, currentPoint, targetPoint, zone, appState, fmtPeriod, onSelectTarget) {
  const compact = svg.clientWidth < 590;
  const width = compact ? Math.max(340, svg.clientWidth) : 860;
  const height = compact ? 265 : 350;
  const pad = { top: 48, right: compact ? 23 : 26, bottom: 38, left: compact ? 48 : 66 };
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxEarnings = 150000;
  const visiblePoints = curve.filter((p) => p.earnings <= maxEarnings);
  const xOf = (e) => pad.left + (e / maxEarnings) * plotW;

  let minY = 0;
  let maxY = 100000;
  if (appState.chartMode === "net") {
    const vals = visiblePoints.map((p) => p.netCash);
    minY = Math.min(0, Math.floor(Math.min(...vals) / 10000) * 10000);
    maxY = Math.ceil((Math.max(...vals) + 6000) / 10000) * 10000;
  } else {
    const totals = visiblePoints.map((p) => Math.max(0, p.earnings - p.totalTaxes) + p.taxCredits + p.foodAndCash + p.childcareSub);
    minY = 0;
    maxY = Math.ceil((Math.max(...totals) + 6000) / 10000) * 10000;
  }
  const yOf = (val) => pad.top + plotH - ((val - minY) / (maxY - minY)) * plotH;

  const elements = [
    createSvg("defs", null,
      createSvg("pattern", { id: "plum-hatch", width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
        createSvg("line", { x1: 0, y1: 0, x2: 0, y2: 8, stroke: "#8E235C", "stroke-opacity": 0.16, "stroke-width": 2 })
      )
    )
  ];

  for (let i = 0; i <= 5; i++) {
    const val = minY + ((maxY - minY) * i) / 5;
    const y = yOf(val);
    const label = appState.period === "month"
      ? "$" + Math.round(val / 12 / 100) * 100
      : "$" + Math.round(val / 1000) + "k";
    elements.push(
      createSvg("line", { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: val === 0 ? "#C9C4B8" : "#ECE9E2", "stroke-width": val === 0 ? 1.5 : 1 }),
      createSvg("text", { x: pad.left - 10, y: y + 4, "text-anchor": "end", "font-size": 11.5, fill: "#6C7585", class: "num" }, label)
    );
  }

  for (let e = 0; e <= maxEarnings; e += compact ? 50000 : 25000) {
    const x = xOf(e);
    elements.push(
      createSvg("line", { x1: x, y1: pad.top, x2: x, y2: height - pad.bottom, stroke: "#F0EDE6", "stroke-width": 1 }),
      createSvg("text", { x, y: height - 12, "text-anchor": "middle", "font-size": 11.5, fill: "#6C7585", class: "num" }, "$" + (e / 1000) + "k")
    );
  }

  if (appState.chartMode === "net") {
    if (zone.dipStart !== null) {
      const x1 = xOf(zone.dipStart);
      const x2 = xOf(zone.exitPoint ? Math.min(maxEarnings, zone.exitPoint.earnings) : maxEarnings);
      const yPeak = yOf(zone.peakTarget);
      elements.push(
        createSvg("rect", { x: x1, y: yPeak, width: Math.max(0, x2 - x1), height: (height - pad.bottom) - yPeak, fill: "url(#plum-hatch)" }),
        createSvg("line", { x1, y1: yPeak, x2, y2: yPeak, stroke: "#8E235C", "stroke-dasharray": "4 3", "stroke-width": 1.2, opacity: 0.7 })
      );
    }

    const linePath = visiblePoints
      .map((p, idx) => (idx === 0 ? "M" : "L") + xOf(p.earnings).toFixed(1) + "," + yOf(p.netCash).toFixed(1))
      .join(" ");
    elements.push(createSvg("path", { d: linePath, fill: "none", stroke: "#1D58B4", "stroke-width": 2.8, "stroke-linejoin": "round" }));

    const topCliffs = [...cliffs].filter((c) => c.atEarnings <= maxEarnings).sort((a, b) => b.drop - a.drop).slice(0, 4);
    for (const cliff of topCliffs) {
      const cx = xOf(cliff.atEarnings);
      const y1 = yOf(cliff.prev.netCash);
      const y2 = yOf(cliff.curr.netCash);
      const name = PROGRAM_INFO[cliff.causes[0]]?.short || "Drop";
      elements.push(
        createSvg("line", { x1: cx, y1, x2: cx, y2, stroke: "#8E235C", "stroke-width": 2.5, "stroke-dasharray": cliff.deferred ? "3 2" : null }),
        createSvg("circle", { cx, cy: y2, r: 4.5, fill: "#FFFFFF", stroke: "#8E235C", "stroke-width": 2 }),
        !compact ? createSvg("text", { x: cx + 7, y: Math.min(height - pad.bottom - 6, y2 + 4), "font-size": 11, "font-weight": 700, fill: "#8E235C" }, name + " (" + fmtPeriod(-cliff.drop, true) + ")") : null
      );
    }
  } else {
    function buildAreaPath(y0Fn, y1Fn) {
      const top = visiblePoints.map((p, idx) => (idx === 0 ? "M" : "L") + xOf(p.earnings).toFixed(1) + "," + yOf(y1Fn(p)).toFixed(1)).join(" ");
      const bot = [...visiblePoints].reverse().map((p) => "L" + xOf(p.earnings).toFixed(1) + "," + yOf(y0Fn(p)).toFixed(1)).join(" ");
      return top + " " + bot + " Z";
    }
    const layer1 = (p) => Math.max(0, p.earnings - p.totalTaxes);
    const layer2 = (p) => layer1(p) + p.taxCredits;
    const layer3 = (p) => layer2(p) + p.foodAndCash;
    const layer4 = (p) => layer3(p) + p.childcareSub;

    elements.push(
      createSvg("path", { d: buildAreaPath(() => 0, layer1), fill: "#1D58B4", "fill-opacity": 0.22 }),
      createSvg("path", { d: buildAreaPath(layer1, layer2), fill: "#C47514", "fill-opacity": 0.34 }),
      createSvg("path", { d: buildAreaPath(layer2, layer3), fill: "#0F846E", "fill-opacity": 0.38 }),
      createSvg("path", { d: buildAreaPath(layer3, layer4), fill: "#5A4CD4", "fill-opacity": 0.38 })
    );

    const netPath = visiblePoints
      .map((p, idx) => (idx === 0 ? "M" : "L") + xOf(p.earnings).toFixed(1) + "," + yOf(p.netCash).toFixed(1))
      .join(" ");
    elements.push(createSvg("path", { d: netPath, fill: "none", stroke: "#14181F", "stroke-width": 2.4, "stroke-linejoin": "round" }));
  }

  const xNow = xOf(currentPoint.earnings);
  const yNow = yOf(currentPoint.netCash);
  const nowBoxX = Math.max(pad.left, xNow - 32);
  elements.push(
    createSvg("line", { x1: xNow, y1: pad.top, x2: xNow, y2: height - pad.bottom, stroke: "#1D58B4", "stroke-width": 1.5, "stroke-dasharray": "3 3" }),
    createSvg("circle", { cx: xNow, cy: yNow, r: 6, fill: "#1D58B4", stroke: "#FFFFFF", "stroke-width": 2 }),
    createSvg("rect", { x: nowBoxX, y: 4, width: 64, height: 18, rx: 4, fill: "#1D58B4" }),
    createSvg("text", { x: nowBoxX + 32, y: 16.5, "text-anchor": "middle", "font-size": 10.5, "font-weight": 700, fill: "#FFFFFF" }, "You now")
  );

  const xTgt = xOf(targetPoint.earnings);
  const yTgt = yOf(targetPoint.netCash);
  if (Math.abs(targetPoint.earnings - currentPoint.earnings) >= 1000) {
    const tgtBoxX = Math.min(width - pad.right - 74, Math.max(pad.left, xTgt - 37));
    const tgtBoxY = tgtBoxX < nowBoxX + 68 && tgtBoxX + 78 > nowBoxX ? 25 : 4;
    elements.push(
      createSvg("line", { x1: xTgt, y1: pad.top, x2: xTgt, y2: height - pad.bottom, stroke: "#C47514", "stroke-width": 1.6 }),
      createSvg("circle", { cx: xTgt, cy: yTgt, r: 6, fill: "#C47514", stroke: "#FFFFFF", "stroke-width": 2 }),
      createSvg("rect", { x: tgtBoxX, y: tgtBoxY, width: 74, height: 18, rx: 4, fill: "#C47514" }),
      createSvg("text", { x: tgtBoxX + 37, y: tgtBoxY + 12.5, "text-anchor": "middle", "font-size": 10.5, "font-weight": 700, fill: "#FFFFFF" }, "Target " + formatThousands(targetPoint.earnings))
    );
  }

  const hitArea = createSvg("rect", { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: "transparent", style: "cursor:crosshair;touch-action:none;" });
  function updateTargetFromPointer(ev) {
    const rect = svg.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * width;
    const rawE = ((px - pad.left) / plotW) * maxEarnings;
    const snapped = Math.max(0, Math.min(maxEarnings, Math.round(rawE / 1000) * 1000));
    onSelectTarget(snapped);
  }
  svg.onpointerdown = (ev) => {
    if (ev.target !== hitArea) return;
    svg.setPointerCapture(ev.pointerId);
    updateTargetFromPointer(ev);
  };
  svg.onpointermove = (ev) => {
    if (svg.hasPointerCapture(ev.pointerId)) updateTargetFromPointer(ev);
  };
  elements.push(hitArea);

  svg.replaceChildren(...elements.filter(Boolean));

  function legendItem(swatchClass, bg, text, extraStyle) {
    return createEl("span", { class: "legend-item" },
      createEl("span", { class: swatchClass, style: Object.assign({ background: bg }, extraStyle || {}) }),
      text
    );
  }

  if (appState.chartMode === "net") {
    legendEl.replaceChildren(
      legendItem("swatch-line", "var(--cobalt)", "Amount left"),
      legendItem("swatch", "var(--plum-soft)", "Below the amount left before the drop", { border: "1px solid var(--plum-mid)" }),
      legendItem("swatch", "var(--cobalt)", "Your current pay", { borderRadius: "50%" }),
      legendItem("swatch", "var(--amber)", "Proposed pay", { borderRadius: "50%" })
    );
  } else {
    legendEl.replaceChildren(
      legendItem("swatch", "rgba(29,88,180,0.35)", "Take-home pay (after tax)"),
      legendItem("swatch", "rgba(196,117,20,0.5)", "Tax credits (EITC/CTC/State)"),
      legendItem("swatch", "rgba(15,132,110,0.5)", "Food & cash help"),
      legendItem("swatch", "rgba(90,76,212,0.5)", "Childcare subsidy"),
      legendItem("swatch-line", "var(--ink)", "Net cash (after premiums & care bill)")
    );
  }
}
