# Disclosure

A row that opens to show detail, so the page can stay a picture and a sentence.

```html
<div>
  <details class="bm-disclosure">
    <summary class="bm-disclosure__summary"><h2 class="bm-disclosure__title">Where the money goes</h2></summary>
    <div class="bm-disclosure__body"><p>Closed until someone asks.</p></div>
  </details>
  <details class="bm-disclosure" open>
    <summary class="bm-disclosure__summary"><h2 class="bm-disclosure__title">Share this</h2></summary>
    <div class="bm-disclosure__body"><p>Open.</p></div>
  </details>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-disclosure` | The `<details>`. Put them next to each other in one parent. |
| `bm-disclosure__summary` | The `<summary>`. |
| `bm-disclosure__title` | The heading inside it. |
| `bm-disclosure__body` | What opens. |

## States

| State | How to set it |
| --- | --- |
| Open | the `open` attribute, which the browser sets |

## Rules

- The title says what's inside: "Where the money goes", not "Details".
- Never put the verdict, the curve, the rules date or a warning in one.
- If you redraw the page, keep open the ones that were open.
