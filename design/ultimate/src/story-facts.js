// What the reporters' page says: the whole country, one state, or one state beside another.
// The same family everywhere, with every program it qualifies for. Figures are monthly unless they say yearly.
//
// States are compared on three things: how much help there is, how much of a raise people keep, and how help ends.
// Never on the size of the drop alone. A state can only take away help it gave, so that ranks the generous ones worst.
import { COPY, HIGHEST_YEARLY_PAY, HOME, ROWS, STEP, causeOf, money, monthly, perMonth, rules, states } from "./facts.js";

const FAMILY = "One parent with kids 3 and 7";
const FAMILY_WITH_HELP = `${FAMILY} who already gets child care help`;
/** A raise anyone can picture: about $19 an hour to about $29, full time. The reader can pick another. */
export const USUAL_RAISE = { from: 40000, to: 60000 };
/** The yearly pay the states are compared at. */
export const PAY = USUAL_RAISE.to;

/** The step that costs the family the most in one state, and why. */
function biggestDrop(points) {
  const loss = (i) => perMonth(points[i - 1].net) - perMonth(points[i].net);
  const i = points.slice(1).reduce((best, _, k) => (loss(k + 1) > loss(best) ? k + 1 : best), 1);
  return { from: points[i - 1].pay, to: points[i].pay, loss: loss(i), ...causeOf(points, i, "the parent’s own") };
}

/**
 * How much of the child care bill is covered at each pay, 0 to 1, and how that ends.
 * It fades out when less than a tenth of the bill is left to lose. No state is near that line: 5% or less, or 21% or more.
 */
function careHelp(points) {
  const covered = points.map((p) => (p.childcareBill > 0 ? Math.min(1, p.childcareHelp / p.childcareBill) : 0));
  const last = covered.findLastIndex((share) => share > 0);
  const ends = points[last + 1]?.pay ?? null;
  return { covered, ends, ending: ends === null ? "lasts" : covered[last] < 0.1 ? "fades" : "stops" };
}

/** Every state and DC, by name. */
export const everyState = states.map((state) => ({
  ...state,
  where: state.code === "DC" ? state.name : `${state.county}, ${state.name}`,
  drop: biggestDrop(state.points),
  help: careHelp(state.points),
}));

export const findState = (code) => everyState.find((state) => state.code === code);
export const keptIn = ({ points }, pay) => perMonth(points[pay / STEP].net);
export const coveredAt = ({ help }, pay) => help.covered[pay / STEP];
export const percent = (share) => `${Math.round(share * 100)}%`;
const middle = (amounts) => amounts.toSorted((a, b) => a - b)[Math.floor(amounts.length / 2)];
const ending = (how) => everyState.filter(({ help }) => help.ending === how);
/** Where one raise of $1,000 a year costs this family more than this a month. */
export const countOver = (amount) => countStates(everyState.filter(({ drop }) => drop.loss > amount));

// ---- the finding: one sentence for each thing the page can show ----

/** "27 states and DC". DC is not a state, so it is never counted as one. */
export function countStates(list) {
  const statesOnly = list.filter(({ code }) => code !== "DC").length;
  const said = [statesOnly ? `${statesOnly} ${statesOnly === 1 ? "state" : "states"}` : "", statesOnly < list.length ? "DC" : ""];
  return said.filter(Boolean).join(" and ");
}

/** Where help covers some of the bill at a pay, but not most of it. */
export const partlyCovered = (pay) => everyState.filter((state) => coveredAt(state, pay) > 0 && coveredAt(state, pay) <= 0.5);
/** Where help is already gone at a pay. It was there lower down, so never say these states give none. */
export const endedBy = (pay) => everyState.filter((state) => coveredAt(state, pay) === 0);

function nationalFinding() {
  return {
    title: `At ${money(PAY)} a year, help covers most of this family’s child care in ${countStates(everyState.filter((state) => coveredAt(state, PAY) > 0.5))}, and has already ended in ${countStates(endedBy(PAY))}`,
    detail: `${FAMILY_WITH_HELP}. As pay rises, that help stops all at once in ${countStates(ending("stops"))}.`,
  };
}

/** The pay where a family applying now is cut off, when that is sooner than for one already getting help. Null when it isn't. */
export const cutOffSooner = ({ newFamilyLimit, help }) =>
  newFamilyLimit && newFamilyLimit < (help.ends ?? Infinity) ? newFamilyLimit : null;

/** What the map can't say in a picture. */
export const everywhere = () => ({
  all: everyState.length,
  fromCare: everyState.filter(({ drop }) => drop.words.startsWith("child care help")).length,
  cutOffSooner: everyState.filter(cutOffSooner).length,
});

/** One state for each way help can go, so the picture can be learned from real ones. */
export function examples() {
  const total = ({ help }) => help.covered.reduce((sum, share) => sum + share, 0);
  const mostOf = (how) => ending(how).reduce((best, state) => (total(state) > total(best) ? state : best));
  const soonest = ending("stops").reduce((first, state) => (state.help.ends < first.help.ends ? state : first));
  return [mostOf("lasts"), mostOf("stops"), soonest, ending("fades").reduce((a, b) => (total(b) < total(a) ? b : a))];
}

// ---- one bigger raise, in every state ----

/** Cents, or dollars once they keep more than the dollar itself, as a first job with tax credits can. */
export const ofADollar = (share) =>
  Math.abs(share) >= 0.995
    ? `${share < 0 ? "−" : ""}$${Math.abs(share).toFixed(2)}`
    : `${share <= -0.005 ? "−" : ""}${Math.abs(Math.round(share * 100))}¢`;

/** What is kept before and after one raise, and the share of each extra dollar that is. The state that leaves them with the most comes first. */
export const raiseByState = ({ from, to }) =>
  everyState
    .map((state) => ({
      ...state,
      before: keptIn(state, from),
      after: keptIn(state, to),
      share: (state.points[to / STEP].net - state.points[from / STEP].net) / (to - from),
    }))
    .sort((a, b) => b.after - a.after);

export function raiseFinding(raise) {
  const changes = raiseByState(raise);
  const typical = middle(changes.map(({ share }) => share));
  const less = changes.filter(({ before, after }) => after < before);
  const span = `From ${money(raise.from)} to ${money(raise.to)} a year, this family`;
  const hourly = (pay) => `$${Math.round(pay / 2080)}`;
  return {
    title:
      typical < 0
        ? `${span} loses about ${ofADollar(-typical)} on each extra dollar in the typical state`
        : `${span} keeps about ${ofADollar(typical)} of each extra dollar in the typical state`,
    detail: `Full time, that raise is from about ${hourly(raise.from)} an hour to about ${hourly(raise.to)}. ${
      less.length
        ? `They end up with less than before in ${countStates(less)}.`
        : "They end up with more than before in every state and DC."
    }`,
  };
}

/** Two states that show why cents alone mislead: fewer kept of each extra dollar, yet more money at both pays. Null when no two do. */
export function moreOnFewerCents(raise) {
  const changes = raiseByState(raise);
  const steepest = changes.reduce((most, state) => (state.share > most.share ? state : most));
  const better = changes
    .filter(({ before, after }) => before > steepest.before && after > steepest.after)
    .reduce((fewest, state) => (!fewest || state.share < fewest.share ? state : fewest), null);
  return better && [better, steepest];
}

export const howItEnds = ({ help }) =>
  ({
    lasts: `lasts past ${money(HIGHEST_YEARLY_PAY)} a year`,
    stops: `lasts to ${money(help.ends)} a year, then stops all at once`,
    fades: `fades out by ${money(help.ends)} a year`,
  })[help.ending];

const stateFinding = (state) => ({
  title: `In ${state.name}, child care help ${howItEnds(state)}`,
  detail: `${FAMILY_WITH_HELP}, in ${state.where}.${cutOffSooner(state) ? ` A new family is cut off sooner, at ${money(cutOffSooner(state))}.` : ""}`,
});

/** Closer than this a month is called the same: nobody could promise a difference that small. */
const ABOUT_THE_SAME = 50;

/** Which of two states leaves the family with more at one pay. `lead` is 0 when it is about the same. */
function pairFinding(pair) {
  const [ahead, behind] = [...pair].sort((a, b) => keptIn(b, PAY) - keptIn(a, PAY));
  const apart = keptIn(ahead, PAY) - keptIn(behind, PAY);
  const lead = apart < ABOUT_THE_SAME ? 0 : apart;
  const [here, there] = pair;
  return {
    title: lead
      ? `At ${money(PAY)} a year, this family keeps ${money(lead)} a month more in ${ahead.name} than in ${behind.name}`
      : `At ${money(PAY)} a year, this family keeps about the same in ${here.name} as in ${there.name}`,
    detail: `${FAMILY_WITH_HELP}. ${
      pair.every(({ help }) => help.ending === "stops")
        ? `That help lasts to ${money(here.help.ends)} a year in ${here.name} and to ${money(there.help.ends)} in ${there.name}, then stops all at once.`
        : `In ${here.name}, that help ${howItEnds(here)}. In ${there.name}, it ${howItEnds(there)}.`
    }`,
    ahead,
    behind,
    lead,
  };
}

/** `shown` is the states on the page: none for the whole country, then one or two. */
export const finding = (shown) => [nationalFinding, () => stateFinding(shown[0]), () => pairFinding(shown)][shown.length]();

// ---- what stands behind it ----

/** One state's child care help, in words: alone, beside the typical state; in a pair, with who is cut off sooner, which a page about one state has already said. */
export function helpSaid(state, { inPair = false } = {}) {
  const typical = percent(middle(everyState.map((other) => coveredAt(other, PAY))));
  const here = coveredAt(state, PAY) ? `covers ${percent(coveredAt(state, PAY))} of the bill` : "has already stopped";
  return [
    `At ${money(PAY)} a year it ${here} in ${state.name}.`,
    inPair ? "" : `In the typical state it covers ${typical}.`,
    inPair && cutOffSooner(state) ? `A new family is cut off sooner, at ${money(cutOffSooner(state))}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Every step down worth naming in one state, lowest pay first: at least $1,000 a year gone for $1,000 more pay. */
export function stateSteps({ points }, whose = "the parent’s own") {
  return points
    .slice(1)
    .map((after, i) => ({ before: points[i], after, cause: () => causeOf(points, i + 1, whose) }))
    .filter(({ before, after }) => before.net - after.net >= STEP)
    .map(({ before, after, cause }) => ({
      from: before.pay,
      to: after.pay,
      loss: perMonth(before.net) - perMonth(after.net),
      ...cause(),
    }));
}

/** What child care costs the family after help. */
const careCost = ({ points }, pay) => perMonth(points[pay / STEP].childcareBill - points[pay / STEP].childcareHelp);

/** Why one state leaves them with more, when that is mostly what child care costs them there. Null otherwise. */
export function whyAhead(pair) {
  const { ahead, behind, lead } = pairFinding(pair);
  if (!lead || careCost(behind, PAY) - careCost(ahead, PAY) < lead / 2) return null;
  return `The difference is mostly child care. At ${money(PAY)}, after help, it costs them ${money(careCost(ahead, PAY))} a month in ${ahead.name} and ${money(careCost(behind, PAY))} in ${behind.name}.`;
}

/** The pay from which the other state leaves them with more, all the way up. One pay is never the whole comparison. Null when it doesn't change over. */
export function changesOver(pair) {
  const { ahead, behind, lead } = pairFinding(pair);
  if (!lead) return null;
  const last = ahead.points.findLastIndex(({ pay }) => keptIn(ahead, pay) >= keptIn(behind, pay));
  const from = ahead.points[last + 1]?.pay;
  return from ? `From ${money(from)} a year up, they keep more in ${behind.name}.` : null;
}

/** What is kept at round pays, and on both sides of each drop. */
export function byPay(shown) {
  const pays = new Set(shown.flatMap(({ drop }) => [drop.from, drop.to]));
  for (let pay = 10000; pay <= HIGHEST_YEARLY_PAY; pay += 10000) pays.add(pay);
  return [...pays]
    .sort((a, b) => a - b)
    .map((pay) => {
      const kept = shown.map((state) => keptIn(state, pay));
      const [first, second = first] = kept;
      return { pay, kept, lead: Math.abs(first - second), more: first === second ? null : shown[first > second ? 0 : 1].name };
    });
}

// ---- to take away ----

export const whereShown = (shown) => (shown.length ? shown.map(({ where }) => where).join(", and ") : "each state’s biggest county");

export const citation = (shown, address) =>
  `The Benefits Meter, “${finding(shown).title}.” ${FAMILY_WITH_HELP}, in ${whereShown(shown)}. ${COPY.rules} ${address}`;

const csv = (headings, rows) =>
  [headings, ...rows].map((row) => row.map((cell) => (/,/.test(cell) ? `"${cell}"` : cell)).join()).join("\n");
/** On every row, because a row is what gets pasted somewhere else. */
const source = [FAMILY_WITH_HELP, COPY.assumes, rules.date, `PolicyEngine US ${rules.version}`];

/** One row a state for the country. One row a pay for a state, with every tax and benefit behind the figure. */
export function asCsv(shown, raise = USUAL_RAISE) {
  if (!shown.length) {
    const raised = new Map(raiseByState(raise).map((state) => [state.code, state]));
    return csv(
      [
        "state",
        "county",
        "child_care_bill_a_month",
        `share_of_bill_covered_at_${PAY}`,
        "help_ends_at_yearly_pay",
        "help_ends_for_a_new_family_at",
        "how_help_ends",
        `kept_a_month_at_${raise.from}`,
        `kept_a_month_at_${raise.to}`,
        `share_kept_of_each_extra_dollar_from_${raise.from}_to_${raise.to}`,
        "biggest_drop_a_month",
        "from_yearly_pay",
        "to_yearly_pay",
        "what_happens",
        "family",
        "assumes",
        "rules_date",
        "model",
      ],
      everyState.map((state) => {
        const { before, after, share } = raised.get(state.code);
        const { name, county, drop, help } = state;
        return [
          name,
          county,
          perMonth(state.points[PAY / STEP].childcareBill),
          coveredAt(state, PAY).toFixed(2),
          help.ends ?? `over ${HIGHEST_YEARLY_PAY}`,
          state.newFamilyLimit ?? `over ${HIGHEST_YEARLY_PAY}`,
          { lasts: "lasts past the highest pay here", stops: "stops all at once", fades: "fades out" }[help.ending],
          before,
          after,
          share.toFixed(2),
          drop.loss,
          drop.from,
          drop.to,
          drop.words,
          ...source,
        ];
      }),
    );
  }
  const parts = ROWS.map(
    ({ name }) =>
      `${name
        .toLowerCase()
        .replace(/ \(.*\)/, "")
        .replaceAll(" ", "_")}_a_month`,
  );
  const everyProgram = { ...HOME, getsWic: true };
  return csv(
    ["state", "county", "yearly_pay", "kept_a_month", ...parts, "family", "assumes", "rules_date", "model"],
    shown.flatMap(({ name, county, points }) =>
      points.map((p) => [name, county, p.pay, perMonth(p.net), ...ROWS.map((row) => monthly(row.amount, p, everyProgram)), ...source]),
    ),
  );
}
