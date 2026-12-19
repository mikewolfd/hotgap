# HoursStrip

One segment per week length, showing which longer weeks keep less than a shorter one.

```html
<div class="bm-hours" role="img" aria-label="Weeks of 36 to 43 hours. Weeks of 39 to 43 hours keep less than a shorter week does.">
  <span class="bm-hours__week"></span>
  <span class="bm-hours__week"></span>
  <span class="bm-hours__week bm-hours__week--flat"></span>
  <span class="bm-hours__week bm-hours__week--less"></span>
  <span class="bm-hours__week bm-hours__week--less"></span>
  <span class="bm-hours__week bm-hours__week--less"></span>
  <span class="bm-hours__week bm-hours__week--less"></span>
  <span class="bm-hours__week bm-hours__week--less"></span>
  <span class="bm-hours__now" style="--x: 56"><span class="bm-hours__now-label">40h now</span></span>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-hours` | The strip. |
| `bm-hours__week` | One week length. Keeps more than the one before. |
| `bm-hours__week--flat` | Keeps the same. |
| `bm-hours__week--less` | Keeps less than some shorter week. |
| `bm-hours__now` | Marks this week, at `--x` from 0 to 100. |
| `bm-hours__now-label` | Its label. |

## Accessibility

- It is one image. Its `aria-label` names the ranges that keep less.

## Rules

- Never put a figure only in a tooltip. Give the same figures in a table under the strip.
