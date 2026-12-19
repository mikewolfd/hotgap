// What the page does: reads the address, keeps the state, redraws, and says what changed.
import {
  COPY,
  HIGHEST_YEARLY_PAY,
  HOME,
  colorado,
  comparison,
  fieldMessages,
  highestWage,
  payOptions,
  rate,
  samePick,
  texas,
  verdict,
  yearlyPay,
} from "./facts.js";
import { calculator, handout, isStopped, payPills, story } from "./views.js";

const $ = (id) => document.getElementById(id);
const state = { ...HOME, cameFrom: "helper" };
const isStory = () => state.view === "story";

// ---- the address is the record: everything that changes a figure lives after the # ----

const pickToText = (pick) => (pick.kind === "heavy" ? "heavy" : String(pick.wage));
function textToPick(text) {
  if (text === "heavy") return { kind: "heavy" };
  const wage = Number(text);
  return wage >= 1 && yearlyPay(wage, state.hours) <= HIGHEST_YEARLY_PAY ? { kind: "pay", wage } : null;
}

function addressFor(view) {
  const query = new URLSearchParams();
  if (state.wage !== HOME.wage) query.set("wage", state.wage);
  if (state.hours !== HOME.hours) query.set("hours", state.hours);
  if (state.heavyHours !== HOME.heavyHours) query.set("heavy", state.heavyHours);
  if (state.getsWic) query.set("wic", 1);
  if (state.hasMedicare) query.set("medicare", state.continueAnyway ? 2 : 1);
  if (state.pick) query.set("pay", pickToText(state.pick));
  if (state.pins.length) query.set("pins", state.pins.map(pickToText).join(" "));
  if (view === "story") query.set("from", state.cameFrom);
  return `#${[view, query.toString()].filter(Boolean).join("&")}`;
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
  $("household-text").innerHTML =
    `<strong>Maria</strong>, kids 3 and 7, El Paso County, Colorado, ${rate(state.wage)} an hour, ${state.hours} hours`;
  for (const button of $("views").children) button.setAttribute("aria-pressed", button.dataset.view === state.view);
  drawPayOptions();

  $("main").innerHTML = isStory() ? story({ backTo: addressFor(state.cameFrom) }) : calculator(state);
  const printsHandout = !isStory() && !stopped;
  $("handout").innerHTML = printsHandout ? handout(state) : "";
  document.body.dataset.print = printsHandout ? "handout" : "view";
  document.title = `${isStory() ? "Colorado and Texas, " : ""}The Benefits Meter`;

  for (const id of openIds) if ($(id)) $(id).open = true;
  if (focusedId && $(focusedId) !== document.activeElement) $(focusedId)?.focus();
  if (announce) {
    const { title, detail } = verdict(state);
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

function downloadStates() {
  const rows = colorado.map((p, i) => [p.pay, p.net, texas[i].net].join());
  const csv = ["yearly_pay,colorado_kept_yearly,texas_kept_yearly", ...rows].join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "colorado-texas.csv";
  link.click();
  toast("Data downloaded.");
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
  cite: () => copy(`The Benefits Meter, “The same raise in Colorado and Texas.” ${COPY.rules} ${pageAddress()}#story`, "Citation copied."),
  download: downloadStates,
};

$("main").addEventListener("click", ({ target }) => mainButtons[target.closest("button")?.id]?.());
$("main").addEventListener("change", ({ target }) => {
  if (target.id !== "anonymous") return;
  state.anonymousHandout = target.checked;
  draw();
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
