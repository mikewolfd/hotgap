# What each accepted critique change actually means

Date: 2026-12-19. Companion to [PRD-CRITIQUE-2026-12-19.md](PRD-CRITIQUE-2026-12-19.md); checked against the codebase and data before folding anything into the PRD. Tiers: **copy** (strings only), **UI** (new control or layout), **data** (new catalog to research), **probe-gated** (needs the engine up to verify), **model** (new simulation capability, roadmap).

## 1. Timing label (copy, and the PRD was behind the code)

The app already models timing more precisely than the PRD sentence: three deferral reasons with legal citations (Head Start program year, 45 CFR 1302.12; child continuous eligibility, 42 CFR 435.926; transitional Medicaid, SSA §1925), each cliff labeled deferred or immediate (core/src/analyze.ts:60-90). The PRD's "usually land at the next redetermination" flattened that into something false. What the screen says instead, two parts:

> Some help keeps going for a while after a raise: this page labels each loss immediate or deferred, and says until when.
> Reporting is separate: some programs require telling them about a raise within days. The letter that came with each benefit says which.

The second line is the one the panel demanded; it is one sentence, informs without advising, and prevents the overpayment reading. Per-program per-state reporting rules (simplified vs change reporting) are a **data** item for the roadmap, not launch.

## 2. Housing (mostly already built; one probe and one row, then roadmap)

The critique assumed housing was unmodeled. It is not:
- `getsHousing` is an answer today; both pages already include it in the take-up line (citizen/facts.ts:36, caseworker/model.ts:449).
- When the household says yes, the payload sends `pre_subsidy_rent` and leaves HUD take-up on, and the engine computes the subsidy; the code comments document it responding to income eligibility (translate.ts:350-380, traced on the droplet 2026-09-16). When the household says no, it is forced to zero so nobody is credited with rationed help they do not have.
- The subsidy already lands as a `housing` program row in the curve.

So "voucher rent moves with pay" means, concretely: **(a)** the voucher probe from the deep plan, now load-bearing: two pay points, assert the subsidy falls as income rises at about the 30 percent rule (**probe-gated**, droplet); **(b)** a receipt row "Housing help" and the delta driver naming it when it moves (**copy/UI**, small); **(c)** the editor making the housing question visible enough that voucher households answer it (**UI**, placement only). What stays roadmap (**model**): FSS escrow as a "saved but locked" line, which no upstream model carries, and PHA-specific payment standards.

## 3. Rules-as-of date (copy; the data already carries it)

summary.json already records `generated: 2026-12-03`, `year: 2026`, `fplYear: 2025`. The footer and every handout gain one line:

> Rules as of December 3, 2026 (2026 program rules, 2025 poverty guidelines), via PolicyEngine US.

Live-path responses date themselves the same way from the engine's model version. Nothing to research; this is surfacing a field we store.

## 4. Pilot before launch (sequencing, plus one new artifact)

Concretely: a closed-case backtest worksheet. Twenty real, de-identified, closed cases from pilot workers; enter the inputs, compare the tool's numbers to the actual county notices; disagreements are triaged as model gap, input mismatch, or bug before any client-facing launch. Needs the engine up, so it slots after Wave 1 and gates Wave 2's public exposure. The deep plan's "pilot follows launch" inverts.

## 5. Scope stop for mixed households (UI, one question)

Options considered: a passive always-visible line (cheap, ignorable); detecting from existing answers (impossible, we never ask adult ages); one added question. The honest shape is one question with a stop:

> Is anyone in the home on Medicare, SSI, or Social Security retirement? [No] [Yes]
> On Yes: "This tool can't count help for them yet, so their part of the picture would be wrong. It still works for households where everyone is working-age." [Continue anyway] [Stop]

Continue-anyway keeps agency with the user; the stop text names the person-shaped gap, as the MA worker asked. The setup becomes six questions; the editor lead copy changes with it. Scope line itself goes always-visible (summary strip, not drawer) and prints on the handout.

## 6. Share without details (UI, small; copy exact)

At share time, two choices instead of one:

> Copy link with my answers (anyone with the link sees what you entered)
> Copy blank link (opens the questions fresh, nothing about you in it)

The parenthetical is the plain-words disclosure the panel asked for. The handout keeps inputs by default (workers want them) with a "print without the answers" toggle. No storage anywhere; this is honesty about what a URL is.

## 7. Found money rename and suppression (copy + logic hook)

Rename everywhere user-facing: **"Help you may not be getting."** The suppression hook sits where unclaimed is computed (core/src/evaluate.ts:173-191): a per-state, per-program gate that downgrades or drops a suggestion where an unmodeled test (Texas vehicles and resources, non-expansion Medicaid for adults) makes false positives likely. v1 of the gate is a small hand-maintained table with citations; the four modeled programs stay the scope.

## 8. Volatile pay (UI; the honest v1 is two runs, shown as one)

A low/high week is really two evaluations of the same household. The cheap, truthful v1: the hours input accepts "usual" and "heavy" (one extra field, shown only when tapped), and the compare row gains a "heavy week" pill that runs the same math at the higher hours; receipt and delta render exactly as they do for any target. No new math, no bands on the chart. Averaging rules (counties average stubs) stay roadmap **model** work; the PRD journey states the requirement, launch ships the two-run shape.

## 9. State program vocabulary (data, bounded)

The mechanism exists: every program name is already an i18n key. What is new is a per-state override catalog: 51 states times roughly six names (SNAP, TANF, Medicaid, CHIP, child care subsidy, LIHEAP), researchable from state agency pages, reviewed once. FNS and Work First in NC, MassHealth in MA, Food Assistance in AL. Ships as `programNames.{state}.{id}` keys falling back to the federal name; es-US gets the same table.

## 10. Metric reword (PRD text only)

"Say it out loud with no caveats" becomes: pilot workers read the verdict unedited and **make no corrections**; their own professional caveats are expected and recorded, and a caveat that contradicts the tool counts as a correction.

## 11. Story lens placement (PRD text only)

Already the design; the PRD now says it: the state comparison lives on its own lens, is never the default on citizen or helper surfaces, and no real household's shared numbers feed a story.

## What this does NOT change

The three-lens structure, the receipt, the compare row, picture-first, literal privacy, the launch waves' content. Two deep-plan edits follow: the voucher probe moves from optional to load-bearing, and the closed-case backtest becomes the gate between Wave 1 and public Wave 2.
