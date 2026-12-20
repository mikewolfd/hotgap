// Prices the mock's family in every state as one that already gets child care help, and writes families.json beside this file.
// The live site's own data prices a new applicant, so this stands in for it until the sweep does the same.
//
//   PYTHON=<a Python with policyengine-us> npx tsx design/system/pricing/price.mts
//
// To check it, price a new family instead and compare with app/public/data/states. On 2026-12-19, 98 of 102 curves matched
// to the dollar, and the other four (Alaska and Nebraska) differed by model updates since the sweep:
//
//   PYTHON=… OUT=/tmp/new.json npx tsx design/system/pricing/price.mts --new
//
// The state profile's other families (design/state-profile) come from here too:
//
//   PYTHON=… FAMILIES=married-2 OUT=design/state-profile/couple.json npx tsx design/system/pricing/price.mts
//   PYTHON=… STATES=CO FAMILIES=single-0,single-1,single-2,married-2,married-dual-2 OUT=design/state-profile/colorado.json npx tsx …
//
// Everything but the model is the pipeline's own: the family, its bills, the requests and how an answer becomes a point.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ARCHETYPES, STATE_CODES, answersFor, fetchCurve, runQueue } from "../../../core/src/index.ts";
import { roundPoint } from "../../../pipeline/src/build.ts";
import type { CurvePoint } from "../../../core/src/index.ts";

const FAMILIES = (process.env.FAMILIES ?? "single-2,single-2-nosub").split(","); // one parent, kids 3 and 7, with help paying for child care and without
const PLACES = process.env.STATES?.split(",") ?? STATE_CODES;
const STEPS = 151; // $0 to $150,000, every $1,000
const WORKERS = 4; // each holds about 1 GB

const isNew = process.argv.includes("--new");
const out = process.env.OUT ?? fileURLToPath(new URL("families.json", import.meta.url));
if ((isNew || process.env.FAMILIES || process.env.STATES) && !process.env.OUT)
  throw new Error("This is not the mock's family everywhere: say where to write with OUT");

/** What the mock reads, and no more. */
const keep = (point: CurvePoint) => {
  const { earnings, netIncome, medicalOOP, childcareBill, programs, childPrograms, stateCredits, otherBenefits } = roundPoint(point);
  const { eitc, ctc, snap, wic, tanf, schoolmeals, childcare, aca, medicaid } = programs;
  return {
    earnings,
    netIncome,
    medicalOOP,
    childcareBill,
    stateCredits,
    otherBenefits,
    programs: { eitc, ctc, snap, wic, tanf, schoolmeals, childcare, aca, medicaid },
    childPrograms: { medicaid: childPrograms?.medicaid, chip: childPrograms?.chip },
  };
};

/** One Python process that answers requests in the order they are sent. */
async function startModel() {
  const model = spawn(process.env.PYTHON ?? "python3", [fileURLToPath(new URL("model.py", import.meta.url)), ...(isNew ? ["--new"] : [])], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: model.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error("The model stopped. Does PYTHON point at one with policyengine-us installed?");
    return value as string;
  };
  const { model: name, version } = JSON.parse(await next());
  let last: Promise<unknown> = Promise.resolve();
  const ask = (request: string) => {
    const answer = last.then(() => {
      model.stdin.write(`${JSON.stringify(JSON.parse(request))}\n`);
      return next();
    });
    last = answer.catch(() => {});
    return answer;
  };
  return { name, version, ask, stop: () => model.stdin.end() };
}

const models = await Promise.all(Array.from({ length: WORKERS }, startModel));
const [{ name, version }] = models;
const json = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "application/json", "X-PolicyEngine-Version": version } });
let turn = 0;
const askModel: typeof fetch = async (_, init) => {
  if (!init?.body) return json(JSON.stringify({ status: "ok", model: name, version })); // the health check
  const answer = await models[turn++ % models.length].ask(String(init.body));
  return json(answer, answer.startsWith('{"status": "ok"') ? 200 : 400);
};

const states: Record<string, Record<string, unknown[]>> = {};
const tasks = PLACES.flatMap((code) => FAMILIES.map((id) => ({ code, family: ARCHETYPES.find((a) => a.id === id)! })));
await runQueue(tasks, WORKERS, async ({ code, family }) => {
  const { points } = await fetchCurve(answersFor(code, family), { fetchImpl: askModel, timeoutMs: 600_000, deriveHours: true });
  const steps = points.slice(0, STEPS);
  // Without the help, all the mock asks is how big the biggest drop would be.
  (states[code] ??= {})[family.id] = family.subsidy === false ? steps.map(({ netIncome }) => Math.round(netIncome)) : steps.map(keep);
});
for (const { stop } of models) stop();

const lines = Object.entries(states)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([code, families]) => `    "${code}": ${JSON.stringify(families)}`);
const model = { name, version };
const today = new Date().toLocaleDateString("en-CA"); // the day here, as 2026-12-19. In UTC an evening run would be dated tomorrow.
writeFileSync(out, `{\n  "generated": "${today}",\n  "model": ${JSON.stringify(model)},\n  "states": {\n${lines.join(",\n")}\n  }\n}\n`);
console.log(`${lines.length} states, ${name} ${version}: ${out}`);
