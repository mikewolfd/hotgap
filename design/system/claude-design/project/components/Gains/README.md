# Gains

What a family keeps before and after a raise, a row for each state, the most left over first.

```html
<div class="bm-frame">
<p class="bm-gains__key" aria-hidden="true">
  <span><span class="bm-gains__dot"></span> kept a month at $40,000</span>
  <span><span class="bm-gains__dot bm-gains__dot--after"></span> at $60,000, then that amount</span>
  <span><span class="bm-gains__value">¢</span> kept of each extra dollar</span>
</p>
<div class="bm-gains" role="img" aria-label="Kept each month at $40,000, then at $60,000, and how much of each extra dollar that is. Maryland, $4,017, $4,052, 2¢. Tennessee, $3,268, $3,944, 41¢. Nevada, $3,754, $2,166, −95¢.">
  <span class="bm-gains__row" style="--from: 83.3; --to: 84.0"><span>Maryland</span><span class="bm-gains__track"><span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">$4,052</span><span class="bm-gains__value">2¢</span></span>
  <span class="bm-gains__row" style="--from: 67.8; --to: 81.8"><span>Tennessee</span><span class="bm-gains__track"><span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">$3,944</span><span class="bm-gains__value">41¢</span></span>
  <span class="bm-gains__row bm-gains__row--loss" style="--from: 77.9; --to: 44.9"><span>Nevada</span><span class="bm-gains__track"><span class="bm-gains__span"></span><span class="bm-gains__dot"></span><span class="bm-gains__dot bm-gains__dot--after"></span></span><span class="bm-gains__amount">$2,166</span><span class="bm-gains__value">−95¢</span></span>
</div>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-gains` | The list. Two columns where there is room. |
| `bm-gains__row` | One state. Takes `--from` and `--to`: where the two amounts sit, 0 to 100, on one scale for every row. |
| `bm-gains__row--loss` | One left with less than before. |
| `bm-gains__track` | Holds the line and the two dots. |
| `bm-gains__span` | The line from one dot to the other. |
| `bm-gains__dot` | Before the raise: a ring. |
| `bm-gains__dot--after` | After it: a solid dot. |
| `bm-gains__amount` | What they are left with after it. |
| `bm-gains__value` | How much of each extra dollar they kept. |
| `bm-gains__key` | What the dots and the figures are, above the list. |

## Accessibility

- The drawing is one picture. Its label gives every figure in it.
- A ring and a solid dot tell before from after without color. A loss has a minus sign.

## Rules

- Put it in a `bm-frame`, from Layout, or it can't tell how much room it has.
- Show where they start and end up, not only the change. The change alone puts Tennessee far ahead of Maryland, where the family is left with more at both pays.
- The scale starts near the lowest amount, not at $0. A dot shows a place, not a length, and from $0 they all crowd to one side.
- Put the state that leaves them with the most first, never the biggest gain.
- Every row has its whole name and its figures, at every size. Columns with two letters under them were tried, and nobody could quote one.
- Cents of each extra dollar belong here, for reporters and policy people. Never on the page of someone deciding about a raise.
