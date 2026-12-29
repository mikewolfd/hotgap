# Drawer

One optional group of setup fields. The summary stays in place when the fields open.

```html
<details class="bm-drawer" open>
  <summary class="bm-drawer__summary">More details</summary>
  <div class="bm-drawer__body">
    <p>Use your own bills to refine the estimate.</p>
    <div class="bm-grid">
      <label class="bm-field">Monthly rent, $<input class="bm-field__input" name="rent" inputmode="decimal"></label>
      <label class="bm-field">Monthly child care, $<input class="bm-field__input" name="childcare" inputmode="decimal"></label>
    </div>
  </div>
</details>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-drawer` | The native `<details>` around setup fields. |
| `bm-drawer__summary` | Its first child, a full-width `<summary>` at least 44px tall. |
| `bm-drawer__body` | The instructions and labelled fields. |

## States

| State | How to set it |
| --- | --- |
| Closed | Leave off `open` when setup starts. |
| Open | The browser sets `open` when the reader activates the summary. |

## Accessibility

- Keep the native summary. Enter and Space toggle it, and Tab moves into the open fields.
- Open the drawer before focusing a field that needs correction.

## Rules

- Keep the six starting questions and any warning that changes the answer visible outside the drawer.
- Group optional housing, child care, disability benefits, other income, self-employment, immigration and employer health coverage questions here.
- Closing the drawer preserves the answers. Keep the open state when redrawing setup.
