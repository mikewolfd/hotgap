# Card

A white surface with an edge, for one topic.

```html
<div class="bm-stack">
  <section class="bm-card">
    <header class="bm-card__header">
      <h2 class="bm-card__title">Monthly money, side by side</h2>
      <p class="bm-card__note">A note, or a button, on the right</p>
    </header>
    <div class="bm-card__body"><p>The content.</p></div>
    <p class="bm-card__footnote bm-caption">Where it came from.</p>
  </section>
  <section class="bm-card bm-card--stop">
    <div class="bm-card__body"><h1 class="bm-card__headline">This page can’t count help for them yet</h1><p>A card that replaces the answer.</p></div>
  </section>
  <fieldset class="bm-card">
    <legend class="bm-card__legend"><h3 class="bm-card__title">A question as a card</h3></legend>
    <div class="bm-card__body">
      <div class="bm-row">
        <label class="bm-choice"><input class="bm-choice__input" type="radio" name="example" checked>No</label>
        <label class="bm-choice"><input class="bm-choice__input" type="radio" name="example">Yes</label>
      </div>
    </div>
  </fieldset>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-card` | The base. Works on `<section>`, `<figure>` and `<fieldset>`. |
| `bm-card__header` | Title on the left, a note or buttons on the right. |
| `bm-card__title` | The title. |
| `bm-card__note` | Small text in the header. |
| `bm-card__body` | Padding and a 12px gap between items. Leave it out when a table or list runs edge to edge. |
| `bm-card__footnote` | The last line. |
| `bm-card__legend` | The `<legend>` when the card is a `<fieldset>`. |
| `bm-card--stop` | A heavy edge, for a card that replaces the answer. |
| `bm-card__headline` | The large title of a stop card. |

## Accessibility

- Every card has a heading, so the page can be skimmed by headings.

## Rules

- Cards are flat. Never add a shadow, and never put one inside another.
