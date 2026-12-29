# ProfileCard

One state, one family and seven questions. Each card puts the answer next to what we know and keeps its source with it.

```html
<div class="bm-stack">
  <p>El Paso County, Colorado. One parent with children ages 3 and 7, already getting child care help.</p>
  <div class="bm-profile-grid">
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">Is it enough to live on?</h2>
        <span class="bm-chip bm-chip--partial">Partly</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">46%</p>
        <p>Rent for two bedrooms takes nearly half of what the family keeps at the poverty line. We still need local food and transportation costs.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">El Paso County rent estimate and PolicyEngine US 2.165.4</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">What does the help add?</h2>
        <span class="bm-chip bm-chip--known">We know</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">58%</p>
        <p>Child care makes up over half the help at the poverty line. We count health coverage separately.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">PolicyEngine US 2.165.4, Colorado family estimate</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">Does more pay leave them better off?</h2>
        <span class="bm-chip bm-chip--known">We know</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">6¢</p>
        <p>From the poverty line to twice that pay, they keep about six cents of each extra dollar.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">PolicyEngine US 2.165.4, Colorado family estimate</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">How does the help end?</h2>
        <span class="bm-chip bm-chip--known">We know</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">$1,749</p>
        <p>The family loses this much each month when child care help ends.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">PolicyEngine US 2.165.4, Colorado family estimate</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">Who actually gets it?</h2>
        <span class="bm-chip bm-chip--partial">Partly</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">9 in 100</p>
        <p>About nine in every hundred Colorado children whose family income is low enough get child care help. We lack a count for food help.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">Colorado Department of Early Childhood, December 2026 budget hearing</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">How many families does this touch?</h2>
        <span class="bm-chip bm-chip--unknown">Not yet</span>
      </header>
      <div class="bm-card__body">
        <p>We don’t know how many families like this one earn close to the pay where child care help ends.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">We need Census survey data on pay and children by household.</footer>
    </section>
    <section class="bm-card bm-profile-card">
      <header class="bm-card__header">
        <h2 class="bm-card__title">Who can change it, and what would it cost?</h2>
        <span class="bm-chip bm-chip--partial">Partly</span>
      </header>
      <div class="bm-card__body">
        <p class="bm-profile-card__figure">Not yet priced</p>
        <p>Colorado sets the income limit for child care help within federal rules. We still need a cost estimate for phasing out help gradually.</p>
      </div>
      <footer class="bm-card__footnote bm-caption">The Benefits Meter, Colorado rule summary pending review</footer>
    </section>
  </div>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-profile-grid` | Two columns on a wide page and one on a phone. |
| `bm-profile-card` | Add to Card for a single question. Keeps the citation at the foot of the card. |
| `bm-profile-card__figure` | The main answer in tabular figures, with its unit. |

## Rules

- Name the place and household before the grid. Use the same question order on every page.
- Give each question a heading and a Provenance chip. Explain the figure or the missing evidence in plain words.
- For a missing answer, show "Not yet" once and omit the figure. Zero is a different answer.
- Name the source and date or version in the footer so a printed card stands on its own.
