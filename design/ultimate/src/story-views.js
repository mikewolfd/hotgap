// HTML for the reporters' page. `shown` is the states on it: none for the whole country, then one or two.
// Pure strings, like views.js, so the design system's previews are the same markup.
import { COPY, HIGHEST_YEARLY_PAY, STEP, capitalize, money, perMonth, signedMoney, states, thousands } from "./facts.js";
import {
  card,
  disclosure,
  dropLine,
  each,
  explainedButton,
  gridlines,
  highestPay,
  linePath,
  listOf,
  moneyScale,
  onScale,
  payTicks,
  plotSvg,
  scrollRegion,
  when,
} from "./html.js";
import {
  PAY,
  USUAL_RAISE,
  byPay,
  countOver,
  changesOver,
  coveredAt,
  cutOffSooner,
  endedBy,
  everyState,
  everywhere,
  examples,
  findState,
  finding,
  helpSaid,
  howItEnds,
  keptIn,
  moreOnFewerCents,
  ofADollar,
  partlyCovered,
  percent,
  raiseByState,
  raiseFinding,
  stateSteps,
  whereShown,
  whyAhead,
} from "./story-facts.js";

const lineColor = (position) => (position ? "bm-line-two" : "bm-line-one");
const kept = (p) => perMonth(p.net);
const lineOf = ({ points }, { yOf }) => points.map((p) => [onScale(p.pay), yOf(kept(p))]);
/** The link to a state's own page. The page passes its own, which also carries the calculator's answers. */
const plainAddress = (codes) => `#story${codes.map((code, i) => `&${i ? "with" : "state"}=${code}`).join("")}`;

/** What a drop label says, on the page and on the picture: where, why and how much. */
const dropSaid = ({ name, drop }) => [`${name} at ${thousands(drop.to)}`, drop.words, `${signedMoney(-drop.loss)} a month`];
const dropSaidInOneLine = (state) => {
  const [where, why, howMuch] = dropSaid(state);
  return `${where}: ${why}, ${howMuch}`;
};

// ---- the help itself ----

const ALL = { left: 0, top: 0, width: 150, height: 100 };
/** The share of the bill covered as pay rises, as a solid shape. Full height is all of it. */
function helpPath({ help: { covered } }, { left, top, width, height } = ALL) {
  const places = covered.map((share, i) =>
    [left + (i / (covered.length - 1)) * width, top + (1 - share) * height].map((n) => +n.toFixed(1)),
  );
  const turns = places.filter(([, y], i) => y !== places[i - 1]?.[1] || y !== places[i + 1]?.[1]);
  return `M${left},${top + height}${turns.map(([x, y]) => `L${x},${y}`).join("")}V${top + height}Z`;
}
/** Where a new family is cut off, across the same width, when that is sooner. */
const newFamilyAt = (state, { left, width } = ALL) => left + (onScale(cutOffSooner(state)) / 100) * width;
function helpShape(state) {
  const x = newFamilyAt(state).toFixed(1);
  const line = when(cutOffSooner(state), `<line class="bm-help-shape__mark" x1="${x}" y1="0" x2="${x}" y2="${ALL.height}"></line>`);
  return `<svg class="bm-help-shape" viewBox="0 0 ${ALL.width} ${ALL.height}" preserveAspectRatio="none" aria-hidden="true"><path d="${helpPath(state)}"></path>${line}</svg>`;
}

/** Larger ones, each with what it shows in words beside it. `say(state)` is the words. */
export const helpShapes = (list, say) =>
  `<ul class="bm-help-shapes" role="list">${each(list, (state) => `<li class="bm-help-shapes__item">${helpShape(state)}<p>${say(state)}</p></li>`)}</ul>`;

/** The pay where help ends, short. */
const endsAt = ({ help }) => (help.ends ? thousands(help.ends) : `${thousands(HIGHEST_YEARLY_PAY)}+`);
const HOW_TO_READ =
  "Full height is the whole bill. The figure is the yearly pay where help ends, and a straight right edge is a sudden stop. A white line is where a new family is cut off, when that is sooner.";

/**
 * Every state, for finding your own: a map where there is room, and an alphabetical grid where there isn't,
 * so the figures never have to go. A picture: the menu above it does the same job by keyboard.
 */
export function stateMap() {
  const label =
    `Map of the 50 states and DC. Each square shows how much of the child care bill is covered as this family’s yearly pay rises from $0 to ${highestPay}. ` +
    `${examples()
      .map((state) => `In ${state.name}, help ${howItEnds(state)}`)
      .join(". ")}. Every state is in the table below.`;
  const tile = (state) =>
    `<span class="bm-map__tile" data-state="${state.code}" style="--row:${state.row};--column:${state.column}">${state.code}${helpShape(state)}<span class="bm-map__value">${endsAt(state)}</span></span>`;
  return `
<figure class="bm-card">
  <figcaption class="bm-card__header">
    <h2 class="bm-card__title">Find your state</h2>
    <p class="bm-card__note">How much of the child care bill is covered, as yearly pay rises from $0 to ${highestPay}</p>
  </figcaption>
  <div class="bm-card__body">
    <div class="bm-frame"><div class="bm-map" id="map" role="img" aria-label="${label}">${each(everyState, tile)}</div></div>
    <p>${HOW_TO_READ}</p>
    <p class="bm-caption">A gap on the left is too little paid work to get help. Each state’s biggest county.</p>
  </div>
</figure>`;
}

const AS_AN_EXAMPLE = ["A lot of help, and it lasts", "A lot of help, then a sudden stop", "A sudden stop, early on", "No sudden stop"];
/** Four real states to learn the squares from. */
const waysItGoes = () =>
  card(
    "Four ways it goes",
    `<div class="bm-card__body">${helpShapes(examples(), (state) => `<strong>${AS_AN_EXAMPLE[examples().findIndex(({ code }) => code === state.code)]}.</strong> In ${state.name} it ${howItEnds(state)}.`)}</div>`,
  );

const names = (list) => listOf(list.map(({ name }) => name));

/** What the squares can't say. */
function whatToKnow() {
  const { fromCare, all, cutOffSooner: sooner } = everywhere();
  return card(
    "What to know",
    `<div class="bm-card__body">
      <p><strong>A bigger drop often means there was more help to lose.</strong> One raise of $1,000 a year costs this family over $1,000 a month in ${countOver(1000)}. Once help has ended, they are no worse off than the same family that never had it.</p>
      <p><strong>It is mostly child care.</strong> In ${fromCare} of the ${all}, counting DC, the biggest single drop in what they keep is that help ending.</p>
      <p><strong>These are the rules, not who gets help or what it costs.</strong> Some counties have waiting lists. In ${sooner} of the ${all}, a new family is cut off at lower pay.</p>
      <p><strong>At ${money(PAY)}, help has already ended</strong> in ${names(endedBy(PAY))}. Below that pay, they help too. It covers less than half in ${names(partlyCovered(PAY))}.</p>
    </div>`,
  );
}

const PAYS = Array.from({ length: 15 }, (_, i) => (i + 1) * 10000);
const payOptions = (pays, chosen) =>
  pays.map((pay) => `<option value="${pay}"${when(pay === chosen, " selected")}>${money(pay)}</option>`).join("");

/** Where an amount sits, 0 to 1, on one scale for every state. It starts near the lowest, not at $0, because a dot's place means nothing by its length. */
function scaleOf(changes) {
  const amounts = changes.flatMap(({ before, after }) => [before, after]);
  const least = Math.floor(Math.min(...amounts) / 500) * 500;
  const span = Math.max(...amounts) - least;
  return (amount) => (amount - least) / span;
}

/** One bigger raise in every state: what they keep before and after it, and how much of each extra dollar that is. The reader picks the raise. */
export function raiseInEveryState(raise = USUAL_RAISE) {
  const { title, detail } = raiseFinding(raise);
  const changes = raiseByState(raise);
  const at = scaleOf(changes);
  const across = (amount) => (at(amount) * 100).toFixed(1);
  const row = ({ code, name, before, after, share }) => `
    <span class="bm-gains__row${when(after < before, " bm-gains__row--loss")}" data-state="${code}" style="--from:${across(before)};--to:${across(after)}"><span>${name}</span><span class="bm-gains__track"><span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">${money(after)}</span><span class="bm-gains__value">${ofADollar(share)}</span></span>`;
  const label = `${title}. Kept each month at ${money(raise.from)}, then at ${money(raise.to)}, and how much of each extra dollar that is. ${changes
    .map(({ name, before, after, share }) => `${name}, ${money(before)}, ${money(after)}, ${ofADollar(share)}`)
    .join("; ")}.`;
  return `
<section class="bm-card" id="raise">
  <header class="bm-card__header">
    <h2 class="bm-card__title">${title}</h2>
    <div class="bm-row">
      <label class="bm-field"><span class="bm-sr-only">Pay now</span><select class="bm-field__input" id="raise-from">${payOptions(PAYS.slice(0, -1), raise.from)}</select></label>
      <span>to</span>
      <label class="bm-field"><span class="bm-sr-only">Pay after the raise</span><select class="bm-field__input" id="raise-to">${payOptions(
        PAYS.filter((pay) => pay > raise.from),
        raise.to,
      )}</select></label>
    </div>
  </header>
  <div class="bm-card__body">
    <p>The rest goes to taxes, health premiums, and help that shrinks or stops. ${detail} Change either pay.</p>
    ${centsCanMislead(raise)}
    <div class="bm-frame">
      <p class="bm-gains__key" aria-hidden="true">
        <span><span class="bm-gains__dot"></span> kept a month at ${money(raise.from)}</span>
        <span><span class="bm-gains__dot bm-gains__dot--after"></span> at ${money(raise.to)}, then that amount</span>
        <span><span class="bm-gains__value">¢</span> kept of each extra dollar</span>
        <span class="bm-gains__row--loss"><span class="bm-gains__value">red</span> less than before</span>
      </p>
      <div class="bm-gains" id="raise-bars" role="img" aria-label="${label}">${each(changes, row)}</div>
    </div>
    <p class="bm-caption">Where they’re left with the most, before rent, comes first. ${COPY.kept}</p>
    <p><button class="bm-button" id="save-raise" type="button">Save this chart</button></p>
  </div>
</section>`;
}

/** The words of a piece of HTML, for a picture. */
const inWords = (html) => html.replace(/<[^>]+>/g, "");

/** Two real states where the one that keeps fewer cents still leaves them with more. */
function centsCanMislead(raise) {
  const pair = moreOnFewerCents(raise);
  if (!pair) return "";
  const [better, steepest] = pair;
  const cents = better.share < 0 ? `lose ${ofADollar(-better.share)} on` : `keep ${ofADollar(better.share)} of`;
  return `<p><strong>Cents alone can mislead.</strong> In ${better.name} they ${cents} each extra dollar, and in ${steepest.name} they keep ${ofADollar(steepest.share)}. Yet at both pays they are left with more in ${better.name}: after the raise, ${money(better.after)} a month against ${money(steepest.after)} in ${steepest.name}.</p>`;
}

/** Every state's line, small, all on one scale so their shapes can be compared. */
export function smallCurves(list, addressOf = plainAddress) {
  const scale = moneyScale(everyState.map(({ points }) => kept(points.at(-1))));
  const item = (state) => `
  <li>
    <a class="bm-small-curve" href="${addressOf([state.code])}">
      <span class="bm-small-curve__name">${state.name}</span>
      <span class="bm-small-curve__detail">${signedMoney(-state.drop.loss)} at ${thousands(state.drop.to)}</span>
      <svg class="bm-small-curve__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">${dropLine(state.drop.to)}<path class="bm-chart__line" d="${linePath(lineOf(state, scale))}"></path></svg>
    </a>
  </li>`;
  return `<ul class="bm-small-curves" role="list">${each(list, item)}</ul>`;
}

function everyStateTable(raise) {
  const raised = new Map(raiseByState(raise).map((state) => [state.code, state]));
  const row = (state) => {
    const { before, after, share } = raised.get(state.code);
    const { name, county, help, drop } = state;
    const how = { lasts: "Lasts", stops: "All at once", fades: "Fades out" }[help.ending];
    return `
    <tr><th scope="row">${name}<span class="bm-table__note">${county}</span></th><td>${percent(coveredAt(state, PAY))}<span class="bm-table__note">of ${money(perMonth(state.points[PAY / STEP].childcareBill))} a month</span></td><td>${help.ends ? money(help.ends) : `Past ${highestPay}`}${when(cutOffSooner(state), `<span class="bm-table__note">new family: ${money(cutOffSooner(state))}</span>`)}</td><td>${how}</td><td>${money(before)}</td><td>${money(after)}</td><td>${ofADollar(share)}</td><td>${money(drop.loss)}<span class="bm-table__note">at ${money(drop.to)}: ${drop.words}</span></td></tr>`;
  };
  return `
<div class="bm-table-scroll"${scrollRegion("Every state’s help, raise and biggest drop")}>
  <table class="bm-table">
    <caption class="bm-sr-only">Child care help, one raise and the biggest drop in each state, by name</caption>
    <thead><tr><th scope="col">State</th><th scope="col">Child care bill covered at ${money(PAY)}</th><th scope="col">Help ends at</th><th scope="col">How</th><th scope="col">Kept a month at ${money(raise.from)}</th><th scope="col">Kept a month at ${money(raise.to)}</th><th scope="col">Kept of each extra dollar</th><th scope="col">Biggest drop a month</th></tr></thead>
    <tbody>${each(everyState, row)}</tbody>
  </table>
</div>`;
}

// ---- finding room on a chart ----
// All in shares of the plot, 0 to 100 each way, so one answer serves the page and the picture.

/** A phone leaves words the least room, so what fits there fits everywhere. Sizes in pixels. */
const PHONE = { width: 248, height: 220, letter: 7.8, tall: 18, gap: 5 };

/** How much of a line a box would hide: the length of every stretch that passes through it. A line is its points, left to right. */
const hides = (line, { left, right, top, bottom }) =>
  line.slice(1).reduce((hidden, [x, y], i) => {
    const [x0, y0] = line[i];
    const passes = x >= left && x0 <= right && Math.max(y, y0) >= top && Math.min(y, y0) <= bottom;
    return hidden + (passes ? Math.hypot(x - x0, y - y0) : 0);
  }, 0);
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** A clear place for a line's name: over the line and ending at a point on it, or under it and starting there. */
function roomForName(name, line, lines, taken, { width, height, letter, tall, gap }) {
  const [w, h] = [((name.length * letter) / width) * 100, (tall / height) * 100];
  const [gapX, gapY] = [(gap / width) * 100, (gap / height) * 100];
  for (let i = 136; i >= 14; i -= 2) {
    const [x, y] = line[i];
    const over = { isOver: true, left: x - w - gapX, right: x, top: y - h - gapY * 2, bottom: y - gapY / 2 };
    const under = { isOver: false, left: x, right: x + w + gapX, top: y + gapY / 2, bottom: y + h + gapY * 2 };
    const clear = [over, under].find(
      (box) =>
        box.left >= 0 &&
        box.right <= 100 &&
        box.top >= 0 &&
        box.bottom <= 100 &&
        !lines.some((other) => hides(other, box)) &&
        !taken.some((other) => meets(other, box)),
    );
    if (clear) return { ...clear, x, y };
  }
  return null;
}

/** Where everything goes on a chart of one or two states. */
function layOut(shown, room = PHONE) {
  const scale = moneyScale(
    shown.flatMap(({ points }) => points.map(kept)),
    7500,
  );
  const { yOf } = scale;
  const lines = shown.map((state) => lineOf(state, scale));
  const marks = shown.map(({ drop }) => [
    [onScale(drop.to), 0],
    [onScale(drop.to), 100],
  ]);

  // A drop label starts at its drop, or ends there. Of two, the earlier ends and the later starts, if both have room.
  const at = shown.map(({ drop }) => onScale(drop.to));
  const isPair = shown.length === 2;
  const earlier = at.indexOf(Math.min(...at));
  const endsThere = at.map((x, i) => (isPair ? i === earlier : x > 58));
  const isStacked = isPair && (Math.min(...at) < 22 || Math.max(...at) > 55);

  const taken = [];
  let lead = null;
  if (isPair && finding(shown).lead) {
    // The finding's figure, pinned to the line that is ahead at the pay it is about.
    const { ahead } = finding(shown);
    const said = `${money(finding(shown).lead)} more`;
    const [x, y] = [onScale(PAY), yOf(keptIn(ahead, PAY))];
    const [w, h] = [((said.length * room.letter + room.gap * 3) / room.width) * 100, ((room.tall + room.gap) / room.height) * 100];
    const away = ((room.gap * 2.5) / room.height) * 100;
    const left = x - (x / 100) * w;
    const over = { left, right: left + w, top: y - away - h, bottom: y - away };
    const under = { left, right: left + w, top: y + away, bottom: y + away + h };
    const cost = (box) => lines.reduce((sum, line) => sum + hides(line, box), 0) + (box.top < 0 || box.bottom > 100 ? 1000 : 0);
    const isBelow = cost(under) < cost(over);
    taken.push(isBelow ? under : over);
    lead = { said, x, y, isBelow, position: shown.indexOf(ahead) };
  }
  const names = !isPair
    ? []
    : shown.flatMap((state, position) => {
        const spot = roomForName(state.name, lines[position], [...lines, ...marks], taken, room);
        if (!spot) return []; // the drop labels still name it
        taken.push(spot);
        return [{ ...spot, name: state.name, position }];
      });
  return { lines, names, lead, scale, isStacked, endsThere };
}

// ---- the chart ----

export function stateChart(shown) {
  const { lines, names, lead, scale, isStacked, endsThere } = layOut(shown);
  const label =
    `Money kept each month in ${listOf(shown.map(({ name }) => name))} as yearly pay rises from $0 to ${highestPay}. ` +
    shown.map(({ name, drop }) => `${name} drops by ${money(drop.loss)} a month at ${money(drop.to)}.`).join(" ");

  const shapes = shown
    .map(({ drop }, position) => {
      const line = `<path class="bm-chart__line${when(position, " bm-chart__line--compare")} ${lineColor(position)}" d="${linePath(lines[position])}"></path>`;
      return dropLine(drop.to, ` ${lineColor(position)}`) + line;
    })
    .reverse()
    .join("");

  const dropLabel = (state, position) =>
    isStacked
      ? `<p class="bm-chart__drop-label ${lineColor(position)}" style="--x:0">${dropSaidInOneLine(state)}</p>`
      : `<p class="bm-chart__drop-label${when(endsThere[position], " bm-chart__drop-label--before")} ${lineColor(position)}" style="--x:${onScale(state.drop.to)}">${dropSaid(state).join("<br>")}</p>`;
  const nameOf = ({ name, x, y, isOver, position }) =>
    `<span class="bm-chart__name${when(!isOver, " bm-chart__name--under")} ${lineColor(position)}" style="--x:${x};--y:${y}">${name}</span>`;
  const pin = ({ said, x, y, isBelow, position }) => `
    <span class="bm-chart__dot ${lineColor(position)}" style="--x:${x};--y:${y}"></span>
    <span class="bm-chart__tag${when(isBelow, " bm-chart__tag--below")}" style="--x:${x};--y:${y}">${said}</span>`;

  return `
<figure class="bm-card bm-chart bm-chart--scaled bm-chart--tall">
  <figcaption class="bm-chart__caption">
    <h2 class="bm-card__title">Money kept each month</h2>
    <p class="bm-chart__key">${COPY.kept}</p>
  </figcaption>
  <div class="bm-chart__drop-labels${when(isStacked, " bm-chart__drop-labels--stacked")}" aria-hidden="true">${each(shown, dropLabel)}</div>
  <div class="bm-chart__plot">
    ${gridlines(scale)}
    ${plotSvg(label, shapes)}
    <div aria-hidden="true">${each(names, nameOf)}${lead ? pin(lead) : ""}</div>
  </div>
  <div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
    ${payTicks([0, 50000, 100000, 150000])}
    <span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">yearly pay</span>
  </div>
  <p class="bm-caption">${COPY.assumes} ${COPY.careLimit}</p>
</figure>`;
}

/** One state: every drop in it. Two: the biggest in each. */
export function stateDrops(shown) {
  const item = ({ label, detail = "", position, from, loss, words }) => `
  <li class="bm-drops__item">
    <span class="bm-drops__pay ${lineColor(position)}">${label}${when(detail, `<span class="bm-drops__yearly">${detail}</span>`)}</span>
    <span>${capitalize(words)}. They’d keep ${money(loss)} a month less there than at ${money(from)}.</span>
  </li>`;
  const items =
    shown.length === 1
      ? stateSteps(shown[0]).map((step) => ({ ...step, label: `At ${money(step.to)}`, position: 0 }))
      : shown.map(({ name, drop }, position) => ({ ...drop, label: name, detail: `at ${money(drop.to)}`, position }));
  return `<ul class="bm-drops" role="list">${each(items, item)}</ul>`;
}

function payTable(shown) {
  const row = ({ pay, kept: amounts, lead, more }) => `
    <tr><th scope="row">${money(pay)}</th>${amounts.map((amount) => `<td>${money(amount)}</td>`).join("")}${when(
      shown.length === 2,
      `<td>${more ? `${money(lead)}<span class="bm-table__note">more in ${more}</span>` : "the same"}</td>`,
    )}</tr>`;
  return `
<div class="bm-table-scroll"${scrollRegion("Money kept each month, by pay")}>
  <table class="bm-table">
    <caption class="bm-sr-only">Money kept each month, by yearly pay</caption>
    <thead><tr><th scope="col">Yearly pay</th>${each(shown, ({ name }) => `<th scope="col">${name}</th>`)}${when(shown.length === 2, '<th scope="col">Difference</th>')}</tr></thead>
    <tbody>${each(byPay(shown), row)}</tbody>
  </table>
</div>`;
}

// ---- the pictures to save ----
// Drawn with attributes and tokens only, so they look the same once they have left the page.
// Sized to be read on a phone, which shows them at about a third. `site` is the address to print, once there is one.

const WIDTH = 1200;
const text = (x, y, size, words, { weight = 700, fill = "ink", anchor = "start", font = "sans" } = {}) =>
  `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" font-size="${size}" font-weight="${weight}" fill="var(--bm-${fill})" text-anchor="${anchor}" font-family="var(--font-bm-${font})">${words}</text>`;
const small = { fill: "text-soft", weight: 500 };

/** Breaks words into lines of at most `longest` characters. SVG text doesn't wrap by itself. */
const wrap = (words, longest) =>
  words.split(" ").reduce((lines, word) => {
    const last = lines.at(-1);
    if (last && `${last} ${word}`.length <= longest) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
    return lines;
  }, []);

/** The name, the finding and who it is about, then `draw(top)`, then what it counts and assumes. `draw` returns its shapes and where they end. */
function picture({ title, about, counts = COPY.kept, where, site, draw }) {
  const notes = [...wrap([counts, COPY.assumes, COPY.careLimit, where, "An estimate."].filter(Boolean).join(" "), 84), COPY.rules];
  const sizes = [
    [56, 36],
    [50, 40],
    [46, 45],
  ];
  const [size, longest] = sizes.find(([, letters]) => wrap(title, letters).length <= 2) ?? sizes.at(-1);
  const titleLines = wrap(title, longest);
  const aboutAt = 158 + titleLines.length * 64 - 18;
  const aboutLines = wrap(about, 72);
  const { shapes, bottom } = draw(aboutAt + aboutLines.length * 40 - 10);
  const height = Math.ceil(bottom + 50 + notes.length * 36);
  const svg = `
<svg class="bm-share-image" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${title}. ${COPY.rules}">
  <rect width="${WIDTH}" height="${height}" fill="var(--bm-paper)"/>
  <path d="M64 78h28v-18" fill="none" stroke="var(--bm-brand)" stroke-width="6"/>
  ${text(108, 80, 32, "The Benefits Meter", { weight: 800 })}
  ${when(site, text(1136, 80, 28, site, { ...small, anchor: "end" }))}
  ${titleLines.map((line, i) => text(64, 158 + i * 64, size, line, { weight: 800 })).join("")}
  ${aboutLines.map((line, i) => text(64, aboutAt + i * 40, 30, line, { weight: 500 })).join("")}
  ${shapes}
  ${notes.map((line, i) => text(64, bottom + 46 + i * 36, 26, line, small)).join("")}
</svg>`;
  return { svg, width: WIDTH, height };
}

function mapPicture(site) {
  const draw = (top) => {
    const [wide, tall] = [88, 112];
    const tiles = everyState.map((state) => {
      const [x, y] = [72 + (state.column - 1) * wide, top + 24 + (state.row - 1) * tall];
      const box = { left: x + 6, top: y + 34, width: wide - 16, height: 40 };
      const line = (down, size, words, weight) => text(x + wide / 2 - 2, y + down, size, words, { anchor: "middle", weight });
      return (
        `<rect x="${x}" y="${y}" width="${wide - 4}" height="${tall - 4}" rx="6" fill="var(--bm-card)" stroke="var(--bm-line)" stroke-width="2"/>` +
        `<rect x="${box.left}" y="${box.top}" width="${box.width}" height="${box.height}" fill="var(--bm-fill)"/><path d="${helpPath(state, box)}" fill="var(--bm-bar)"/>` +
        when(
          cutOffSooner(state),
          `<rect x="${(newFamilyAt(state, box) - 1).toFixed(1)}" y="${box.top}" width="2" height="${box.height}" fill="var(--bm-card)"/>`,
        ) +
        line(27, 25, state.code, 700) +
        line(99, 22, endsAt(state), 600)
      );
    });
    const key = [
      ["Each square is one state. Left to right, yearly pay rises", { weight: 700 }],
      [`from $0 to ${highestPay}. Full height is the whole bill.`, { weight: 700 }],
      ["The figure is the yearly pay where help ends.", small],
      ["A straight right edge is a sudden stop.", small],
      ["A white line is where a new family is cut off sooner.", small],
    ].map(([line, look], i) => text(190, top + 54 + i * 39, 27, line, look));
    return { shapes: [...tiles, ...key].join(""), bottom: top + 24 + tall * 8 };
  };
  return picture({
    title: finding([]).title,
    about: "One parent, kids 3 and 7, already getting child care help: how much of the bill it covers as pay rises",
    counts: "", // it shows the bill, not what is kept
    where: "These are the rules, not how many families get help. Each state’s biggest county.",
    site,
    draw,
  });
}

/** Every state's name, dots and amounts, in two columns: a dot with no amount can't be quoted. */
function raisePicture(raise, site) {
  const changes = raiseByState(raise);
  const half = Math.ceil(changes.length / 2);
  const at = scaleOf(changes);
  const dot = (x, y, isAfter, color) =>
    `<circle cx="${x.toFixed(1)}" cy="${y}" r="${isAfter ? 4.5 : 8}" fill="var(--bm-${isAfter ? color : "paper"})" stroke="var(--bm-${color})" stroke-width="3"/>`;
  const draw = (top) => {
    const row = 35;
    const first = top + 88;
    const line = ({ name, before, after, share }, i) => {
      const [left, y] = [i < half ? 64 : 620, first + (i % half) * row];
      const color = after < before ? "drop" : "bar";
      const across = (amount) => left + 206 + at(amount) * 104;
      const [from, to] = [across(before), across(after)];
      return (
        text(left, y, 25, name, { weight: 500 }) +
        `<line x1="${from.toFixed(1)}" y1="${y - 8}" x2="${to.toFixed(1)}" y2="${y - 8}" stroke="var(--bm-${color})" stroke-width="5"/>` +
        dot(from, y - 8, false, color) +
        dot(to, y - 8, true, color) +
        text(left + 412, y, 24, money(after), { anchor: "end", font: "mono", weight: 500 }) +
        text(left + 516, y, 25, ofADollar(share), { fill: after < before ? "bad" : "good", anchor: "end", font: "mono" })
      );
    };
    const y = top + 36;
    const key =
      dot(72, y - 9, false, "bar") +
      text(92, y, 26, `kept a month at ${money(raise.from)}`, { weight: 600 }) +
      dot(452, y - 9, true, "bar") +
      text(472, y, 26, `at ${money(raise.to)}, then that amount`, { weight: 600 }) +
      text(1136, y, 26, "¢ of each extra dollar", { weight: 600, anchor: "end" });
    return { shapes: [key, ...changes.map(line)].join(""), bottom: first + half * row - 10 };
  };
  return picture({
    title: raiseFinding(raise).title,
    about: "One parent, kids 3 and 7, already getting child care help. Where they’re left with the most, before rent, comes first.",
    where: `Each state’s biggest county. ${inWords(centsCanMislead(raise))}`,
    site,
    draw,
  });
}

function chartPicture(shown, site) {
  const room = { width: 948, height: 316, letter: 19, tall: 42, gap: 9 };
  const { lines, names, lead, scale, isStacked, endsThere } = layOut(shown, room);
  const color = (position) => (position ? "compare" : "ink");
  const figure = { fill: "text-muted", weight: 500, font: "mono" };
  const rule = (x1, y1, x2, y2, stroke, width, dash = "") =>
    `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--bm-${stroke})" stroke-width="${width}"${when(dash, ` stroke-dasharray="${dash}"`)}/>`;

  const draw = (top) => {
    const plot = { x: 188, y: top + 154, width: room.width, height: room.height };
    const across = (share) => plot.x + (share / 100) * plot.width;
    const down = (share) => plot.y + (share / 100) * plot.height;
    const [right, foot] = [plot.x + plot.width, plot.y + plot.height];

    const rules = scale.marks.map((amount) => {
      const y = down(scale.yOf(amount));
      return (
        rule(plot.x, y, right, y, amount ? "line" : "control", 2) +
        text(plot.x - 14, y + 9, 26, money(amount), { ...figure, anchor: "end" })
      );
    });
    const ticks = [0, 50000, 100000, 150000].map((pay, i) =>
      text(across(onScale(pay)), foot + 38, 26, thousands(pay), { ...figure, anchor: ["start", "middle", "middle", "end"][i] }),
    );
    const longest = (state) => Math.max(...dropSaid(state).map((line) => line.length)) * 16.5;
    const roomAt = (state, i) => (endsThere[i] ? across(onScale(state.drop.to)) - 232 : WIDTH - 44 - across(onScale(state.drop.to)));
    const isPinned = !isStacked && shown.every((state, i) => roomAt(state, i) >= longest(state));

    const curves = shown.map((state, i) => {
      const x = across(onScale(state.drop.to));
      const path = lines[i].map(([px, py], k) => `${k ? "L" : "M"}${across(px).toFixed(1)},${down(py).toFixed(1)}`).join(" ");
      const labels = isPinned
        ? dropSaid(state).map((line, k) =>
            text(x + (endsThere[i] ? -10 : 10), plot.y - 88 + k * 37, 31, line, {
              fill: color(i),
              anchor: endsThere[i] ? "end" : "start",
              weight: k === 1 ? 500 : 700,
            }),
          )
        : [text(232, plot.y - 66 + i * 38, 26, dropSaidInOneLine(state), { fill: color(i), weight: 600 })];
      return `
  ${rule(x, plot.y, x, foot, color(i), 3, "9 7")}
  <path d="${path}" fill="none" stroke="var(--bm-${color(i)})" stroke-width="6" stroke-linejoin="round"${when(i, ' stroke-dasharray="18 10"')}/>
  ${labels.join("")}`;
    });
    const nameOf = ({ name, x, y, isOver, position }) =>
      text(across(x), down(y) + (isOver ? -18 : 46), 34, name, { fill: color(position), anchor: isOver ? "end" : "start" });
    const pin = ({ said, x, y, isBelow, position }) => {
      const width = said.length * 18 + 28;
      const [left, middle] = [across(x) - (x / 100) * width, down(y)];
      const boxTop = isBelow ? middle + 22 : middle - 22 - 46;
      return `<rect x="${left.toFixed(1)}" y="${boxTop.toFixed(1)}" width="${width}" height="46" rx="8" fill="var(--bm-ink)"/>${text(left + width / 2, boxTop + 33, 29, said, { fill: "paper", font: "mono", weight: 600, anchor: "middle" })}
  <circle cx="${across(x).toFixed(1)}" cy="${middle.toFixed(1)}" r="10" fill="var(--bm-paper)" stroke="var(--bm-${color(position)})" stroke-width="5"/>`;
    };
    const shapes = [
      ...rules,
      ...["Money kept", "each month"].map((line, i) => text(64, plot.y - 64 + i * 30, 25, line, { ...figure, font: "sans" })),
      ...curves.reverse(),
      ...names.map(nameOf),
      lead ? pin(lead) : "",
      ...ticks,
      text(plot.x + plot.width / 2, foot + 70, 26, "yearly pay", { ...figure, anchor: "middle" }),
    ];
    return { shapes: shapes.join(""), bottom: foot + 82 };
  };

  return picture({
    title: finding(shown).title,
    about: "One parent, kids 3 and 7, already getting child care help",
    where: `${whereShown(shown)}.`,
    site,
    draw,
  });
}

/** The page as one picture for a post or a story. With `raise`, the front page's second chart instead of its map. */
export function shareImage(shown, { site = "", raise = null } = {}) {
  if (raise) return raisePicture(raise, site);
  return shown.length ? chartPicture(shown, site) : mapPicture(site);
}

// ---- whole pages ----

/** Every state for a menu. `none` is what the menu says before one is picked. */
export const stateOptions = (none, chosen = "") =>
  [
    `<option value="">${none}</option>`,
    ...states.map(({ code, name }) => `<option value="${code}"${when(code === chosen, " selected")}>${name}</option>`),
  ].join("");

const takeAway = (what, data, { isWide = false } = {}) =>
  card(
    "Use this in a story or a post",
    `<div class="bm-card__body"><div class="${isWide ? "bm-grid" : "bm-stack"}">
      ${explainedButton("save-image", `Save the ${what}`, "A picture with the finding, the source and the date on it.", "bm-button--primary")}
      ${explainedButton("cite", "Copy the citation", "The finding, the family, the rules date and a link.")}
      ${explainedButton("download", "Download the data", data)}
    </div></div>`,
  );

const method = (where, extra = "") =>
  disclosure(
    "story-method",
    "How these figures are made",
    `
    <p>The same family, priced under each state’s rules by PolicyEngine, an open model of US taxes and benefits. ${COPY.rules}</p>
    <p>${where}, or less when the pay is too low to be full-time work.</p>
    <p>Every line counts every program the family qualifies for. ${COPY.assumes} ${COPY.careLimit} The calculator’s example family isn’t signed up for WIC, so its figures run a little lower.</p>
    <p>The model is checked at every $1,000 of yearly pay, so each drop falls somewhere in the $1,000 before the pay shown.</p>
    <p>Monthly figures are a year’s total divided by 12. Child care help is December’s amount all year, because some states changed their limits during 2026 and a year’s total would show one loss as two smaller ones.</p>
    ${extra}`,
  );

const tryIt = (address) => `
  <section class="bm-band bm-band--good bm-band--offer">
    <div class="bm-band__body">
      <h2 class="bm-band__title">What would a raise do for you?</h2>
      <p>Put in your own pay, kids and county. We don’t save what you type.</p>
    </div>
    <a class="bm-button" id="to-calculator" href="${address}">Try it with your pay</a>
  </section>`;

const opening = (shown) => {
  const { title, detail } = finding(shown);
  return `
  <div class="page-finding">
    <h1 class="bm-page-title">${title}</h1>
    <p class="page-summary">${detail}</p>
  </div>`;
};

/** Whose typical price the child care bill is. Most counties have their own. */
function carePrices(list) {
  const from = (area) => list.filter(({ careArea }) => careArea === area).map(({ name }) => name);
  const [state, nation] = [from("state"), from("nation")];
  const parts = [
    when(state.length + nation.length < list.length, "the county’s own price"),
    when(state.length, `the state’s price in ${listOf(state)}`),
    when(nation.length, `the national price in ${listOf(nation)}`),
  ].filter(Boolean);
  return listOf(parts);
}

function countryPage({ calculatorAddress, addressOf, raise }) {
  return `
<div class="bm-page__main">
  ${opening([])}
  <div class="page-columns page-columns--map">
    ${stateMap()}
    <div class="bm-stack">
      ${waysItGoes()}
      ${whatToKnow()}
    </div>
  </div>
  ${raiseInEveryState(raise)}
  ${takeAway("map", "Every state: how much help, where and how it ends, the raise above and the biggest drop. CSV.", { isWide: true })}
  <div>
    ${disclosure("every-state", "Every state in a table", everyStateTable(raise))}
    ${disclosure("every-curve", "Every state’s curve", `<p>Money kept as pay rises from $0 to ${highestPay}, all on one scale. Under each name is its biggest drop a month, and the yearly pay where it hits.</p>${smallCurves(everyState, addressOf)}`)}
    ${method(
      `The family lives in each state’s biggest county and pays a typical child care bill: ${carePrices(everyState)}`,
      `<p>States are not ranked by the size of the drop. A state can only take away help it gave, so that would put the ones that help most at the bottom.</p>
    <p>The typical state is the middle one when all ${everyState.length} are put in order, counting DC.</p>
    <p>Help “fades out” when less than a tenth of the bill is left to lose at the end. No state is close to that line.</p>`,
    )}
  </div>
  ${tryIt(calculatorAddress)}
</div>`;
}

function statePage(shown, { calculatorAddress, addressOf }) {
  const isPair = shown.length === 2;
  const notes = isPair ? [whyAhead(shown), changesOver(shown)].filter(Boolean) : [];
  const bills = listOf(shown.map((state) => `${money(perMonth(state.points[PAY / STEP].childcareBill))} a month in ${state.where}`));
  return `
<div class="bm-page__main">
  ${opening(shown)}
  ${stateChart(shown)}
  <div class="bm-grid">
    ${card(
      "How much of child care is covered",
      `<div class="bm-card__body">${helpShapes(shown, (state) => helpSaid(state, { inPair: isPair }))}${when(notes.length, `<p>${notes.join(" ")}</p>`)}<p class="bm-caption">As yearly pay rises from $0 to ${highestPay}. Full height is the whole bill. A white line is where a new family is cut off, when that is sooner.</p></div>`,
    )}
    ${card(isPair ? "The biggest drop in each" : "What happens at each drop", `<div class="bm-card__body">${stateDrops(shown)}<p>A bigger drop often means there was more help to lose.</p><p><a class="bm-button" id="see-all" href="${addressOf([])}">See every state</a></p></div>`)}
  </div>
  ${takeAway("chart", `${isPair ? "Both states" : shown[0].name} at every $1,000 of pay, with each tax and benefit. CSV.`, { isWide: true })}
  <div>
    ${disclosure("by-pay", "The figures, pay by pay", `<div class="page-figures">${payTable(shown)}</div>`)}
    ${method(`Child care is a typical bill: ${bills}. That is ${carePrices(shown)}`)}
  </div>
  ${tryIt(calculatorAddress)}
</div>`;
}

/** The reporters' page. `codes` picks the states; `addressOf(codes)` is the link to a page about them. */
export function story(codes = [], { calculatorAddress = "#helper", addressOf = plainAddress, raise = USUAL_RAISE } = {}) {
  const shown = codes.map(findState);
  return shown.length ? statePage(shown, { calculatorAddress, addressOf }) : countryPage({ calculatorAddress, addressOf, raise });
}
