# Methodology

How HotGap turns a household into a PolicyEngine request, and every place
where its numbers are a simplification, a local correction, or a known gap.
The short version is in the [README](../README.md#what-it-does-and-doesnt-model).

## The headline figures

HotGap computes benefits cliffs in plain language: what happens to a real
household's food help, health coverage, childcare help, and tax credits as
pay goes up. The money line is cash **after taxes, health-plan premiums and
the child care the family pays itself**. It subtracts the household's
child-care bill, with any child-care subsidy counted as the help that pays
part of it: PolicyEngine's net income does not deduct child care, so a line
that counted the subsidy without charging the bill showed a family richer by
the price of its care (policy-data review R1, 2026-09-26). Rent is not
subtracted: no benefit is taken away against it, and a raise does not change
it. For a personal evaluation the private rate stays fixed. A participating
provider's bill can change when a state limits the family's share. In the archetype sweep below
full-time minimum-wage pay, weekly work hours (`derivedHoursPerWeek`) and the
care bill scale down with earnings so an unemployed or part-time parent is not
billed for full-time care. It also subtracts what the
household actually pays for health coverage: the ACA premium net of its
subsidy, or the employee's share of an employer plan when one is modeled. An
adult stuck in a non-expansion state's coverage gap (too much for Medicaid,
too little for a marketplace subsidy) is shown with **no premium at all**,
and flagged, because nobody in that band is buying the plan PolicyEngine
would otherwise charge them for. The premium tax credit is never subtracted
twice — an earlier version of this line double-counted it; see
[the methodology validation](reviews/2026-09-14-methodology-validation.md)
for how that was found and fixed. Rationed programs (Head Start, a housing
voucher, a childcare subsidy, employer coverage) default to "off." From the
curve, HotGap derives **the leap** — the raise a family must clear in one move
to get past the worst rough zone and earn safely again — and **reach** — where
that leap lands among real households' incomes.

## Inputs to PolicyEngine

Every `buildPEPayload` request sends `tax_unit_is_filer: true`, always —
anyone claiming a marketplace premium tax credit files a return. Without it,
PolicyEngine derives filing status from the ordinary thresholds, so a
childless couple between the EITC's end and the $32,200 joint-filing
threshold is charged the full premium with no credit at all: verified live
2026-09-15, an Illinois couple at $30,000 went from $0 premium tax credit and
$19,870 of medical out-of-pocket to $18,779 of credit and $1,090 — an $18,780
phantom cliff that was the largest "loss" for that archetype in 45 states.
Filed upstream as policyengine-us #9479. Every child, not only one already
asked about Medicaid, CHIP, or Head Start, is also asked about WIC and SSI,
so a child's WIC no longer hides inside the untracked `otherBenefits`
remainder. Hours worked (`hoursPerWeek`) are sent when given, because two
things elsewhere in this file scale by them: Massachusetts' TAFDC
dependent-care deduction, and the 30-hour employer-coverage floor below.

**The childcare subsidy** (`getsChildcareSubsidy`, `--childcare-subsidy`) is a
take-up toggle like Head Start, off by default: CCDF reaches roughly one in
six eligible children and most states run a waiting list. Turning it on also
changes what PolicyEngine is asked. `childcare_expenses` is NOT an input
upstream — it is defined as `pre_subsidy_childcare_expenses` minus the
subsidy — so forcing it, which every HotGap request used to do, left the
pre-subsidy figure at $0 and every state's CCDF formula with no provider
charge to reimburse. That, not a missing variable, is why a July probe found
the subsidy empty in every state. With the toggle on, the household's bill is
sent as `spm_unit_pre_subsidy_childcare_expenses`, `childcare_expenses` is
left for PolicyEngine to compute (so SNAP's dependent-care deduction and the
child and dependent care credit run on the net bill), and full-day, full-week
attendance is assumed for each child — a stated assumption that changes the
subsidy's size but does not gate it. The value arrives as
`programs.childcare`. Verified live 2026-09-15: a Colorado single parent with
a 3-year-old and a $9,600 bill gets $0 the old way and $9,450 the new one.

**Limits on child care bills.** The [Urban Institute's July 2026 CCDF
Policies Database](https://ccdf.urban.org/full-data-files), sheet `CopayAdmin`,
lists 11 jurisdictions that bar participating providers from charging families
the difference between the private rate and the state's payment limit
(`CO, DC, MA, ME, NE, NM, OH, OK, RI, WA, WV`).
HotGap uses the current majority record for `CopayCostExceedMaxRate`
(`core/data/ccdf-balance-billing.json`). Colorado's model in
`policyengine-us 2.299.4` already subtracts `co_ccap_charges_above_rate` inside
`childcare_expenses`, so HotGap uses PolicyEngine's reported expense directly.
For the other 10 barred jurisdictions, HotGap requests all 12 monthly subsidy
and copay values on the same call: subsidized months cap family cost at the
state copay, while unsubsidized months (including October–December FY2027 SMI
transitions where aid runs only part of the year) keep the full private rate.
The provider receives the subsidy plus the family's share, capped at the
private rate, and `balanceBillingSaved` records the difference so offline
no-subsidy derivations restore full private tuition. When aid ends, the full
private rate applies. The other 40 jurisdictions keep the original calculation,
including eight with conditional rules. This adjustment changes the bill and
net income. It does not recalculate PolicyEngine's dependent-care tax credit or
SNAP deduction.

**Health plans through work.** A live evaluation starts with the premium
after Marketplace and state help. For each pay level, HotGap compares the
employee's annual contribution with [9.96% of household income for 2026](https://www.irs.gov/pub/irs-drop/rp-25-25.pdf).
Enter the monthly employee share with `--employer-coverage --employer-plan-cost 150`.
Zero means free coverage. Leaving out the price uses the national estimate
for the people who need coverage. At or below the limit, the job plan replaces
the other premium and its credits. Above it, the household keeps the existing
estimate unless the job plan costs less.

This is a one-quote household estimate. [The federal rule](https://www.ecfr.gov/current/title-26/section-1.36B-2)
tests the employee's self-only premium separately from the cost of covering
relatives. HotGap cannot determine split coverage from one price.

**Four inputs beyond the household's basics:** `ssdiMonthly`,
`childSupportMonthly`, `unemploymentMonthly` — monthly dollars, all optional
(default 0) — and `hoursPerWeek`, hours a week actually worked, optional
(default: unknown, sent to no one), 1–80 when given. SSDI is modeled as a
hard stop, not a taper: PolicyEngine has no substantial-gainful-activity
rule, so `fetchCurve` makes two requests — one with the disability benefit,
one without — and splices them at $20,280/year (the 2026 SGA threshold), the
whole check switching off in one step. This is the steady-state rule only;
SSA's nine-month trial work period and 36-month extended eligibility period
are not modeled, so the curve says "at this pay, eventually," never "next
month."

Above SGA the stopped request also drops SNAP's disabled-member treatment
(the uncapped excess shelter deduction, 7 CFR 271.2) and any state
supplement, because "disabled" for SNAP means receiving a disability benefit
— so a high-rent family's SGA cliff is deeper than the check alone.
An SSDI household is additionally modeled as already on Medicare: no
marketplace premium or credit for the recipient, and the 2026 Part B premium
($202.90/month, CMS, 2025-11-14) charged instead unless the recipient has
Medicaid (which stands in for a Medicare Savings Program). This is a
documented SIMPLIFICATION — Medicare entitlement actually starts 24 months
after the first SSDI check (42 U.S.C. 426(b)), and HotGap never asks how
long the household has been receiving it, so every SSDI household is
modeled as already past that wait. The error runs one way: a household in
its first two years on SSDI would in reality still owe a marketplace
premium, and this leaves it out.

`core/src/policyYear.ts` holds the handful of annual constants PolicyEngine's
API does not expose — each with its publisher, table, and the date it was
read, so moving the policy year means re-deriving them from the source, never
from a cached percentage: 2026 SGA ($20,280, ssa.gov), the 2025 HHS poverty
guidelines that actually govern 2026 marketplace eligibility (`fpl2025`,
ASPE), the AHRQ MEPS-IC 2024 employer-plan employee contribution by plan tier
($1,789 single / $4,707 employee-plus-one / $7,216 family — a working parent
with one child is not buying a family plan), the 2026 ACA employer-plan
affordability limit (`ACA_AFFORDABILITY_RATE_2026 = 0.0996`, IRS Rev. Proc.
2025-25 § 3.02), the 30-hour full-time floor
(`ESI_FULL_TIME_HOURS`, 26 U.S.C. 4980H(c)(4)(A)) below which no employer owes
a plan, and the 2026 Medicare Part B standard premium ($202.90/month, CMS,
2025-11-14).

## Honesty

- Archetype (`--offline`) curves are the state's typical working household
  of that shape — every parent working, each child priced for care by age
  band with the state subsidy claimed — and ignore age, disability, Head
  Start, housing, employer coverage, SSDI, immigration status, savings and
  self-employment. Below full-time pay at the state's minimum wage, the sweep
  derives weekly work hours from earnings (capped at 40), scales the
  child-care bill and attendance days proportionally (`hours / 40`), and lets
  PolicyEngine evaluate each state's CCDF activity test instead of firing
  full-time care and subsidy at $0 or $1,000. They're the honest baseline for
  a household shaped like this in this state, not this family's own numbers.
  Rent and county are no longer part
  of that ignore list: since 2026-09-15 every archetype uses the state's
  own typical renter (HUD FY2026 two-bedroom Fair Market Rent, Census
  Vintage 2024 most populous county — see `state-defaults.json`), not a
  household with no rent and no county at all.
- Health cost is premiums only: the money line subtracts health-insurance
  premiums net of subsidy, not deductibles, copays, or other out-of-pocket
  spending.
- Immigration status, savings and self-employment are asked (`--status`,
  `--years-in-us`, `--savings`, `--self-employed`; citizen, none and wages
  by default) and sent to the model, which gates on them: an undocumented
  parent loses the EITC and their share of SNAP, a permanent resident under
  the five-year bar loses Medicaid and their share of SNAP — and since 2026
  a marketplace subsidy below the poverty line too (P.L. 119-21) — and
  $5,000 in the bank ends SNAP where there is no broad-based categorical
  eligibility. Children are modeled as citizens; work hours are full time
  unless `--hours` says otherwise. The archetype sweep is unchanged by any
  of this.
- The entitlements — SNAP, TANF, Medicaid, WIC — are taken up unless the
  household says otherwise (`--no-snap` etc.). Then the curve is the money
  it lives on without them, and the report says what each would pay at
  today's earnings, from a second curve with everything claimed.
- A loss a federal rule defers to a later renewal still counts as a cliff,
  from 2026-09-17. Head Start's program-year carry-over (45 CFR
  1302.12(j)(1)), a child's 12 months of continuous Medicaid or CHIP
  eligibility (42 CFR 435.926) and a parent's Transitional Medical
  Assistance (42 U.S.C. 1396r-6) all mean a household crosses the threshold
  before the money stops. HotGap used to lift those drops out of the curve
  it read the verdict from, on the reasoning that a family whose Head Start
  slot is guaranteed through the next program year is not standing in the
  hole the day it takes the raise. That reasoning is withdrawn: the family
  loses the money, and a tool built to show what a raise does has to show
  it. So the verdict, the danger zones, the leap, the safe exit and every
  `summary.json` metric are read off the real curve, and the deferral is a
  label on the cliff instead — the DeferredBadge saying when the loss lands
  and under which rule, plus a timing clause on the answer ("… but not that
  day"). There is no second, lifted curve anywhere in HotGap; the honest
  reading and the drawn reading are the same one. What moved: the
  California single-parent pipeline fixture's largest one-step loss went
  $3,868 → $21,971 at $30,000, because Head Start is now its worst step.
- The keep rate is an effective marginal tax rate, measured over one fixed
  stretch of the curve. Of each extra dollar a household earns climbing from
  100% to 200% of the federal poverty guideline for its size — the road out
  of poverty — it is the share left after taxes take theirs and benefits fall
  away: `(net(hi) − net(lo)) / (hi − lo)`, stated in cents because that is
  how a person hears it. One minus it is the EMTR the Atlanta Fed's CLIFF
  tool, CBO and the benefits-cliff literature report; a cliff is an EMTR
  above 100%, which is a keep rate below zero. Two things it is not. It is
  the MODELED family's rate (the first point above: a renter in the
  state's largest county, every parent working, each child priced for care,
  claiming what it is entitled to), not any real household's. And the road is
  FEDERAL on purpose, so every state's road is the same road: the obvious
  alternative — each state's own minimum wage to its own median — was
  measured first and rejected, because it makes the poorest states look
  kindest, a $7.25 floor and a $30,000 median describing a road too short and
  too low to cross a cliff. Where a state's own families sit on the fixed
  road is reported separately, as `familiesBelowHi` and each cliff's
  `position`, and never folded into the rate. The road's top carries a
  one-step allowance for the grid: a program limit sitting on the
  200%-of-poverty line can only be placed at the nearest sampled point, and
  SNAP's broad-based limit — tested against a fiscal-year-blended poverty
  figure a little above the calendar guideline — lands in the step starting
  at the first point at or above the line ($54,000 for a family of three,
  where twice the guideline is $53,300), so the road's last step is that one
  and the rate spans it, rather than the measure excluding by construction
  the most common cliff at the top of the road. Plan 9,
  `docs/superpowers/plans/2026-09-18-hotgap-keep-rate.md`. The guideline is
  the 2025 one, which the 2026 marketplace and road run on, and it is a
  FAMILY-earnings line: for a two-earner household, whose axis is one
  earner's pay with the other's held at $15,080, the road starts at the
  guideline less that $15,080 (a couple with two children: $17,000 to the
  step out of $50,000 of the moving earner's pay), so it is the family that
  climbs from 100% to 200% (policy-data review R4, 2026-09-26; before it the
  two-earner rows' road ran from 147% to 253% of their poverty line).
- Minimum-wage framing (`minWageContext`, the "~hrs/wk" column) is context,
  not eligibility — nothing in the calculation depends on it.
- Reach is cross-sectional only: "N% of similar households earn at or below
  $X" describes today's income distribution, never the odds of a household
  getting there. "Similar" is the reach cell, and it matches on four things
  only: the state, married couple or not, the number of own children under
  18 (three or more pooled), and — for a couple with children — one earner
  or two, among householders aged 18–64. It does NOT match the children's
  ages: a single parent of a 3- and a 7-year-old is compared with every
  single parent of two children under 18 (`reachProvenance(state).cellDefinition`,
  policy-data review R15).
- HotGap does not ask about immigration status, assets, or a household
  member aged 65+. None of those are inputs, and the reach ladders
  themselves only cover householders 18–64.
- Parent-Medicaid limits in TX, MS, GA, FL and WY use the states' published
  dollar tables for the household's size, converted to PolicyEngine's 2026
  poverty-line fraction. SC uses 67%. HotGap sends these as request parameters;
  PolicyEngine still calculates eligibility and related benefits. New York
  uses the 200% Essential Plan ceiling effective July 1, 2026. These are
  annualized current-rule scenarios, not prorated calendar-year benefit totals.
- Massachusetts TAFDC (`programs.tanf`) reports the ONGOING monthly grant
  after the six-month full earnings disregard; the one-month, $500-per-child
  September clothing allowance is counted separately as cash under
  `otherBenefits`, so "TANF ends" means the ongoing grant's end, not the
  last September a small allowance was paid. DTA's own published examples
  (its FY2026 report: $7,512 at $15,600 of earnings for a family of three)
  are YEAR-ONE figures — six months at the full disregard, six at the
  ongoing 50% rule — where this local, steady-state formula gives $4,212 for
  the same family and pay; neither number is wrong, they are different years
  of the same case. The local correction removes a duplicate TAFDC payment
  from upstream net income, then changes TANF and net income before
  analysis, including offline results and summary rankings. The corrected
  grant is then fed back to PolicyEngine one earnings point at a time, so
  SNAP and every other linked benefit follow from it; only the six-month
  full disregard's timing and new-applicant eligibility stay unmodeled.
  Older curves without the required inputs are flagged as uncorrected. See
  [local corrections and evidence](upstream/2026-09-15-local-corrections.md)
  for sources, scope and removal checks.
- Four states pay off the remainder of the marketplace premium entirely
  below a state-specific share of the poverty line: Connecticut's Covered
  Connecticut Program (175% FPL), Massachusetts' ConnectorCare Plan Type 2A
  (150%), New Mexico's Premium Assistance program (200%), and California's
  Premium Subsidy (150%). PolicyEngine models all four since August 2026
  and the hosted engine serves them (`core/src/statePremiumAssistance.ts`:
  nine states in all), so the sweep nets the engine's own figure out of the
  premium; on an endpoint that predates those releases HotGap zeroes the net
  premium in that band itself, each bound read from the state's own page
  (the table in `core/src/statePremiumWraps.ts`, applied by `evaluate.ts`'s
  `applyPremiumWrap`). The reduced-premium tiers above the $0 band are in
  that table too where the state publishes them — Massachusetts'
  ConnectorCare Plan Types 2B–3C to 400% FPL, priced per person on the
  plan, California's scale to 165%, New Mexico's to 250% — so a band edge
  steps to the state's real next price. Before 2026-09-15 Massachusetts
  premiums above 200% FPL were overstated by up to $9,300 a year (external
  validation, `docs/reviews/2026-09-15-external-validation.md`); before
  2026-09-16 a Massachusetts family's were understated once the children
  left MassHealth, because the ladder charged the parent's premium alone.
- Two more states pay a flat amount per person per month instead: New
  Jersey's NJ Health Plan Savings ($20 to $100 by income band, to 600% FPL,
  paid even where the federal credit is $0) and Washington's Cascade Care
  Savings ($55 to 250% FPL). PolicyEngine models both since August 2026 and
  the hosted engine serves them, so the sweep nets the engine's own figure
  out of the premium (`core/src/statePremiumAssistance.ts`); on an endpoint
  that predates those releases, the same schedules are applied locally from
  `PER_MEMBER_PREMIUM_HELP` in `core/src/statePremiumWraps.ts`. Until
  2026-09-16 neither was modeled anywhere and the two states were hatched
  "figures incomplete" on the journalist map; the schedules, their sources
  and the before/after are in
  `docs/research/premium-assistance-nj-wa-2026-09-16.md`.
- PolicyEngine models a CCDF child-care subsidy in every state, and from
  policyengine-us PR #9503 on (served by the self-hosted 2.145.7 engine)
  routes the aggregate `household_child_care_subsidies` into
  `household_state_benefits` and therefore `household_net_income` across all
  51 jurisdictions. On an older endpoint that predates #9503, only the 23
  states listed in `gov.household.household_state_benefits` reached
  `household_net_income` while the rest were computed and dropped, leaving
  the household looking POORER for holding the subsidy (Connecticut, single
  parent with a 3-year-old, $25,000 of pay: $34,121 against $38,102 with the
  subsidy forced off, for an $8,850 benefit); HotGap probes each endpoint and
  adds the dropped subsidy back only where #9503 is absent (`core/src/parse.ts`,
  `core/src/stateChildcareSubsidies.ts`). Massachusetts and Maryland also now
  default to licensed center care upstream (policyengine-us #9485); any state
  whose variable still returns $0 across the sweep is recorded in
  `summary.json`'s `childcareSubsidyUnmodeled` rather than invented locally
  (see [local corrections and evidence](upstream/2026-09-15-local-corrections.md)).
- Energy assistance (LIHEAP) is shown as an eligibility BOUNDARY, never
  drawn into the money line by default. It is a block grant, not an
  entitlement: a family under the state's limit is eligible to apply, and in
  FY2024 the states served 3% (Texas) to 85% (Michigan) of their
  income-eligible households, about 12% nationally. So every evaluation
  carries `liheap` — the earner's pay at the state's heating limit, what the
  state pays at that top income band, and the served share — from a 51-row
  table hand-read from the LIHEAP Clearinghouse's FY2026 tables and matrices
  and ACF's FY2024 state profiles (`core/src/liheap.ts`, one source URL and
  date per row; 60% of state median income from `core/data/smi.json`, built
  by `scripts/build-smi.mjs` from policyengine-us's transcription of ACF's
  LIHEAP-IM-2025-02 table at a pinned commit). The dollars enter the curve
  only behind `getsEnergyAssistance` (`--energy-assistance`), off by default
  like housing and the child-care subsidy; on, the state's published amount
  is a program series (`programs.liheap`) that ends at the limit, so its loss
  joins whatever else ends in that step — one cliff, one breakdown. The
  amount is HotGap's own table in every state today: PolicyEngine models
  DC, MA and IL's schedules but none reaches its net income
  (`docs/upstream/2026-09-16-liheap-net-income-issue.md`), and all of them
  return $0 on HotGap's payload because each is capped at or keyed on a fuel
  and heating bill HotGap never asks for. Michigan's heating money is the
  refundable Home Heating Credit, which PolicyEngine models and HotGap
  already counts in state credits; `--heat-in-rent` halves it, as the
  state's form does. Plan 7, `docs/superpowers/plans/2026-09-16-hotgap-liheap-boundary.md`.
- Alaska and Hawaii's marketplace subsidies use their own higher poverty
  guidelines on the self-hosted 2.145.7 engine (`aca_magi_fraction` divides
  by state-specific `aca_fpg`, resolving policyengine-us #9482), matching
  HotGap's `fpl2025` table (`core/src/policyYear.ts`). Endpoints predating
  #9482 computed Alaska and Hawaii marketplace credits against the
  48-contiguous-states guideline.
- Before this review, a household that sent no county got PolicyEngine's
  default ACA rating area for its state — byte-identical for Connecticut and
  Illinois, and for Colorado and Indiana (policyengine-us #9480), so a
  premium comparison between those pairs was partly comparing the same
  default rather than the states. Every archetype, and any live call that
  resolves a ZIP or is given a county, now sends a real one, which sidesteps
  the defect regardless of whether upstream ever fixes it.
