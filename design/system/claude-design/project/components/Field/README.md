# Field

A labelled input or select.

```html
<div class="bm-stack">
  <div class="bm-row">
    <label class="bm-field">Hourly pay, $<input class="bm-field__input" inputmode="decimal" value="18.27"></label>
    <label class="bm-field">Hours a week<input class="bm-field__input" inputmode="numeric" value="99" aria-invalid="true" aria-describedby="hours-error"></label>
    <label class="bm-field">Compare Colorado with<select class="bm-field__input"><option>Texas</option></select></label>
  </div>
  <p class="bm-error" id="hours-error" role="alert">Enter 1 to 80 hours a week.</p>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-field` | The `<label>`, with the text first and the control after it. |
| `bm-field__input` | The `<input>` or `<select>`. |
| `bm-error` | The message, one per field. |

## States

| State | How to set it |
| --- | --- |
| Wrong | `aria-invalid="true"` on the control, and a message in its `bm-error` |
| Unavailable | the `disabled` attribute on the input |

## Accessibility

- Link the message with `aria-describedby`, and give it `role="alert"`.
- Text is 16px so phones don't zoom in on focus.

## Rules

- Put the unit in the label: "Hourly pay, $".
- One error per field, saying what would fit.
- Don't let a panel close over a wrong answer. Move focus to the field.
