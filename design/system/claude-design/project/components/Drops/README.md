# Drops

The drops on a chart, each one in a full sentence.

```html
<ul class="bm-drops" role="list">
  <li class="bm-drops__item">
    <span class="bm-drops__pay">$26/hr<span class="bm-drops__yearly">$55k a year</span></span>
    <span>Child care help ends. She’d keep about $2,294 a month less at $55,000 a year than at $54,000.</span>
  </li>
</ul>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-drops` | The `<ul>`. |
| `bm-drops__item` | One drop. |
| `bm-drops__pay` | Where it falls, by the hour. |
| `bm-drops__yearly` | The same pay by the year. |

## Accessibility

- Keep `role="list"`. It looks redundant, but Safari stops announcing a list that has no bullets.

## Rules

- Name what ends, then both pays in one sentence.
- Every drop on the chart is in the list.
