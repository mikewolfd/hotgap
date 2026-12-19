# Chart

The parts of a line chart: lines, drops, pins and an axis. MoneyCurve and TwoStates are built from it.

```html
<figure class="bm-card bm-chart">
  <figcaption class="bm-chart__caption">
    <h2 class="bm-card__title">A line with one drop</h2>
    <span class="bm-caption">by yearly pay</span>
  </figcaption>
  <p class="bm-chart__drop-label" style="--x: 40" aria-hidden="true">What ends here</p>
  <div class="bm-chart__plot">
    <svg class="bm-chart__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label="Say what the chart shows, with its figures.">
      <line class="bm-chart__drop" x1="400" y1="0" x2="400" y2="300"></line>
      <path class="bm-chart__line" d="M0,240 L390,90 L400,220 L1000,40"></path>
    </svg>
    <div aria-hidden="true">
      <span class="bm-chart__dot" style="--x: 20; --y: 54.4"></span>
      <span class="bm-chart__dot bm-chart__dot--compared" style="--x: 70; --y: 43.3"></span>
      <span class="bm-chart__tag" style="--x: 70; --y: 43.3">the pay asked about</span>
    </div>
  </div>
  <div class="bm-chart__axis bm-chart__axis--two-lines" aria-hidden="true">
    <span class="bm-chart__tick" style="--x: 0">$0</span>
    <span class="bm-chart__tick" style="--x: 50">$75k</span>
    <span class="bm-chart__tick" style="--x: 100">$150k</span>
    <span class="bm-chart__tick bm-chart__tick--second-line" style="--x: 20">her pay</span>
  </div>
</figure>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-chart` | On the `<figure>`, beside `bm-card`. |
| `bm-chart__caption` | Title and unit. |
| `bm-chart__drop-label` | Names the next drop. Sits above the plot as ordinary text. |
| `bm-chart__drop-label--before` | The same, to the left of its drop, when there is no room on the right. |
| `bm-chart__plot` | The box everything is positioned in. |
| `bm-chart__svg` | The `<svg>`. Always `viewBox="0 0 1000 300"` with `preserveAspectRatio="none"`. |
| `bm-chart__line` | The line. |
| `bm-chart__line--compare` | A second line, dashed. |
| `bm-chart__drop` | A dashed vertical at a drop. |
| `bm-chart__drop--compare` | The same, for the second line. |
| `bm-chart__dot` | A pin: a ring. |
| `bm-chart__dot--compared` | The pay being asked about: filled. |
| `bm-chart__tag` | A figure above a pin. |
| `bm-chart__tag--below` | Under it instead, for a pin in the top quarter. |
| `bm-chart__axis` | The scale under the plot. |
| `bm-chart__axis--two-lines` | Room for a second line of ticks. |
| `bm-chart__tick` | One label, at its value. |
| `bm-chart__tick--second-line` | On the second line. |
| `bm-chart__tick--optional` | Dropped on a phone. |
| `bm-chart--scaled` | A taller chart with a money scale down the left. |
| `bm-chart__gridline` | One line of that scale. |
| `bm-chart__gridline-label` | Its label. |

## Positions

Anything placed on a chart takes its position from custom properties, as plain numbers from 0 to 100. Labels slide to stay inside: at 0 a label starts at its value, at 50 it is centered on it, at 100 it ends there.

| Property | Meaning |
| --- | --- |
| `--x` | How far across. Yearly pay ÷ 150,000 × 100. |
| `--y` | How far down from the top. |

## Accessibility

- The `aria-label` gives the figures, not just the topic.
- Everything else in the plot is `aria-hidden`, and the same facts are in text nearby.
- Lines differ by dash, pins by fill, as well as by color.

## Rules

- Show the whole scale, $0 to $150k. Never crop it.
- A label sits at its own value. Never space labels out evenly.
- Never place a drop by eye. Work it out from the data.
