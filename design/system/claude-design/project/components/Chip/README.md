# Chip

A small tag that says where a value came from. [Provenance](../Provenance/README.md) also shows the three evidence labels for state profiles.

```html
<div class="bm-stack">
  <p><span class="bm-chip bm-chip--entered">You entered</span> El Paso County, Colorado</p>
  <p><span class="bm-chip bm-chip--estimate">Our estimate</span> Typical for El Paso County. Use your real bills if you know them.</p>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-chip` | The base. Pair it with one source or evidence label. |
| `bm-chip--entered` | The person told us. |
| `bm-chip--estimate` | We filled it in. |

## Rules

- An estimate always gives its reason beside it.
- The moment someone edits an estimate, it becomes "You entered".
- Not a button, and never the only sign of anything.
