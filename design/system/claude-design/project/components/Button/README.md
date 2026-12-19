# Button

Does something when pressed.

```html
<div class="bm-row">
  <button class="bm-button bm-button--primary" type="button">Print handout</button>
  <button class="bm-button" type="button">Edit answers</button>
  <button class="bm-button" type="button" aria-pressed="true">On the handout</button>
  <button class="bm-button" type="button" disabled>Print handout</button>
  <a class="bm-button" href="#button">A link that looks like one</a>
  <button class="bm-button bm-button--text" type="button" lang="es">Español</button>
  <button class="bm-button bm-button--explained" type="button">
    Copy blank link
    <span class="bm-button__detail">Opens the questions fresh, nothing about you in it.</span>
  </button>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-button` | The base. Works on `<button>` and `<a>`. |
| `bm-button--primary` | The one thing a view is for. At most one per view. |
| `bm-button--text` | Acts like a button, reads like a link. For the Español switch. |
| `bm-button--explained` | Two lines, left aligned: what it does, then what that means. |
| `bm-button__detail` | The second line. |

## States

| State | How to set it |
| --- | --- |
| On | `aria-pressed="true"`, for a button that stays on |
| Unavailable | the `disabled` attribute |
| Focused | automatic |

## Accessibility

- Always set `type="button"` unless it submits a form.
- At least 44px tall. The outline is at least 3:1 on every surface here.

## Rules

- Start with a verb, in sentence case: "Print handout", not "Handout".
- Say what happened afterwards, in a `role="status"` element: "Link copied."
- No icons, arrows or emoji in the label.
