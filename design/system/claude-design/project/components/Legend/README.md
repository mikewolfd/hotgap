# Legend

Says what the fills and lines in a figure mean.

```html
<div class="bm-stack">
  <p class="bm-legend">
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--on"></span>She gets it now</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--off"></span>Not at her pay</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--could"></span>Could get, not signed up</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--less"></span>Keeps less than a shorter week</span>
  </p>
  <p class="bm-legend">
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--line"></span>Colorado</span>
    <span class="bm-legend__item"><span class="bm-legend__swatch bm-legend__swatch--dashed"></span>Texas</span>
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
| `bm-legend__swatch--less` | Red stripes. |
| `bm-legend__swatch--line` | A solid line. |
| `bm-legend__swatch--dashed` | A dashed line. |

## Accessibility

- Hide it with `aria-hidden="true"` when every item in the figure already says its own state aloud.

## Rules

- Leave out anything that isn't in the figure right now.
- Words say "striped" or "dashed", never a color.
