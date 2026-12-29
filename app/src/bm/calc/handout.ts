import { bmT } from "../../lib/copy.js";
import { dateWords, dayWords } from "../../lib/format.js";
import type { SetupState, VerdictFacts } from "../model/index.js";
import { esc } from "../shared/html.js";
import { renderMoneyCurve } from "./chart.js";
import { renderHouseholdSummary } from "./setupView.js";
import {
  renderCcdfGapNotice, renderDropList, renderMoneyTable, renderWaitlistNotices, renderNotCountedBanner, renderReports, renderStopCard, renderUnclaimedBands, renderVerdictBand,
} from "./views.js";

export function renderHandout(facts: VerdictFacts, setup: SetupState, t = bmT): string {
  if (facts.stopped) return renderStopCard(facts, t);
  const { anonymous } = facts.handout;
  const { rulesDate, modelVersion: version } = facts.meta;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rulesDate) ? dayWords(rulesDate)
    : rulesDate.includes("T") ? dateWords(rulesDate) : rulesDate;
  const rules = version ? t("footer.rules", { date, version }) : t("footer.rulesUnversioned", { date });
  const drops = renderDropList(facts, { aheadOnly: !anonymous, anonymous, t });
  // The catalog's household subtitle gives the family's location and weekly
  // hours. Use the calculation description on copies that leave answers out.
  const headline = anonymous ? `<h1 class="bm-page-title">${esc(t("handout.anonTitle"))}</h1><p>${esc(t("method.kept"))}</p>`
    : renderVerdictBand(facts, t);
  return `<header class="calc-handout__header">
    <p class="bm-wordmark"><span>${esc(t("brand.name"))}${anonymous ? "" : ` <span class="bm-wordmark__tagline">${esc(t("brand.tagline"))}</span>`}</span></p>
    ${anonymous ? "" : `<p>${renderHouseholdSummary(setup, t)}</p>`}</header>
    ${renderNotCountedBanner(facts, t)}${headline}
    ${renderMoneyCurve(facts, { showPins: !anonymous, t })}
    ${anonymous ? "" : `<section>${renderMoneyTable(facts, t, true)}</section>`}
    ${drops ? `<section><h2 class="bm-card__title">${esc(t(anonymous ? "drops.title" : "drops.titleAhead"))}</h2>${drops}</section>` : ""}
    ${renderUnclaimedBands(facts, { anonymous, print: true, t })}
    ${renderCcdfGapNotice(facts, t, true)}${renderWaitlistNotices(facts, t, true)}
    ${renderReports(facts, t, true)}
    <p class="calc-handout__footer">${esc(t("footer.estimate"))} ${esc(rules)} ${esc(t("footer.scope"))}</p>`;
}
