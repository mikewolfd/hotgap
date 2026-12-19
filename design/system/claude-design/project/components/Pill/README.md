# Pill

One choice from a short row.

```html
<div class="bm-stack">
  <div class="bm-row" role="group" aria-label="Pay to compare">
    <button class="bm-pill" type="button" aria-pressed="false">Now<span class="bm-pill__detail">$18.27/hr</span></button>
    <button class="bm-pill" type="button" aria-pressed="true">+$2/hr<span class="bm-pill__detail">$20.27</span></button>
  </div>
  <div class="bm-row" role="group" aria-label="Who is this for?">
    <button class="bm-pill bm-pill--view" type="button" aria-pressed="true">Helping Maria</button>
    <button class="bm-pill bm-pill--view" type="button" aria-pressed="false">Maria’s view</button>
  </div>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-pill` | The base. |
| `bm-pill__detail` | A figure under the label, in mono. |
| `bm-pill--view` | Switches the whole page instead of a value, so it turns teal rather than black. |
| `bm-pill-row` | Holds a `bm-row` of pills, and anything beside it, in one line that scrolls sideways when it runs out of room. ComparePays shows it. |

## States

| State | How to set it |
| --- | --- |
| On | `aria-pressed="true"` |
| Off | `aria-pressed="false"`, never left out |

## Accessibility

- Group them with `role="group"` and an `aria-label` that says what is being chosen.

## Rules

- Exactly one is on, unless a PillInput beside them holds the answer. Then none is.
- Two to seven pills. Past that, use a Field with a `<select>`.
- Inside a `bm-pill-row`, scroll the chosen pill into view when it changes.
