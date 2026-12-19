# Band

A block of color that says whether something is good, needs care, or is a loss.

```html
<div class="bm-stack">
  <div class="bm-band bm-band--good">
    <div class="bm-band__body"><h1 class="bm-band__title">The answer, in one sentence</h1><p>The one other thing that matters.</p></div>
  </div>
  <div class="bm-band bm-band--warn"><div class="bm-band__body"><p>Needs care.</p></div></div>
  <div class="bm-band bm-band--bad"><div class="bm-band__body"><p>A loss.</p></div></div>
  <section class="bm-band bm-band--good bm-band--offer">
    <div class="bm-band__body"><h2 class="bm-band__title">Something to consider</h2><p>With a button beside it.</p></div>
    <button class="bm-button" type="button">Add to handout</button>
  </section>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-band` | The base. Always used with one of the three tones. |
| `bm-band--good` | Kept money, good news. |
| `bm-band--warn` | Less than hoped. |
| `bm-band--bad` | A loss. |
| `bm-band--offer` | A quieter band with an edge and a smaller title, for something extra. |
| `bm-band__body` | The words. |
| `bm-band__title` | The title. |

## Accessibility

- In a verdict, the title is the page's `<h1>`.

## Rules

- The sentence carries the meaning. If it doesn't make sense in black and white, rewrite it.
- One verdict band per page, first.
