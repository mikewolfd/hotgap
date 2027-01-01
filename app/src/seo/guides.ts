import type { SummaryJson } from "@hotgap/core";
import {
  ALL_STATE_ENTRIES,
  CANONICAL_ORIGIN,
  canonicalUrl,
  englishStateName,
  GUIDE_ENTRIES,
  statePagePath,
  type SeoFaqItem,
  type StaticGuideMeta,
} from "./catalog.js";

export interface GuideBuildContext {
  summary: SummaryJson;
  coverageGapStates: readonly string[];
  modelVersion: string;
  updatedDateLong: string;
  updatedIso: string;
}

export interface RenderedGuideSpec {
  meta: StaticGuideMeta;
  lead: string;
  sections: readonly { id: string; heading: string; html: string }[];
  faqs: readonly SeoFaqItem[];
  ctaHref: string;
  ctaLabel: string;
  secondaryHref: string;
  secondaryLabel: string;
}

const esc = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const usd = (n: number | null | undefined): string =>
  n == null ? "N/A" : `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const mo = (annual: number | null | undefined): string =>
  annual == null ? "N/A" : `$${Math.round(Math.abs(annual) / 12).toLocaleString("en-US")}/mo`;
const hr = (annual: number | null | undefined): string =>
  annual == null ? "N/A" : `$${Math.round(Math.abs(annual) / 2080)}/hr`;

export function buildAllGuides(ctx: GuideBuildContext): readonly RenderedGuideSpec[] {
  const byId = Object.fromEntries(GUIDE_ENTRIES.map(g => [g.id, g])) as Record<StaticGuideMeta["id"], StaticGuideMeta>;

  // Live 2026 examples pulled directly from summary.json (zero invented figures).
  const childcareTopExamples = ALL_STATE_ENTRIES
    .map(({ code, name, path }) => {
      const withV = ctx.summary.states[code]?.["single-2"];
      const noV = ctx.summary.states[code]?.["single-2-nosub"];
      return { code, name, path, withV, noV };
    })
    .filter(x => x.withV && x.noV && x.withV.biggestLossPrograms.includes("childcare") && x.withV.biggestLoss >= 7000)
    .sort((a, b) => (b.withV!.biggestLoss) - (a.withV!.biggestLoss))
    .slice(0, 6);

  const gapStateLinks = ctx.coverageGapStates
    .map(code => `<a class="bm-pill seo-pill-link" href="${statePagePath(code)}">${esc(englishStateName(code))}</a>`)
    .join("\n            ");

  return [
    {
      meta: byId.methodology,
      lead: `The Benefits Meter turns published ${ctx.summary.year} federal and state tax-and-benefit rules into plain hourly and monthly estimates across all 50 states and Washington, DC. No login, no cookies, and no saved household inputs.`,
      ctaHref: "/",
      ctaLabel: "Open the benefits cliff calculator",
      secondaryHref: "/places",
      secondaryLabel: "Compare all 50 states and DC",
      sections: [
        {
          id: "engines-and-sources",
          heading: "Rules engine and published data sources",
          html: `<ul>
            <li><strong>Tax and benefit microsimulation:</strong> Open-source <strong>PolicyEngine US ${esc(ctx.modelVersion)}</strong> (rules updated ${esc(ctx.updatedDateLong)}), modeling ${esc(ctx.summary.year)} federal and state income taxes, payroll and self-employment taxes, EITC, Child Tax Credit, SNAP, Medicaid, CHIP, ACA Marketplace premium tax credits, Child Care Assistance (CCDF), TANF, WIC, school meals, and housing assistance.</li>
            <li><strong>Baseline rents and child care prices:</strong> HUD FY2026 Fair Market Rents by county paired with state child care market price schedules when a user does not enter their own rent or child care bill.</li>
            <li><strong>Population and take-up context:</strong> U.S. Census Bureau Vintage 2024 county population estimates, ACS PUMS earnings distributions, IRS EITC participation rates, and USDA SNAP take-up rates.</li>
            <li><strong>Local program names, reporting rules, and offices:</strong> Maintained in open repository tables with direct government source URLs and check dates. Reporting rules show verified state-specific rules where available (Colorado) and federal baseline floors everywhere else.</li>
          </ul>`,
        },
        {
          id: "voucher-vs-no-voucher",
          heading: "Why state pages show families both without and with a child care voucher",
          html: `<p>Child Care Assistance (CCDF) is rationed in almost every state: most income-qualified working families do not hold a voucher, either because of waitlists or funding limits. Showing only a voucher-holder curve hides the earlier SNAP and Medicaid drops that unassisted families hit between 100% and 200% of the federal poverty line, while showing only unassisted families hides the sharp drop voucher holders face at the state subsidy cap.</p>
          <p>Every state page on The Benefits Meter shows both rows side by side, with hourly (at 40 hours a week), monthly, and yearly pay figures, plus the exact baseline rent and county assumed for that state.</p>`,
        },
        {
          id: "honest-limits",
          heading: "What this tool does not cover",
          html: `<ul>
            <li><strong>Not an official agency decision:</strong> Only your state or county benefits office decides exact awards, deductions, and effective dates.</li>
            <li><strong>Programs outside scope:</strong> Does not model Medicare, SSI, SSDI, Social Security retirement, veterans' pensions, state paid family leave, or local municipal grants.</li>
            <li><strong>Household edge limits:</strong> Waitlists, county-specific TANF diversions, undocumented adult coverage variations, and provider balance-billing above state child care caps vary locally and should be confirmed with your office.</li>
          </ul>`,
        },
        {
          id: "privacy-and-open-data",
          heading: "Privacy model and open data downloads",
          html: `<p>The Benefits Meter stores zero household answers, uses no user accounts, sets no cookies, and runs no third-party ad or cross-site trackers. When you run a live calculation, only aggregate operational counters (state code, response timing, cache hit or miss, and error code) are recorded to keep the service fast.</p>
          <p>All code and committed 2026 state sweeps are open source under the AGPL-3.0 license. Visit <a href="/places">By state</a> to export UTF-8 CSV tables for all 51 jurisdictions or any individual state curve.</p>`,
        },
      ],
      faqs: [
        {
          question: "How often are 2026 rules and state curves updated?",
          answer: `The automated data pipeline refreshes committed 51-jurisdiction curves weekly against PolicyEngine US (currently ${ctx.modelVersion}, updated ${ctx.updatedDateLong}), and live calculator runs use the hosted engine directly.`,
        },
        {
          question: "Why might my state notice differ slightly from the calculator?",
          answer: "Agencies apply local utility allowances, exact pay-stub averaging, verified child care expenses, medical deductions, and certification periods that can shift a monthly figure. Use the calculator to spot cliff zones and bring the printed questions to your office.",
        },
      ],
    },
    {
      meta: byId.overtime,
      lead: "An extra shift or a $2/hr raise rarely wipes out every benefit at once, but a single heavy month can cross a SNAP reporting threshold or push an adult past a Medicaid cutoff. Here is how to check both a usual week and a heavy week before saying yes.",
      ctaHref: "/",
      ctaLabel: "Compare your usual and heavy week",
      secondaryHref: "/caseworker",
      secondaryLabel: "Print a 1-page helper handout",
      sections: [
        {
          id: "how-a-small-raise-works",
          heading: "What a $1 to $3/hr raise actually does to take-home pay",
          html: `<p>For a full-time 40-hour schedule, a <strong>$2/hr raise adds about $347 a month ($4,160 a year) before taxes</strong>. After income and payroll taxes and gradual SNAP reductions (roughly 24 to 36 cents per extra dollar of gross pay, or 30 cents per dollar of SNAP net income), many workers still come out ahead, unless that extra pay crosses a hard cutoff for adult Medicaid, Child Care Assistance, or an ACA health credit.</p>
          <p>That is why checking all programs together matters: a small raise that looks safe on SNAP alone can still trigger a larger health plan or child care cost.</p>`,
        },
        {
          id: "usual-vs-heavy-week",
          heading: "Overtime and swinging weekly hours: usual week vs. heavy week",
          html: `<p>Hourly schedules rarely stay flat at 40 hours every week. One 50-hour week with time-and-a-half overtime pays like 55 straight-time hours. If that heavy month pushes your gross monthly income past <strong>130% of the federal poverty line</strong>, SNAP simplified reporting can require reporting the increase by the 10th of the next month, even if your hours drop back down later.</p>
          <p>In The Benefits Meter, enter your regular hours in <strong>Hours a week</strong> and your peak week in <strong>Heavy week hours, if any</strong>. By default the tool checks <strong>Count hours over 40 at 1.5× overtime (skip if split across two jobs)</strong>, which you can uncheck if your extra hours come from a second job, and compares your usual week against the heavy week side by side.</p>`,
        },
        {
          id: "before-you-say-yes",
          heading: "Three practical steps before accepting overtime or a raise",
          html: `<ol>
            <li><strong>Test the exact dollar offer and hours first:</strong> Compare your current hourly wage, the proposed wage, and a heavy overtime week together.</li>
            <li><strong>Check whether children keep health coverage:</strong> Under federal continuous coverage rules, children under 19 generally keep Medicaid or CHIP for 12 months even if parent pay rises mid-year.</li>
            <li><strong>Ask your office how irregular pay is averaged:</strong> Bring a recent pay stub and ask whether a one-time heavy week counts as ongoing monthly income under your state rules.</li>
          </ol>`,
        },
      ],
      faqs: [
        {
          question: "If I work one week of overtime, will I immediately lose food stamps?",
          answer: "Usually not overnight, unless that month's total gross income crosses your state's SNAP reporting limit (130% of the federal poverty line for most working households) and stays above the program limit. Always check whether the overtime is one-time or ongoing.",
        },
        {
          question: "Should I turn down a $2/hr raise to keep my benefits?",
          answer: "Never guess from rules of thumb. In many pay ranges you keep most of a $2/hr raise; near a child care voucher cap or adult Medicaid cutoff, a small raise can leave you behind until pay climbs further. Run your exact state, rent, and family size first.",
        },
      ],
    },
    {
      meta: byId.childcare,
      lead: "For working parents of young children, losing Child Care Assistance (CCDF) is almost always the single largest benefits cliff. One extra dollar past a state's exit limit can bring back $1,000+ a month in market daycare bills all at once.",
      ctaHref: "/",
      ctaLabel: "Check your child care cliff",
      secondaryHref: "/places",
      secondaryLabel: "Compare child care cliffs in all 50 states",
      sections: [
        {
          id: "why-childcare-drops-hardest",
          heading: "Why child care help creates the steepest drop",
          html: `<p>Unlike SNAP or the Earned Income Tax Credit, which phase out gradually as pay rises, Child Care Assistance helps pay a large fixed bill (often $1,000 to $2,500+ a month for two young children) in exchange for a sliding-scale parent copay. As long as you stay under your state's continuing income limit, your copay steps up modestly. Once pay crosses the exit ceiling, the voucher ends and the entire private market bill returns in one step.</p>
          <p><strong>Crucial distinction:</strong> Because CCDF funding is rationed, most qualifying families do not currently hold a voucher. When checking your numbers in The Benefits Meter, only check <strong>Child care help</strong> under <strong>4. Help you get now</strong> if your family already receives a subsidy, and under <strong>5. Big bills</strong> enter your provider's full market rate before assistance (not just your copay) so the calculator can measure what happens when the voucher ends.</p>`,
        },
        {
          id: "examples-2026",
          heading: "2026 state examples: with a child care voucher vs. without one",
          html: `<p>Here is how a single parent with two young children (ages 3 and 7) working 40 hours a week in each state's largest county compares in six high-cliff states under 2026 PolicyEngine rules (the "Without voucher" column reflects SNAP or ACA cutoffs rather than a child care voucher):</p>
          <div class="bm-table-scroll seo-table-wrap" tabindex="0">
            <table class="seo-table">
              <thead>
                <tr>
                  <th scope="col">State</th>
                  <th scope="col">With voucher: largest drop</th>
                  <th scope="col">Without voucher: largest drop</th>
                </tr>
              </thead>
              <tbody>
                ${childcareTopExamples.map(({ name, path, withV, noV }) => `<tr>
                  <th scope="row"><a href="${path}">${esc(name)}</a></th>
                  <td>${esc(`${mo(withV!.biggestLoss)} (${usd(withV!.biggestLoss)}/yr) near ${hr(withV!.biggestLossAt)} (${usd(withV!.biggestLossAt)}/yr)`)}</td>
                  <td>${noV!.biggestLoss >= 500 ? esc(`${mo(noV!.biggestLoss)} (${usd(noV!.biggestLoss)}/yr) near ${hr(noV!.biggestLossAt)} (${usd(noV!.biggestLossAt)}/yr)`) : "Gradual phase-out"}</td>
                </tr>`).join("\n                ")}
              </tbody>
            </table>
          </div>`,
        },
        {
          id: "twelve-month-rule",
          heading: "12-month continuous certification and phase-out protections",
          html: `<p>Under federal CCDF rules (45 CFR 98.21), once a family is certified for Child Care Assistance, coverage generally lasts at least 12 months as long as household income stays at or below <strong>85% of State Median Income (SMI)</strong>. Many states also maintain a higher exit limit for families already enrolled than for new applicants, so always ask your child care agency for the continuing-enrollment ceiling in dollars before turning down a raise.</p>`,
        },
      ],
      faqs: [
        {
          question: "How much does a child care copay go up when my pay increases?",
          answer: "Copays vary by state and family size, usually rising in gradual income brackets while you remain below the state's exit limit. The major shock happens if pay crosses the exit limit and the full private daycare tuition returns.",
        },
        {
          question: "What if my spouse gets a job while we receive child care help?",
          answer: "States generally require both parents in a married household to be working or in approved training to receive Child Care Assistance (with narrow disability or incapacity exceptions), and both incomes count toward the family limit. Select 2 adults (married) under 2. Who's home and enter both spouses' pay and hours under 3. Pay and work to see the combined net result.",
        },
      ],
    },
    {
      meta: byId.medicaid,
      lead: "Losing adult Medicaid does not automatically mean your family loses all health coverage. Children under 19 usually keep Medicaid or CHIP at much higher incomes, and adults in expansion states can move into ACA Marketplace credits, unless an unaffordable job plan or state coverage gap gets in the way.",
      ctaHref: "/",
      ctaLabel: "Check Medicaid, CHIP & ACA in your state",
      secondaryHref: "/places",
      secondaryLabel: "Browse all 50 states and DC",
      sections: [
        {
          id: "kids-keep-chip",
          heading: "Can your kids stay on Medicaid or CHIP if you earn too much?",
          html: `<p>In almost every state, <strong>yes</strong>. Two federal protections cushion families when a parent gets a raise:</p>
          <ul>
            <li><strong>12-month continuous coverage for children:</strong> Under federal law, children under 19 enrolled in Medicaid or CHIP generally keep their coverage for a full 12-month period even when household pay rises mid-year.</li>
            <li><strong>Higher income limits for kids:</strong> Children's Medicaid and CHIP income limits sit well above adult Medicaid limits (often 200% to 300%+ of the federal poverty line). It is very common for a parent to move onto an ACA Marketplace plan while their children stay on CHIP or children's Medicaid.</li>
          </ul>`,
        },
        {
          id: "employer-plan-trap",
          heading: "Employer health insurance vs. Medicaid and ACA credits",
          html: `<p>If your employer offers a health plan that counts as "affordable" under federal ACA rules (tested separately for employee-only and family quotes), you generally cannot claim ACA Marketplace premium tax credits, even if the paycheck deduction feels steep. In The Benefits Meter, under <strong>3. Pay and work</strong>, check <strong>Job offers a health plan</strong> (or <strong>Either job offers a health plan</strong> when married) and enter your real monthly quote in <strong>Employee share of the monthly premium ($)</strong> to see whether the job plan or Marketplace plan leaves more cash in your pocket.</p>`,
        },
        {
          id: "coverage-gap-states",
          heading: `States with an adult Medicaid coverage gap in ${ctx.summary.year}`,
          html: `<p>Ten states have not expanded adult Medicaid under the ACA; <strong>${ctx.coverageGapStates.length} states</strong> leave working-age adults without a qualifying disability in a coverage gap below 100% of the federal poverty line (where ACA Marketplace credits start). Note: Tennessee covers parents up to 105% of the poverty line while leaving childless adults in the gap, and <a href="/places/wisconsin">Wisconsin</a> has not expanded under the ACA yet avoids a below-poverty gap by covering adults up to 100% of the poverty line under BadgerCare Plus. Click any coverage-gap state below to inspect its 2026 numbers:</p>
          <p class="bm-row">
            ${gapStateLinks}
          </p>`,
        },
      ],
      faqs: [
        {
          question: "What happens immediately when my pay goes over the adult Medicaid limit?",
          answer: "You do not lose coverage the same afternoon. You report the change within your state's window (often 10 to 30 days), the agency redetermines your household, and if adult Medicaid ends you receive a Special Enrollment Period to pick an ACA Marketplace plan, while children under 19 normally stay covered through their 12-month renewal.",
        },
        {
          question: "What about the 2026 ACA subsidy cliff above 400% of the poverty line?",
          answer: "Under 2026 rules modeled in PolicyEngine US, households whose annual modified adjusted gross income crosses 400% of the federal poverty line can lose ACA premium tax credits sharply. Check your exact annual pay and family size in the calculator to see where ACA help ends in your state.",
        },
      ],
    },
    {
      meta: byId.snap,
      lead: "SNAP (food stamps) is designed to taper down gradually rather than vanish on a single dollar, until you hit your state's gross income ceiling. Your monthly rent, utilities, child care bills, and reporting rules all change how much you keep.",
      ctaHref: "/",
      ctaLabel: "Estimate your SNAP with rent & pay",
      secondaryHref: "/guides/overtime-and-extra-hours",
      secondaryLabel: "Read: Overtime & extra hours",
      sections: [
        {
          id: "how-snap-tapers",
          heading: "How much SNAP drops when pay goes up",
          html: `<p>SNAP gives working households a <strong>20% earned-income deduction</strong> off gross wages, plus a standard deduction and shelter/dependent-care deductions. After deductions, SNAP benefits generally decrease by about <strong>30 cents for every extra $1 of net income</strong>, which works out to roughly <strong>24 cents per extra $1 of gross pay</strong> in the middle of the taper.</p>
          <p>The sharp drop happens only at your state's <strong>gross income limit</strong> (130% of the federal poverty line in stricter states, up to 200% FPL in broad-based categorical states), where the remaining monthly food benefit ends at once.</p>`,
        },
        {
          id: "rent-and-shelter",
          heading: "How rent and utilities affect SNAP",
          html: `<p>Higher rent does not get subtracted from your take-home pay in The Benefits Meter. Instead, housing and utility costs above half of your net income reduce the income SNAP counts against you (up to the federal excess-shelter cap for households without an older or disabled member). Enter your real monthly rent under <strong>5. Big bills</strong>, and if heat is included open <strong>More details (optional)</strong> and check <strong>Heat is included in rent</strong> to make your SNAP estimate closer to your actual award.</p>`,
        },
        {
          id: "reporting-and-savings",
          heading: "When you have to report a raise and how savings count",
          html: `<p><strong>Simplified reporting (federal baseline):</strong> Most working households must report a raise by the <strong>10th of the next month</strong> once gross monthly household pay goes above <strong>130% of the federal poverty line</strong> for their family size (7 CFR 273.12). If you are already certified above 130% FPL in a higher-limit state, ask your office whether mid-period raises wait until your 6-month report or renewal.</p>
          <p><strong>Savings and bank accounts:</strong> Most states waive SNAP asset limits under Broad-Based Categorical rules, while a subset of states enforce savings limits (typically $3,000 under federal rules, higher for households with an older or disabled member, or $5,000 in states such as Texas). Enter your balance under <strong>More details (optional)</strong> in <strong>Savings (bank balance)</strong> to test whether your state applies an asset limit.</p>`,
        },
      ],
      faqs: [
        {
          question: "How much can I make per month and still get SNAP in 2026?",
          answer: "Income limits depend on both household size and state rules (ranging from 130% to 200% of the federal poverty line). Open your state page under /places or enter your ZIP, family size, pay, and rent in the calculator for your exact monthly limit.",
        },
        {
          question: "Does paying more rent increase my food stamps?",
          answer: "Often yes, up to your state's excess-shelter deduction cap, because higher shelter costs lower the countable net income SNAP uses to compute your monthly benefit.",
        },
      ],
    },
    {
      meta: byId.selfEmployed,
      lead: "Driving for DoorDash or Uber, getting married, having a spouse start work, or receiving child support all change taxes and benefits differently. The Benefits Meter models each of these levers so you can check the real monthly tradeoff before deciding.",
      ctaHref: "/",
      ctaLabel: "Test your household setup now",
      secondaryHref: "/caseworker",
      secondaryLabel: "Open the caseworker workbench",
      sections: [
        {
          id: "gig-and-1099",
          heading: "DoorDash, Uber, and 1099 self-employment income",
          html: `<p>Self-employed and gig workers pay both sides of payroll taxes (self-employment tax) while counting <strong>net profit after legitimate business expenses</strong> (such as mileage, platform fees, and supplies) rather than raw gross app payouts. Because business expenses lower net earnings, keeping clean expense logs can meaningfully change your SNAP, Medicaid, and ACA Marketplace numbers.</p>
          <p>In The Benefits Meter, enter your net profit after business expenses as your pay, then open <strong>More details (optional)</strong> and check <strong>Self-employed</strong> to include self-employment tax rules in your monthly take-home estimate.</p>`,
        },
        {
          id: "marriage-and-second-earner",
          heading: "Getting married or a spouse starting work",
          html: `<p>Combining two paychecks into one tax and benefit household can create a "marriage penalty" when both adults earn (because income limits for a 2-adult household are less than double a 1-adult limit), while also changing tax brackets, EITC phase-outs, and Child Care Assistance requirements (which require both married parents to work or be in approved training).</p>
          <p>Select <strong>2 adults (married)</strong> under <strong>2. Who's home</strong> to unlock <strong>Spouse's pay before taxes ($)</strong> and <strong>Spouse's hours a week</strong> right inside <strong>3. Pay and work</strong>, then adjust either spouse's hours or pay to see how the household's monthly total moves.</p>`,
        },
        {
          id: "child-support-unemployment-savings",
          heading: "Child support, unemployment benefits, and savings",
          html: `<ul>
            <li><strong>Child support received:</strong> Counts as unearned income for SNAP in most states (affecting food benefits), while <strong>not</strong> counting as taxable income for federal income tax, ACA Marketplace MAGI, or MAGI-based Medicaid.</li>
            <li><strong>Unemployment insurance:</strong> Counts as taxable income for federal income tax, Medicaid MAGI, ACA credits, and SNAP, while not qualifying as earned income for the EITC.</li>
            <li><strong>Savings:</strong> Waived for SNAP in most states, still tested in asset-limit states and for TANF cash help.</li>
          </ul>
          <p>Open <strong>More details (optional)</strong> on the calculator to enter <strong>Child support received (dollars a month)</strong>, <strong>Unemployment pay (dollars a month)</strong>, or <strong>Savings (bank balance)</strong> and see all programs recalculated together.</p>`,
        },
      ],
      faqs: [
        {
          question: "Does child support count as income for both SNAP and Medicaid?",
          answer: "Usually it counts for SNAP, and does not count for MAGI-based Medicaid or ACA Marketplace health credits. Enter your monthly amount in Child support received (dollars a month) under More details (optional) in the calculator to see the combined effect in your state.",
        },
        {
          question: "Will getting married make me lose Medicaid or SNAP?",
          answer: "It depends on your combined household income, family size, and state limits. Run your current single-adult numbers, then switch to 2 adults (married) with your partner's pay and hours to compare your monthly take-home total side by side.",
        },
      ],
    },
  ];
}

export function guideSchemaJsonLd(spec: RenderedGuideSpec, ctx: GuideBuildContext): unknown {
  const url = canonicalUrl(spec.meta.path);
  const crumbs = spec.meta.id === "methodology"
    ? [
      { name: "Home", url: `${CANONICAL_ORIGIN}/` },
      { name: "Methodology", url },
    ]
    : [
      { name: "Home", url: `${CANONICAL_ORIGIN}/` },
      { name: "Methodology & guides", url: `${CANONICAL_ORIGIN}/methodology` },
      { name: spec.meta.title, url },
    ];

  const mainNode = spec.meta.schemaType === "AboutPage"
    ? {
      "@type": "AboutPage",
      "@id": `${url}#webpage`,
      url,
      name: spec.meta.title,
      description: spec.meta.description,
      inLanguage: "en-US",
      isPartOf: { "@id": `${CANONICAL_ORIGIN}/#website` },
      about: { "@id": `${CANONICAL_ORIGIN}/#organization` },
      breadcrumb: { "@id": `${url}#breadcrumb` },
    }
    : {
      "@type": "Article",
      "@id": `${url}#article`,
      url,
      headline: spec.meta.h1,
      description: spec.meta.description,
      image: [spec.meta.ogImage],
      datePublished: ctx.updatedIso,
      dateModified: ctx.updatedIso,
      inLanguage: "en-US",
      author: { "@id": `${CANONICAL_ORIGIN}/#organization` },
      publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
      mainEntityOfPage: { "@type": "WebPage", "@id": `${url}#webpage`, url },
    };

  const graph: unknown[] = [
    {
      "@type": "Organization",
      "@id": `${CANONICAL_ORIGIN}/#organization`,
      name: "The Benefits Meter",
      url: `${CANONICAL_ORIGIN}/`,
      logo: { "@type": "ImageObject", url: `${CANONICAL_ORIGIN}/icon-512.png`, width: 512, height: 512 },
      sameAs: ["https://github.com/mikewolfd/hotgap"],
    },
    {
      "@type": "WebSite",
      "@id": `${CANONICAL_ORIGIN}/#website`,
      url: `${CANONICAL_ORIGIN}/`,
      name: "The Benefits Meter",
      description: "Free, private 2026 benefits cliff calculator for all 50 US states and DC.",
      inLanguage: "en-US",
      publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
    },
    mainNode,
    {
      "@type": "BreadcrumbList",
      "@id": `${url}#breadcrumb`,
      itemListElement: crumbs.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: c.name,
        item: c.url,
      })),
    },
    {
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: spec.faqs.map(item => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ];

  if (spec.meta.id === "methodology") {
    graph.push({
      "@type": "Dataset",
      "@id": `${url}#dataset`,
      name: `The Benefits Meter ${ctx.summary.year} US Benefits Cliff Dataset`,
      description: spec.meta.description,
      url: `${CANONICAL_ORIGIN}/places`,
      license: "https://www.gnu.org/licenses/agpl-3.0.en.html",
      temporalCoverage: ctx.summary.year,
      spatialCoverage: "United States",
      dateModified: ctx.updatedIso,
      creator: { "@id": `${CANONICAL_ORIGIN}/#organization` },
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}
