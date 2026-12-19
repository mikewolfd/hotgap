# Choice

A checkbox or radio button with its label, as one target.

```html
<div class="bm-stack">
  <fieldset class="bm-choice-group">
    <legend class="bm-choice-group__legend">Help you get now</legend>
    <div class="bm-row">
      <label class="bm-choice"><input class="bm-choice__input" type="checkbox" checked>Food money (SNAP)</label>
      <label class="bm-choice"><input class="bm-choice__input" type="checkbox">WIC</label>
    </div>
  </fieldset>
  <fieldset class="bm-choice-group">
    <legend class="bm-choice-group__legend">Is anyone in the home on Medicare?</legend>
    <div class="bm-row">
      <label class="bm-choice"><input class="bm-choice__input" type="radio" name="medicare" checked>No</label>
      <label class="bm-choice"><input class="bm-choice__input" type="radio" name="medicare">Yes</label>
    </div>
  </fieldset>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-choice` | The `<label>`. |
| `bm-choice__input` | A real `<input type="checkbox">` or `type="radio"`. |
| `bm-choice-group` | The `<fieldset>` around choices that answer one question. |
| `bm-choice-group__legend` | Its `<legend>`, which asks the question. |

## States

| State | How to set it |
| --- | --- |
| On | the input is checked |
| Off | it isn't |
| Unavailable | the `disabled` attribute on the input |

## Accessibility

- Choices that answer one question go in one `bm-choice-group`. When the question is the whole card, make the Card the `<fieldset>` instead.

## Rules

- Use it for facts about the person. For choosing what to look at, use a Pill.
