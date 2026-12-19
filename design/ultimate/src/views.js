// HTML for each part of the product, built only from facts.js and the design system's classes.
// Pure strings, no DOM, so the build can render the same markup into the design system's previews.
import {
  COPY,
  HIGHEST_YEARLY_PAY,
  HOME,
  ROWS,
  capitalize,
  change,
  colorado,
  comparison,
  drops,
  hourlyPay,
  householdAt,
  kept,
  money,
  monthly,
  nextDrop,
  payOptions,
  perMonth,
  pinnedComparisons,
  programs,
  rate,
  reader,
  samePick,
  signedMoney,
  texas,
  thousands,
  today,
  twoStates,
  unclaimedWic,
  verdict,
  weeks,
} from "./facts.js";

// ---- small helpers ----

const when = (condition, html) => (condition ? html : "");
const each = (list, render) => list.map(render).join("\n");
const forScreenReaders = (text) => `<span class="bm-sr-only">${text}</span>`;
/** Short for the eye, a whole phrase for the ear. */
const twice = (seen, said) => `<span aria-hidden="true">${seen}</span>${forScreenReaders(said)}`;
const highestPay = money(HIGHEST_YEARLY_PAY);
/** Where a pay sits on the whole scale, from 0 to 100. */
const onScale = (yearly) => +((yearly / HIGHEST_YEARLY_PAY) * 100).toFixed(2);

const signedChange = (n) => {
  const tone = n > 0 ? " bm-change--up" : n < 0 ? " bm-change--down" : "";
  return `<span class="bm-change${tone}">${n ? forScreenReaders(", change ") + signedMoney(n) : twice("–", ", no change")}</span>`;
};

/** Lets a keyboard scroll a table that is wider than its space, as any comparison is with doubled text on a phone. */
const scrollRegion = (label) => ` role="region" aria-label="${label}" tabindex="0"`;

const disclosure = (id, title, body) => `
<details class="bm-disclosure" id="${id}">
  <summary class="bm-disclosure__summary"><h2 class="bm-disclosure__title">${title}</h2></summary>
  <div class="bm-disclosure__body">${body}</div>
</details>`;

const card = (title, body, { note = "", actions = "" } = {}) => `
<section class="bm-card">
  <header class="bm-card__header">
    <h2 class="bm-card__title">${title}</h2>
    ${when(note, `<p class="bm-card__note" aria-hidden="true">${note}</p>`)}
    ${when(actions, `<div class="bm-row">${actions}</div>`)}
  </header>
  ${body}
</section>`;

// ---- verdict and offers ----

export function verdictBand(state) {
  const { tone, title, detail } = verdict(state);
  return `
<div class="bm-band bm-band--${tone}">
  <div class="bm-band__body">
    <h1 class="bm-band__title">${title}</h1>
    ${when(detail, `<p>${detail}</p>`)}
  </div>
</div>`;
}

/** Help the household may be missing. `anonymous` is the version for a handout with no answers on it. */
export function helpBand(state, { anonymous = false } = {}) {
  const wic = unclaimedWic(state);
  if (!wic) return "";
  const { isMaria, mayQualify } = reader(state);
  const title = anonymous
    ? "Help to ask about: WIC"
    : `Help ${isMaria ? "you" : "she"} may not be getting: WIC, about ${money(wic.perMonth)} a month`;
  const detail = anonymous
    ? `Food help for pregnant people, new mothers and children under 5. A family this size may qualify up to about ${money(wic.until)} a year.`
    : `${mayQualify} It lasts until about ${money(wic.until)} a year.`;
  const button = `
  <button class="bm-button" id="toggle-wic" type="button" aria-pressed="${state.wicOnHandout}">
    ${state.wicOnHandout ? "On the handout" : "Add to handout"}
  </button>`;
  return `
<section class="bm-band bm-band--good bm-band--offer">
  <div class="bm-band__body">
    <h2 class="bm-band__title">${title}</h2>
    <p>${detail}</p>
  </div>
  ${when(!isMaria && !anonymous, button)}
</section>`;
}

export const payPills = (state) =>
  each(
    payOptions(state),
    ({ label, detail, pick }, i) =>
      `<button class="bm-pill" type="button" data-option="${i}" aria-pressed="${samePick(pick, state.pick) || (!pick && !state.pick)}">${label}<span class="bm-pill__detail">${detail}</span></button>`,
  );

// ---- charts ----

const PLOT = { width: 1000, height: 300 };
const linePath = (points, value, highest) =>
  points
    .map((p, i) => {
      const x = (p.pay / HIGHEST_YEARLY_PAY) * PLOT.width;
      const y = PLOT.height * (1 - value(p) / highest);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
const dropLine = (yearly, variant = "") => {
  const x = ((yearly / HIGHEST_YEARLY_PAY) * PLOT.width).toFixed(1);
  return `<line class="bm-chart__drop${variant}" x1="${x}" y1="0" x2="${x}" y2="${PLOT.height}"></line>`;
};
const plotSvg = (label, shapes) =>
  `<svg class="bm-chart__svg" viewBox="0 0 ${PLOT.width} ${PLOT.height}" preserveAspectRatio="none" role="img" aria-label="${label}">${shapes}</svg>`;
const listOf = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);

/** Money kept at every pay. `showPins: false` leaves out anything about this household's own pay. */
export function moneyCurve(state, { showPins = true } = {}) {
  const who = reader(state);
  const now = today(state);
  const compared = showPins ? comparison(state) : null;
  const value = (p) => monthly(kept, p, state);
  const highest = Math.ceil(Math.max(...colorado.map(value)) / 1500) * 1500;
  const position = (p) => `--x:${onScale(p.pay)};--y:${+(100 - (value(p) / highest) * 100).toFixed(2)}`;
  const upcoming = nextDrop(state);

  const pinned = compared?.household ?? now;
  const showBothDots = compared && Math.abs(onScale(pinned.pay) - onScale(now.pay)) >= 4;
  const isNearTop = 100 - (value(pinned) / highest) * 100 < 24;
  const tag = () => {
    const pay = compared?.isHeavy ? `${compared.hours}h` : rate(compared?.wage ?? state.wage);
    const figure = (p) => (compared ? signedMoney(value(p) - value(now)) : money(value(p)));
    const nearSide = pinned.besideDrop && householdAt(colorado, pinned.pay, state, { nearSide: true });
    return `${pay}: ${nearSide ? `${figure(nearSide)} or ` : ""}${figure(pinned)}`;
  };
  const pins = () => `
    <div aria-hidden="true">
      ${when(showBothDots, `<span class="bm-chart__dot" style="${position(now)}"></span>`)}
      <span class="bm-chart__dot${compared ? " bm-chart__dot--compared" : ""}" style="${position(pinned)}"></span>
      <span class="bm-chart__tag${when(isNearTop, " bm-chart__tag--below")}" style="${position(pinned)}">${tag()}</span>
    </div>`;

  const ownFigures = () => {
    const comparedPart = compared
      ? `, and ${money(value(pinned))} ${compared.isHeavy ? `with ${compared.label}` : `at ${rate(compared.wage)} an hour`}`
      : "";
    return `${capitalize(who.keeps)} ${money(value(now))} at ${rate(state.wage)} an hour${comparedPart}. `;
  };
  const label =
    `Money kept each month as yearly pay rises from $0 to ${highestPay}. ${when(showPins, ownFigures())}` +
    `It drops at ${listOf(drops(state).map(({ to }) => money(to)))} a year.`;

  const labelBefore = upcoming && onScale(upcoming.to) > 58;
  const dropLabel = () => `
  <p class="bm-chart__drop-label${labelBefore ? " bm-chart__drop-label--before" : ""}" style="--x:${onScale(upcoming.to)}" aria-hidden="true">
    ${capitalize(upcoming.words.replace(/ and a health premium starts$/, ""))} <br>${signedMoney(-upcoming.lossPerMonth)} a month
  </p>`;

  return `
<figure class="bm-card bm-chart">
  <figcaption class="bm-chart__caption">
    <h2 class="bm-card__title">Money ${who.keeps} as pay rises</h2>
    <span class="bm-caption">by yearly pay</span>
  </figcaption>
  ${upcoming ? dropLabel() : ""}
  <div class="bm-chart__plot">
    ${plotSvg(label, each(drops(state), ({ to }) => dropLine(to)) + `<path class="bm-chart__line" d="${linePath(colorado, value, highest)}"></path>`)}
    ${showPins ? pins() : ""}
  </div>
  <div class="bm-chart__axis${showPins ? " bm-chart__axis--two-lines" : ""}" aria-hidden="true">
    <span class="bm-chart__tick" style="--x:0">$0</span>
    <span class="bm-chart__tick" style="--x:50">$75k</span>
    <span class="bm-chart__tick" style="--x:100">$150k</span>
    ${when(showPins, `<span class="bm-chart__tick bm-chart__tick--second-line" style="--x:${onScale(now.pay)}">${thousands(now.pay)} = ${who.axis}</span>`)}
  </div>
</figure>`;
}

export function twoStateChart() {
  const highest = 7500;
  const value = (p) => perMonth(p.net);
  const { coloradoCare, texasCare } = twoStates();
  const label =
    `Money kept each month in Colorado and Texas as yearly pay rises from $0 to ${highestPay}. ` +
    `Colorado is ahead of Texas until it drops at ${money(coloradoCare.at)}. Texas drops at ${money(texasCare.at)} and stays ahead of Colorado after that.`;
  const gridline = (amount) =>
    `<span class="bm-chart__gridline" style="--y:${(100 - (amount / highest) * 100).toFixed(1)}" aria-hidden="true"><span class="bm-chart__gridline-label">${money(amount)}</span></span>`;
  const stateDrop = (name, what, { before, at, loss }) =>
    `<li class="bm-drops__item"><span class="bm-drops__pay">${name}<span class="bm-drops__yearly">at ${money(at)}</span></span><span>${what} They keep ${money(loss)} a month less there than at ${money(before)}.</span></li>`;
  const shapes =
    dropLine(coloradoCare.at) +
    dropLine(texasCare.at, " bm-chart__drop--compare") +
    `<path class="bm-chart__line bm-chart__line--compare" d="${linePath(texas, value, highest)}"></path>` +
    `<path class="bm-chart__line" d="${linePath(colorado, value, highest)}"></path>`;
  return `
<figure class="bm-card bm-chart bm-chart--scaled">
  <figcaption class="bm-chart__caption"><h2 class="bm-card__title">Money kept each month</h2><span class="bm-caption">by yearly pay</span></figcaption>
  <div class="bm-chart__plot">
    ${each([7500, 5000, 2500], gridline)}
    ${plotSvg(label, shapes)}
  </div>
  <div class="bm-chart__axis" aria-hidden="true">
    <span class="bm-chart__tick" style="--x:0">$0</span>
    <span class="bm-chart__tick bm-chart__tick--optional" style="--x:25.33">$38k</span>
    <span class="bm-chart__tick" style="--x:50">$75k</span>
    <span class="bm-chart__tick bm-chart__tick--optional" style="--x:75">$112k</span>
    <span class="bm-chart__tick" style="--x:100">$150k</span>
  </div>
  <p class="bm-legend">
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--line"></span>Colorado, El Paso County</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--dashed"></span>Texas, Harris County</span>
  </p>
</figure>
<ul class="bm-drops" role="list">
  ${stateDrop("Colorado", "Child care help ends.", coloradoCare)}
  ${stateDrop("Texas", "Its child care help ends.", texasCare)}
</ul>`;
}

// ---- lists and tables ----

export function dropList(state) {
  const { would } = reader(state);
  const item = ({ from, to, lossPerMonth, words, immediate }) => `
  <li class="bm-drops__item">
    <span class="bm-drops__pay">$${Math.floor(hourlyPay(to, state))}/hr<span class="bm-drops__yearly">${thousands(to)} a year</span></span>
    <span>${capitalize(words)}. ${capitalize(would)} keep about ${money(lossPerMonth)} a month less at ${money(to)} a year than at ${money(from)}.${when(immediate, " It can stop as soon as the raise is reported.")}</span>
  </li>`;
  return `<ul class="bm-drops" role="list">${each(drops(state), item)}</ul>`;
}

export function moneyTable(state) {
  const now = today(state);
  const columns = [
    { label: "Now", detail: `${rate(state.wage)}/hr`, household: now },
    ...[comparison(state), ...pinnedComparisons(state)].filter(Boolean),
  ];

  const header = ({ label, detail, household }) => `
      <th scope="col">${label}<span class="bm-table__rate">${detail}${when(household.besideDrop, " after the drop")}</span></th>`;
  const cell =
    (amount) =>
    ({ household }, i) =>
      `<td>${money(monthly(amount, household, state))}${i ? signedChange(change(amount, now, household, state)) : ""}</td>`;
  const row = ({ name, note, amount }, className = "") => `
    <tr${when(className, ` class="${className}"`)}><th scope="row">${name}${when(note, `<span class="bm-table__note">${note}</span>`)}</th>${each(columns, cell(amount))}</tr>`;

  const rows = ROWS.filter((r) => !r.onlyWhenPresent || columns.some(({ household }) => monthly(r.amount, household, state)));
  const besideDrop = columns.filter(({ household }) => household.besideDrop);
  const footnote = () => {
    const pays = besideDrop.map(({ label }) => (label === "Now" ? "today’s pay" : label)).join(" and ");
    const drop = drops(state).find(({ to }) => to === besideDrop[0].household.besideDrop);
    return `<p class="bm-card__footnote bm-caption">${capitalize(pays)} sits where ${drop.words.replace(/ ends.*/, "")} may or may not have ended. This column counts it as ended.</p>`;
  };
  const scrolls = when(columns.length > 1, scrollRegion("Monthly money, side by side"));

  return `
<div class="bm-table-scroll"${scrolls}>
  <table class="bm-table">
    <caption class="bm-sr-only">Money in and out each month</caption>
    <thead><tr><th scope="col">Each month</th>${each(columns, header)}</tr></thead>
    <tbody>
    ${each(rows, (r) => row(r))}
    ${row({ name: capitalize(reader(state).keeps), amount: kept }, "bm-table__total")}
    </tbody>
  </table>
</div>
${when(besideDrop.length, besideDrop.length && footnote())}`;
}

export function programBars(state) {
  const now = onScale(today(state).pay);
  const item = ({ name, note, until, endsInDrop, status, value, isCoverage }) => {
    const isForever = until >= HIGHEST_YEARLY_PAY;
    const to = isForever ? 100 : onScale(until);
    const after = to < now && now - to <= 35 ? now : 0; // a label never sits on the pay line
    const [shownValue, spokenValue] = {
      on: isCoverage ? ["covered", "Covered now."] : [money(value), `${money(value)} a month now.`],
      could: [`+${money(value)}`, `${money(value)} a month more if she signs up.`],
      off: ["–", isCoverage ? "Not covered now." : "Nothing now."],
    }[status];
    return `
  <li class="bm-programs__item">
    <span class="bm-programs__name">${name}${when(note, `<span class="bm-programs__note">${note}</span>`)}</span>
    <span class="bm-programs__track">
      <span class="bm-programs__bar${when(status !== "on", ` bm-programs__bar--${status}`)}" style="--to:${to}"></span>
      <span class="bm-programs__end${when(endsInDrop, " bm-programs__end--drop")}" style="--to:${to};--after:${after}">${
        isForever
          ? twice("→", `Lasts past ${highestPay} a year.`)
          : twice(`to ${thousands(until)}`, `${status === "off" ? "Ended after" : "Lasts to"} ${money(until)} a year.`)
      }</span>
      <span class="bm-programs__now" style="--x:${now}"></span>
    </span>
    <span class="bm-programs__value${when(status === "off", " bm-programs__value--none")}">${twice(shownValue, spokenValue)}</span>
  </li>`;
  };
  const legend = [["on", "She gets it now"], ["off", "Not at her pay"], ...(state.getsWic ? [] : [["could", "Could get, not signed up"]])];
  return card(
    "Where each program ends",
    `<ul class="bm-programs" role="list">${each(programs(state), item)}</ul>
  <p class="bm-card__footnote bm-legend" aria-hidden="true">
    ${each(legend, ([fill, text]) => `<span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--${fill}"></span>${text}</span>`)}
  </p>`,
    { note: "$0 to $150k a year. Line = Maria’s pay now. Right = each month now." },
  );
}

export function hoursStrip(state) {
  const { wage, first, last, list, lessRanges, now, best } = weeks(state);
  const x = (hours) => +(((hours - first + 0.5) / list.length) * 100).toFixed(1);
  const ranges = lessRanges.map(({ from, to }) => (from === to ? `${from}` : `${from} to ${to}`)).join(" and ");
  const label = `Weeks of ${first} to ${last} hours at ${rate(wage)} an hour. ${ranges ? `Weeks of ${ranges} hours keep less than a shorter week does.` : "Every extra hour keeps more."}`;
  const fill = ({ keepsLess, isFlat }) => when(keepsLess, " bm-hours__week--less") || when(isFlat, " bm-hours__week--flat");
  const ticks = list.filter(({ hours }) => hours % 10 === 0 && hours > first + 1 && hours < last - 3);
  const landmarks = list.filter(({ hours }) => (hours % 5 === 0 && hours >= 20) || hours === best.hours);
  const rows = [...landmarks.filter(({ hours }) => hours !== now.hours), now].sort((a, b) => a.hours - b.hours);
  return `
<p>At ${rate(wage)} an hour, <strong>${best.hours} hours a week</strong> keeps the most of any week from ${first} to ${last} hours: about <strong>${money(best.keeps)} a month</strong>.${when(ranges, " Striped hours keep less than a shorter week does.")}</p>
<div>
  <div class="bm-hours" role="img" aria-label="${label}">
    ${list.map((week) => `<span class="bm-hours__week${fill(week)}"></span>`).join("")}
    <span class="bm-hours__now" style="--x:${x(state.hours)}"><span class="bm-hours__now-label">${state.hours}h now</span></span>
  </div>
  <div class="bm-chart__axis" aria-hidden="true">
    ${each(ticks, ({ hours }) => `<span class="bm-chart__tick${when(hours % 20, " bm-chart__tick--optional")}" style="--x:${x(hours)}">${hours}h</span>`)}
    <span class="bm-chart__tick" style="--x:100">${last}h</span>
  </div>
</div>
<div class="bm-table-scroll"${scrollRegion("Money kept each month by weekly hours")}>
  <table class="bm-table">
    <caption class="bm-sr-only">Money kept each month by weekly hours</caption>
    <thead><tr><th scope="col">Hours a week</th><th scope="col">${capitalize(reader(state).keeps)} each month</th></tr></thead>
    <tbody>${each(rows, ({ hours, keeps, orKeeps }) => `<tr><th scope="row">${hours}${when(hours === now.hours, ", now")}</th><td>${when(orKeeps, `${money(orKeeps)} or `)}${money(keeps)}</td></tr>`)}</tbody>
  </table>
</div>
<p class="bm-caption">Counts hours as a change in pay only, with every week the same. Some programs also have their own rules about hours.</p>`;
}

// ---- fixed copy ----

const whatCounts = (state) =>
  `Counted here: the food money (SNAP), child care help${state.getsWic ? ", health coverage and WIC" : " and health coverage"} ${reader(state).gets}.${when(!state.getsWic, " WIC isn’t counted.")}`;

const howItsMade = (state) => `
<p>${whatCounts(state)}</p>
<p>Each monthly figure is a year’s total divided by 12, with every week the same. If your hours swing, use a usual week, and add a heavy week to see both.</p>
<p>Tax credits are only the part paid out as a refund. The rest already lowers the taxes line.</p>
<p>${COPY.tell}</p>
<p>Child care and rent are typical bills for El Paso County.</p>
<p>2026 program rules, checked at every $1,000 of yearly pay. That is why a drop is given as a range of pay, not an exact one.</p>`;

const explainedButton = (id, label, explanation) => `
<button class="bm-button bm-button--explained" id="${id}" type="button">${label}<span class="bm-button__detail">${explanation}</span></button>`;

export const shareButtons = () =>
  explainedButton("copy-answers", "Copy link with my answers", "Anyone with the link sees what you entered.") +
  explainedButton("copy-blank", "Copy blank link", "Opens the questions fresh, nothing about you in it.");

export const stopCard = () => `
<section class="bm-card bm-card--stop">
  <div class="bm-card__body">
    <h1 class="bm-card__headline">This page can’t count help for them yet</h1>
    <p>Someone in the home is on Medicare, SSI or Social Security retirement. Their help follows different rules, so their part of the picture would be wrong.</p>
    <p>Free help that does cover it:</p>
    <div class="bm-row">
      <a class="bm-button" href="https://www.shiphelp.org">Medicare: shiphelp.org</a>
      <a class="bm-button" href="https://www.ssa.gov">SSI and Social Security: ssa.gov</a>
    </div>
    <div class="bm-row">
      <button class="bm-button bm-button--primary" id="change-medicare" type="button">Change that answer</button>
      <button class="bm-button" id="continue-anyway" type="button">Continue anyway</button>
    </div>
  </div>
</section>`;

const notes = `<p class="bm-caption">${COPY.privacy}<br>${COPY.scope}</p>`;
const notCounted = (state) => when(state.hasMedicare, `<p class="page-not-counted">${COPY.notCounted}</p>`);

// ---- whole views ----

export const isStopped = (state) => state.hasMedicare && !state.continueAnyway;

function helperView(state) {
  const compared = comparison(state);
  const canPin = compared && pinnedComparisons(state).length < 2 && !state.pins.some((pin) => samePick(pin, state.pick));
  const tableActions =
    when(canPin, `<button class="bm-button" id="pin" type="button">Pin ${compared?.label}</button>`) +
    when(state.pins.length, '<button class="bm-button" id="clear-pins" type="button">Clear pins</button>');
  const table = card(
    "Monthly money, side by side",
    `${moneyTable(state)}<p class="bm-card__footnote bm-caption">${whatCounts(state)}</p>`,
    {
      actions: tableActions,
    },
  );
  return `
<div class="bm-page__main">
  ${notCounted(state)}
  ${verdictBand(state)}
  <div class="page-columns">
    <div class="bm-stack">${moneyCurve(state)}${tellThem(state)}${table}</div>
    <div class="bm-stack">${helpBand(state)}${programBars(state)}${card("What happens at each drop", `<div class="bm-card__body">${dropList(state)}</div>`)}</div>
  </div>
  <div>
    ${disclosure("hours", "Which hours keep the most", hoursStrip(state))}
    ${disclosure("made", "How these numbers are made", howItsMade(state))}
    ${disclosure("share", "Share this", shareButtons())}
  </div>
  <section class="bm-row">
    <h2 class="bm-sr-only">Handout</h2>
    <button class="bm-button bm-button--primary" id="print" type="button">Print handout</button>
    <label class="bm-choice"><input class="bm-choice__input" type="checkbox" id="anonymous"${when(state.anonymousHandout, " checked")}> Leave out her name, pay and answers</label>
  </section>
  ${notes}
</div>`;
}

const mariaView = (state) => `
<div class="bm-page__main page-narrow">
  ${notCounted(state)}
  ${verdictBand(state)}
  ${moneyCurve(state)}
  ${tellThem(state)}
  ${helpBand(state)}
  <div>
    ${disclosure("money", "Where the money goes", moneyTable(state))}
    ${disclosure("drops", "What happens at each drop", dropList(state))}
    ${disclosure("hours", "Which hours keep the most", hoursStrip(state))}
    ${disclosure("made", "How these numbers are made", howItsMade(state))}
    ${disclosure("share", "Share this", shareButtons())}
  </div>
  ${notes}
</div>`;

/** Shown only when the compared pay is a raise: the moment it matters. */
function tellThem(state) {
  const compared = comparison(state);
  return when(compared && compared.household.pay > today(state).pay, `<p class="page-tell">${COPY.tell}</p>`);
}

/** The calculator's main area, for the helper or for Maria. */
export function calculator(state) {
  if (isStopped(state)) return `<div class="bm-page__main page-narrow">${stopCard()}</div>`;
  return state.view === "maria" ? mariaView(state) : helperView(state);
}

/** The reporters' page. `backTo` is the link to the calculator, with its answers. */
export function story({ backTo = "#helper" } = {}) {
  const { coloradoLeads, coloradoCare, texasLead, coloradoBill, texasBill, wicGap } = twoStates();
  return `
<div class="bm-page__main">
  <p><a class="bm-button bm-button--text" href="${backTo}">Back to the calculator</a></p>
  <h1 class="bm-page-title">The same raise in Colorado and Texas</h1>
  <div class="page-compare-state">
    <label class="bm-field">Compare Colorado with<select class="bm-field__input" id="other-state"><option>Texas</option></select></label>
    <p class="bm-caption">Texas is picked to start because its line crosses Colorado’s: each state keeps more at different pay.</p>
  </div>
  <p class="page-summary">One parent, kids 3 and 7, 40 hours a week. From ${money(coloradoLeads.from)} to ${money(coloradoLeads.to)} a year they keep <strong>about ${money(coloradoLeads.least)} to ${money(coloradoLeads.most)} a month more in Colorado than in Texas</strong>. At ${money(coloradoCare.at)} Colorado’s child care help has ended, and they keep <strong>${money(texasLead)} a month more in Texas than in Colorado</strong>.</p>
  ${twoStateChart()}
  <p class="bm-caption">Both lines count every program the family qualifies for and each state’s typical child care bill (${money(coloradoBill)} a month in Colorado, ${money(texasBill)} in Texas). That puts Colorado ${money(wicGap)} a month above Maria’s own page, where WIC isn’t counted.</p>
  <div class="bm-row">
    <button class="bm-button bm-button--primary" id="cite" type="button">Copy citation</button>
    <button class="bm-button" id="download" type="button">Download the data</button>
  </div>
</div>`;
}

/** One letter page with the screen's own verdict, curve, table and drops. */
export function handout(state) {
  const anonymous = state.anonymousHandout;
  const household = anonymous ? { ...HOME, view: "maria", getsWic: state.getsWic } : state;
  return `
<header class="page-handout__header">
  <p class="bm-wordmark"><span>The Benefits Meter<span class="bm-wordmark__tagline">Run it before you say yes.</span></span></p>
  ${when(!anonymous, `<p>Maria, kids 3 and 7, El Paso County, Colorado<br>${rate(state.wage)} an hour, ${state.hours} hours a week</p>`)}
</header>
${notCounted(state)}
${anonymous ? '<h1 class="bm-page-title">What changes as pay rises</h1><p>For one parent with two young children in El Paso County, Colorado, working 40 hours a week.</p>' : verdictBand(state)}
${moneyCurve(household, { showPins: !anonymous })}
${when(!anonymous, `<section>${moneyTable(state)}</section>`)}
<section><h2 class="bm-card__title">What happens at each drop</h2>${dropList(household)}</section>
${when(state.wicOnHandout, helpBand(state, { anonymous }))}
<section><h2 class="bm-card__title">Before a raise starts</h2><p>${COPY.tell}</p></section>
<p class="page-handout__footer">${COPY.estimate} ${COPY.rules} ${COPY.scope}</p>`;
}
