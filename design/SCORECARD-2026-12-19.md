# Design scorecard — all six, visually reviewed (2026-12-19)

Every design was looked at running before scoring: the live site's three pages (citizen, /caseworker evaluated via a shared household URL, /places), the two Dec 3 prototypes via self-contained inlined copies (`archive/2026-12-mockups/compare/_demo-live.html`, `archive/2026-12-mockups/compare/_refined-live.html` — kept so they stay viewable in the pane), the Footing canvas re-served, synthesis v4, and ideal-v2. Scale 1–5 per criterion, scored on **what the artifact itself demonstrates** — mockups aren't penalized for being mockups except under *Readiness*.

## Criteria

1. **Verdict** — does the first screen answer the question in one sentence?
2. **Decision support** — a concrete current-vs-target pay comparison, not just a browsable curve.
3. **Traceability** — a dollar-by-dollar account that reconciles to the total.
4. **Setup transparency** — household visible and provenance-labeled; no silent defaults.
5. **Helper fit** (persona ①) — scenarios side by side, handout, shareable, non-professional register.
6. **Self fit** (persona ②) — phone-first, word-tight, touch-safe, plain names.
7. **Reporter fit** (persona ③) — cross-state comparison, exports that keep their sources.
8. **Honesty machinery** — timing/deferral labels, waitlist named-never-counted, provenance, full axis, estimates-only.
9. **Coherence** — one comparison object; surfaces agree with each other.
10. **Craft** — hierarchy, register, distinctiveness.
11. **Readiness** — distance from shipped truth (data, tests, i18n, a11y).

## Matrix

| Criterion | Live app | demo | refined | Footing | synthesis v4 | ideal-v2 |
|---|---|---|---|---|---|---|
| Verdict | **5** | 3 | **5** | **5** | **5** | **5** |
| Decision support | 2 | **5** | **5** | 4 | 4 | 4 |
| Traceability | 3 | **5** | **5** | 1 | **5** | **5** |
| Setup transparency | 2 | 4 | 4 | 1 | **5** | 2 |
| Helper fit ① | 3 | 3 | 2 | 4 | **5** | **5** |
| Self fit ② | 4 | 1 | 2 | 4 | **5** | 4 |
| Reporter fit ③ | 3 | 3 | 3 | 1 | 4 | **5** |
| Honesty machinery | **5** | 4 | **5** | 2 | **5** | **5** |
| Coherence | 2 | **5** | **5** | 2 | 4 | **5** |
| Craft | 3 | 2 | 3 | **5** | 4 | 4 |
| Readiness | **5** | 3 | 3 | 1 | 3 | 3 |
| **Total (55)** | **37** | **39** | **42** | **30** | **49** | **47** |

## What the visual pass changed

- **redesign-refined was the hidden gem.** Never run until today, it was underrated in every earlier comparison. Live, it has a true verdict sentence ("This household would have about $2,310 less per month"), a named driver ("The biggest change besides pay is child-care assistance — it goes down by $2,596 a month"), a timing note ("Check your benefit notice for the date a change would take effect"), a custom pay input beside the pills, recovery and next-drop cards, and a provenance footer. Its content is synthesis-grade; only register, personas and phone keep it third.
- **redesign-demo's cliff cards** carry "Immediate" timing chips and rule cites ("185% FPL", "State SMI exit threshold") — stronger honesty than its skeleton suggested.
- **The live app lost a point on coherence, with evidence:** the citizen page and /caseworker give differently worded verdicts with different figures for the same household URL ("fine up to $25.00/hr; ~$500 a year" vs "clear up to $54,000; ~$7,430 a year"). Two surfaces, two stories — the exact disease the lens rule ("a lens changes the words, never the numbers") exists to cure.
- **/places leads with a genuine story sentence** ("In 26 of the 50 states … ends up poorer than they started") — better reporter material than remembered; what it lacks is the figure export and the linkback.

## Blind panel (same day)

Three independent subagents scored the same six designs **blind**: anonymized as A–F in shuffled order with neutral filenames (`archive/2026-12-mockups/compare/blind/`), no access to this conversation, my scores, authorship, or the port plan — only the 24 captures, the 11 criteria, one factual line per design, and a persona each. De-anonymized (A=refined, B=ideal-v2, C=live app, D=Footing, E=demo, F=synthesis):

| Total /55 | refined | ideal-v2 | live app | Footing | demo | synthesis |
|---|---|---|---|---|---|---|
| Social worker | 45 | 49 | 43 | 36 | 38 | **52** |
| Single parent | 47 | 48 | 46 | 35 | 36 | **51** |
| Data journalist | 45 | 45 | 42 | 31 | 38 | **51** |
| **Panel mean** | **45.7** | **47.3** | **43.7** | **34.0** | **37.3** | **51.3** |
| My matrix (above) | 42 | 47 | 37 | 30 | 39 | 49 |

**Convergence.** All three judges and I agree on the podium: synthesis first, ideal-v2 second, refined third, Footing last on totals while praised for craft ("freshest story angles", "best framing of the actual conversation"). Most striking: **all three independently caught the live app's citizen-vs-caseworker discrepancy** — the journalist extracted more mismatched pairs than I had (net $61,520 vs $60,530; food-help drop −$6,887 vs −$7,430) and called it "exactly the discrepancy a fact-checker would flag." The social worker named the found-money "Add to handout" module "the single most useful thing in the whole set" — persona ① validating the dual-purpose directive. The single parent confirmed the pill denomination choice ("+$1/+$2/+$5 chips match exactly how my raise was offered — per hour, not per year").

**Divergence from my matrix.** The panel ranks the **live app above the demo** (I had them reversed): every seat weighed *exists-today, bilingual, usable tonight* more heavily than I did. My live-app total was the panel's harshest.

**Two capture-set confounds, disclosed.** (1) The demo's first-screen still (E-1) was a non-running skeleton with empty dashes — its real first screen fills them — so the panel's unanimous Verdict-2 for E is partly my artifact. (2) ideal-v2's provenance/export stamp never made it into the B captures, so two judges dinging B for "no visible provenance" is part artifact, part real (the mock shows provenance only on one lens).

**Action the panel adds:** the live citizen/caseworker figure mismatch is now a three-witness finding; the port plan should gain an **M0 — verdict parity**: make both live pages derive their headline from the same analysis call before any new feature lands.

## Reading

- **Column maxima trace the port plan**: verdict (several), decision + coherence (demo/refined/ideal-v2), traceability (demo lineage), setup (synthesis), helper + self (synthesis), reporter (ideal-v2), honesty (live/refined), craft (Footing), readiness (live). The target product is the max of each column — which is what PORT-PLAN-2026-12-19.md builds.
- **Totals rank coverage, not quality of contribution.** Footing is last on total and first on craft; its band, ladder and register shaped everything above it.
- **For M1, steal refined's driver sentence** ("The biggest change besides pay is X — it goes down by $Y/mo") and its recovery card copy; they're the best verdict-support lines in the lineage.
