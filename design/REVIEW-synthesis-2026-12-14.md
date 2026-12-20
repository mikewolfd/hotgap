# Visual review — design/archive/2026-12-mockups/synthesis/index.html (v3)

Screen-by-screen visual pass, 2026-12-14. Self-review by the sketch's author (not independent eyes), frontend-design skill loaded, screenshots at 390px-native for phone boards and 1480px emulation for desk boards. Findings graded **B**locker / **S**hould / **N**it. Math was verified in earlier passes (receipt reconciles on every surface); this pass is visual and conceptual only.

## A · The three doors

Works. "Who's asking?" with door ① visually heaviest matches the persona priority; the transparency contract as a card footer is the right place for it.

- **S** — The contract paragraph is four lines; it can lose half ("A door changes the words, never the numbers. Any link opens in any lens.").
- **N** — Circled glyphs ①②③ render small and faint inside bold text (intro too). Where they matter, use the chip treatment the doors already have.

## B · The helper's table

The strongest surface, as the persona order demands. Lens strip in the top bar reads instantly; found-money strip is prominent without shouting; table + ladder balance; hatched "could get" bar and the 4-key legend work.

- **S** — The WIC fact appears three times in one viewport: "Not on WIC" chip, found strip, hatched ladder row. Keep the strip and the ladder row; drop the header chip (the strip is two inches below it).
- **N** — Ladder legend "−$··· Drop at the cutoff" is cryptic at a glance; consider a real mini-example ("−$120").
- **N** — "same rows Maria sees — just more of them at once" is good copy; the sharebar above says nearly the same thing. One can go.

## C · Phone setup — "Check 4 things"

Headline and the entered/estimated provenance chips are the board's best moments.

- **B** — **The household itself is missing.** The four sections are where / pay / help / bills — but *who is in the household* (kids and ages, second adult) is nowhere on the screen, and it's the brief's core section ("the picture depends on the person recognizing the household behind it") and the input the cliffs actually hinge on. Make it "Check 5 things" with "2 · Who's home — Just you + kids 3 & 7" as an editable card.
- **S** — "4 · Big bills" wraps badly ("$2,773/mo child care · $1,735 / rent" orphans "rent"). Two labeled rows: "Child care $2,773/mo" / "Rent $1,735/mo".
- **N** — Section eyebrows are numbered correctly (it is a sequence) but all-caps mono everywhere is the templated tell; sentence-case bold would soften without losing structure.

## D · Phone answer

Verdict band, pills, heads-up, receipt, found-money band, share CTA — the stack order is right and the band pattern carries it.

- **S** — The current and target pins nearly overlap at close targets (Now $38k vs +$2/hr $42k reads as one blob). Needs a collision rule: when pins are within ~12px, draw one pin with a small "+$25/mo" tag instead of two dots.
- **S** — The pill row clips the fifth pill with only a desktop scrollbar as a hint. Add an edge fade or let pills wrap to two rows.
- **N** — Phone chart has no y reference at all; the nowline anchors "today" but the drop's depth is unquantified until the heads-up card. A single dotted gridline at today's level would ground it.

## E · The public story

Dual curve with annotations is the right form, and the export stamp + "Copy citation" is the best journalist affordance in the sketch.

- **S** — The three stat tiles are a KPI card strip — the thing the sketch's own notes card kills ("Never a KPI card strip"), and they repeat facts the dek and annotations already state (each fact appears three times: dek, annotation, tile). Cut the tiles; keep dek + annotations.
- **S** — No y-axis ticks; "y: $0–7.5k kept/mo" is smuggled into the last x-label. An exportable figure needs real y ticks/gridlines — it will be screenshotted out of context.
- **N** — Cutoff dashes are red (CO) and steel (TX) but the legend says only "dashes = a program's cutoff"; key the colors.
- **N** — "Every state has an edge somewhere" generalizes from two states; soften or drop.

## F · The handout

Print register reads clean; the green "Sign up: WIC" box is the dual-purpose made portable.

- **N** — Date appears twice (header + meta line).
- **N** — "clear of drops — $54.81/hr" on paper can read as advice; consider "for reference: pay where every further raise helps".
- **N** — Share slug `m4r1a` leet-encodes the client's name — in the real product, slugs must be random (privacy).

## System-level

- **S** — *The register itself is the current AI-design default*: warm cream + terracotta-adjacent accent + mono all-caps eyebrows + middle-dot meta strings + "→" on CTAs are all on the known-tells list. Here it was inherited deliberately from the Footing canvas, but before this becomes HotGap's actual identity, mutate at least one axis consciously — most cheaply the palette (shift the accent off terracotta toward e.g. a deep madder or petrol) or the eyebrow treatment (sentence case). Keep the Libre Franklin / Plex Mono pairing; it's doing real work.
- **N** — Canvas intro paragraph runs 8 lines; the notes card already holds the detail. Three lines suffice.

## Applied (same day)

All B and S findings fixed in v4, plus the free nits: **C** is now "Check 5 things" with a "Who's home" card (You + two kids, 3 & 7, entered-provenance) and Big bills split into two label/value rows; **B** dropped the redundant "Not on WIC" header chip and the duplicate card sub; **D** pills hide their scrollbar behind a right-edge fade, and pins within 4% of each other merge into one pin with a "+$25/mo" tag (rule live in JS, baked in the default state); **E** lost the stat tiles, gained y gridlines/labels ($2,500 / $5,000 / $7,500/mo kept) and color-keyed CO/TX cutoff legend entries; **F** date de-duplicated, slug randomized; **system** — accent moved from terracotta `#c03d1d` to petrol `#0f5e66` for all actions and links, with `--cliff:#c03d1d` reserved for cliff marks and losses: red now means cliff, nothing else. Doors contract and canvas intro shortened. Remaining open nits: all-caps mono eyebrows (kept as system for now), handout "clear of drops" phrasing, faint ①②③ glyphs.

## Verdict

No functional blockers; one conceptual **B** (missing household section on setup). The sketch's argument — one object, three transparent lenses, two jobs — survives visual inspection: the lens strip, found-money modules, and shared receipt rows read as one system across all six boards.
