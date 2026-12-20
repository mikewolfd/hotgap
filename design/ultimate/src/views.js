// HTML for each part of the product, built only from facts.js and the design system's classes.
// Pure strings, no DOM, so the build can render the same markup into the design system's previews.
import {
  COPY,
  HIGHEST_YEARLY_PAY,
  HOME,
  NEARLY,
  OFFICE,
  ROWS,
  atTaxTime,
  capitalize,
  change,
  colorado,
  comparison,
  drops,
  hourlyPay,
  householdAt,
  kept,
  money,
  keptEachMonth,
  monthly,
  newFamilyLimit,
  nextDrop,
  payOptions,
  perMonth,
  pinnedComparisons,
  programs,
  rate,
  reader,
  reports,
  samePick,
  signedMoney,
  thousands,
  today,
  unclaimedWic,
  verdict,
  weeks,
} from "./facts.js";
import {
  card,
  disclosure,
  dropLine,
  each,
  explainedButton,
  forScreenReaders,
  gridlines,
  highestPay,
  linePath,
  listOf,
  moneyScale,
  onScale,
  payTicks,
  plotSvg,
  scrollRegion,
  twice,
  when,
} from "./html.js";

const signedChange = (n) => {
  const tone = n > 0 ? " bm-change--up" : n < 0 ? " bm-change--down" : "";
  return `<span class="bm-change${tone}">${n ? forScreenReaders(", change ") + signedMoney(n) : twice("–", ", no change")}</span>`;
};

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
    : `${mayQualify}, up to about ${money(wic.until)} a year.`;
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

/** A tag goes under its dot when there is no room over it. One with two answers is longer, and wraps in large text, so it needs more. */
const sitsUnder = (y, hasTwoAnswers) => y < (hasTwoAnswers ? 55 : 24);

/** Money kept at every pay. `showPins: false` leaves out anything about this household's own pay. */
export function moneyCurve(state, { showPins = true } = {}) {
  const who = reader(state);
  const now = today(state);
  const compared = showPins ? comparison(state) : null;
  const value = (p) => monthly(kept, p, state);
  const scale = moneyScale(colorado.map(value));
  const place = (p) => [onScale(p.pay), scale.yOf(value(p))];
  const position = (p) => {
    const [x, y] = place(p);
    return `--x:${x};--y:${y}`;
  };
  const upcoming = nextDrop(state);

  const pinned = compared?.household ?? now;
  const showBothDots = compared && Math.abs(onScale(pinned.pay) - onScale(now.pay)) >= 4;
  const isNearTop = sitsUnder(scale.yOf(value(pinned)), pinned.besideDrop);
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
  <div class="bm-chart__drop-labels" aria-hidden="true">
    <p class="bm-chart__drop-label${labelBefore ? " bm-chart__drop-label--before" : ""}" style="--x:${onScale(upcoming.to)}">
      ${capitalize(upcoming.words.replace(/ and a health premium starts$/, ""))} ${when(pinned.pay < upcoming.to, `<br>${signedMoney(-upcoming.lossPerMonth)} a month`)}
    </p>
  </div>`;

  return `
<figure class="bm-card bm-chart bm-chart--scaled">
  <figcaption class="bm-chart__caption">
    <h2 class="bm-card__title">Money ${who.keeps} as pay rises</h2>
    <span class="bm-caption">averaged over a year, before rent</span>
  </figcaption>
  ${upcoming ? dropLabel() : ""}
  <div class="bm-chart__plot">
    ${gridlines(scale)}
    ${plotSvg(label, each(drops(state), ({ to }) => dropLine(to)) + `<path class="bm-chart__line" d="${linePath(colorado.map(place))}"></path>`)}
    ${showPins ? pins() : ""}
  </div>
  <div class="bm-chart__axis${showPins ? " bm-chart__axis--two-lines" : ""}" aria-hidden="true">
    ${payTicks([0, 75000, 150000])}
    ${when(showPins, `<span class="bm-chart__tick bm-chart__tick--second-line" style="--x:${onScale(now.pay)}">${thousands(now.pay)} = ${who.axis}</span>`)}
  </div>
</figure>`;
}

// ---- lists and tables ----

/** Every drop in words. `aheadOnly` leaves out the ones today's pay is already past. */
export function dropList(state, { aheadOnly = false } = {}) {
  const { would } = reader(state);
  const item = ({ from, to, lossPerMonth, words, isCare }) => `
  <li class="bm-drops__item">
    <span class="bm-drops__pay">$${Math.floor(hourlyPay(to, state))}/hr<span class="bm-drops__yearly">${thousands(to)} a year</span></span>
    <span>${capitalize(words)}. ${capitalize(would)} keep about ${money(lossPerMonth)} a month less at ${money(to)} a year than at ${money(from)}.${when(isCare, ` New families are cut off sooner, at ${money(newFamilyLimit)}.`)}</span>
  </li>`;
  return `<ul class="bm-drops" role="list">${each(
    drops(state).filter(({ to }) => !aheadOnly || to > today(state).pay),
    item,
  )}</ul>`;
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
    ${row({ name: "Of that, each month", amount: keptEachMonth })}
    <tr><th scope="row">And once, at tax time</th>${each(columns, ({ household }, i) => `<td>${money(atTaxTime(household))}${i ? signedChange(atTaxTime(household) - atTaxTime(now)) : ""}</td>`)}</tr>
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

/** Money kept at every week length, at one hourly pay. */
export function hoursCurve(state) {
  const { wage, first, last, list, now, best, near } = weeks(state);
  const x = (hours) => +(((hours - first) / (last - first || 1)) * 100).toFixed(1);
  const scale = moneyScale(list.map(({ keeps, orKeeps }) => Math.max(keeps, orKeeps ?? 0)));
  // A week beside a drop has two answers, so the line falls there instead of sloping.
  const line = list.flatMap(({ hours, keeps, orKeeps }) =>
    [orKeeps, keeps].filter((amount) => amount !== null).map((amount) => [x(hours), scale.yOf(amount)]),
  );
  const answer = ({ keeps, orKeeps }) => `${when(orKeeps, `${money(orKeeps)} or `)}${money(keeps)}`;
  const label =
    `Money kept each month for weeks of ${first} to ${last} hours at ${rate(wage)} an hour: ${answer(list[0])} at ${first} hours, ` +
    `${money(best.keeps)} at ${best.hours}, the most, and ${answer(list.at(-1))} at ${last}.`;
  const ticks = list.filter(({ hours }) => hours % 10 === 0 && hours > first + 1 && hours < last - 3);
  const landmarks = list.filter(({ hours }) => (hours % 5 === 0 && hours >= 20) || hours === best.hours);
  const rows = [...landmarks.filter(({ hours }) => hours !== now.hours), now].sort((a, b) => a.hours - b.hours);
  const position = `--x:${x(now.hours)};--y:${scale.yOf(now.keeps)}`;
  return `
<p>${near.from < near.to ? `At ${rate(wage)} an hour, <strong>any week from ${near.from} to ${near.to} hours</strong> keeps about the same, within ${money(NEARLY)} a month. The most is ${money(best.keeps)}, at ${best.hours} hours.` : `At ${rate(wage)} an hour, <strong>${best.hours} hours a week</strong> keeps the most of any week from ${first} to ${last} hours: about ${money(best.keeps)} a month.`}</p>
<figure class="bm-chart bm-chart--scaled">
  <div class="bm-chart__plot">
    ${gridlines(scale)}
    ${plotSvg(label, `<path class="bm-chart__line" d="${linePath(line)}"></path>`)}
    <div aria-hidden="true">
      <span class="bm-chart__dot" style="${position}"></span>
      <span class="bm-chart__tag${when(sitsUnder(scale.yOf(now.keeps), now.orKeeps), " bm-chart__tag--below")}" style="${position}">${now.hours}h now: ${answer(now)}</span>
    </div>
  </div>
  <div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
    <span class="bm-chart__tick" style="--x:0">${first}h</span>
    ${each(ticks, ({ hours }) => `<span class="bm-chart__tick bm-chart__optional" style="--x:${x(hours)}">${hours}h</span>`)}
    ${when(last > first, `<span class="bm-chart__tick" style="--x:100">${last}h</span>`)}
    <span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">hours a week</span>
  </div>
</figure>
<div class="bm-table-scroll"${scrollRegion("Money kept each month by weekly hours")}>
  <table class="bm-table">
    <caption class="bm-sr-only">Money kept each month by weekly hours</caption>
    <thead><tr><th scope="col">Hours a week</th><th scope="col">${capitalize(reader(state).keeps)} each month</th></tr></thead>
    <tbody>${each(rows, (week) => `<tr><th scope="row">${week.hours}${when(week.hours === now.hours, ", now")}</th><td>${answer(week)}</td></tr>`)}</tbody>
  </table>
</div>
<p class="bm-caption">Counts hours as a change in pay only, with every week the same. Some programs also have their own rules about hours.</p>`;
}

// ---- fixed copy ----

const whatCounts = (state) =>
  `Counted here: the food money (SNAP), child care help${state.getsWic ? ", health coverage and WIC" : " and health coverage"} ${reader(state).gets}.${when(!state.getsWic, " WIC isn’t counted.")}`;

const howItsMade = (state) => `
<p>${COPY.kept} ${whatCounts(state)}</p>
<p>Each monthly figure is a year’s total divided by 12, with every week the same. If your hours swing, use a usual week, and add a heavy week to see both.</p>
<p>Tax credits are only the part paid out as a refund, once a year at tax time. The rest already lowers the taxes line.</p>
<p>No health plan through work is counted.</p>
<p>The child care bill is a typical one for El Paso County. Child care help is worked out for a family already getting it. A new family is cut off sooner, at ${money(newFamilyLimit)} a year.</p>
<p>2026 program rules, checked at every $1,000 of yearly pay. That is why a drop is given as a range of pay, not an exact one.</p>`;

export const shareButtons = () =>
  explainedButton("copy-answers", "Copy link with my answers", "Anyone with the link sees what you entered.") +
  explainedButton("copy-blank", "Copy blank link", "Opens the questions fresh, nothing about you in it.");

const callOffice = `<a class="bm-button bm-button--explained" href="tel:${OFFICE.phone.replaceAll("-", "")}">Call ${OFFICE.name}<span class="bm-button__detail">${OFFICE.phone}</span></a>`;

export const stopCard = () => `
<section class="bm-card bm-card--stop">
  <div class="bm-card__body">
    <h1 class="bm-card__headline">This page can’t count help for them yet</h1>
    <p>Someone in the home is on Medicare, SSI or Social Security retirement. Their help follows different rules, so their part of the picture would be wrong.</p>
    <p><strong>Kids in the home may still get help</strong> with food, health coverage and school meals.</p>
    <p>${callOffice}</p>
    <p>For the person on Medicare, SSI or Social Security, free help near you:</p>
    <div class="bm-row">
      <a class="bm-button" href="tel:18006771116">Eldercare Locator: 1-800-677-1116</a>
      <a class="bm-button" href="https://www.shiphelp.org">Medicare: shiphelp.org</a>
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
    ${disclosure("hours", "Which hours keep the most", hoursCurve(state))}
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
    ${disclosure("hours", "Which hours keep the most", hoursCurve(state))}
    ${disclosure("made", "How these numbers are made", howItsMade(state))}
    ${disclosure("share", "Share this", shareButtons())}
  </div>
  ${notes}
</div>`;

/** What to ask about a raise. `pay` is the raise, when there is one to name. */
function question(state, pay) {
  const isHers = state.view !== "maria" && pay;
  const raise = pay ? `If ${isHers ? "her" : "my"} pay goes to ${pay}` : "If my pay goes up";
  return `“${raise}, what happens to ${isHers ? "her" : "my"} child care help, and when?”`;
}
const raiseNamed = (compared) => (compared.isHeavy ? `${compared.hours} hours a week` : `${rate(compared.wage)} an hour`);

/** Shown only when the compared pay is a raise: the moment it matters. */
function tellThem(state) {
  const compared = comparison(state);
  if (!compared || compared.household.pay <= today(state).pay) return "";
  const row = ({ program, by }) => `<li class="bm-reports__item"><strong>${program}</strong><span>${by}</span></li>`;
  return card(
    "Who to tell about the raise",
    `<div class="bm-card__body">
      <ul class="bm-reports" role="list">${each(reports(state), row)}</ul>
      <p>Not sure? Call and ask: ${question(state, raiseNamed(compared))}</p>
      <p>${callOffice}</p>
    </div>`,
  );
}

/** The calculator's main area, for the helper or for Maria. */
export function calculator(state) {
  if (isStopped(state)) return `<div class="bm-page__main page-narrow">${stopCard()}</div>`;
  return state.view === "maria" ? mariaView(state) : helperView(state);
}

/** One letter page with the screen's own verdict, curve, table and drops. */
export function handout(state) {
  const anonymous = state.anonymousHandout;
  const household = anonymous ? { ...HOME, view: "maria", getsWic: state.getsWic } : state;
  const compared = comparison(household);
  const raise = compared?.household.pay > today(household).pay ? compared : null;
  return `
<header class="page-handout__header">
  <p class="bm-wordmark"><span>The Benefits Meter<span class="bm-wordmark__tagline">Run it before you say yes.</span></span></p>
  ${when(!anonymous, `<p>Maria, kids 3 and 7, El Paso County, Colorado<br>${rate(state.wage)} an hour, ${state.hours} hours a week</p>`)}
</header>
${notCounted(state)}
${anonymous ? '<h1 class="bm-page-title">What changes as pay rises</h1><p>For one parent with two young children in El Paso County, Colorado, working 40 hours a week.</p>' : verdictBand(state)}
${moneyCurve(household, { showPins: !anonymous })}
${when(!anonymous, `<section>${moneyTable(state)}</section>`)}
${when(anonymous || nextDrop(state), `<section><h2 class="bm-card__title">${anonymous ? "What happens at each drop" : "The drops ahead"}</h2>${dropList(household, { aheadOnly: !anonymous })}</section>`)}
${when(state.wicOnHandout, helpBand(state, { anonymous }))}
<section><h2 class="bm-card__title">Who to tell about a raise</h2><p>${reports(household)
    .map(({ program, by }) => `<strong>${program}</strong> ${by}.`)
    .join(
      " ",
    )} Not sure? Call ${OFFICE.name}, <strong>${OFFICE.phone}</strong>, and ask: ${question(household, raise && raiseNamed(raise))}</p></section>
<p class="page-handout__footer">${COPY.estimate} ${COPY.rules} ${COPY.scope}</p>`;
}
