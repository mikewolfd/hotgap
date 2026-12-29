import { defineConfig, devices } from "@playwright/test";

// The proofs run against the built site behind the Worker — what a person
// gets — not the Vite dev server. HOTGAP_BASE_URL points at a server you
// already run; without it the config builds app/ and starts wrangler with the
// rate limiter off (HOTGAP_RATE_LIMIT_OFF, worker/src/index.ts) and
// HOTGAP_PE_URL defaulted to an unreachable loopback address unless overridden,
// so local and CI runs prove the offline archetype path cleanly without
// depending on external public-API availability or latency.
const baseURL = process.env.HOTGAP_BASE_URL ?? "http://localhost:8787";
const peUrl = process.env.HOTGAP_PE_URL?.trim() || "http://127.0.0.1:1/us/calculate";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { baseURL, ...devices["Desktop Chrome"] },
  webServer: process.env.HOTGAP_BASE_URL
    ? undefined
    : {
      command: `npx vite build && cd ../worker && npx wrangler dev --port 8787 --var HOTGAP_RATE_LIMIT_OFF:1 --var HOTGAP_PE_URL:${peUrl}`,
      url: `${baseURL}/api/health`,
      timeout: 120_000,
      reuseExistingServer: true,
    },
});
