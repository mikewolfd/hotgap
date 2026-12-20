# Reports

Who has to hear about a raise, and by when.

```html
<ul class="bm-reports" role="list">
  <li class="bm-reports__item"><strong>Food money (SNAP)</strong><span>by the 10th of the month after the first bigger paycheck</span></li>
  <li class="bm-reports__item"><strong>Health coverage</strong><span>within 10 days of that paycheck</span></li>
</ul>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-reports` | The `<ul>`. |
| `bm-reports__item` | One program, then its deadline. |

## Accessibility

- Keep `role="list"`. It looks redundant, but Safari stops announcing a list that has no bullets.

## Rules

- Only programs the household gets now.
- A date, never "your letter says which". Nobody has the letter.
- Count from a day she will know: the first bigger paycheck, never "next month".
- It has to agree with the table. If the table takes something away, this says when.
- Each deadline is the state's own, with its source and the day it was read beside it in the code. A social worker checks it before a family sees it.
- Under it: who to call, the number, and the exact question to ask. "Ask first" with nobody to ask is no help.
