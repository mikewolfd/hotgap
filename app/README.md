# The Benefits Meter (`app/`)

Three static HTML pages, one light-only Paper design system (`@hotgap/design-system`), one shared pure model (`src/bm/model/`), and one Cloudflare Worker (`worker/`).

## Run

```bash
npm install                                   # at the repo root, once
npm run build -w app                          # builds app/dist + copies /data/* from core/data
cd worker && npx wrangler dev                 # /api/* on :8787, static files from ../app/dist
cd app && npx vite                            # :5173, hot reload, /api/* proxied to :8787
```

`wrangler dev` serves `app/dist` alongside `/api/*`. To run live calculations against the self-hosted `policyengine-us==2.294.0` engine, place `HOTGAP_PE_URL` (and `HOTGAP_PE_TOKEN` when configured) in gitignored `worker/.dev.vars`. Without a reachable engine, the Worker falls back cleanly to the committed archetype curves (`source: "archetype"`).

## Pages and modules

| Page | Route | Surface | Entrypoint |
|---|---|---|---|
| `index.html` | `/` | For me (`citizen`) | `src/bm/calc/main.ts` (`data-surface="citizen"`) |
| `caseworker.html` | `/caseworker` | Helping someone (`helper`) + 1-page handout | `src/bm/calc/main.ts` (`data-surface="helper"`) |
| `places.html` | `/places` | By state cartogram, comparisons & 7-question profile | `src/bm/places/main.ts` |

- **Design system (`@hotgap/design-system`):** Both entrypoints import `@hotgap/design-system/styles.css` (`design/system/benefits-meter.css`), bundling the Paper light-only tokens, 156 `.bm-*` component classes (157 including `.bm-root`), and 4 local `.woff2` fonts (`LibreFranklin` + `IBMPlexMono-{500,600,700}`) into `app/dist/assets/` with zero external font or CDN requests. Page-scoped layout rules live in `src/bm/calc/page.css` (`.calc-*`) and `src/bm/places/places.css` (`.places-*`).
- **Single pure model (`src/bm/model/`):**
  - `receipt.ts`: dual-mode accounting (`exact_2_294` 9-component tax reconciliation `<= $0.01`, plus algebraic `legacy_residual_2_145` fallback tagged `"new-applicant 2026 baseline"`).
  - `facts.ts`: single `VerdictFacts` model driving `/`, `/caseworker`, and the 1-page Letter printable handout (monthly paycheck vs. annual tax refund split, `$1,000`-step uncertainty brackets, deferred losses, local program names, reporting rules, `211`/local office routing, waitlisted-program notices, usual-vs.-heavy week comparison, and Medicare/SSI stop screen).
  - `setup.ts` & `url.ts`: 6-question setup covering all 40 `HOUSEHOLD_FLAGS` (explicit child ages, Q5 before first estimate, `"You entered"` / `"Our estimate"` provenance) and privacy-preserving URL builders (zero `/places` links on `/` and `/caseworker`; zero household answers forwarded on `/places`).
  - `storyFacts.ts` & `profileFacts.ts`: whole-country help-first cartogram, 4 rule-picked anchor states, raise dot-plot pairing total monthly dollars kept with cents kept, and the 7-question state profile using exact 2026 AK/HI HHS poverty guidelines and `state-empirical.json` (`MOE_90` + suppressed Census cells preserved explicitly).
- **Shared browser utilities (`src/lib/` & `src/editor/api.ts`):**
  - `src/editor/api.ts`: `POST /api/evaluate` fetch client.
  - `src/lib/civicData.ts`: lazy-loads `/data/*.json` tables and hydrates `@hotgap/core` via `provideData()` without statically bundling reference tables into the Worker.
  - `src/lib/{copy,pseudo,names,format,nav,lang,footer,scroll,summary,dom,corrections,coverage}.ts`: ICU MessageFormat bilingual catalog (`src/i18n/{en,es-US}.json` — `bm`, `shared`, and overlaid `core` namespaces; Spanish draft switch gated by `SPANISH_PUBLIC_READY`), 51-state local program names, CT planning-region naming, and accessible scroll-edge observers.

## Static data URLs (`/data/*`)

`app/public/data` symlinks to `core/data/`, copying all 114 committed JSON files into `app/dist/data/`:

- `/data/summary.json` — 51-state × 12-archetype metrics, coverage, and vintages
- `/data/curves/{ST}.json` — 51 compact evaluated net-income files
- `/data/states/{ST}.json` — 51 per-state full curve files (used by `/places` and Worker offline fallback)
- `/data/{program-names,reporting-rules,local-offices,unclaimed-rules,state-empirical,smi,reach,state-defaults,county-names,zip3-state,zip5-county}.json`

## `POST /api/evaluate`

Request: JSON accepted by `validateAnswers` (`core/src/validate.ts`), including optional `zip` and `ccdfEnrolled` (body limit 16 KB).

Response `200`: `HouseholdEvaluation` (`core/src/evaluate.ts`), `source: "live" | "archetype"`, `Cache-Control: no-store`. Errors return `ApiErrorBody` (`400`, `413`, `429`, `502`, `503`, `504`, `500`). `GET /api/health` returns `{ "ok": true }`.

## Verification

```bash
npm run typecheck                             # wrangler types + tsc -b core pipeline app worker
npm test                                      # Vitest unit & property tests across all packages
npm run test:design                           # 161 @hotgap/design-system tests
npm run build -w app && npm run build -w worker
cd app && npx playwright test                 # 6 E2E specs (calc, helper-handout, places, a11y-layout, i18n, dist-and-network)
```

`app/playwright.config.ts` defaults `HOTGAP_PE_URL` to `http://127.0.0.1:1/us/calculate` unless overridden so local and CI runs test the offline fallback path deterministically without hitting the public PolicyEngine API. Point `HOTGAP_PE_URL` at a local `2.294.0` engine to run live E2E checks.
