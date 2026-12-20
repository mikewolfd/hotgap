# Blind persona panel: seven social workers on their work, tools, and cliffs (2026-12-19)

**What this is, honestly:** a simulated focus group, not field research. Seven fresh `claude` CLI sessions (four opus, three fable), each run in an empty directory with no skills, no MCP servers, no project files, and no knowledge of HotGap, this repo, or why they were being asked. Each received one persona paragraph and the same seven-question survey (who they help, weekly responsibilities, manual work, tools used and wished for, how benefits are handled, one story where earning more hurt, what they dread). Raw transcripts: [research-sw/transcripts.md](research-sw/transcripts.md); manifest with exact prompts: [research-sw/manifest.json](research-sw/manifest.json). Treat the findings as directional hypotheses to check against the real social-worker copy review that is still pending, not as evidence from humans.

## The panel

| Persona | Setting | Model |
|---|---|---|
| aaa-ma | AAA options counselor, SHINE-certified, MetroWest Boston MA, 19 yrs | opus |
| aaa-ms | AAA case manager, six rural Mississippi Delta counties, 11 yrs | fable |
| tanf-al | County SNAP/TANF eligibility caseworker, rural Alabama, 7 yrs | opus |
| hospital-oh | Discharge-planning social worker, Cleveland safety-net hospital, 15 yrs | fable |
| school-wv | School social worker, two rural West Virginia elementaries, 9 yrs | opus |
| caa-tx | Benefits navigator and financial coach, Houston community action agency, 4 yrs | fable |
| fss-nc | Family Self-Sufficiency coordinator, Winston-Salem housing authority, 12 yrs | opus |

## Findings, ranked

### 1. Seven of seven independently asked for HotGap's core feature, unprompted and blind

Every persona, when asked what tool they wish existed, described a what-if calculator in nearly identical terms: enter the household once, see every program, and show, in dollars, what happens before the client says yes.

- aaa-ma: "Most important, it runs 'what if' scenarios. If her income goes up $300 a month, I'd see which benefits drop and by how much before she takes the job."
- aaa-ms: "let me type in 'she got a $90 raise' ... and show me, in dollars, what happens to her Medicaid, SNAP, MSP and rent before she says yes."
- tanf-al: "a 'what happens if' calculator I could run with the client in front of me ... the net dollars in their pocket, not just 'eligible/ineligible' ... a printout in plain language they could take to their boss."
- school-wv: "a 'what if' button: type in a new wage and hours and it shows what happens to every benefit at once, in dollars per month."
- caa-tx: "side by side, what happens at $15, $17, and $20 an hour ... flag the exact dollar amount where something drops ... print a one-pager."
- fss-nc: "show me in plain dollars what the month looks like at $17, $20, and $24 an hour," using "North Carolina's actual rules and Forsyth County's actual co-pay scales." Notably, fss-nc already uses the Atlanta Fed cliff tool today; the ask is for one with local co-pay scales, HOTMA interim thresholds, and escrow shown beside the losses.

### 2. Every cliff story was discovered after the fact, through a notice or a crisis

The seven stories share one arc: income rises (pension, promotion, overtime, graduation to LPN), the worker finds out weeks later from a termination notice, a short Social Security check, a hospital readmission, or a kid missing Fridays, then reconstructs the math by hand and scrapes back what mitigation exists. Four of seven clients considered refusing the raise: "asked to go back to her old position" (tanf-al), "thinking of asking to be demoted" (school-wv), "asked me whether she should give the hours back" (hospital-oh), "thinking of dropping back to part-time" (fss-nc). The intervention moment the product must own is before acceptance; today the discovery moment is always after.

### 3. The renewal calendar is the silent killer, and nothing provides it

Seven of seven keep a personal Excel sheet of recertification dates because no system warns them in time. Missed renewals (letters to old addresses, unopened mail) cost clients more benefits than actual ineligibility: "recertification deadlines that I learn about from a termination notice" (aaa-ms); "during the Medicaid unwinding I watched kids lose coverage over paperwork, not because they'd stopped being eligible" (school-wv). The wished-for mechanics are specific: 30 to 60 day alerts, texts to the parent AND the worker, a shared view the agency can see too. This is a product gap HotGap has never scoped.

### 4. Enter once, fill every form

The most-cursed manual work is identical everywhere: re-keying the same household into 3 to 6 systems that do not talk (the same Social Security deposit typed six times in MA; triple entry in TX; paper assessments re-keyed after 70-mile drives in MS). Five of seven explicitly asked for one intake that pre-fills every agency's form. Related: fax is alive in all seven settings, and "did the fax arrive" hold music is the single most-named time waster.

### 5. The printout is a first-class surface, including a use we had not designed for

Three personas asked for a plain-language one-pager without being prompted, and tanf-al named a new audience: "a printout ... they could take to their boss when they're deciding whether to take the extra shift." The handout is not just worker-to-client; it is client-to-employer, a negotiation instrument. fss-nc's version: show escrow building next to the losses "so the family sees the whole picture and not just the scary part," and flag "which benefits will trigger a report and when."

### 6. Timing and negotiation are the real interventions

What workers actually do with foreknowledge: negotiate start dates, time raises around recertification windows, pre-arrange escrow draws, adjust W-4s, line up VITA/EITC. The product's job is not only showing the cliff but supporting the moves around it, which favors the month-by-month timeline idea (tanf-al: "show month by month what happens").

### 7. The helper is the digital proxy; phone-first is an urban assumption

The Delta clients have flip phones and no signal; applications happen on paper at kitchen tables, synced later. school-wv sits beside parents using the parent's own login. This strongly validates the helper-first persona ordering, and adds two product notes: print-first output matters as much as mobile, and an offline-capable intake (aaa-ms asked for exactly that) is a real rural requirement.

### 8. State context changes the landscape, not the pain

MA has the richest program set and still runs on faxed SACA-2s and 40-minute holds; TX has no Medicaid expansion, so an entire category of help simply does not exist for adults; NC post-expansion is called "much easier"; AL's SNAP gross-income test gives a no-phase-down cliff ("there's no phase-down once you're over the gross limit"). The manual-work pain is uniform; the rules geometry is not, which is HotGap's whole 51-rulebooks thesis.

### 9. Trust is built from receipts

school-wv: "keep proof that they did: a screenshot, a confirmation number, the date and the worker's name. Half my job is building that paper trail." Anything the product prints or confirms should carry dates and reference numbers by default.

## Implications for the port plan

- **M1 (offer pills + receipt) is the validated core.** Seven blind professionals asked for it in their own words. tanf-al's framing is the copy to steal: "net dollars in their pocket, not just eligible/ineligible."
- **New candidate, M6+: the renewal calendar.** Unscoped today, named by all seven, and arguably their biggest operational pain. Even a minimal version (dates entered at setup, exportable reminders on the handout) would be the first tool in this niche.
- **The handout gains an employer-facing variant** (negotiation one-pager) and should carry report-trigger flags and confirmation-style dating.
- **Helper-first confirmed; add print-first and low-bandwidth as explicit constraints** for the citizen surfaces.
- **The share loop matches an unprompted wish:** school-wv described "a household page that the family controls and can share with me," which is the lens architecture almost verbatim.

## Limitations

Model-generated personas can only recombine what the models know about these roles; program names and procedures read plausibly (SACA-2, MyDHR, WV PATH, YourTexasBenefits, HENS, EIV, HOTMA) but none of this was verified against real workers, and the panel skews articulate. The pending social-worker copy review with real reviewers remains the ground truth; this panel is a cheap, blind way to generate hypotheses for it, and its headline (7/7 asked for the what-if calculator unprompted) is exactly the kind of claim that review should try to break.
