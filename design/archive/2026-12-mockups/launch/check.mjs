// Bake and verify the launch mock (design/launch/index.html).
//   node design/launch/check.mjs          verify only; exits 1 on any failure
//   node design/launch/check.mjs --bake   also write the default state into the HTML
// It runs the page's own model script (<script id="hg-model">), so the baked
// HTML and the in-page render come from one piece of code.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = fileURLToPath(new URL(".", import.meta.url));
const file = here + "index.html";
let html = readFileSync(file, "utf8");

// The dataset: injected once from design/ultimate/index.html (var CO), never retyped.
if (html.includes("__CO__")) {
  const line = readFileSync(here + "../ultimate/index.html", "utf8").split("\n").find((l) => l.startsWith("var CO="));
  html = html.replace("__CO__", line.slice("var CO=".length).replace(/;\s*$/, ""));
}

const model = html.match(/<script id="hg-model">([\s\S]*?)<\/script>/)[1];
const ctx = { module: { exports: null } };
vm.runInNewContext(model, ctx);
const HG = ctx.module.exports;
const { CO, ROWS, nn, mo, at, YOU } = HG;

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

// 1. Rows + WIC sum to n at every point (TANF is one of the rows), and rows alone sum to kept money.
let pts = 0;
for (const p of CO) {
  const rows = ROWS.reduce((s, r) => s + r.v(p), 0);
  ok(rows + p.w === p.n, `rows+WIC != n at ${p.e}: ${rows + p.w} vs ${p.n}`);
  ok(rows === nn(p), `rows != kept at ${p.e}`);
  ok(p.e - p.t + p.c + p.s + p.w + p.tf + p.sm + p.cc - p.mp - p.cb === p.n, `raw identity fails at ${p.e}`);
  pts++;
}
console.log(`identity: rows + WIC (TANF included as a row) = n at ${pts}/${CO.length} points; failures so far ${fails.length}`);

// 2. The displayed default figures, re-derived here from the raw data with the stated rounding.
const sm = (v) => (v < 0 ? -1 : 1) * Math.round(Math.abs(v) / 12);
const her = CO.find((p) => p.e === 38000);
const lastBefore = CO[CO.findIndex((p) => p.e === 55000) - 1];
const fig = {
  "her annual pay (18.27 x 40 x 52, nearest $1,000)": [YOU, 38000],
  "her kept a month (pin, receipt total)": [mo(nn(at(YOU))), sm(her.n - her.w)],
  "fine up to (hourly)": [HG.hr(HG.PEAK), (lastBefore.e / 2080).toFixed(2).replace(/^/, "$")],
  "worst drop a year": [HG.WORST.drop, (lastBefore.n - lastBefore.w) - (CO[55].n - CO[55].w)],
  "back to even (hourly)": [HG.hr(HG.EXIT), "$" + (CO.find((p) => p.e > 55000 && p.n - p.w >= lastBefore.n - lastBefore.w).e / 2080).toFixed(2)],
  "keep rate cents": [HG.RATE, Math.round(((lastBefore.n - lastBefore.w) - (her.n - her.w)) / (lastBefore.e - her.e) * 100)],
  "WIC a month": [HG.WIC_MO, sm(her.w)],
  "WIC until": [HG.WIC_UNTIL, Math.max(...CO.filter((p) => p.w > 0).map((p) => p.e))],
};
for (const [k, [shown, data]] of Object.entries(fig)) {
  console.log(`  ${k}: shown ${shown}, data ${data}`);
  ok(String(shown) === String(data), `figure mismatch: ${k}`);
}
const rowsMo = ROWS.map((r) => [r.label, sm(r.v(her))]);
const rowSum = rowsMo.reduce((s, [, v]) => s + v, 0);
console.log(`  receipt rows (monthly): ${rowsMo.map(([l, v]) => `${l} ${v}`).join("; ")}`);
console.log(`  monthly rows sum ${rowSum} vs total ${sm(her.n - her.w)} (annual rows sum exactly; monthly rounding may differ by a dollar)`);
ok(Math.abs(rowSum - sm(her.n - her.w)) <= ROWS.length, "monthly rows drift too far");

// The +$2 state against the brief's worked example.
const p2 = HG.render({ sel: "p2", custom: null, wic: true }).delta.replace(/<[^>]+>/g, "");
console.log(`  +$2 delta: ${p2}`);
ok(p2.includes("$20.19") && p2.includes("$333") && p2.includes("$25") && p2.includes("food help (SNAP): about \u2212$98"), "+$2 sentence figures");

// 3. Bake (or compare) every region against the model's default render.
const regions = { ...HG.staticRegions(), ...HG.render(HG.DEFAULT) };
let changed = 0;
for (const [k, body] of Object.entries(regions)) {
  const re = new RegExp(`(<(\\w+)[^>]*data-region="${k}"[^>]*>)(?:<!--r:${k}-->[\\s\\S]*?<!--/r:${k}-->)?(</\\2>)`);
  const m = html.match(re);
  ok(m, `region ${k} not found`);
  if (!m) continue;
  const want = `${m[1]}<!--r:${k}-->${body}<!--/r:${k}-->${m[3]}`;
  if (m[0] !== want) { changed++; html = html.replace(m[0], () => want); }
}
if (process.argv.includes("--bake")) {
  writeFileSync(file, html);
  console.log(`baked ${Object.keys(regions).length} regions (${changed} rewritten)`);
} else {
  ok(changed === 0, `${changed} baked regions differ from the model's default render; run with --bake`);
  console.log(`baked regions: ${Object.keys(regions).length}, differing from the JS default render: ${changed}`);
}

// 4. No em dashes anywhere in the file.
const em = (readFileSync(file, "utf8").match(/\u2014/g) || []).length;
console.log(`em dashes in index.html: ${em}`);
ok(em === 0, "em dash present");

console.log(fails.length ? `FAIL\n  ${fails.slice(0, 20).join("\n  ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
