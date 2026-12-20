# SmallCurves

Many small charts of the same thing, side by side, so their shapes can be compared.

```html
<ul class="bm-small-curves" role="list">
  <li>
    <a class="bm-small-curve" href="#one">
      <span class="bm-small-curve__name">A steep drop</span>
      <span class="bm-small-curve__detail">How much, and where</span>
      <svg class="bm-small-curve__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true"><line class="bm-chart__drop" x1="370" y1="0" x2="370" y2="300"></line><path class="bm-chart__line" d="M0,240L360,150L370,255L1000,60"></path></svg>
    </a>
  </li>
  <li>
    <a class="bm-small-curve" href="#two">
      <span class="bm-small-curve__name">A small one</span>
      <span class="bm-small-curve__detail">How much, and where</span>
      <svg class="bm-small-curve__svg" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true"><line class="bm-chart__drop" x1="710" y1="0" x2="710" y2="300"></line><path class="bm-chart__line" d="M0,240L700,105L710,128L1000,60"></path></svg>
    </a>
  </li>
</ul>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-small-curves` | The `<ul>`. Two to a row on a phone, then as many as fit. |
| `bm-small-curve` | One chart, and the link to its own page. |
| `bm-small-curve__name` | Its name. |
| `bm-small-curve__detail` | The one figure that matters about it, in words. |
| `bm-small-curve__svg` | The drawing, with the same parts and the same 1000 by 300 as a Chart. |

## Accessibility

- Keep `role="list"`. It looks redundant, but Safari stops announcing a list that has no bullets.
- The drawing is hidden from screen readers. The same figures are in a table on the page.

## Rules

- One scale for all of them, both ways. Otherwise their shapes can't be compared.
- One figure each, in words above the line. A shape with no number is a squiggle.
