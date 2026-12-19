# PillInput

A typed value at the end of a row of pills.

```html
<div class="bm-stack">
  <label class="bm-pill-input">
    <span class="bm-sr-only">Another hourly pay</span>
    <span aria-hidden="true">$</span>
    <input class="bm-pill-input__input" inputmode="decimal" placeholder="Other" aria-describedby="pay-error">
    <span class="bm-pill-input__unit" aria-hidden="true">/hr</span>
  </label>
  <p class="bm-error" id="pay-error" role="alert"></p>
  <label class="bm-pill-input">
    <span class="bm-sr-only">Another hourly pay</span>
    <span aria-hidden="true">$</span>
    <input class="bm-pill-input__input" inputmode="decimal" placeholder="Other" value="19.50">
    <span class="bm-pill-input__unit" aria-hidden="true">/hr</span>
  </label>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-pill-input` | The `<label>` around everything, so the whole pill is the target. |
| `bm-pill-input__input` | The input. |
| `bm-pill-input__unit` | A unit after it. |
| `bm-error` | The message under it. Hidden while it is empty. |

## States

| State | How to set it |
| --- | --- |
| Wrong | `aria-invalid="true"` on the input, and a message in the `bm-error` |
| On | automatic once it holds a value that isn't wrong, as long as the input has a `placeholder`. Empty it when a pill is picked. |
| Focused | automatic, drawn around the whole pill |
| Unavailable | the `disabled` attribute on the input |

## Accessibility

- Put the real label in `bm-sr-only`. A placeholder is not a label.

## Rules

- Answer as the person types, after a pause of about half a second. Don't wait for Enter.
- Never change what was typed. Say what would fit: "Enter an hourly pay from $1 to $72."
- A value you can't answer takes the old answer away with it: go back to today's.
