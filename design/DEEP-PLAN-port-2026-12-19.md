# Deep plan: port execution (2026-12-19)

Supersedes the sequencing in PORT-PLAN-2026-12-19.md with evidence from two read-only investigators (core/API seams; data/i18n/print seams). Literature sprint skipped: UI and data plumbing with prior art already surveyed (CliffWatch, Atlanta Fed, this design cycle). No production code touched yet.

## What investigation changed

1. **Taxes are never requested from the engine.** Program amounts live on every CurvePoint (parse.ts:213-228 keeps programs, credits, premiums, bills), but no tax variable exists in translate.ts. A receipt whose tax row is "the leftover" makes the exact-sum check circular. Core must request and retain real taxes. Side benefit: new variables change the cache key, so stale 7-day cached curves cannot hide the new fields.
2. **Exactness is currently broken by floors.** otherBenefits, stateCredits, and the MA TAFDC correction floor values at zero. The receipt identity requires unfloored components on the point, flooring only at display.
3. **A third verdict-parity bug exists, in /places.** The vite curves plugin draws raw stored netIncome while summary metrics come from evaluateCurve with corrections; CO single-2 at $55k differs by $960. Same disease as the citizen/caseworker mismatch (three independent witnesses) and the lens ③ basis slip in the mock.
4. **The two headlines disagree for five concrete reasons** (different fact picks, different cliff re-linking, three different rounding rules, and the caseworker page even disagrees with its own printed sheet). The fix is a pure shared `verdictFacts(ev)` returning unrounded annual facts; each page only formats.
5. **The story view needs no resweep**: full state files are already served, and `evaluateOffline` plus `answersFor` give corrected evaluations in the browser. But it must be built on `evaluateOffline` output, not raw points, or it repeats bug 3.
6. **Found money is almost always empty** (`unclaimed` is `[]` when all take-ups are on, `null` offline, and covers only snap/tanf/medicaid/wic). Promotion is scoped to the live door when the household said no to a program; expansion is a separate decision. Note: the current citizen rendering sums Medicaid coverage value with cash, which the receipt must not imitate.
7. **`target=` cannot ride the household flags.** Both pages strip unknown params on first load; carry it as a page parameter alongside `whatif` and `lang`.
8. **The word-budget gate no longer exists** (weight.mjs removed in d2099df, 2026-09-24; memory was stale). Touch and i18n Playwright gates run manually; CI runs typecheck, unit tests, builds. Each stream must run its page's Playwright specs locally.
9. **Fallback path strips new fields** (roundPoint copies named fields; stored points round per-field). Zero-waste move: update roundPoint now and let the weekly Monday sweep backfill the fields; until then the receipt is live-door only.
10. **Renewal reminders fit the privacy promise only as generated downloads** (.ics built in the page, nothing stored; today only `hotgap.lang` touches localStorage).

## Design constraints from the owner (2026-12-19)

The current live UI is liked as it is. Launch scope is additive and restrained:

- Every addition must defend its screen cost; where in doubt, it goes behind an existing-style disclosure, not above the fold. The chart stays the page.
- Stream D places the compare pills as one quiet row and the receipt as a disclosure section beside the existing ones; the found-money band renders only when unclaimed is non-empty, so the default page is unchanged.
- No visual re-skin rides along with feature work. The register pass (petrol, red-means-cliff) is parked indefinitely; it returns only if the social-worker copy review asks for it.
- Launch cut per the same conversation: Wave 1 as designed; Wave 2 minus the employer sheet; Wave 3 deferred. Three cheap pre-launch additions from the panel readouts: a one-line "who this is for" scope statement (working-family cases, not aging services yet), a steady-pay caveat line for fluctuating hours, and a five-minute probe that the voucher path reflects the housing rent share (then say so, or say not covered).

## Keep / Simplify / Kill

| Layer | Verdict | Guard |
|---|---|---|
| Keep-rate strip, step cards, disclosures, deferral labels, fallback-to-archetype | Keep | e2e untouched; copy keys untouched |
| Citizen and caseworker verdict-choosing logic (two copies) | Simplify into shared `verdictFacts(ev)` | new parity e2e: same URL, identical dollar facts on both pages and the printed sheet |
| /places curves plugin reading raw netIncome | Kill; regenerate curve JSONs from corrected evaluations at build | build-time assert: curve net at roadHi equals summary netAtRoadHi |
| Floors inside parse/evaluate components | Simplify: keep raw, floor at display | core identity test: components sum to net exactly on live fixtures |
| analysis.points duplicating curve.points on the wire | Candidate kill (payload halves) | probe first: confirm app never reads analysis.points |
| Citizen "unclaimed" summing coverage value with cash | Simplify: cash and coverage reported separately | copy review |

## Waves (disjoint worktrees; each stream gets an async blind reviewer plus fixer; planner P(N+1) runs during wave N)

**Wave 1, three parallel streams:**
- **A. core-receipt** (core/, pipeline/, contract/): request tax variables; retain taxes and unfloored components on CurvePoint; identity test (rows sum to net, exactly, on live fixtures); update roundPoint field list so the Monday sweep backfills; probe and, if unused, drop analysis.points from the wire. Exit: contract test green against the droplet; identity exact; no app changes.
- **B. verdict-parity** (app/src/lib/verdictFacts.ts, citizen/verdict.ts + model.ts, caseworker/model.ts, vite curves plugin): one fact derivation, pages format; fix caseworker cliff re-link fallback ($0-drop bug); curves plugin uses corrected nets. Exit: new parity e2e green; places build assert green. This closes the three-witness production bug and ships value even if everything else pauses.
- **C. editor-provenance** (app/src/editor/, i18n keys): benefits-received asked before first estimate; You-entered / Our-estimate states; kill the silent 5-and-5 age default. Exit: e2e "skip ages, see Our-estimate chip"; i18n parity test green.

**Wave 2, two parallel streams (specs finalized by P2 during Wave 1):**
- **D. citizen offer + receipt** (app/src/citizen/): target pills in worker units plus `target=` page param; verdict delta via verdictFacts; receipt component with per-row deltas and driver sentence; found-money band shown only when unclaimed is non-empty; cold-reader rules applied (both comparison terms in-sentence, defaults labeled with their why, no em dashes). Exit: UI unit test that displayed rows sum to displayed total; touch + i18n specs green; opus visual review.
- **E. caseworker targets + share + employer sheet** (app/src/caseworker/, lib/nav): same pills; links both ways carrying household plus target; employer one-pager builder with its own keys reusing print infra. Exit: URL round-trip e2e; print snapshot review.

**Wave 3, two parallel streams:**
- **F. ladder + story** (app/src/places/, caseworker/render.ts ladder area): ladder bars from the existing thresholds walk beside the ledger; /places two-state story on evaluateOffline with a self-contained inline-styled SVG for PNG export, CSV reuse, citizen linkback, state pair chooser with stated default reason. Exit: export stamp content test; visual review.
- **G. renewal dates + .ics** (editor drawer section, handout): optional user-entered recert dates per program; printed on the handout; downloadable .ics generated client-side; nothing persisted. Exit: privacy footer untouched and truthful; i18n parity.

**Gated outside waves:** register pass (petrol, red-means-cliff) waits on the social-worker copy review; Spanish native review becomes urgent as keys accumulate (every stream adds draft-flagged es-US keys).

## Open decisions at the gate

- **D1 found-money scope:** minimal (live door, only when the household said no to snap/tanf/medicaid/wic) now, expansion later. Recommended: minimal.
- **D2 receipt on fallback/offline data:** defer until the Monday sweep backfills fields (recommended), or ship residual-tax rows labeled estimated.
- **D3 renewal .ics:** Wave 3 as scoped (recommended) or backlog.

## Rollback and stop triggers

Each stream merges only after its local suite plus blind review; any identity-test failure in A stops D; any parity e2e regression reverts B's merge; the weekly sweep diff after A must show only added fields, zero changed net values, or A's pipeline change reverts.

## v2 amendments after blind plan review (2026-12-19)

The blind reviewer spot-checked ten claims (all confirmed, two reworded) and filed one P0 plus substantial P1s. Changes:

1. **Wave 0 precondition (P0, verified by direct probe):** the live engine path is down; the worker is healthy but the engine URL in .env answers 404, so every request serves archetype fallback. The receipt and found-money band are live-path features and would render for nobody. Bringing the droplet up (hosted-engine.mjs up, about $48/mo while running) is a user decision at the gate; Wave 2 and the pilot both require it, Wave 1 coding does not. Correction to records: the live site is hotgap.mdeeb.workers.dev (Dec 3 data); hotgap.hotgap.workers.dev serves the September build.
2. **Stored-data backfill cut from launch.** roundPoint stays untouched; no sweep diff risk, no dependabot confound, no auto-deploy exposure. The receipt is live-door only at launch; stored-component backfill becomes a deliberate post-launch change with a manually reviewed one-time sweep. D2 is resolved: defer.
3. **Exactness is a wire property, not a display property.** A's identity test asserts exact sums on unrounded live wire data (new fixtures required: re-record via scripts/record-fixtures.mts once the engine is up; fixtures/ joins A's folders, and both parse paths including the part-time multi-point path extract taxes). D's UI test asserts annual sums from wire data with the stated display rule (annual exact, monthly sign-magnitude). A also verifies the chosen tax variable is not already net of refundable credits before trusting it.
4. **Curves fix moves out of vite.** No core import in vite.config (the reviewer measured 612 evaluations per build otherwise). The pipeline generates corrected curve files as a reviewed one-time regeneration; the plugin becomes a file copy; parity is asserted in a pipeline unit test that runs in CI. The twin.ts duplication is consolidated in the same stream.
5. **Parity is tested on facts, not strings.** Pages intentionally differ in units and rounding, so the parity check compares verdictFacts output exposed as data attributes, with a pure-function unit test in CI as the rollback detector (the local Playwright e2e stays as a manual gate).
6. **Stream seams redrawn.** Wave 1 is A and B in parallel; C runs after B merges (C touches citizen/main.ts and caseworker/main.ts mount lines and shares i18n files with B). In Wave 2, D owns lib/target.ts and all citizen files; E consumes the target contract read-only and owns caseworker files; the shared i18n section is split by key namespace with the fixer resolving merges. A's analysis.points removal includes worker/ in its folders.
7. **Owner-constraint placements, from the reviewer's on-screen pass** (the compare row has since moved above the verdict, where the curve still fits a phone's first screen: PRD 4.4)**:** compare pills go below the chart beside "Move along the line for any pay" (above the chart they push the axis below the fold); on the caseworker page they live inside the existing "Compare the what-ifs" disclosure. D gains a restraint gate: DOM diff showing the default page unchanged when no target is set and unclaimed is empty. The receipt must reconcile with or replace the existing prose mini-receipt line; the found-money band replaces the facts.ts summed row (and stops summing Medicaid coverage value with cash), both assigned to D.
8. **Pre-launch additions assigned.** Scope line and steady-pay caveat go to C (editor.lead, which must change anyway since "Four questions" becomes untrue, and pay.hoursHint). The voucher probe is specified into a five-minute check in A's contract folder: CO voucher household at two pay points, assert spm_unit_capped_housing_subsidy responds to income within one dollar of the 30 percent rule, and note that household_benefits reads a different variable (housing_assistance).
9. **C keeps shared links working.** Benefits-received moves before the first estimate for fresh visitors, but complete household URLs still auto-evaluate with take-up defaults, so existing links and B's parity test are unaffected. C is flagged at the gate as the one visible default-flow change, per additive restraint.
10. **Em-dash cleanup of the 25 existing citizen strings is routed to the pending social-worker copy review,** not to D; D applies the rule to new keys only, so "copy keys untouched" holds at launch.
11. **Housekeeping:** D3 moot after the launch cut; E's print-snapshot exit removed with the employer sheet; cache-key change empties the curve cache at deploy, so deploy when the engine is warm; es-US has no per-key draft flag, so new keys are listed in the PR description for the native reviewer.

## v3 note after the focus-group PRD critique (2026-12-19, later)

Two execution changes from the critique (full dispositions: PRD-CRITIQUE-2026-12-19.md and PRD-FOLD-EXPLORATION-2026-12-19.md):
1. **The voucher probe is load-bearing.** Housing-as-moving-rent (getsHousing households) ships in the receipt only if the two-pay-point probe confirms the subsidy tracks income; the mechanism already exists end to end (translate.ts housing branch, parse.ts housing program, both pages' take-up lines).
2. **Closed-case backtest gates public Wave 2.** Twenty real de-identified closed cases checked against county notices after Wave 1, before any client-facing exposure; the pilot precedes public launch. Timing-label copy (reporting duty line), rules-as-of footer line, unclaimed-help rename and suppression table, and the always-visible scope line join their existing streams (C for editor and copy, D for citizen bands).
