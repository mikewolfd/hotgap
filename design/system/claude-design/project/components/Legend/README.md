# Legend

Says what the fills in a figure mean.

```html
<div class="bm-stack">
  <p class="bm-legend">
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--on"></span>She gets it now</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--off"></span>Not at her pay</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--could"></span>Could get, not signed up</span>
  </p>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-legend` | The row. |
| `bm-legend__item` | One entry. |
| `bm-legend__swatch` | The sample. Always used with one of the kinds below. |
| `bm-legend__swatch--on` | A solid bar. |
| `bm-legend__swatch--off` | A grey bar. |
| `bm-legend__swatch--could` | Green stripes. |

## Accessibility

- Hide it with `aria-hidden="true"` when every item in the figure already says its own state aloud.

## Rules

- For bars only. Lines are named on the chart.
- Leave out anything that isn't in the figure right now.
- Words say "striped", never a color.
