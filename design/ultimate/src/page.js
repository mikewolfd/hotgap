// What the page does: reads the address, keeps the state, redraws, and says what changed.
import {
  HIGHEST_YEARLY_PAY,
  HOME,
  comparison,
  fieldMessages,
  highestWage,
  payOptions,
  rate,
  samePick,
  verdict,
  yearlyPay,
} from "./facts.js";
import { USUAL_RAISE, asCsv, citation, findState, finding, raiseFinding } from "./story-facts.js";
import { shareImage, story } from "./story-views.js";
import { calculator, handout, isStopped, payPills } from "./views.js";

const $ = (id) => document.getElementById(id);
const state = { ...HOME, cameFrom: "helper", codes: [], raise: USUAL_RAISE }; // the last two are the reporters' page: its states, and the raise it asks about
const isStory = () => state.view === "story";

// ---- the address is the record: everything that changes a figure lives after the # ----

const pickToText = (pick) => (pick.kind === "heavy" ? "heavy" : String(pick.wage));
function textToPick(text) {
  if (text === "heavy") return { kind: "heavy" };
  const wage = Number(text);
  return wage >= 1 && yearlyPay(wage, state.hours) <= HIGHEST_YEARLY_PAY ? { kind: "pay", wage } : null;
}

/** A reporters' page never carries the calculator's answers, because its link is made to be passed on. */
function addressFor(view, codes = state.codes) {
  const query = new URLSearchParams();
  if (view !== "story") addAnswers(query);
  else {
    if (codes[0]) query.set("state", codes[0]);
    if (codes[1]) query.set("with", codes[1]);
    if (state.raise.from !== USUAL_RAISE.from || state.raise.to !== USUAL_RAISE.to)
      query.set("raise", `${state.raise.from}-${state.raise.to}`);
    if (state.cameFrom !== "helper") query.set("from", state.cameFrom);
  }
  return `#${[view, query.toString()].filter(Boolean).join("&")}`;
}

function addAnswers(query) {
  if (state.wage !== HOME.wage) query.set("wage", state.wage);
  if (state.hours !== HOME.hours) query.set("hours", state.hours);
  if (state.heavyHours !== HOME.heavyHours) query.set("heavy", state.heavyHours);
  if (state.getsWic) query.set("wic", 1);
  if (state.hasMedicare) query.set("medicare", state.continueAnyway ? 2 : 1);
  if (state.pick) query.set("pay", pickToText(state.pick));
  if (state.pins.length) query.set("pins", state.pins.map(pickToText).join(" "));
}

function readAddress() {
  const [view, ...rest] = location.hash.slice(1).split("&");
  const query = new URLSearchParams(rest.join("&"));
  const number = (key, lowest, highest, fallback) => {
    const value = parseFloat(query.get(key));
    return value >= lowest && value <= highest ? value : fallback;
  };
  state.view = ["helper", "maria", "story"].includes(view) ? view : "helper";
  state.cameFrom = isStory() ? (query.get("from") === "maria" ? "maria" : "helper") : state.view;
  const [from, to] = (query.get("raise") ?? "").split("-").map(Number);
  const isRaise = [from, to].every((pay) => pay >= 10000 && pay <= HIGHEST_YEARLY_PAY && pay % 10000 === 0) && from < to;
  state.raise = isRaise ? { from, to } : USUAL_RAISE;
  const codes = [query.get("state"), query.get("with")].filter(findState);
  state.codes = query.has("state") ? [...new Set(codes)] : [];
  if (isStory()) return; // the answers stay as they are, for the way back
  state.hours = number("hours", 1, 80, HOME.hours);
  state.wage = number("wage", 1, HIGHEST_YEARLY_PAY / (state.hours * 52), HOME.wage);
  state.heavyHours = number("heavy", 0, 80, HOME.heavyHours);
  state.getsWic = query.has("wic");
  state.hasMedicare = query.has("medicare");
  state.continueAnyway = query.get("medicare") === "2";
  state.pick = query.has("pay") ? textToPick(query.get("pay")) : null;
  state.pins = (query.get("pins") ?? "").split(" ").filter(Boolean).map(textToPick).filter(Boolean).slice(0, 2);
}

// ---- drawing ----

const storyFinding = () => finding(state.codes.map(findState));

/** Redraws from `state`, keeping focus and open details where they were. */
function draw({ announce = false } = {}) {
  const focusedId = document.activeElement?.id;
  const openIds = [...document.querySelectorAll("details[open]")].map((details) => details.id);
  const stopped = !isStory() && isStopped(state);
  if (state.pick && !comparison(state)) state.pick = null; // the same pay as today's is not a comparison

  $("household").hidden = isStory();
  $("views").hidden = isStory();
  $("compare").hidden = isStory() || stopped;
  if (isStory()) showSetup(false);

  $("home").href = addressFor(state.cameFrom);
  $("to-story").href = addressFor("story");
  $("to-story").hidden = isStory();
  $("states").hidden = !isStory();
  $("try-it").href = addressFor(state.cameFrom);
  $("beside").hidden = !state.codes.length;
  $("first-state").value = state.codes[0] ?? "";
  $("second-state").value = state.codes[1] ?? "";
  $("household-text").innerHTML =
    `<strong>Maria</strong>, kids 3 and 7, El Paso County, Colorado, ${rate(state.wage)} an hour, ${state.hours} hours`;
  for (const button of $("views").children) button.setAttribute("aria-pressed", button.dataset.view === state.view);
  drawPayOptions();

  $("main").innerHTML = isStory()
    ? story(state.codes, {
        calculatorAddress: addressFor(state.cameFrom),
        addressOf: (codes) => addressFor("story", codes),
        raise: state.raise,
      })
    : calculator(state);
  const printsHandout = !isStory() && !stopped;
  $("handout").innerHTML = printsHandout ? handout(state) : "";
  document.body.dataset.print = printsHandout ? "handout" : "view";
  document.title = isStory() ? `${storyFinding().title}. The Benefits Meter` : "The Benefits Meter";

  for (const id of openIds) if ($(id)) $(id).open = true;
  if (focusedId && $(focusedId) !== document.activeElement) $(focusedId)?.focus();
  if (announce) {
    const { title, detail } = isStory() ? storyFinding() : verdict(state);
    $("announcer").textContent = stopped ? "This page can’t count help for them yet." : [title, detail].filter(Boolean).join(". ");
  }
  try {
    history.replaceState(null, "", addressFor(state.view));
  } catch {
    // Some previews don't allow it. The page still works; only the address stays behind.
  }
}

function drawPayOptions() {
  const container = $("pay-options");
  const focused = [...container.children].indexOf(document.activeElement);
  container.innerHTML = payPills(state);
  if (focused >= 0) container.children[focused]?.focus();

  const chosen = payOptions(state).findIndex(({ pick }) => (pick ? samePick(pick, state.pick) : !state.pick));
  const typed = $("other-pay");
  if (typed !== document.activeElement && !typed.hasAttribute("aria-invalid") && !typingTimer)
    typed.value = chosen < 0 ? rate(state.pick.wage).slice(1) : "";

  const row = $("pay-row");
  const target = container.children[chosen] ?? typed;
  const offset = target.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
  row.scrollLeft = chosen === 0 ? 0 : offset - row.clientWidth / 3;
}

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").textContent = ""), 6000);
}

// ---- fields ----

/** Reads a number. Out of range, it marks the field, says what would fit, and returns null. */
function readNumber(field, lowest, highest, message) {
  const text = field.value.trim().replace(/^\$/, "");
  const value = text ? Number(text) : lowest === 0 ? 0 : NaN;
  const isValid = value >= lowest && value <= highest;
  if (isValid) field.removeAttribute("aria-invalid");
  else field.setAttribute("aria-invalid", "true");
  $(field.getAttribute("aria-describedby")).textContent = isValid ? "" : message;
  return isValid ? value : null;
}

let typingTimer;
function clearOtherPay() {
  clearTimeout(typingTimer); // or a pay still being typed would replace the choice just made
  typingTimer = null;
  const field = $("other-pay");
  field.value = "";
  field.removeAttribute("aria-invalid");
  $("other-pay-error").textContent = "";
}

function compareTypedPay(delay) {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    typingTimer = null;
    const field = $("other-pay");
    if (!field.value.trim()) clearOtherPay();
    const wage = field.value.trim() ? readNumber(field, 1, highestWage(state), fieldMessages(state).wage) : null;
    state.pick = wage === null ? null : { kind: "pay", wage }; // a pay the page can't answer takes the old answer with it
    draw({ announce: wage !== null });
  }, delay);
}

// ---- setup ----

function showSetup(isOpen) {
  $("setup").hidden = !isOpen;
  $("edit").setAttribute("aria-expanded", isOpen);
  $("edit").textContent = isOpen ? "Done" : "Edit answers";
}
function closeSetup() {
  const invalid = $("setup").querySelector('[aria-invalid="true"]');
  if (invalid) return invalid.focus();
  showSetup(false);
  $("edit").focus();
}
function fillSetup() {
  $("wage").value = state.wage;
  $("hours-a-week").value = state.hours;
  $("heavy-hours").value = state.heavyHours || "";
  $("gets-wic").checked = state.getsWic;
  document.querySelector(`[name="medicare"][value="${state.hasMedicare ? "yes" : "no"}"]`).checked = true;
}

const setupFields = {
  wage: (field) => setNumber("wage", readNumber(field, 1, highestWage(state), fieldMessages(state).wage)),
  "hours-a-week": (field) =>
    setNumber("hours", readNumber(field, 1, Math.min(80, Math.floor(HIGHEST_YEARLY_PAY / (state.wage * 52))), fieldMessages(state).hours)),
  "heavy-hours": (field) => setNumber("heavyHours", readNumber(field, 0, 80, fieldMessages(state).heavyHours)),
  "gets-wic": (field) => {
    state.getsWic = field.checked;
    if (state.getsWic) state.wicOnHandout = false;
    draw({ announce: true });
  },
};
function setNumber(key, value) {
  if (value === null) return;
  state[key] = value;
  draw({ announce: true });
}

$("setup").addEventListener("input", ({ target }) => {
  if (target.name === "medicare") {
    state.hasMedicare = target.value === "yes";
    state.continueAnyway = false;
    draw({ announce: true });
  } else {
    setupFields[target.id]?.(target);
  }
});

// This mock holds one household, so an answer it can't use goes back to what the figures are about.
$("setup").addEventListener("change", ({ target }) => {
  if (setupFields[target.id] || target.name === "medicare") return;
  if (target.type === "checkbox") target.checked = target.defaultChecked;
  else target.value = target.defaultValue;
  toast("This mock holds one household, so that answer stays as it was.");
});

// ---- buttons ----

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    toast(`Couldn’t copy it. Here it is: ${text}`);
  }
}

function save(file, message) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  toast(message);
}

const shownStates = () => state.codes.map(findState);
const fileName = (
  kind,
  about = state.codes.length
    ? shownStates()
        .map(({ name }) => name)
        .join(" and ")
    : "every state",
) => `benefits-meter-${about.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${kind}`;

/** The page's picture as a PNG. An image can't see the page's styles, so the fonts and colors go in with it. */
async function asPng({ svg, width, height }, name) {
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const needed = rules.filter((rule) => rule instanceof CSSFontFaceRule || rule.selectorText === ":root");
  const complete = svg.replace("<rect", `<style>${needed.map((rule) => rule.cssText).join("")}</style><rect`);
  const picture = new Image(width, height);
  picture.src = URL.createObjectURL(new Blob([complete], { type: "image/svg+xml" }));
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d").drawImage(picture, 0, 0);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return new File([png], name, { type: "image/png" });
}

/** On a phone, the share sheet can save to photos or go straight to a post. Elsewhere it downloads. */
async function saveImage(drawing, name) {
  const file = await asPng(drawing, name);
  const canShare = matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] });
  if (!canShare) return save(file, "Picture saved.");
  await navigator.share({ files: [file] }).catch(() => {}); // closing the sheet is not an error
}

const pageAddress = () => location.href.split("#")[0];
const mainButtons = {
  "toggle-wic": () => {
    state.wicOnHandout = !state.wicOnHandout;
    draw();
    toast(state.wicOnHandout ? "WIC is on the handout." : "WIC is off the handout.");
  },
  pin: () => {
    state.pins = [...state.pins, state.pick];
    state.pick = null;
    clearOtherPay();
    draw();
    toast("Pinned beside today’s pay.");
    $("clear-pins").focus();
  },
  "clear-pins": () => {
    state.pins = [];
    draw();
    $("main").focus();
  },
  print: () => window.print(),
  "copy-answers": () => copy(pageAddress() + addressFor(state.view), "Link copied. Anyone with it sees these answers."),
  "copy-blank": () => copy(pageAddress(), "Blank link copied."),
  "continue-anyway": () => {
    state.continueAnyway = true;
    draw({ announce: true });
    $("main").focus();
  },
  "change-medicare": () => {
    showSetup(true);
    document.querySelector('[name="medicare"]:checked').focus();
  },
  "save-image": () => saveImage(shareImage(shownStates(), { site: location.host }), fileName("png")),
  "save-raise": () =>
    saveImage(
      shareImage([], { site: location.host, raise: state.raise }),
      fileName("png", `raise ${state.raise.from} to ${state.raise.to}`),
    ),
  cite: () => copy(citation(shownStates(), pageAddress() + addressFor("story")), "Citation copied."),
  download: () => save(new File([asCsv(shownStates(), state.raise)], fileName("csv"), { type: "text/csv" }), "Data downloaded."),
};

$("main").addEventListener("click", ({ target }) => mainButtons[target.closest("button")?.id]?.());
$("main").addEventListener("change", ({ target }) => {
  if (target.closest("#raise")) {
    const from = Number($("raise-from").value);
    state.raise = { from, to: Math.max(Number($("raise-to").value), from + 10000) }; // a raise goes up
    draw();
    $("announcer").textContent = raiseFinding(state.raise).title;
    return;
  }
  if (target.id !== "anonymous") return;
  state.anonymousHandout = target.checked;
  draw();
});

// ---- the reporters' page ----

// Choosing in a menu keeps the focus there and says the new finding. Each choice is a step Back can undo.
$("states").addEventListener("change", () => {
  const codes = [$("first-state").value, $("second-state").value];
  history.pushState(
    null,
    "",
    addressFor("story", codes[0] && codes[0] !== codes[1] ? codes.filter(Boolean) : codes.slice(0, 1).filter(Boolean)),
  );
  readAddress();
  draw({ announce: true });
});
$("main").addEventListener("click", ({ target }) => {
  if (!target.closest("#map, #raise-bars")) return;
  const code = target.closest("[data-state]")?.dataset.state;
  if (code) location.hash = addressFor("story", [code]);
  else $("first-state").focus(); // the map as a whole, or a phone, where a square is too small to aim for
});

$("edit").addEventListener("click", () => {
  if (!$("setup").hidden) return closeSetup();
  showSetup(true);
  $("setup-title").focus();
});
$("setup-done").addEventListener("click", closeSetup);
$("views").addEventListener("click", ({ target }) => {
  const view = target.closest("[data-view]")?.dataset.view;
  if (!view) return;
  state.view = state.cameFrom = view;
  draw({ announce: true });
});
$("pay-options").addEventListener("click", ({ target }) => {
  const option = target.closest("[data-option]")?.dataset.option;
  if (!option) return;
  clearOtherPay();
  state.pick = payOptions(state)[option].pick;
  draw({ announce: true });
});
$("other-pay").addEventListener("input", () => compareTypedPay(600));
$("other-pay").addEventListener("keydown", ({ key }) => key === "Enter" && compareTypedPay(0));
$("skip").addEventListener("click", (event) => {
  event.preventDefault(); // the address holds the answers, so it can't become #main
  $("main").focus();
});
$("spanish").addEventListener("click", () =>
  toast("Spanish isn’t in this mock yet. The live site’s Spanish draft will carry over once a native speaker has reviewed it."),
);

window.addEventListener("hashchange", () => {
  readAddress();
  clearOtherPay();
  fillSetup();
  draw();
  window.scrollTo(0, 0);
  $("main").focus({ preventScroll: true });
});

readAddress();
fillSetup();
draw();
