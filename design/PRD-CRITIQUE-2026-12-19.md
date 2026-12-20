# Focus-group critique of the PRD, synthesized

Date: 2026-12-19. Source: the seven blind social-worker sessions, each reading [PRD-2026-12-19.md](PRD-2026-12-19.md) cold. Raw replies: [research-sw/prd-critiques.md](research-sw/prd-critiques.md).

What they endorsed is the core: all seven praised the receipt with its reconciling Now/target columns, the delta sentence, help-asked-before-estimate, nothing-unclaimed-counted, literal privacy, and the handout-matches-screen gate. Nobody challenged the three-lens structure or the picture-first page. The critique lands almost entirely on the edges where the model meets their caseloads, and on four sentences in the PRD that are wrong or unsafe as written.

## Convergent findings, by weight

### 1. The timing label is unsafe as written (6 of 7)
"Benefit changes usually land at the next redetermination" is false under simplified or mandatory reporting: SNAP over-the-limit crossings must be reported within about 10 days in AL, OH, TX and elsewhere, and child care subsidy can end within weeks of a properly reported raise (the WV worker's own case). Worse than imprecise, it teaches the client not to report, which produces overpayment claims the worker then has to write. The deferral rule stays, but the label needs each program's reporting rule, or at minimum: "Some help changes at renewal; some programs require reporting a raise within days. Your notice says which."
**Disposition: PRD rule change now; port plan copy change (the live app carries the same assumption); model roadmap for per-program timing.**

### 2. Assisted-housing rent must move with pay (5 of 7, two made it their one demanded change)
For a household with a voucher or public housing, rent rises about 30 cents per extra dollar earned. Both the Houston and Winston-Salem workers said every answer is wrong in the family's favor without it; the FSS coordinator adds that under FSS the increase goes to escrow and needs its own line ("saved, but you can't spend it yet"), neither kept nor lost. The PRD treats housing only as a waitlisted found-money mention.
**Disposition: PRD scope correction now (ask "do you have a voucher or public housing" in big bills; model rent as income-linked when yes); the voucher probe in the deep plan becomes load-bearing rather than optional.**

### 3. Pilot before launch, not after (3 of 7, forcefully)
The Cleveland worker's one demanded change: run twenty real, closed cases through it and check the output against actual county notices before any client sees it. "A wrong number that reaches a client is still wrong when you fix it later."
**Disposition: PRD section 6 reordered now: closed-case backtesting is a launch gate, the pilot precedes public launch.**

### 4. Every surface needs a rules-as-of date (4 of 7)
Limits change every October (SNAP) and January (COLA). An undated handout cannot be defended to a county worker or a supervisor.
**Disposition: PRD rule addition now; cheap to ship (the sweep already knows its model version and date).**

### 5. The scope line cannot live in a drawer, and mixed households need a hard stop (5 of 7, two made it their one demanded change)
A relative will run it for somebody's mama no matter what a closed drawer says. Multigenerational households (grandparent on Medicare or SSI raising grandkids, about a third of the WV caseload) must get an explicit "this can't count help for [name]'s age group yet" rather than a confident wrong number.
**Disposition: resolves PRD open decision 2: always visible, on screen and on the handout; setup needs an age-triggered stop, not just a note.**

### 6. The URL-is-the-state contradicts "we don't save what you type" as clients hear it (4 of 7)
Income, kids' ages and benefits live in a text thread, a browser history, a shared phone, a library computer. The WV worker: "the link is the record."
**Disposition: PRD change now: say it in plain words at share time, and add a share-without-details option (a link that opens blank setup, or a handout with the inputs left off). Design work for Wave 2's share stream.**

### 7. Found money: right behavior, wrong words and risky edges (4 of 7)
"Found money" reads like an unclaimed-cash scam mailer (MS, OH); say "help you may not be getting." Texas SNAP has vehicle and resource tests the five questions never ask, Mississippi's non-expansion Medicaid mostly excludes working adults, so the four-program scope will produce exactly the false positives that end trust.
**Disposition: rename now; keep found-money conservative (state-aware suppression where tests are unmodeled) in the port plan.**

### 8. Volatile pay needs a range, not a caveat (5 of 7)
Overtime and seasonal weeks are where their cliffs actually came from; counties average real stubs. Ask for a usual week and a heavy week and show both, or the steady-pay caveat quietly understates the risk.
**Disposition: PRD journey change (setup and compare accept a low/high week); model roadmap.**

### 9. Program vocabulary must be the state's (2 of 7, strongly)
FNS and Work First in NC, MassHealth in MA; "my clients say food stamps." A state-register layer over program names, same mechanism as i18n.
**Disposition: PRD note now; port plan item (program-name catalog keyed by state).**

### 10. Metrics: replace "no caveats" with "no corrections" (3 of 7)
Workers will always add caveats; that is their job. The right measure is whether they had to correct the tool's number or walk it back.
**Disposition: PRD success-measure rewording now.**

### 11. Keep the story lens away from the desk (3 of 7)
"I'm never going to tell someone they'd keep more in Georgia." The state comparison stays as the journalist's door, off the helper and citizen default surfaces, and no client's numbers should ever be the news story.
**Disposition: already the lens design; PRD states it explicitly now.**

### 12. Names, unprompted
Keeps is sayable at a desk (4 voices, unprompted). HotGap must never reach a client (3). The Benefits Meter "sounds like being measured," the exact failure rule 9 names (2, unprompted). The tagline survived contact: the WV worker called "Run it before you say yes" good.

## Caseload-boundary findings (model roadmap, not PRD defects)
- Fixed-income changes (pension, survivor benefit, COLA) as the thing being compared, not only wages (MS; her own cliff story).
- SNAP household composition is who buys and fixes food together, not who lives under the roof (AL, WV).
- Mixed-status households need "don't count this person" without ever asking why (TX).
- Transition and continuous-enrollment rules: entry limits drawn as exit cliffs will show cliffs that are not real for the already-enrolled (WV; a false-cliff is the inverse failure mode of the parity bugs).
- Medicaid loss is a coverage replacement cost (Marketplace premium plus deductible), not a monthly dollar row (OH; aligns with the known facts.ts Medicaid-sum concern).
- A dated fact at the cliff is not advice: Marketplace special-enrollment windows, appeal deadlines with benefits pending (OH, MA).
- Offline (MS, AL, WV: prepaid data, no signal at kitchen tables) and Brazilian Portuguese for MetroWest (MA) stay deferred but keep coming up.

## What this changes immediately if accepted
PRD edits: timing label rule, housing in scope with escrow handling, pilot-before-launch gate, rules-as-of date rule, scope note always visible plus age stop, URL privacy plain words plus detail-free share, found-money rename, volatile-pay range, state vocabulary note, no-corrections metric, story-lens placement sentence. Open decision 2 closes; open decision 3 gains state-aware suppression.
