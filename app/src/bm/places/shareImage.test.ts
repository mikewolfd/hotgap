import { expect, it } from "vitest";
import { loadSummary, STATE_CODES } from "@hotgap/core";
import { bmT } from "../../lib/copy.js";
import { dayWords, money } from "../../lib/format.js";
import { buildStoryViewModel, evaluatedStateCurve, formatOfADollar, renderMessage, type PlacesBenefit } from "../model/index.js";
import { esc } from "../shared/html.js";
import { buildShareSvg } from "./shareImage.js";
import { familyLabel } from "./storyViews.js";
import { careFixture } from "./careFixtures.js";

const summaryMeta = loadSummary();
const address = "https://example.org/places?kids=3&wage=23&rent=1750&pay=6&hours=3&no-snap&pin=heavy&wic=1&compare=4#secret";
function story(selectedCodes: string[], familyId = "single-2", benefit: PlacesBenefit = "all") {
  const curves = (selectedCodes.length ? selectedCodes : STATE_CODES).map(code => evaluatedStateCurve(code, familyId));
  return buildStoryViewModel({ selectedCodes, familyId, benefit, curves, summaryMeta, canonicalHref: address, t: bmT });
}
const country = story([]);

it("keeps the District and national payment rules on shared child care charts", () => {
  for (const code of ["DC", "TX"] as const) {
    const vm = buildStoryViewModel({ selectedCodes: [code], familyId: "single-2", benefit: "childcare",
      curves: [careFixture(code)], summaryMeta, canonicalHref: address });
    const { svg } = buildShareSvg(vm);
    expect(svg).toContain(code === "DC" ? "only the District copay" : "In the other 40 states");
    expect(svg).toContain("no health plan through work");
    expect(svg).not.toContain("balance-billing");
  }
});

it("stamps the finding, public family, caveats, rules, version and clean URL on all pictures", () => {
  for (const vm of [country, story(["AK"]), story(["CO", "TX"]), story(["AK"], "married-3")]) {
    for (const raiseOnly of vm.mode === "country" ? [false, true] : [false]) {
      const { svg, width, height } = buildShareSvg(vm, { site: address, raiseOnly });
      const message = raiseOnly ? vm.raise.title : vm.finding.title;
      expect(svg.startsWith('<svg class="bm-share-image" xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).toContain(`viewBox="0 0 1200 ${height}"`);
      expect(svg).toContain(esc(renderMessage(message, bmT)));
      expect(svg).toContain("The Benefits Meter");
      expect(svg).toContain(esc(familyLabel(vm.familyId)));
      const care = vm.allStates.some(s => s.help.covered.some(value => value > 0));
      expect(svg).toContain(care ? bmT("method.assumes") : "No child care help");
      if (care) expect(svg).toContain(bmT("method.careLimit"));
      expect(svg).toContain("An estimate.");
      expect(svg).toContain(dayWords(vm.provenance.rulesDate));
      expect(svg).toContain(`PolicyEngine US ${summaryMeta.model?.version}`);
      expect(svg).toContain(esc(vm.provenance.canonicalHref));
      expect(svg).not.toMatch(/kids=|wage=|rent=|pay=|hours=|no-snap|pin=|wic=|compare=|secret|\u2014|hotgap|#[\da-f]{3,8}\b|\brgba?\(|\bNaN\b|undefined/i);
      expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(width).toBe(1200);
      for (const [, x, y] of svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)) {
        expect(+x >= 64 && +x <= 1136 && +y > 0 && +y < height).toBe(true);
      }
    }
  }
});

it("renders all map shapes and every raise pair in the model's order", () => {
  const map = buildShareSvg(country).svg;
  expect(map.match(/fill="var\(--bm-bar\)"/g)).toHaveLength(51);
  const raise = buildShareSvg(country, { raiseOnly: true }).svg;
  expect(raise.match(/<circle /g)).toHaveLength(104);
  const gapCodes = new Set(country.allStates.filter(s => s.ccdfModelStatus === "entry_only_model_gap").map(s => s.code));
  const text = [...raise.matchAll(/<text [^>]*>([^<]+)<\/text>/g)].map(m => m[1]);
  for (const r of country.raise.rows) {
    const label = gapCodes.has(r.code) ? r.name + "*" : r.name;
    const i = text.indexOf(label);
    expect(text.slice(i, i + 3)).toEqual([label, money(r.afterMonthly), formatOfADollar(r.shareOfExtraDollar)]);
  }
  if (gapCodes.size) expect(raise).toContain("*Shown at entry limits");
});

it("draws actual endpoints and distinguishes the second state with a dashed line", () => {
  expect(buildShareSvg(story(["AK"])).svg).toContain(">$175k</text>");
  expect(buildShareSvg(story(["AK"], "married-dual-3")).svg).toContain(">$230k</text>");
  const pair = buildShareSvg(story(["AK", "HI"])).svg;
  expect(pair).toContain(">$165k</text>");
  expect(pair).not.toContain(">$175k</text>");
  expect(pair).toContain('stroke-dasharray="18 10"');
});

it("escapes the actual title and attributes and ignores supplied credentials, path, query and fragment", () => {
  const vm = story(["NC"]);
  vm.finding.title = { key: "", fallback: 'A < B & "quotes" > C' };
  const svg = buildShareSvg(vm, { site: "https://foo:private@example.org/secret?hours=5#secret" }).svg;
  expect(svg).toContain('aria-label="A &lt; B &amp; &quot;quotes&quot; &gt; C');
  expect(svg).toContain(">A &lt; B &amp; &quot;quotes&quot; &gt; C</text>");
  expect(svg).toContain("entry limit");
  expect(svg).not.toMatch(/private|secret|hours=/);
});

it("shares program-specific maps, rankings, state details and clean return links", () => {
  for (const benefit of ["childcare", "medicaid", "snap", "aca", "credits"] as const) {
    for (const codes of [[], ["NC"], ["CO", "TX"]]) {
      const vm = story(codes, "single-2", benefit);
      for (const raiseOnly of codes.length ? [false] : [false, true]) {
        const { svg } = buildShareSvg(vm, { raiseOnly });
        expect([...svg.matchAll(/font-size="([\d.]+)"/g)].every(m => Number(m[1]) >= 12)).toBe(true);
        expect(svg).toContain("benefit=" + benefit);
        expect(svg).not.toMatch(/NaN|Infinity|undefined|kept per extra dollar|money kept each month|kids=|rent=|secret/i);
        if (benefit !== "childcare") expect(svg).not.toMatch(/entry limit|NC\*|WV\*/i);
        if (benefit === "medicaid") {
          expect(svg).toContain("Medicaid");
          expect(svg).not.toMatch(/monthly|a month|\/mo\b|refund|net income/i);
          if (codes.length === 2) expect(svg).toContain("$5,000–$26,000");
          if (!codes.length) expect(svg.split(raiseOnly ? ">BHP $54,000/yr<" : ">BHP $54k<")).toHaveLength(5);
        }
        if (!codes.length && raiseOnly && benefit === "aca") {
          expect(svg).toContain("Covered by Essential Plan");
          expect(svg).toContain("Covered by Healthy DC Plan");
          const labels = [...svg.matchAll(/<text [^>]*>([^<]+)<\/text>/g)].map(m => m[1]).join(" ");
          expect(labels).toContain("Family pays $60/mo");
        }
        if (raiseOnly) for (const s of vm.ranked) expect(svg).toContain(esc(s.name));
      }
    }
  }
});

it("keeps the map's distinct colors for coverage types in a shared comparison", () => {
  const { svg } = buildShareSvg(story(["NY", "TX"], "single-2", "medicaid"));
  for (const tone of ["bar", "warn", "compare", "accent", "drop"]) expect(svg).toContain(`fill="var(--bm-${tone})"`);
});
