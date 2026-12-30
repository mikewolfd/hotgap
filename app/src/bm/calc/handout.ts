import { bmT } from "../../lib/copy.js";
import { dateWords, dayWords } from "../../lib/format.js";
import type { BmMessage, SetupState, VerdictFacts } from "../model/index.js";
import { esc } from "../shared/html.js";
import { renderMoneyCurve } from "./chart.js";
import { renderHouseholdSummary } from "./setupView.js";
import {
  renderCcdfGapNotice, renderDropList, renderMoneyTable, renderWaitlistNotices, renderNotCountedBanner, renderReports, renderStopCard, renderUnclaimedBands, renderVerdictBand,
} from "./views.js";

function clientText(text: string): string {
  return text
    .replace(/\bthey'd\b/g, "you'd")
    .replace(/\bThey'd\b/g, "You'd")
    .replace(/\bshe'd\b/g, "you'd")
    .replace(/\bShe'd\b/g, "You'd")
    .replace(/\bthey keep\b/g, "you keep")
    .replace(/\bThey keep\b/g, "You keep")
    .replace(/\bshe keeps\b/g, "you keep")
    .replace(/\bShe keeps\b/g, "You keep")
    .replace(/, le\b/g, ", te")
    .replace(/\ble$/g, "te");
}

function toClientMessage(msg: BmMessage): BmMessage {
  if (!msg.params) return msg;
  const params = { ...msg.params };
  let changed = false;
  if (params.who === "other") {
    params.who = "self";
    changed = true;
  }
  for (const key of ["lead", "headline"] as const) {
    const val = params[key];
    if (typeof val === "string") {
      const updated = clientText(val);
      if (updated !== val) {
        params[key] = updated;
        changed = true;
      }
    }
  }
  return changed ? { ...msg, params, fallback: clientText(msg.fallback) } : msg;
}

/** Printed client handouts address the family directly ("you") instead of third person ("they"). */
export function handoutFactsForClient(facts: VerdictFacts): VerdictFacts {
  if (facts.surface === "citizen" || facts.handout.anonymous) return facts;
  const unclaimed = facts.unclaimed.map(u => ({ ...u, title: toClientMessage(u.title), detail: toClientMessage(u.detail) }));
  return {
    ...facts,
    surface: "citizen",
    headline: {
      ...facts.headline,
      title: toClientMessage(facts.headline.title),
      detail: toClientMessage(facts.headline.detail),
      additionalDetails: facts.headline.additionalDetails.map(toClientMessage),
    },
    unclaimed,
    handout: {
      ...facts.handout,
      unclaimedIncluded: unclaimed.filter(u => u.onHandout),
    },
  };
}

export function renderHandout(facts: VerdictFacts, setup: SetupState, t = bmT, pending = false): string {
  if (facts.stopped) return renderStopCard(facts, t);
  const { anonymous } = facts.handout;
  const viewFacts = anonymous ? facts : handoutFactsForClient(facts);
  const { rulesDate, modelVersion: version } = viewFacts.meta;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rulesDate) ? dayWords(rulesDate)
    : rulesDate.includes("T") ? dateWords(rulesDate) : rulesDate;
  const rules = version ? t("footer.rules", { date, version }) : t("footer.rulesUnversioned", { date });
  const drops = renderDropList(viewFacts, { aheadOnly: !anonymous, anonymous, t });
  // The catalog's household subtitle gives the family's location and weekly
  // hours. Use the calculation description on copies that leave answers out.
  const headline = anonymous ? `<h1 class="bm-page-title">${esc(t("handout.anonTitle"))}</h1><p>${esc(t("method.kept"))}</p>`
    : renderVerdictBand(viewFacts, t);
  return `<header class="calc-handout__header">
    <p class="bm-wordmark"><span>${esc(t("brand.name"))}${anonymous ? "" : ` <span class="bm-wordmark__tagline">${esc(t("brand.tagline"))}</span>`}</span></p>
    ${anonymous ? "" : `<p>${renderHouseholdSummary(setup, t)}</p>`}</header>
    ${pending || facts.meta.spousePreview ? `<p class="calc-updating">${esc(t("levers.provisional"))}</p>` : ""}
    ${renderNotCountedBanner(viewFacts, t, true)}${headline}
    ${renderMoneyCurve(viewFacts, { showPins: !anonymous, t })}
    ${anonymous ? "" : `<section>${renderMoneyTable(viewFacts, t, true)}</section>`}
    ${drops ? `<section><h2 class="bm-card__title">${esc(t(anonymous ? "drops.title" : "drops.titleAhead"))}</h2>${drops}</section>` : ""}
    ${renderUnclaimedBands(viewFacts, { anonymous, print: true, t })}
    ${renderCcdfGapNotice(viewFacts, t, true)}${renderWaitlistNotices(viewFacts, t, true)}
    ${renderReports(viewFacts, t, true)}
    <p class="calc-handout__footer">${esc(t("footer.estimate"))} ${esc(rules)} ${esc(t("footer.scope"))}</p>`;
}
