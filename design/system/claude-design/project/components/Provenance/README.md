# Provenance

Use Chip to show who supplied an answer in setup or how much of a question the evidence answers on a state profile.

```html
<div class="bm-stack">
  <p><span class="bm-chip bm-chip--entered">You entered</span> 40 hours a week</p>
  <p><span class="bm-chip bm-chip--estimate">Our estimate</span> Rent for two bedrooms in El Paso County. You can enter your own rent.</p>
  <div class="bm-row">
    <span class="bm-chip bm-chip--known">We know</span>
    <span class="bm-chip bm-chip--partial">Partly</span>
    <span class="bm-chip bm-chip--unknown">Not yet</span>
  </div>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-chip--known` | The cited source answers the question. |
| `bm-chip--partial` | The source answers only part of it. |
| `bm-chip--unknown` | The answer is missing. |

## Rules

- Use the entered and estimated variants from Chip for household answers. Explain each default beside it.
- Use one evidence label per profile question. Say what is missing for "Partly" and "Not yet".
- Keep the words visible in print and on screen. Color alone cannot tell the reader what we know.
