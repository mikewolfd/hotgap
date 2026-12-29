# ProgramBars

One bar per program, showing how far up the pay scale it lasts.

```html
<ul class="bm-programs" role="list">
  <li class="bm-programs__item">
    <span class="bm-programs__name">Child care help<span class="bm-programs__note">CCCAP</span></span>
    <span class="bm-programs__track">
      <span class="bm-programs__bar" style="--to: 68.7"></span>
      <span class="bm-programs__end bm-programs__end--drop" style="--to: 68.7"><span aria-hidden="true">to $103k</span><span class="bm-sr-only">Lasts to $103,000 a year.</span></span>
      <span class="bm-programs__now" style="--x: 25.3"></span>
    </span>
    <span class="bm-programs__value"><span aria-hidden="true">$2,602</span><span class="bm-sr-only">$2,602 a month now.</span></span>
  </li>
  <li class="bm-programs__item">
    <span class="bm-programs__name">WIC<span class="bm-programs__note">could get, not signed up</span></span>
    <span class="bm-programs__track">
      <span class="bm-programs__bar bm-programs__bar--could" style="--to: 34.7"></span>
      <span class="bm-programs__end" style="--to: 34.7">to $52k</span>
      <span class="bm-programs__now" style="--x: 25.3"></span>
    </span>
    <span class="bm-programs__value">+$61</span>
  </li>
  <li class="bm-programs__item">
    <span class="bm-programs__name">Cash help<span class="bm-programs__note">Colorado Works</span></span>
    <span class="bm-programs__track">
      <span class="bm-programs__bar bm-programs__bar--off" style="--to: 4"></span>
      <span class="bm-programs__end" style="--to: 4; --after: 25.3">to $6k</span>
      <span class="bm-programs__now" style="--x: 25.3"></span>
    </span>
    <span class="bm-programs__value bm-programs__value--none">–</span>
  </li>
</ul>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-programs` | The `<ul>`. |
| `bm-programs__item` | One program. |
| `bm-programs__name` | Its plain name. |
| `bm-programs__note` | The name on the family's letter, under it. |
| `bm-programs__track` | The whole scale, from $0 to the same upper limit as the chart. |
| `bm-programs__bar` | How far it lasts. |
| `bm-programs__bar--off` | Not at this pay. |
| `bm-programs__bar--could` | Could get, not signed up. |
| `bm-programs__end` | Where it ends, in words. |
| `bm-programs__end--drop` | It ends in a drop. |
| `bm-programs__now` | The line at today's pay. |
| `bm-programs__value` | What it is worth each month now. |
| `bm-programs__value--none` | Nothing now. |

## Positions

| Property | Meaning |
| --- | --- |
| `--to` | Where the program ends, 0 to 100. Set it on the bar and the end label. |
| `--x` | Today's pay, 0 to 100. |
| `--after` | On an end label that would sit on the line: the line's own position, so the label starts after it. |

## Accessibility

- Keep `role="list"`. It looks redundant, but Safari stops announcing a list that has no bullets.
- Short for the eye, a whole phrase for the ear: hide "to $103k" and give "Lasts to $103,000 a year." in `bm-sr-only`.

## Rules

- Always about today's pay. Compare pays on the curve and in the table.
- It changes to a stacked layout when its own width runs short, or when text is enlarged.
