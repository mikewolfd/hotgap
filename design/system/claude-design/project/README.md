The Benefits Meter shows a working family what a raise or extra hours would really leave them with each month, once taxes, benefits and child care are counted. A person uses it on a phone, often with a helper beside them.

This is its design system: **HTML and CSS, with no framework and no JavaScript.** Everything here works in any stack that can output HTML.

## Start here

1. Import `@hotgap/design-system/styles.css` from a project linked to the package, or load `benefits-meter.css` from `design/system`. It includes the tokens, local font references and every component.
2. Put `bm-root` on the `<body>`, or on the part of a page that uses the system.
3. Copy an example from a component's page. Its preview is that same HTML, drawn here in Claude Design.

```html
<body class="bm-root">
  <a class="bm-skip-link" href="#main">Skip to the answer</a>
  <div class="bm-page">
    <header class="bm-page__header">
      <a class="bm-wordmark" href="/"><span>The Benefits Meter</span></a>
      <button class="bm-button bm-button--text" type="button" lang="es">Español</button>
    </header>
    <main class="bm-page__main" id="main">
      <div class="bm-band bm-band--good">
        <div class="bm-band__body">
          <h1 class="bm-band__title">At $18.27 an hour she keeps about $3,008 a month, plus $9,976 at tax time</h1>
          <p>That averages $3,839 a month.</p>
        </div>
      </div>
      <div class="bm-row">
        <button class="bm-button bm-button--primary" type="button">Print handout</button>
        <button class="bm-button" type="button">Edit answers</button>
      </div>
    </main>
    <footer class="bm-footer"><p>These are estimates from public rules, not a decision from any agency.</p></footer>
  </div>
</body>
```

## How it is built

**Three layers.** Tokens hold every value. Components (Foundations, Controls, Containers, Details, Figures, Brand) are styled parts with no opinion about content. Patterns are the product's own arrangements of them, with the rules for their words and figures. Reach for a pattern first.

**One naming rule.** `bm-block`, `bm-block__part`, `bm-block--variant`. Tokens are `--bm-…`. Nothing else starts with `bm-`, so it can sit beside any other stylesheet.

**State lives in the HTML.** There is no "active" or "selected" class. The attribute that tells a screen reader is the one that changes the look, so the two can't disagree. The one look with no attribute is a PillInput that holds a value, and there the value itself is read out.

| State | Set |
| --- | --- |
| On or off | `aria-pressed="true"` or `"false"` |
| Chosen | the input is `checked` |
| Wrong | `aria-invalid="true"` |
| Open | the `open` attribute |
| Unavailable | the `disabled` attribute |
| Focused | nothing: every control already shows it |

**Positions are numbers.** Anything placed on a chart or bar takes `--x`, `--y` or `--to` from 0 to 100, set in a `style` attribute. That is the only inline style the system asks for.

**Easy to override.** Nothing uses `!important` except `[hidden]`. Most selectors are one class, so a single class of yours, loaded later, wins. Table cells, and states such as `aria-pressed`, count for two: put your own class in front of ours. To change a value everywhere, set its token again on `:root`, after the stylesheet.

**What you write yourself.** The system has no scripts. Your code toggles the attributes above, redraws figures, moves focus, and puts anything that changed into a `role="status"` element so it is heard.

**Browsers.** Chrome and Edge 105, Safari 16, Firefox 121, or newer: the stylesheet uses `:has()` and container queries. In anything older the page still reads and works, with a plainer look.

**Versions.** This is 0.1, and nothing is built on it yet. From the first page that is, renaming or removing a class or a token is a breaking change and gets a new minor version until 1.0. Adding one is not.

## Name and mark

The product is called **The Benefits Meter**, always in full and with "The". HotGap is the name of the code; no family or worker ever sees it. The tagline is "Run it before you say yes."

There is no logo file. The corner mark in the Wordmark is drawn in CSS. Don't draw, trace or export one.

## The rules of the product

1. **Picture first.** The figure is the page. Detail waits behind a Disclosure.
2. **Inform, never advise.** Say what happens, never what to do.
3. **One source of facts.** Every sentence, pin, row and handout comes from the same calculation.
4. **Exact where shown.** Rows add up. A change is the two figures shown, subtracted.
5. **Both sides of a comparison in one sentence.** No loose "more", "less", "ahead" or "behind".
6. **Defaults say why.**
7. **A loss that lands later still counts.** Label it; don't leave it out. Show the whole scale.
8. **Touch first.** Every control is at least 44px.
9. **Never sound like the system.** None of the banned words below.
10. **Privacy, literally.** No accounts, no tracking, no request to another company. The link is the only record.
11. **People review the words.** Social workers read every version. No readability scores.
12. **Dated.** Every page and handout names the rules date and the model version.
13. **Restraint.** Every addition has to earn its space.
14. **Light only.** One look. No page follows a device's dark setting.

## Words

Write like a person who did the math, to a person deciding about their own money.

- Sentence case everywhere.
- The helper's view says "she" and "Maria's". Her own view says "you" and "your". The figures never change.
- "About" before a rounded figure: "about $3,008 a month".
- Say what happened with a verb, not a sign: "food money (SNAP) goes down $101 a month". A minus sign on a bill reads backwards.
- Work out the figures for who the person says they are. One who already gets child care help is priced as already getting it, and the new family's limit comes second. No wording makes up for a figure that is about somebody else.
- Wherever the page says to ask, it says who, the number, and the question.
- Say when the page can't tell, and give both answers: "This page can't tell which side of that $49.75 is on."
- Plain program names first, the name on the letter beside them: "Child care help (CCCAP)".
- "May qualify", never "qualify".
- Use Deferral only when the program gives a timing rule. Give the reporting deadline separately. Some programs have to hear about a raise within days. Say which, and by when.
- No em dashes, emoji or exclamation marks. Ranges use "to". Negative money takes a true minus sign: "−$101".
- Every page has an Español switch. Spanish ships only after a native speaker has reviewed it; today's is a draft.

**Never in anything a person reads:** eligible, eligibility, portal, verify, compliance, case, fraud, redetermination. In Maria's own view, no rule names either, such as "SMI" or "gross test".

**Programs wear the name on the family's letter.** Colorado is the worked example:

| Say | Not |
| --- | --- |
| Cash help (Colorado Works) | TANF |
| Health First Colorado (Medicaid) | Medicaid alone |
| CHP+ | the children's program |
| Food money (SNAP) | food stamps |
| Child care help (CCCAP) | subsidy |

## Order of a page

1. Wordmark, who this is about, Edit answers, the two views, Español.
2. ComparePays, the only thing that may stay pinned.
3. Verdict.
4. MoneyCurve.
5. When a raise is picked, Reports: who has to hear about it, by when, and who to call.
6. For the helper: MoneyTable, HelpOffer, WhereProgramsEnd, Drops.
7. Everything else in Disclosures.
8. "We don't save what you type. No sign up, no tracking." and who the page is for.
9. Footer.

The reporters' page follows the same order: PickStates, the finding, the map or the chart, what the picture can't say, one raise in every state, then what to take away. Its links never carry anyone's answers, and nothing on a family's page links to it: nobody wants to feel like a story.

Setup opens between 1 and 2. Maria's view stays under 120 words before anything is opened.

## Charts

- Show the whole scale from $0 to the highest yearly pay in the data. The worked example goes to $150k.
- Drops come from the data: every step where $1,000 more pay leaves the household at least $1,000 a year worse off.
- The model is checked every $1,000. A pay between two steps reads the line between them. A drop is given as the range it falls in, and a pay inside that range gets both answers.
- Monthly is yearly divided by 12. Round the size, then put the sign back.
- Never rank places by what they take away. A state can only take away help it gave, so the most generous come out worst. Show the help, then how it ends.
- Draw the amount, not a verdict on it. Red for "less" makes a loss of a few dollars look like a loss of thousands.
- When there is no room, change the form, never drop the figures: the map becomes a grid. A mark with no name and no number answers nothing.
- Say when money comes. The headline has what arrives each month, then the tax refund, and the line under it has the two together.
- Every curve has a money scale, and says "before rent".
- A condition that changes the headline goes in the very next sentence, and on the saved picture.
- Beside the best of anything, name everything that is nearly as good. Otherwise a few dollars read as a reason to act.
- Nothing rests on color alone: solid against dashed, ring against filled, stripes against plain.

## Accessibility

Every page meets these. They are part of the design, not a later pass.

- One `<h1>`, the verdict. An `<h2>` per card. `header`, `main` and `footer`. A skip link first.
- Anything that can be changed is a real `button`, `input`, `select` or `summary`.
- Every chart has a label with its figures, and the same facts in words or a table nearby.
- Text at least 4.5:1, outlines and figures at least 3:1. Each color's note says where it may be used.
- Type is in `rem`, so a larger default size in the browser enlarges everything. No label runs into another at double size, or with the wider spacing some readers set.
- Works at 320px wide with no sideways scroll, which is 400% zoom on a laptop.
