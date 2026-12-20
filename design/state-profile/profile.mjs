// One state, for one family, in seven questions. The questions are fixed; each picks its own answer from the figures,
// so nothing here names a benefit because somebody thought it mattered. The rules that pick are under "the picking".
import { readFileSync } from "node:fs";
import { pointsOf } from "../system/household.mjs";
import { COPY, HIGHEST_YEARLY_PAY, capitalize, money, perMonth, signedMoney, states } from "../ultimate/src/facts.js";
import { each, gridlines, linePath, listOf, moneyScale, onScale, payTicks, plotSvg } from "../ultimate/src/html.js";
import { stateSteps } from "../ultimate/src/story-facts.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const rents = read("../../app/public/data/state-defaults.json").states;
/** The same two families in every state, so one state can be set beside the typical one. */
export const everywhere = { "single-2": read("../system/pricing/families.json").states, "married-2": read("couple.json").states };
/** Every family on the page, in Colorado. */
export const colorado = read("colorado.json").states.CO;

const middle = (list) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)];
const placeOf = (code) => states.find((state) => state.code === code);

export const FAMILIES = {
  "single-2": { label: "One parent, two kids", said: "One parent with kids 3 and 7", size: 3, whose: "the parent’s own" },
  "married-2": {
    label: "Couple, two kids, one works",
    said: "A couple with kids 3 and 7, one of them working",
    size: 4,
    whose: "the parents’",
  },
  "married-dual-2": {
    label: "Couple, two kids, both work",
    said: "A couple with kids 3 and 7, both working",
    size: 4,
    whose: "the parents’",
  },
  "single-1": { label: "One parent, one child", said: "One parent with a child of 3", size: 2, whose: "the parent’s own" },
  "single-0": { label: "Single adult", said: "A single adult", size: 1, whose: "their own" },
};

/** The help that is money or pays a bill. A color belongs to a kind of help, whatever the family. */
const KINDS = {
  care: {
    name: "child care help",
    less: "paying more for child care",
    color: "#2a6fb3",
    amount: (p) => p.childcareHelp,
    change: (p) => p.childcareHelp - p.childcareBill,
  },
  food: { name: "food help", less: "less help with food", color: "#c27f00", amount: (p) => p.snap + p.meals + p.wic },
  credits: { name: "tax credits", plural: true, less: "smaller tax credits", color: "#8a4fa8", amount: (p) => p.credits },
  cash: { name: "cash help", less: "less cash help", color: "#00a0a8", amount: (p) => p.cash + p.other },
};
const COSTS = { taxes: { less: "taxes", change: (p) => -p.taxes }, health: { less: "health premiums", change: (p) => -p.premium } };
/** Coverage is not money in hand, so it is never compared with the rest. */
const COVERAGE = [
  { name: "Adults’ Medicaid", has: (p) => p.ownCoverage > 0 },
  { name: "Kids’ coverage", has: (p) => p.kidsCoverage > 0, onlyWithKids: true },
  { name: "Help with premiums", has: (p) => p.premiumHelp > 0 },
];
const sayIs = (kind) => (KINDS[kind].plural ? "are" : "is");

// ---- the picking ----

const NOTABLE = 100; // a month. Under this, a drop is not called sudden
const BIG = 500; // a month
const NEARLY = 0.9; // anything this close to the biggest is named with it

/** The biggest few of a list: the top one, and any nearly as big. */
const topOf = (list) => {
  const sorted = [...list].sort((a, b) => b.size - a.size);
  return sorted.filter(({ size }) => size > 0 && size >= sorted[0].size * NEARLY);
};

export function findings(code, id, raw) {
  const family = FAMILIES[id];
  const points = pointsOf(raw).map((point, i) => ({ pay: raw[i].earnings, ...point }));
  const poverty = 15960 + 5680 * (family.size - 1); // the 2026 guideline for the 48 states
  const line = Math.round(poverty / 1000);
  const twice = Math.round((poverty * 2) / 1000);
  const at = (pay) => points[pay];
  const kept = (pay) => perMonth(at(pay).net);

  const help = Object.entries(KINDS)
    .map(([kind, { amount }]) => ({ kind, size: perMonth(amount(at(line))) }))
    .filter(({ size }) => size > 0)
    .sort((a, b) => b.size - a.size);

  const extra = perMonth((twice - line) * 1000);
  const gain = kept(twice) - kept(line);
  const moves = [...Object.entries(KINDS), ...Object.entries(COSTS)]
    .map(([kind, { less, change, amount }]) => ({
      kind,
      less,
      amount: perMonth((change ?? amount)(at(twice))) - perMonth((change ?? amount)(at(line))),
    }))
    .filter(({ amount }) => Math.abs(amount) >= 1)
    .sort((a, b) => a.amount - b.amount);
  const spare = gain - extra - moves.reduce((sum, { amount }) => sum + amount, 0); // a dollar or two of rounding goes to the biggest
  if (Math.abs(spare) > moves.length) throw new Error(`${code} ${id}: ${spare} a month is not accounted for`);
  if (moves.length) moves[0].amount += spare;
  const takers = topOf(moves.map((move) => ({ ...move, size: -move.amount })));

  const drops = stateSteps({ points }, family.whose).filter(({ loss }) => loss >= NOTABLE);
  const most = (list) => list.reduce((best, one) => (!best || one.loss > best.loss ? one : best), null);
  const onTheWay = most(drops.filter(({ to }) => to > line * 1000 && to <= twice * 1000));
  const later = most(drops.filter(({ to }) => to > twice * 1000));
  const causeKind = (drop) =>
    drop &&
    (Object.keys(KINDS).find((kind) =>
      drop.words.startsWith({ care: "child care", food: "food money", credits: "tax credit", cash: "cash help" }[kind]),
    ) ??
      "health");

  const share = gain / extra;
  const lead =
    onTheWay?.loss >= BIG
      ? { what: "drop", why: `it is the biggest drop on the way out of poverty, and over ${money(BIG)} a month` }
      : share < 0.2
        ? { what: "climb", why: "they keep less than 20¢ of each extra dollar" }
        : later?.loss >= BIG
          ? { what: "later", why: `it is the first drop over ${money(BIG)} a month` }
          : { what: "climb", why: "there is no big drop to lead with" };
  const named = [...new Set([help[0]?.kind, ...takers.map(({ kind }) => kind), causeKind(onTheWay), causeKind(later)])].filter(
    (kind) => KINDS[kind],
  );
  return {
    code,
    id,
    family,
    points,
    line,
    twice,
    at,
    kept,
    help,
    extra,
    gain,
    share,
    moves,
    takers,
    drops,
    onTheWay,
    later,
    lead,
    named,
    causeKind,
  };
}

/** The same two figures in the typical state, where this family has been priced everywhere. */
const typicalCache = new Map();
function typical(id) {
  if (!everywhere[id]) return null;
  if (!typicalCache.has(id)) {
    const all = Object.entries(everywhere[id]).map(([code, curves]) => findings(code, id, curves[id]));
    typicalCache.set(id, {
      gain: middle(all.map(({ gain }) => gain)),
      afterRent: middle(all.map(({ code, kept, line }) => kept(line) - rents[code].monthlyRent)),
      help: middle(all.map(({ help }) => help.reduce((sum, { size }) => sum + size, 0))),
    });
  }
  return typicalCache.get(id);
}

// ---- what we know about Colorado that is not the family's money ----

const HEARING = "https://content.leg.colorado.gov/sites/default/files/FY2027-28_earhrg_0.pdf";
const REACH = {
  care: {
    of: 100 * (20099 / 230466),
    words: "children whose family’s income is low enough get it",
    more: "14,517 children were waiting or frozen out on November 1. El Paso County has had a waiting list since April.",
    source: "State budget hearing, December 2026",
    url: HEARING,
  },
  credits: {
    of: 82.4,
    words: "people who qualify for the federal tax credit (EITC) claim it",
    more: "",
    source: "IRS, tax year 2023",
    url: "https://www.irs.gov/tax-professionals/eitc-central/eitc-participation-rate-by-state",
  },
};
const RULE = {
  care: { who: "The state, under a federal ceiling", short: "The state decides where child care help ends." },
  food: { who: "Congress, with some state choices", short: "Congress sets most of the rules for food help." },
  credits: { who: "Congress, plus the state’s own credits", short: "Congress decides how fast most tax credits shrink." },
  cash: { who: "The state, with federal money", short: "The state decides where cash help ends." },
};

const HELP_ROWS = [
  { said: "Child care help", has: (p) => p.childcareHelp > 0, who: RULE.care.who },
  { said: "Food money (SNAP)", has: (p) => p.snap > 0, who: RULE.food.who },
  { said: "School meals", has: (p) => p.meals > 0, who: "Congress. Some states pay for every child" },
  { said: "Tax credits", has: (p) => p.credits > 0, who: RULE.credits.who },
  { said: "Cash help", has: (p) => p.cash > 0, who: RULE.cash.who },
];

// ---- pieces ----

const KNOWN = { yes: "We know", partly: "Partly", no: "Not yet" };
const question = (asked, known, answer, body, { wide = false, why = "" } = {}) => `
<section class="bm-card profile-card${wide ? " profile-card--wide" : ""}${known === "no" ? " profile-card--unknown" : ""}">
  <header class="bm-card__header"><h2 class="bm-card__title">${asked}</h2><span class="profile-known profile-known--${known}">${KNOWN[known]}</span></header>
  <div class="bm-card__body">
    ${answer ? `<p class="profile-answer">${answer}</p>` : ""}
    ${body}
    ${why ? `<p class="profile-why">Named because ${why}.</p>` : ""}
  </div>
</section>`;
const missing = (words) => `<p class="profile-missing"><strong>Not yet:</strong> ${words}</p>`;
const note = (words) => `<p class="bm-caption">${words}</p>`;
const rows = (list) =>
  `<div class="profile-rows">${each(list, ({ said, under = "", parts, amount, strong }) => `<div class="profile-row${strong ? " profile-row--strong" : ""}"><span>${said}${under ? `<small>${under}</small>` : ""}</span><span class="profile-track" aria-hidden="true">${parts.map(([from, to, color]) => `<span style="left:${from.toFixed(1)}%;width:${Math.max(0.6, to - from).toFixed(1)}%;background:${color}"></span>`).join("")}</span><span class="profile-amount">${amount}</span></div>`)}</div>`;
const [GREEN, RED, BROWN] = ["var(--bm-bar)", "var(--bm-drop)", "var(--bm-bar-off)"];
const twoNames = (list) => listOf(list.map(({ less }) => less));

// ---- the picture: what they keep, and the help behind it, on one pay scale ----

function picture({ points, line, twice, kept, family, help, onTheWay, later }) {
  const scale = moneyScale(points.map((p) => perMonth(p.net)));
  const places = (amounts, { yOf }) => amounts.map((amount, i) => [onScale(i * 1000), yOf(amount)]);
  const band = `<rect x="${onScale(line * 1000) * 10}" y="0" width="${(onScale(twice * 1000) - onScale(line * 1000)) * 10}" height="300" fill="var(--bm-warn-fill)"></rect>`;
  const order = Object.keys(KINDS).filter((kind) => points.some((p) => KINDS[kind].amount(p) > 0));
  const floor = points.map(() => 0);
  const layers = order.map((kind) => {
    const bottom = [...floor];
    points.forEach((p, i) => (floor[i] += perMonth(KINDS[kind].amount(p))));
    return { kind, bottom, top: [...floor] };
  });
  const helpScale = moneyScale(floor);
  const shapes = layers
    .map(
      ({ kind, bottom, top }) =>
        `<path d="${linePath(places(top, helpScale))} ${linePath(places(bottom, helpScale).reverse()).replace("M", "L")} Z" fill="${KINDS[kind].color}" stroke="var(--bm-card)" stroke-width="2" vector-effect="non-scaling-stroke"></path>`,
    )
    .join("");
  const marks = [onTheWay, later].filter(Boolean).sort((a, b) => a.to - b.to);
  const numbered = marks.map(({ to }, i) => `<span class="profile-mark" style="--x:${onScale(to)}">${i + 1}</span>`).join("");
  const lines = marks
    .map(({ to }) => `<line class="bm-chart__drop" x1="${onScale(to) * 10}" y1="0" x2="${onScale(to) * 10}" y2="300"></line>`)
    .join("");
  const ticks = `<div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">${payTicks([0, 50000, 100000, 150000])}<span class="bm-chart__tick bm-chart__tick--second-line" style="--x:50">yearly pay</span></div>`;
  const coverage = COVERAGE.filter(({ has }) => points.some(has)).map(({ name, has }) => {
    const [from, to] = [points.findIndex(has), points.findLastIndex(has)];
    return { said: name, parts: [[onScale(from * 1000), onScale(to * 1000), BROWN]], amount: to >= 150 ? "$150k+" : `$${to + 1}k` };
  });
  return `
<figure class="bm-card bm-chart bm-chart--scaled">
  <figcaption class="bm-chart__caption"><h2 class="bm-card__title">What this family keeps each month, before rent</h2></figcaption>
  ${marks.length ? `<ol class="profile-marks">${marks.map(({ to, loss, words }) => `<li>At ${money(to)}, ${words}: <span class="profile-whole">${signedMoney(-loss)} a month</span></li>`).join("")}</ol>` : `<p class="bm-caption">No raise of $1,000 costs them ${money(NOTABLE)} a month or more past the poverty line.</p>`}
  <div class="bm-chart__plot">${gridlines(scale)}${plotSvg(
    `Money kept each month as yearly pay rises from $0 to ${money(HIGHEST_YEARLY_PAY)}. ${money(kept(line))} at ${money(line * 1000)}, ${money(kept(twice))} at ${money(twice * 1000)}.`,
    `${band}${lines}<path class="bm-chart__line" d="${linePath(
      places(
        points.map((p) => perMonth(p.net)),
        scale,
      ),
    )}"></path>`,
  )}${numbered}</div>
  ${ticks}
  <h3 class="profile-sub profile-second">The help behind it, a month</h3>
  <p class="profile-key">${each(order, (kind) => `<span><i class="profile-patch" style="background:${KINDS[kind].color}"></i>${KINDS[kind].name}</span>`)}</p>
  <div class="bm-chart__plot profile-plot--short">${gridlines(helpScale)}${plotSvg(`Help a month, stacked. At ${money(line * 1000)}: ${help.map(({ kind, size }) => `${KINDS[kind].name} ${money(size)}`).join(", ")}.`, `${shapes}`)}</div>
  ${ticks}
  <h3 class="profile-sub profile-second">Health coverage</h3>
  <div class="profile-coverage">${rows(coverage)}</div>
  <p class="bm-caption">The shaded part runs from the poverty line for ${["one person", "two people", "three people", "four people", "five people"][family.size - 1]}, about ${money(line * 1000)} a year, to twice that. Health coverage isn’t money they can spend, so it isn’t in the stack.</p>
</figure>`;
}

// ---- the seven questions ----

export function profile(f) {
  const {
    code,
    id,
    family,
    line,
    twice,
    at,
    kept,
    help,
    extra,
    gain,
    share,
    moves,
    takers,
    drops,
    onTheWay,
    later,
    lead,
    named,
    causeKind,
  } = f;
  const { name, county } = placeOf(code);
  const usual = typical(id);
  const rent = rents[code].monthlyRent;
  const round = (amount) => Math.round(amount / 10) * 10;
  const [poor, double] = [money(line * 1000), money(twice * 1000)];

  const widest = Math.max(kept(line), kept(twice), kept(Math.round(line * 1.5))) * 1.02;
  const enough = question(
    "Is it enough to live on?",
    "partly",
    kept(line) > rent
      ? `After a typical rent, about ${money(round(kept(line) - rent))} a month is left at the poverty line.`
      : `It doesn’t cover a typical rent at the poverty line.`,
    rows(
      [line, Math.round(line * 1.5), twice].map((pay) => ({
        said: `At ${money(pay * 1000)}`,
        parts: [
          [0, (Math.min(rent, kept(pay)) / widest) * 100, BROWN],
          [(rent / widest) * 100, (kept(pay) / widest) * 100, GREEN],
        ].filter(([from, to]) => to > from),
        amount: money(kept(pay) - rent),
      })),
    ) +
      note(
        `Brown is rent, ${money(rent)} for two bedrooms.${usual ? ` In the typical state, ${money(usual.afterRent)} is left at the poverty line.` : ""}`,
      ) +
      missing("what food, a car and everything else costs here."),
  );

  const total = help.reduce((sum, { size }) => sum + size, 0);
  const [top] = help;
  const adds = question(
    "What does the help add?",
    "yes",
    top
      ? `${money(total)} a month at the poverty line. ${capitalize(KINDS[top.kind].name)} ${sayIs(top.kind)} the biggest part.`
      : "No money help at the poverty line.",
    rows([
      ...help.map(({ kind, size }) => ({
        said: capitalize(KINDS[kind].name),
        parts: [[0, (size / total) * 100, KINDS[kind].color]],
        amount: money(size),
      })),
      { said: "All of it", parts: [[0, 100, "var(--bm-ink)"]], amount: money(total), strong: true },
    ]) + note(`${usual ? `In the typical state it is ${money(usual.help)}. ` : ""}Health coverage comes on top.`),
  );

  let running = extra;
  const steps = moves.map(({ less, amount }) => {
    const [from, to] = [running, running + amount];
    running = to;
    return {
      said: capitalize(less),
      parts: [
        [Math.max(0, (Math.min(from, to) / extra) * 100), Math.min(100, (Math.max(from, to) / extra) * 100), amount < 0 ? RED : GREEN],
      ],
      amount: signedMoney(amount),
    };
  });
  const verdict = gain < 0 ? `No. They end up with ${money(-gain)} less.` : share < 0.1 ? "Barely." : share < 1 / 3 ? "A little." : "Yes.";
  const climb = question(
    "Does more pay leave them better off?",
    "yes",
    `${verdict} Doubling their pay to ${double} brings in ${money(extra)} more a month.${gain >= 0 ? ` They keep ${money(gain)}.` : ""}`,
    rows([
      { said: "Extra pay", parts: [[0, 100, GREEN]], amount: signedMoney(extra) },
      ...steps,
      { said: "They keep", parts: gain > 0 ? [[0, (gain / extra) * 100, GREEN]] : [], amount: signedMoney(gain), strong: true },
    ]) +
      note(
        `The most goes to ${twoNames(takers)}.${usual ? ` In the typical state they keep ${usual.gain < 0 ? `${money(-usual.gain)} less than before` : money(usual.gain)}.` : ""}`,
      ),
  );

  const endsAnswer = onTheWay
    ? `On the way out, the biggest drop is ${money(onTheWay.loss)} a month, at ${money(onTheWay.to)}.${later && later.loss > onTheWay.loss ? ` A bigger one comes later: ${money(later.loss)}, at ${money(later.to)}.` : ""}`
    : later
      ? `No sudden drop on the way out. The first big one is ${money(later.loss)} a month, at ${money(later.to)}.`
      : `No sudden drop. It all fades out.`;
  const worst = Math.max(...drops.map(({ loss }) => loss), 1);
  const ends = question(
    "How does the help end?",
    "yes",
    endsAnswer,
    drops.length
      ? rows(
          drops.map(({ to, loss, words }) => ({
            said: `At ${money(to)}`,
            under: words,
            parts: [[0, (loss / worst) * 100, RED]],
            amount: signedMoney(-loss),
            strong: to === onTheWay?.to || to === later?.to,
          })),
        ) + note(`Every place where $1,000 more pay costs them ${money(NOTABLE)} a month or more.`)
      : note(`Nothing costs them ${money(NOTABLE)} a month or more for a raise of $1,000.`),
    { why: onTheWay ? "a drop on the way out matters more than a bigger one later" : "" },
  );

  const known = named.filter((kind) => code === "CO" && REACH[kind]);
  const reach = question(
    "Who actually gets it?",
    known.length === named.length ? "yes" : known.length ? "partly" : "no",
    known.length ? `${known.map((kind) => `${capitalize(KINDS[kind].name)}: about ${Math.round(REACH[kind].of)} in 100.`).join(" ")}` : "",
    known
      .map(
        (kind) =>
          `<div class="profile-reach"><span class="profile-track" aria-hidden="true"><span style="left:0;width:${REACH[kind].of.toFixed(1)}%;background:${KINDS[kind].color}"></span></span><p><strong>${Math.round(REACH[kind].of)} in 100</strong> ${REACH[kind].words}. ${REACH[kind].more} <a href="${REACH[kind].url}">${REACH[kind].source}</a>.</p></div>`,
      )
      .join("") +
      named
        .filter((kind) => !known.includes(kind))
        .map((kind) => missing(`how many get ${KINDS[kind].name} here.`))
        .join("") +
      (known.length > 1 ? note("These are counted differently, so they can’t be compared with each other.") : ""),
    { why: "these are the benefits the answers above turn on" },
  );

  const hits = [onTheWay, later].filter(Boolean).map(({ to }) => money(to));
  const nearest = hits.length ? hits.join(" or ") : "";
  const affected = question(
    "How many families does this touch?",
    "no",
    "",
    `<p>We can’t say how many ${name} families like this one earn near ${nearest || double}${nearest ? ", where a raise costs them" : ""}. Census survey records of pay and children could answer it.</p>`,
    { wide: true },
  );

  const lastPay = (has) => f.points.findLastIndex(has);
  const until = (last) => (last >= 150 ? "past $150,000" : money((last + 1) * 1000));
  const table = [
    ...HELP_ROWS.filter(({ has }) => f.points.some(has)).map(({ said, has, who: sets }) => [said, until(lastPay(has)), sets]),
    ...COVERAGE.filter(({ has }) => f.points.some(has)).map(({ name: what, has }) => [
      what,
      until(lastPay(has)),
      {
        "Adults’ Medicaid": "The state chose to expand it, at a federal limit",
        "Kids’ coverage": "The state, within federal rules",
        "Help with premiums": "Congress",
      }[what],
    ]),
  ];
  const biggest = [onTheWay, later].filter(Boolean).sort((a, b) => b.loss - a.loss)[0];
  const deciders = [causeKind(biggest), ...takers.map(({ kind }) => kind), top?.kind].filter((kind) => RULE[kind]);
  const answerWho = [...new Set(deciders)]
    .slice(0, 3)
    .map((kind) => RULE[kind].short)
    .join(" ");
  const who = question(
    "Who can change it, and what would it cost?",
    "partly",
    answerWho,
    `<div class="profile-halves"><div class="bm-table-scroll"><table class="bm-table profile-who"><thead><tr><th scope="col">Help</th><th scope="col">Ends at</th><th scope="col">Who sets the rule</th></tr></thead><tbody>${table.map((row) => `<tr><th scope="row">${row[0]}</th><td>${row[1]}</td><td>${row[2]}</td></tr>`).join("")}</tbody></table></div>
     <div class="bm-stack"><h3 class="profile-sub">What it would cost</h3>${code === "CO" && named.includes("care") ? `<p>Serving every child now waiting for child care help would cost about $117 million this budget year, by <a href="${HEARING}">the state’s estimate</a>.</p>` : ""}${missing(nearest ? `what it would cost to soften the ${hits.length > 1 ? "drops" : "drop"} at ${hits.join(" and ")}.` : "what it would cost to let them keep more of a raise.")}</div></div>`,
    { wide: true },
  );

  const title =
    lead.what === "climb"
      ? gain < 0
        ? `In ${name}, doubling this family’s pay leaves them with ${money(-gain)} less a month`
        : `In ${name}, doubling this family’s pay leaves them with ${money(gain)} more a month`
      : lead.what === "drop"
        ? `In ${name}, a raise to ${money(onTheWay.to)} costs this family ${money(onTheWay.loss)} a month`
        : `In ${name}, a raise to ${money(later.to)} costs this family ${money(later.loss)} a month`;
  return `
  <div class="profile-top">
    <h1 class="bm-page-title">${title}</h1>
    <p class="profile-summary">${family.said}, in ${county}. Their pay goes from ${poor} to ${double} a year.</p>
    <p class="profile-why">This leads because ${lead.why}.</p>
  </div>
  ${picture(f)}
  <div class="profile-grid">${[enough, adds, climb, ends, reach, affected, who].join("\n").replace(reach, reach.replace("profile-card", "profile-card profile-card--wide"))}</div>`;
}

/** The whole page: every family, one showing at a time. `styles` is the design system's stylesheet. */
export function page(styles) {
  const ids = Object.keys(FAMILIES);
  const option = (id) => `<option value="${id}">${FAMILIES[id].label}</option>`;
  const family = (id, i) => `
<main class="bm-page__main" id="${id}"${i ? " hidden" : ""}>
${profile(findings("CO", id, colorado[id]))}
<p class="bm-caption">A mock, for judging the idea. ${COPY.rules} Every benefit the family qualifies for is counted, and child care help is priced as if they already get it. Rent is HUD’s 2026 figure. Who sets each rule is our own summary; a policy expert hasn’t checked it.</p>
</main>`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Colorado, for five families. The Benefits Meter</title>
<style>${styles}</style>
<body class="bm-root"><div class="bm-page">
<div class="profile-pick">
  <label class="bm-field"><span class="bm-sr-only">State</span><select class="bm-field__input"><option>Colorado</option></select></label>
  <label class="bm-field"><span class="bm-sr-only">Family</span><select class="bm-field__input" id="family">${ids.map(option).join("")}</select></label>
</div>
${ids.map(family).join("\n")}
</div>
<script>
document.querySelector("#family").addEventListener("change", ({ target }) => {
  for (const page of document.querySelectorAll("main")) page.hidden = page.id !== target.value;
});
</script>
</body>
</html>
`;
}
