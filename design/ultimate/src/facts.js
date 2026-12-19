// Every figure and sentence the product shows, with no HTML and no DOM.
// The page, the printed handout and the design system's previews all read from here,
// so the same question gets the same answer everywhere.
import households from "./households.json" with { type: "json" };

export const { colorado, texas, rules } = households;
export const HIGHEST_YEARLY_PAY = 150000;
const STEP = 1000;

/** The household the mock opens on, and the shape of every `state` passed around below. */
export const HOME = {
  view: "helper", // "helper" | "maria" | "story"
  wage: 18.27,
  hours: 40,
  heavyHours: 50,
  getsWic: false,
  hasMedicare: false,
  continueAnyway: false,
  pick: null, // the pay being compared: { kind: "pay", wage } | { kind: "heavy" } | null
  pins: [],
  wicOnHandout: false,
  anonymousHandout: false,
};

const longDate = (day) => new Date(day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export const COPY = {
  tell: "Some programs require telling them about a raise within days. The letter that came with each benefit says which.",
  scope: "For working families: food, cash, health, child care. Not yet for Medicare or aging services.",
  privacy: "We don’t save what you type. No sign up, no tracking.",
  rules: `Rules as of ${longDate(rules.date)}, from PolicyEngine US ${rules.version}.`,
  estimate: "These are estimates from public rules, not a decision from any agency.",
  notCounted: "Not counted here: help for anyone in the home on Medicare, SSI or Social Security retirement.",
};

// ---- formatting ----

/** Yearly to monthly. Rounds the size and puts the sign back, so −$98.50 and $98.50 round alike. */
export const perMonth = (yearly) => Math.sign(yearly) * Math.round(Math.abs(yearly) / 12);
export const money = (n) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const signedMoney = (n) => (n > 0 ? "+" : "") + money(n);
export const rate = (wage) => `$${wage.toFixed(2).replace(/\.00$/, "")}`;
export const thousands = (yearly) => `$${Math.round(yearly / 1000)}k`;
export const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

// ---- pay ----

export const yearlyPay = (wage, hours) => wage * hours * 52;
export const hourlyPay = (yearly, state) => yearly / (state.hours * 52);
/** The highest whole-dollar hourly pay this page can answer at these hours. */
export const highestWage = (state) => Math.floor(HIGHEST_YEARLY_PAY / (state.hours * 52));

/** What each field says when it can't use an answer. */
export const fieldMessages = (state) => ({
  wage: `Enter an hourly pay from $1 to $${highestWage(state)}. This page covers pay up to ${money(HIGHEST_YEARLY_PAY)} a year.`,
  hours: `Enter 1 to 80 hours a week, up to ${money(HIGHEST_YEARLY_PAY)} a year.`,
  heavyHours: "Enter up to 80 hours a week, or leave it empty.",
});

// ---- the household at any pay ----

/** The lines of the monthly table, in order. `amount` is yearly; money paid out is negative. */
export const ROWS = [
  { name: "Pay from work", amount: (p) => p.pay },
  { name: "Taxes", note: "payroll, federal, state", plural: true, amount: (p) => -p.taxes },
  { name: "Tax credits", note: "EITC and CTC, the part paid out", plural: true, amount: (p) => p.credits },
  { name: "Food money (SNAP)", amount: (p) => p.snap },
  { name: "School meals", note: "age-7 child", plural: true, amount: (p) => p.meals },
  { name: "Child care help (CCCAP)", amount: (p) => p.childcareHelp },
  { name: "Health premiums", plural: true, cost: true, amount: (p) => -p.premium },
  { name: "Child care bill", article: "the ", cost: true, amount: (p) => -p.childcareBill },
  { name: "Cash help (Colorado Works)", onlyWhenPresent: true, amount: (p) => p.cash },
  { name: "WIC", onlyWhenPresent: true, amount: (p, state) => (state.getsWic ? p.wic : 0) },
];
const PAY_ROW = ROWS[0];

const netOf = (p) => p.pay - p.taxes + p.credits + p.snap + p.wic + p.cash + p.meals + p.childcareHelp - p.premium - p.childcareBill;

/** Yearly money kept. Help the household isn't signed up for is never counted. */
export const kept = (p, state) => p.net - (state.getsWic ? 0 : p.wic);
export const monthly = (amount, p, state) => perMonth(amount(p, state));
/** A change is always the two figures shown, subtracted, so nobody finds a dollar missing. */
export const change = (amount, from, to, state) => monthly(amount, to, state) - monthly(amount, from, state);

/** Whether $1,000 more pay leaves the household at least $1,000 a year worse off. */
const isDrop = (before, after, state) => kept(after, state) - kept(before, state) <= -STEP;
const lastPaid = (points, amount) => Math.max(...points.filter((p) => amount(p) > 0).map((p) => p.pay));

/**
 * The household at any yearly pay. The model is checked every $1,000; a pay between two steps reads
 * the line between them. Where a drop falls inside a step is not known, so a pay inside such a step
 * has two answers: `besideDrop` is set, and the figures are the far side unless `nearSide` is asked for.
 */
export function householdAt(points, yearly, state, { nearSide = false } = {}) {
  const pay = Math.max(0, Math.min(HIGHEST_YEARLY_PAY, yearly));
  const index = Math.min(points.length - 2, Math.floor(pay / STEP));
  const [before, after] = [points[index], points[index + 1]];
  const share = (pay - before.pay) / STEP;
  const besideDrop = share > 1e-6 && isDrop(before, after, state);

  const result = {};
  for (const key of Object.keys(before)) {
    const weight = besideDrop && key !== "taxes" ? (nearSide ? 0 : 1) : share;
    result[key] = before[key] + (after[key] - before[key]) * weight;
  }
  result.pay = pay;
  result.net = netOf(result);
  result.besideDrop = besideDrop ? after.pay : null;
  return result;
}

export const today = (state) => householdAt(colorado, yearlyPay(state.wage, state.hours), state);

/** What each reader is called. Only words differ between views, never figures. */
export function reader(state) {
  return state.view === "maria"
    ? {
        isMaria: true,
        keeps: "you keep",
        would: "you’d",
        name: "You",
        axis: "you",
        own: "your own",
        mayQualify: "You may qualify. You told us you aren’t signed up.",
        gets: "you told us you get",
      }
    : {
        isMaria: false,
        keeps: "she keeps",
        would: "she’d",
        name: "Maria",
        axis: "her",
        own: "her own",
        mayQualify: "Maria may qualify. Her answers say she isn’t signed up.",
        gets: "Maria’s answers say she gets",
      };
}

// ---- drops ----

/** What can end at a drop. The cause is the first of these paid just before it and not after. A test fails if none is. */
const DROP_CAUSES = [
  { help: (p) => p.cash, words: () => "cash help (Colorado Works) ends" },
  { help: (p) => p.ownCoverage, words: (who) => `${who.own} Medicaid ends and a health premium starts` },
  { help: (p) => p.childcareHelp, words: () => "child care help ends", immediate: true },
  { help: (p) => p.premiumHelp, words: () => "help with health premiums ends" },
];

/** Every drop in Colorado, lowest pay first. */
export function drops(state) {
  return colorado
    .slice(1)
    .map((after, i) => ({ before: colorado[i], after }))
    .filter(({ before, after }) => isDrop(before, after, state))
    .map(({ before, after }) => {
      const cause = DROP_CAUSES.find(({ help }) => help(before) > 0 && !help(after));
      return {
        from: before.pay,
        to: after.pay,
        lossPerMonth: -change(kept, before, after, state),
        words: cause?.words(reader(state)),
        immediate: Boolean(cause?.immediate),
      };
    });
}
export const nextDrop = (state) => drops(state).find((drop) => drop.from >= today(state).pay - 1e-6);

/** The first pay past the next drop that keeps as much as the best pay before it. */
export function recoveryPay(state) {
  const drop = nextDrop(state);
  if (!drop) return null;
  const best = Math.max(...colorado.filter((p) => p.pay < drop.to).map((p) => kept(p, state)));
  return colorado.find((p) => p.pay > drop.to && kept(p, state) >= best)?.pay ?? null;
}

// ---- comparing pays ----

export const samePick = (a, b) => a?.kind === b?.kind && a?.wage === b?.wage;

/** The pay behind a pick, or null when there is nothing to compare: today's own pay, a heavy week that isn't, or more than the page covers. */
export function comparison(state, pick = state.pick) {
  if (!pick) return null;
  const isHeavy = pick.kind === "heavy";
  const wage = isHeavy ? state.wage : pick.wage;
  const hours = isHeavy ? state.heavyHours : state.hours;
  const pay = yearlyPay(wage, hours);
  if (isHeavy && hours <= state.hours) return null;
  if (Math.abs(pay - yearlyPay(state.wage, state.hours)) < 1 || pay > HIGHEST_YEARLY_PAY) return null;
  return {
    isHeavy,
    wage,
    hours,
    household: householdAt(colorado, pay, state),
    label: isHeavy ? `${hours}-hour weeks` : `${rate(wage)}/hr`,
    detail: isHeavy ? `${rate(wage)} × ${hours}` : "",
  };
}

/** The pays offered to compare. One the page can't answer is left out. */
export function payOptions(state) {
  const fits = (wage) => yearlyPay(wage, state.hours) <= HIGHEST_YEARLY_PAY;
  const option = (label, wage, detail = rate(wage)) => (fits(wage) ? [{ label, detail, pick: { kind: "pay", wage } }] : []);
  const recovery = recoveryPay(state);
  const recoveryWage = recovery && Math.ceil(hourlyPay(recovery, state) * 100) / 100;
  const heavy = comparison(state, { kind: "heavy" });
  return [
    { label: "Now", detail: `${rate(state.wage)}/hr`, pick: null },
    ...[1, 2, 5].flatMap((raise) => option(`+$${raise}/hr`, +(state.wage + raise).toFixed(2))),
    ...(heavy ? [{ label: "Heavy weeks", detail: heavy.detail, pick: { kind: "heavy" } }] : []),
    ...(recovery ? option("Keeps more again", recoveryWage, `${rate(recoveryWage)}/hr`) : []),
  ];
}

/** Pinned pays to show as columns: no repeats, and never in Maria's own view. */
export function pinnedComparisons(state) {
  if (state.view === "maria") return [];
  return state.pins
    .filter((pin, i) => !samePick(pin, state.pick) && state.pins.findIndex((other) => samePick(pin, other)) === i)
    .map((pin) => comparison(state, pin))
    .filter(Boolean);
}

// ---- the verdict ----

/** What happened to one row, in a verb. A minus sign on a bill reads backwards, so there are none here. */
function describeChange(row, from, to) {
  const name = (row.article ?? "") + (row.name === "WIC" ? row.name : row.name[0].toLowerCase() + row.name.slice(1));
  const verb = (singular, plural) => (row.plural ? plural : singular);
  const [was, is] = [Math.abs(from), Math.abs(to)];
  if (!is) return `${name} of ${money(was)} a month ${row.cost ? verb("goes away", "go away") : verb("ends", "end")}`;
  if (!was) return `${name} of ${money(is)} a month ${verb("starts", "start")}`;
  return `${name} ${verb("goes", "go")} ${is > was ? "up" : "down"} ${money(Math.abs(is - was))} a month`;
}

function biggestChange(from, to, state) {
  const changes = ROWS.filter((row) => row !== PAY_ROW).map((row) => ({ row, size: Math.abs(change(row.amount, from, to, state)) }));
  const { row, size } = changes.reduce((a, b) => (b.size > a.size ? b : a));
  return size ? describeChange(row, monthly(row.amount, from, state), monthly(row.amount, to, state)) : null;
}

const payRange = (drop, state) => `between ${rate(hourlyPay(drop.from, state))} and ${rate(hourlyPay(drop.to, state))} an hour`;

/** The answer: `tone` is good, warn or bad; `title` is the headline; `detail` is the line under it. */
export function verdict(state) {
  const who = reader(state);
  const now = today(state);
  const compared = comparison(state);
  const keptNow = monthly(kept, now, state);
  const cannotTell = (household, pay) => {
    const drop = drops(state).find(({ to }) => to === household.besideDrop);
    return `${capitalize(drop.words)} somewhere ${payRange(drop, state)}. This page can’t tell which side of that ${pay} is on.`;
  };
  const nearSide = (household) => monthly(kept, householdAt(colorado, household.pay, state, { nearSide: true }), state);

  if (!compared) {
    const at = `At ${rate(state.wage)} an hour ${who.keeps} about`;
    if (now.besideDrop) {
      return {
        tone: "warn",
        title: `${at} ${money(nearSide(now))} or about ${money(keptNow)} a month`,
        detail: cannotTell(now, rate(state.wage)),
      };
    }
    const drop = nextDrop(state);
    return {
      tone: "good",
      title: `${at} ${money(keptNow)} a month`,
      detail: drop
        ? `${capitalize(drop.words)} ${payRange(drop, state)}. Past that, ${who.would} keep about ${money(drop.lossPerMonth)} a month less than just before it.`
        : `No drops ahead on this page, which goes up to ${money(HIGHEST_YEARLY_PAY)} a year.`,
    };
  }

  const { household, isHeavy, hours, wage } = compared;
  const raise = change(PAY_ROW.amount, now, household, state);
  const gain = monthly(kept, household, state) - keptNow;
  const lead = isHeavy ? `If every week were ${hours} hours at ${rate(wage)}, ${who.would}` : `At ${rate(wage)} an hour ${who.would}`;
  const than = isHeavy ? `at ${state.hours} hours` : `at ${rate(state.wage)}`;
  const caveat = now.besideDrop ? " This counts today’s pay as already past the drop it sits beside." : "";

  if (household.besideDrop) {
    const part = (n) => `${money(Math.abs(n))} a month ${n < 0 ? "less" : "more"}`;
    const before = nearSide(household) - keptNow;
    return {
      tone: gain < -50 ? "bad" : "warn",
      title:
        gain && before
          ? `${lead} keep about ${part(before)} or about ${part(gain)} than ${than}`
          : `${lead} keep about ${part(gain || before)} than ${than}, or about the same`,
      detail: cannotTell(household, isHeavy ? "that pay" : rate(wage)) + caveat,
    };
  }

  const title = () => {
    if (gain < 0) return `${lead} keep about ${money(-gain)} a month less than ${than}`;
    if (raise > 0 && gain > raise)
      return `${lead} earn ${money(raise)} a month more and keep about ${money(gain)} a month more than ${than}`;
    if (raise > 0) return `${lead} earn ${money(raise)} a month more than ${than} and keep ${gain ? `about ${money(gain)}` : "none"} of it`;
    if (gain > 0) return `${lead} earn ${money(-raise)} a month less but keep about ${money(gain)} a month more than ${than}`;
    return `${lead} keep about the same each month as ${than}`;
  };
  const reason = biggestChange(now, household, state);
  return {
    tone: gain < -50 ? "bad" : raise > 0 && gain < raise / 4 ? "warn" : "good",
    title: title(),
    detail: ((reason ? `The biggest change besides pay: ${reason}.` : "") + caveat).trim(),
  };
}

// ---- where each program ends ----

/**
 * One entry per program, always about today's pay. `status` is on, off or could (could get, not signed up).
 * `until` is the last yearly pay at which the model still pays it.
 * Health coverage has no `value`: a family is covered or it isn't.
 */
export function programs(state) {
  const now = today(state);
  const dropAfter = (pay) => drops(state).find(({ from }) => from === pay);
  const benefit = (name, letterName, amount, { could = false } = {}) => {
    const last = lastPaid(colorado, amount);
    const value = monthly(amount, now, state);
    const drop = dropAfter(last);
    const note = () => {
      if (value && could) return "could get, not signed up";
      if (value && drop) return `${letterName}. Ends in a drop of ${money(drop.lossPerMonth)} a month.`;
      return letterName;
    };
    const status = !value ? "off" : could ? "could" : "on";
    return { name, note: note(), until: last, endsInDrop: Boolean(value && drop), status, value };
  };
  const coverage = (name, note, amount) => {
    const until = lastPaid(colorado, amount);
    const isCovered = now.pay <= until;
    return { name, note, until, endsInDrop: Boolean(isCovered && dropAfter(until)), status: isCovered ? "on" : "off", isCoverage: true };
  };
  return [
    benefit("Food money", "SNAP", (p) => p.snap),
    benefit("Child care help", "CCCAP", (p) => p.childcareHelp),
    benefit("WIC", "", (p) => p.wic, { could: !state.getsWic }),
    benefit("School meals", "age-7 child", (p) => p.meals),
    coverage("Maria’s own coverage", "Health First Colorado (Medicaid). After it, a plan with a premium.", (p) => p.ownCoverage),
    coverage("Kids’ coverage", "Health First Colorado (Medicaid), then CHP+", (p) => p.kidsCoverage),
    benefit("Tax credits", "EITC and CTC, the part paid out", (p) => p.credits),
    benefit("Cash help", "Colorado Works", (p) => p.cash),
  ];
}

/** WIC the household could get and isn't signed up for, or null. */
export function unclaimedWic(state) {
  const perMonthNow = monthly((p) => p.wic, today(state), state);
  if (state.getsWic || !perMonthNow) return null;
  return { perMonth: perMonthNow, until: lastPaid(colorado, (p) => p.wic) };
}

// ---- hours ----

/** Money kept for each week length. `keepsLess` marks a week that keeps less than some shorter one. */
export function weeks(state) {
  const compared = comparison(state);
  const wage = compared && !compared.isHeavy ? compared.wage : state.wage;
  const first = Math.floor(Math.min(10, state.hours));
  const last = Math.min(Math.max(60, state.hours), Math.floor(HIGHEST_YEARLY_PAY / (wage * 52)));

  const weekOf = (hours) => {
    const household = householdAt(colorado, yearlyPay(wage, hours), state);
    const orKeeps = household.besideDrop && monthly(kept, householdAt(colorado, household.pay, state, { nearSide: true }), state);
    return { hours, keeps: monthly(kept, household, state), orKeeps };
  };
  let peak = -Infinity;
  const list = Array.from({ length: last - first + 1 }, (_, i) => {
    const week = weekOf(first + i);
    const compared = { ...week, keepsLess: week.keeps < peak, isFlat: week.keeps === peak };
    peak = Math.max(peak, week.keeps);
    return compared;
  });

  const lessRanges = [];
  for (const { hours, keepsLess } of list) {
    if (!keepsLess) continue;
    const range = lessRanges.at(-1);
    if (range?.to === hours - 1) range.to = hours;
    else lessRanges.push({ from: hours, to: hours });
  }
  return { wage, first, last, list, lessRanges, now: weekOf(state.hours), best: list.reduce((a, b) => (b.keeps > a.keeps ? b : a)) };
}

// ---- two states ----

/** Colorado beside Texas with every program taken up, for the reporters' page. Figures are monthly. */
export function twoStates() {
  const at = (points, pay) => perMonth(points.find((p) => p.pay === pay).net);
  const coloradoLead = (pay) => at(colorado, pay) - at(texas, pay);
  const careEnds = (points) => {
    const before = lastPaid(points, (p) => p.childcareHelp);
    return { before, at: before + STEP, loss: at(points, before) - at(points, before + STEP) };
  };
  const roundToTen = (n) => Math.round(n / 10) * 10;
  const [from, to] = [20000, 40000];
  const leads = colorado.filter((p) => p.pay >= from && p.pay <= to).map((p) => coloradoLead(p.pay));
  return {
    coloradoLeads: { from, to, least: roundToTen(Math.min(...leads)), most: roundToTen(Math.max(...leads)) },
    coloradoCare: careEnds(colorado),
    texasCare: careEnds(texas),
    texasLead: -coloradoLead(careEnds(colorado).at),
    coloradoBill: perMonth(Math.max(...colorado.map((p) => p.childcareBill))),
    texasBill: perMonth(Math.max(...texas.map((p) => p.childcareBill))),
    wicGap: perMonth(Math.max(...colorado.map((p) => p.wic))),
  };
}
