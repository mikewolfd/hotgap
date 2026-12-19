const HOTGAP = window.HOTGAP_DATA;

const appState = {
  view: "calc",
  period: "month",
  mode: "plain",
  chartMode: "net",
  stateCode: "CO",
  archetype: "single-2",
  earnings: 38000,
  payUnit: "year",
  targetEarnings: 55000,
  programs: {
    snap: true,
    wic: true,
    tanf: true,
    medicaid: true,
    childcare: true,
    employerHealth: false,
  },
  payChildcareBill: true,
  selectedCliffAt: null,
  pinnedScenarios: [],
  placesArch: "single-2",
  placesMetric: "biggestLoss",
  placesState: "CO",
};

function fmtPeriod(annualAmount, signed) {
  const value = appState.period === "month" ? annualAmount / 12 : annualAmount;
  const suffix = appState.period === "month" ? "/mo" : "/yr";
  return formatDollars(value, signed) + suffix;
}

function buildAdjustedCurve() {
  const states = new Map(Object.entries(HOTGAP.curves));
  const stateObj = states.get(appState.stateCode) || states.get("CO");
  const archs = new Map(Object.entries(stateObj));
  const rows = archs.get(appState.archetype) || archs.get("single-2");
  const active = appState.programs;
  return rows.map((row) => {
    const item = { ...row };
    let adj = 0;
    if (!active.snap) { adj -= item.snap; item.foodAndCash -= item.snap; item.snap = 0; }
    if (!active.wic) { adj -= item.wic; item.foodAndCash -= item.wic; item.wic = 0; }
    if (!active.tanf) { adj -= item.tanf; item.foodAndCash -= item.tanf; item.tanf = 0; }
    if (!active.childcare) { adj -= item.childcareSub; item.childcareSub = 0; }
    if (!appState.payChildcareBill) { adj += item.careBill; item.careBill = 0; }
    if (active.employerHealth && item.medPremium > 0) { adj += item.medPremium - 3600; item.medPremium = 3600; }
    item.netCash += adj;
    return item;
  });
}

function renderChecklists(currentPoint) {
  const entContainer = document.getElementById("checklist-entitlements");
  const optContainer = document.getElementById("checklist-optional");
  const rawP = currentPoint.rawPrograms || {};

  function buildCheckItem(key, name, sub, rawVal, active) {
    const valText = rawVal > 0
      ? (active ? fmtPeriod(rawVal) : "Off (" + fmtPeriod(rawVal) + ")")
      : "Not eligible at this pay";
    const checkbox = createEl("input", {
      type: "checkbox",
      checked: active,
      onchange: () => {
        appState.programs[key] = checkbox.checked;
        renderAll();
      },
    });
    return createEl("label", { class: "check-item" + (active ? " checked" : "") },
      createEl("span", { class: "check-item-left" },
        checkbox,
        createEl("span", null,
          createEl("span", { class: "check-name" }, name),
          createEl("span", { class: "check-sub" }, sub)
        )
      ),
      createEl("span", { class: (rawVal > 0 && active ? "check-val" : "check-val muted") + " num" }, valText)
    );
  }

  entContainer.replaceChildren(
    buildCheckItem("snap", "SNAP", "Food assistance", rawP.snap || 0, appState.programs.snap),
    buildCheckItem("wic", "WIC", "Food for kids under 5", rawP.wic || 0, appState.programs.wic),
    buildCheckItem("tanf", "TANF", "Cash assistance", rawP.tanf || 0, appState.programs.tanf),
    buildCheckItem("medicaid", "Medicaid / CHIP", "State health coverage", 0, appState.programs.medicaid)
  );

  optContainer.replaceChildren(
    buildCheckItem("childcare", "Childcare subsidy (CCDF)", "Waitlist program - major cliff driver", rawP.childcare || 0, appState.programs.childcare),
    buildCheckItem("employerHealth", "Employer health plan", "Replaces ACA marketplace premiums", 0, appState.programs.employerHealth)
  );

  const unclaimed = [];
  if (!appState.programs.snap && (rawP.snap || 0) > 0) unclaimed.push("SNAP (" + fmtPeriod(rawP.snap) + ")");
  if (!appState.programs.wic && (rawP.wic || 0) > 0) unclaimed.push("WIC (" + fmtPeriod(rawP.wic) + ")");
  if (!appState.programs.tanf && (rawP.tanf || 0) > 0) unclaimed.push("TANF (" + fmtPeriod(rawP.tanf) + ")");

  const banner = document.getElementById("unclaimed-banner");
  if (unclaimed.length > 0) {
    banner.hidden = false;
    banner.replaceChildren(
      createEl("strong", null, "Unclaimed benefits detected: "),
      "At " + formatDollars(appState.earnings) + "/yr, you may qualify for ",
      createEl("strong", null, unclaimed.join(" + ")),
      " that is currently unchecked."
    );
  } else {
    banner.hidden = true;
  }
}

function renderReceipt(currentPoint, targetPoint) {
  const table = document.getElementById("receipt-table");
  const deltaPay = targetPoint.earnings - currentPoint.earnings;
  document.getElementById("receipt-sub").textContent = deltaPay === 0
    ? "Showing your itemized budget at " + formatDollars(currentPoint.earnings) + "/yr. Click the chart or a raise button to compare."
    : "Comparing " + formatDollars(currentPoint.earnings) + "/yr vs. " + formatDollars(targetPoint.earnings) + "/yr (" + formatDollars(deltaPay, true) + "/yr gross raise). Every line adds up to the penny.";

  function receiptRow(label, v1, v2, color) {
    const diff = v2 - v1;
    const diffClass = diff === 0 ? "delta-zero" : (diff > 0 ? "delta-pos" : "delta-neg");
    return createEl("tr", null,
      createEl("td", null, color ? createEl("span", { class: "dot-ind", style: { background: color } }) : null, label),
      createEl("td", { class: "r mono" }, fmtPeriod(v1)),
      createEl("td", { class: "r mono" }, fmtPeriod(v2)),
      createEl("td", { class: "r mono " + diffClass }, diff === 0 ? "-" : fmtPeriod(diff, true))
    );
  }

  function groupHeader(title) {
    return createEl("tr", { class: "group-row" }, createEl("td", { colspan: 4 }, title));
  }

  const netDelta = targetPoint.netCash - currentPoint.netCash;
  const netClass = netDelta >= 0 ? "delta-pos" : "delta-neg";

  table.replaceChildren(
    createEl("thead", null,
      createEl("tr", null,
        createEl("th", null, "Line item"),
        createEl("th", { class: "r" }, "Now (" + formatThousands(currentPoint.earnings) + "/yr)"),
        createEl("th", { class: "r" }, "Target (" + formatThousands(targetPoint.earnings) + "/yr)"),
        createEl("th", { class: "r" }, "Change")
      )
    ),
    createEl("tbody", null,
      groupHeader("Earnings & Taxes"),
      receiptRow("Gross pay from work", currentPoint.earnings, targetPoint.earnings, "#1D58B4"),
      receiptRow("Federal, state & FICA taxes", -currentPoint.totalTaxes, -targetPoint.totalTaxes, null),
      receiptRow("Refundable tax credits (EITC, CTC, state)", currentPoint.taxCredits, targetPoint.taxCredits, "#C47514"),

      groupHeader("Benefits & Subsidies"),
      receiptRow("SNAP (food help)", currentPoint.snap, targetPoint.snap, "#0F846E"),
      (currentPoint.wic || targetPoint.wic) ? receiptRow("WIC (young-child food)", currentPoint.wic, targetPoint.wic, "#0F846E") : null,
      (currentPoint.tanf || targetPoint.tanf) ? receiptRow("TANF (cash assistance)", currentPoint.tanf, targetPoint.tanf, "#0F846E") : null,
      (currentPoint.schoolmeals || targetPoint.schoolmeals) ? receiptRow("School meals value", currentPoint.schoolmeals, targetPoint.schoolmeals, "#0F846E") : null,
      (currentPoint.childcareSub || targetPoint.childcareSub) ? receiptRow("Childcare subsidy (CCDF)", currentPoint.childcareSub, targetPoint.childcareSub, "#5A4CD4") : null,

      groupHeader("Required Health & Care Out-of-Pocket"),
      receiptRow("Health insurance premiums (net of ACA)", -currentPoint.medPremium, -targetPoint.medPremium, "#9E495A"),
      (currentPoint.careBill || targetPoint.careBill) ? receiptRow("Childcare bill (before subsidy)", -currentPoint.careBill, -targetPoint.careBill, "#9E495A") : null,

      createEl("tr", { class: "total-row" },
        createEl("td", null, "Net household cash"),
        createEl("td", { class: "r mono" }, fmtPeriod(currentPoint.netCash)),
        createEl("td", { class: "r mono" }, fmtPeriod(targetPoint.netCash)),
        createEl("td", { class: "r mono " + netClass }, netDelta === 0 ? "-" : fmtPeriod(netDelta, true))
      )
    )
  );
}

function renderCliffs(cliffs) {
  const listEl = document.getElementById("cliff-list");
  const upcoming = cliffs.filter((c) => c.atEarnings >= appState.earnings - 2000);
  if (upcoming.length === 0) {
    listEl.replaceChildren(
      createEl("p", { style: { margin: 0, color: "var(--ink-2)", fontSize: "13.5px" } },
        "No major benefit cliffs detected above " + formatDollars(appState.earnings) + "/yr with your current program settings."
      )
    );
    return;
  }

  listEl.replaceChildren(...upcoming.map((cliff) => {
    const names = cliff.causes.map((id) => PROGRAM_INFO[id]?.label || id).join(" + ");
    const rules = cliff.causes.map((id) => PROGRAM_INFO[id]?.rule).filter(Boolean).join(" / ");
    const isSelected = appState.selectedCliffAt === cliff.atEarnings;
    return createEl("button", {
      class: "cliff-row" + (isSelected ? " selected" : ""),
      onclick: () => {
        appState.selectedCliffAt = cliff.atEarnings;
        appState.targetEarnings = cliff.atEarnings;
        renderAll();
      },
    },
      createEl("span", { class: "cliff-pay num" }, formatDollars(cliff.atEarnings) + "/yr"),
      createEl("span", { class: "cliff-desc" },
        createEl("strong", null, names),
        createEl("small", null, "Going from " + formatDollars(cliff.fromEarnings) + " to " + formatDollars(cliff.atEarnings) + " leaves you with less net cash."),
        rules ? createEl("span", { class: "cw-only citation" }, rules) : null
      ),
      createEl("span", { class: "cliff-drop num" },
        fmtPeriod(-cliff.drop, true),
        createEl("small", null, formatDollars(-cliff.drop, true) + "/yr")
      ),
      createEl("span", { class: "timing-badge " + (cliff.deferred ? "timing-later" : "timing-now") }, cliff.deferred ? "At renewal" : "Immediate")
    );
  }));
}

function renderCaseworker(currentPoint) {
  const cov = HOTGAP.coverage[appState.stateCode] || {};
  const unmodeled = (cov.unmodeled || []).map((u) => u.program || u).join(", ") || "None (CCDF & core programs modeled)";
  const corrections = (cov.corrections || []).map((c) => c.label || c.id || c).join("; ") || "Standard PolicyEngine 2026 rules";

  document.getElementById("cw-coverage-banner").replaceChildren(
    createEl("strong", null, "Caseworker Provenance (" + STATE_NAMES[appState.stateCode] + "): "),
    "Model ",
    createEl("code", null, "policyengine-us " + (HOTGAP.meta.model?.version || "2026")),
    " | Unmodeled: ",
    createEl("strong", null, unmodeled),
    " | Local corrections: " + corrections + "."
  );

  const card = document.getElementById("cw-compare-card");
  const table = document.getElementById("cw-compare-table");
  if (appState.pinnedScenarios.length === 0) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const columns = [{ label: "Baseline (" + formatThousands(currentPoint.earnings) + ")", pt: currentPoint }, ...appState.pinnedScenarios];

  function compareRow(label, valueFn, rowClass) {
    return createEl("tr", rowClass ? { class: rowClass } : null,
      createEl("td", null, label),
      ...columns.map((col) => createEl("td", { class: "r mono" }, fmtPeriod(valueFn(col.pt))))
    );
  }

  table.replaceChildren(
    createEl("thead", null,
      createEl("tr", null,
        createEl("th", null, "Metric"),
        ...columns.map((col) => createEl("th", { class: "r" }, col.label))
      )
    ),
    createEl("tbody", null,
      compareRow("Gross earnings", (p) => p.earnings, null),
      compareRow("Food & cash benefits", (p) => p.foodAndCash, null),
      compareRow("Childcare subsidy", (p) => p.childcareSub, null),
      compareRow("Health premiums", (p) => -p.medPremium, null),
      compareRow("Net cash", (p) => p.netCash, "total-row")
    )
  );
}

function renderPlaces() {
  const arch = appState.placesArch;
  const metric = appState.placesMetric;
  const rows = Object.keys(HOTGAP.summary).map((code) => {
    const metrics = HOTGAP.summary[code]?.[arch] || {};
    const cov = HOTGAP.coverage?.[code] || {};
    const incomplete = (cov.unmodeled || []).some((u) => (u.program || u) === "childcare");
    return { code, name: STATE_NAMES[code] || code, metrics, incomplete, val: metrics[metric] };
  });

  const validVals = rows.filter((r) => !r.incomplete && typeof r.val === "number").map((r) => r.val);
  const minV = Math.min(...validVals);
  const maxV = Math.max(...validVals);
  const ramp = ["#F6E6EE", "#E6B9D0", "#CE7FA8", "#AE447B", "#7F1D52"];

  function colorFor(item) {
    if (item.incomplete || typeof item.val !== "number") return null;
    const ratio = maxV === minV
      ? 0.5
      : metric === "keepRate"
        ? (maxV - item.val) / (maxV - minV)
        : (item.val - minV) / (maxV - minV);
    const idx = Math.min(4, Math.max(0, Math.floor(ratio * 5)));
    return { bg: ramp[idx], fg: idx >= 3 ? "#FFFFFF" : "#14181F" };
  }

  const mapEl = document.getElementById("tile-map");
  const cells = [];
  for (const rowStr of TILE_GRID_ROWS) {
    for (const token of rowStr.split(" ")) {
      if (token === ".") {
        cells.push(createEl("div"));
      } else {
        const item = rows.find((x) => x.code === token);
        const col = item ? colorFor(item) : null;
        const isSel = appState.placesState === token;
        cells.push(createEl("button", {
          class: "state-tile" + (col ? "" : " hatched") + (isSel ? " selected" : ""),
          style: col ? { background: col.bg, color: col.fg } : null,
          title: STATE_NAMES[token] + (col ? "" : " - incomplete"),
          onclick: () => { appState.placesState = token; renderPlaces(); },
        }, token));
      }
    }
  }
  mapEl.replaceChildren(...cells);

  const sorted = [...rows].sort((a, b) => {
    if (a.incomplete !== b.incomplete) return a.incomplete ? 1 : -1;
    if (metric === "keepRate") return (a.val ?? 99) - (b.val ?? 99);
    return (b.val ?? 0) - (a.val ?? 0);
  });

  function formatMetric(item) {
    if (item.incomplete || typeof item.val !== "number") return "Incomplete";
    if (metric === "keepRate") return Math.round(item.val * 100) + "c / $1";
    return formatDollars(item.val);
  }

  const rankEl = document.getElementById("rank-list");
  rankEl.replaceChildren(...sorted.map((item) => {
    const pct = item.incomplete || typeof item.val !== "number"
      ? 0
      : metric === "keepRate"
        ? Math.max(5, Math.min(100, ((maxV - item.val) / (maxV - minV || 1)) * 100))
        : Math.max(5, Math.min(100, (item.val / (maxV || 1)) * 100));
    return createEl("button", {
      class: "rank-row" + (appState.placesState === item.code ? " selected" : ""),
      onclick: () => { appState.placesState = item.code; renderPlaces(); },
    },
      createEl("strong", null, item.code),
      createEl("div", null,
        createEl("div", { style: { fontSize: "12.5px", fontWeight: 600 } }, item.name),
        createEl("div", { class: "rank-bar-wrap" }, createEl("div", { class: "rank-bar", style: { width: pct + "%" } }))
      ),
      createEl("span", { class: "mono", style: { textAlign: "right", fontSize: "12.5px", color: item.incomplete ? "var(--ink-3)" : "var(--plum)", fontWeight: 700 } }, formatMetric(item))
    );
  }));

  const selected = rows.find((r) => r.code === appState.placesState) || rows[0];
  document.getElementById("sd-name").textContent = selected.name + " (" + selected.code + ")";
  const hasFullCurve = Boolean(HOTGAP.curves[selected.code]);
  const openBtn = document.getElementById("sd-open-btn");
  openBtn.hidden = !hasFullCurve;
  openBtn.onclick = () => {
    appState.stateCode = selected.code;
    appState.archetype = appState.placesArch;
    document.getElementById("in-state").value = appState.stateCode;
    document.getElementById("in-arch").value = appState.archetype;
    switchView("calc");
    renderAll();
  };

  const m = selected.metrics;
  function statBlock(lbl, val, cls, sub) {
    return createEl("div", null,
      createEl("div", { class: "kpi-label" }, lbl),
      createEl("div", { class: "kpi-value num " + cls, style: { fontSize: "20px" } }, val),
      createEl("div", { class: "kpi-sub" }, sub)
    );
  }

  document.getElementById("sd-body").replaceChildren(
    createEl("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" } },
      statBlock("Largest single-step drop", formatDollars(m.biggestLoss || 0), "plum", "At " + formatDollars(m.biggestLossAt || 0) + "/yr (" + ((m.biggestLossPrograms || []).join(", ") || "-") + ")"),
      statBlock("Keep rate (100-200% FPL)", typeof m.keepRate === "number" ? Math.round(m.keepRate * 100) + "c" : "-", "cobalt", "Kept per extra $1 earned"),
      statBlock("Raise to clear worst zone", formatDollars(m.leap || 0), "", "Safe exit at " + formatDollars(m.safeExit || 0) + "/yr"),
      statBlock("Cliffs on curve", String(m.cliffCount || 0), "", hasFullCurve ? "Full curve loaded in demo" : "Summary sweep loaded")
    )
  );
}

function renderAll() {
  const curve = buildAdjustedCurve(HOTGAP, appState);
  const currentPoint = getPointAt(curve, appState.earnings);
  const targetPoint = getPointAt(curve, appState.targetEarnings);
  const cliffs = findCliffs(curve);
  const zone = findDropZone(curve, appState.earnings);

  const def = HOTGAP.defaults[appState.stateCode] || {};
  document.getElementById("county-badge").textContent = def.countyName || STATE_NAMES[appState.stateCode];
  document.getElementById("rent-display").textContent = formatDollars(def.monthlyRent || 1500) + "/mo";
  document.getElementById("cc-bill-display").textContent = formatDollars(Math.round((currentPoint.careBill || 0) / 12)) + "/mo";
  document.getElementById("pay-equiv").textContent = "$" + (appState.earnings / 2080).toFixed(2) + "/hr";

  document.getElementById("kpi-now-label").textContent = "Right now at " + formatDollars(currentPoint.earnings) + "/yr";
  document.getElementById("kpi-now-val").textContent = fmtPeriod(currentPoint.netCash);
  document.getElementById("kpi-now-sub").textContent =
    formatDollars(currentPoint.netCash) + "/yr after taxes, health premiums (" + fmtPeriod(currentPoint.medPremium) + ") & care.";

  const nextCliff = cliffs.find((c) => c.atEarnings > currentPoint.earnings);
  if (nextCliff) {
    const prog = PROGRAM_INFO[nextCliff.causes[0]]?.short || "Benefits";
    document.getElementById("kpi-cliff-val").textContent = fmtPeriod(-nextCliff.drop, true);
    document.getElementById("kpi-cliff-sub").textContent = "At " + formatDollars(nextCliff.atEarnings) + "/yr when " + prog + " drops (" + (nextCliff.deferred ? "at next renewal" : "immediately") + ").";
  } else {
    document.getElementById("kpi-cliff-val").textContent = "None ahead";
    document.getElementById("kpi-cliff-sub").textContent = "No major step-downs above your current pay.";
  }

  if (zone.dipStart !== null && zone.exitPoint) {
    const raiseNeeded = Math.max(0, zone.exitPoint.earnings - currentPoint.earnings);
    document.getElementById("kpi-exit-val").textContent = formatDollars(zone.exitPoint.earnings) + "/yr";
    document.getElementById("kpi-exit-sub").textContent = "A +" + formatDollars(raiseNeeded) + "/yr raise clears the drop zone cleanly.";
  } else {
    document.getElementById("kpi-exit-val").textContent = "Clear now";
    document.getElementById("kpi-exit-sub").textContent = "Every raise from here adds to your household cash.";
  }

  renderChecklists(currentPoint);
  renderChart(
    document.getElementById("main-svg"),
    document.getElementById("chart-legend"),
    curve,
    cliffs,
    currentPoint,
    targetPoint,
    zone,
    appState,
    fmtPeriod,
    (snapped) => {
      if (snapped !== appState.targetEarnings) {
        appState.targetEarnings = snapped;
        appState.selectedCliffAt = null;
        renderAll();
      }
    }
  );
  renderReceipt(currentPoint, targetPoint);
  renderCliffs(cliffs);
  renderCaseworker(currentPoint);
}

function switchView(viewName) {
  appState.view = viewName;
  document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === viewName));
  document.getElementById("view-calc").classList.toggle("active", viewName === "calc");
  document.getElementById("view-places").classList.toggle("active", viewName === "places");
  if (viewName === "places") renderPlaces();
}

document.querySelectorAll(".nav-tab").forEach((t) => t.addEventListener("click", () => switchView(t.dataset.view)));

document.getElementById("period-mo").addEventListener("click", () => {
  appState.period = "month";
  document.getElementById("period-mo").classList.add("active");
  document.getElementById("period-yr").classList.remove("active");
  renderAll();
});
document.getElementById("period-yr").addEventListener("click", () => {
  appState.period = "year";
  document.getElementById("period-yr").classList.add("active");
  document.getElementById("period-mo").classList.remove("active");
  renderAll();
});

document.getElementById("mode-plain").addEventListener("click", () => {
  appState.mode = "plain";
  document.body.classList.remove("caseworker-mode");
  document.getElementById("mode-plain").classList.add("active");
  document.getElementById("mode-cw").classList.remove("active");
});
document.getElementById("mode-cw").addEventListener("click", () => {
  appState.mode = "cw";
  document.body.classList.add("caseworker-mode");
  document.getElementById("mode-cw").classList.add("active");
  document.getElementById("mode-plain").classList.remove("active");
});

document.getElementById("chart-mode-net").addEventListener("click", () => {
  appState.chartMode = "net";
  document.getElementById("chart-mode-net").classList.add("active");
  document.getElementById("chart-mode-stack").classList.remove("active");
  renderAll();
});
document.getElementById("chart-mode-stack").addEventListener("click", () => {
  appState.chartMode = "stack";
  document.getElementById("chart-mode-stack").classList.add("active");
  document.getElementById("chart-mode-net").classList.remove("active");
  renderAll();
});

document.getElementById("in-state").addEventListener("change", (ev) => { appState.stateCode = ev.target.value; renderAll(); });
document.getElementById("in-arch").addEventListener("change", (ev) => { appState.archetype = ev.target.value; renderAll(); });
document.getElementById("in-has-cc-bill").addEventListener("change", (ev) => { appState.payChildcareBill = ev.target.checked; renderAll(); });

function syncPayInput() {
  const input = document.getElementById("in-pay");
  if (appState.payUnit === "year") input.value = Math.round(appState.earnings);
  else if (appState.payUnit === "month") input.value = Math.round(appState.earnings / 12);
  else input.value = (appState.earnings / 2080).toFixed(2);
  document.getElementById("in-pay-slider").value = appState.earnings;
}

document.getElementById("in-unit").addEventListener("change", (ev) => { appState.payUnit = ev.target.value; syncPayInput(); });
document.getElementById("in-pay").addEventListener("input", (ev) => {
  const val = Number(ev.target.value) || 0;
  const annual = appState.payUnit === "year" ? val : appState.payUnit === "month" ? val * 12 : val * 2080;
  appState.earnings = Math.max(0, Math.min(140000, Math.round(annual / 1000) * 1000));
  document.getElementById("in-pay-slider").value = appState.earnings;
  renderAll();
});
document.getElementById("in-pay-slider").addEventListener("input", (ev) => {
  appState.earnings = Number(ev.target.value);
  syncPayInput();
  renderAll();
});

document.getElementById("raise-pills").addEventListener("click", (ev) => {
  const btn = ev.target.closest("button");
  if (!btn) return;
  const curve = buildAdjustedCurve(HOTGAP, appState);
  if (btn.dataset.delta) {
    appState.targetEarnings = Math.min(140000, appState.earnings + Number(btn.dataset.delta));
  } else if (btn.dataset.action === "next-cliff") {
    const next = findCliffs(curve).find((c) => c.atEarnings > appState.earnings);
    if (next) {
      appState.targetEarnings = next.atEarnings;
      appState.selectedCliffAt = next.atEarnings;
    }
  } else if (btn.dataset.action === "safe-exit") {
    const zone = findDropZone(curve, appState.earnings);
    if (zone.exitPoint) appState.targetEarnings = Math.min(140000, zone.exitPoint.earnings);
  }
  renderAll();
});

document.getElementById("btn-pin-scenario").addEventListener("click", () => {
  const curve = buildAdjustedCurve(HOTGAP, appState);
  const pt = getPointAt(curve, appState.targetEarnings);
  if (appState.pinnedScenarios.length < 3) {
    appState.pinnedScenarios.push({ label: formatThousands(pt.earnings) + (appState.programs.childcare ? "" : " (no CCDF)"), pt });
    renderAll();
  }
});
document.getElementById("btn-clear-pins").addEventListener("click", () => { appState.pinnedScenarios = []; renderAll(); });
document.getElementById("btn-print").addEventListener("click", () => window.print());

document.getElementById("places-arch").addEventListener("change", (ev) => { appState.placesArch = ev.target.value; renderPlaces(); });
document.getElementById("places-metric").addEventListener("change", (ev) => { appState.placesMetric = ev.target.value; renderPlaces(); });

document.getElementById("meta-line").textContent =
  "Data sweep: " + (HOTGAP.meta.generated ? HOTGAP.meta.generated.slice(0, 10) : "2026") + " | PolicyEngine US " + (HOTGAP.meta.model?.version || "");

renderAll();
