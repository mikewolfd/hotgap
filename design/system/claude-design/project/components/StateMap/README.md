# StateMap

Every state as an equal square with its own shape, for finding your own.

```html
<figure class="bm-card">
  <figcaption class="bm-card__header"><h2 class="bm-card__title">Three states</h2></figcaption>
  <div class="bm-card__body">
    <div class="bm-frame"><div class="bm-map" role="img" aria-label="Map of three states. Child care help ends at $73,000 in Indiana and at $111,000 in Maryland. In New Mexico it lasts past $150,000.">
      <span class="bm-map__tile" style="--row: 1; --column: 2">IN<svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V0H12L14,7.4L28,22.7L46,42.7L47,52L54,57.6L55,68.8L61,74.7L62,87.3L73,100Z"></path><line class="bm-help-shape__mark" x1="41" y1="0" x2="41" y2="100"></line></svg><span class="bm-map__value">$73k</span></span>
      <span class="bm-map__tile" style="--row: 1; --column: 4">MD<svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V6L10,2.7L22,1.3L110,0.9L111,100Z"></path><line class="bm-help-shape__mark" x1="98" y1="0" x2="98" y2="100"></line></svg><span class="bm-map__value">$111k</span></span>
      <span class="bm-map__tile" style="--row: 2; --column: 1">NM<svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V0H150V100Z"></path></svg><span class="bm-map__value">$150k+</span></span>
    </div></div>
    <p>Full height is the whole bill. The figure is the yearly pay where help ends, and a straight right edge is a sudden stop.</p>
  </div>
</figure>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-map` | The squares. A map 12 columns wide where each has room for its figure. Where it hasn't, a grid in the order they are written. |
| `bm-map__tile` | One state: its letters, a `bm-help-shape`, and a figure. Takes `--row` and `--column`, its place on the map. |
| `bm-map__value` | The figure under the shape. |

## Accessibility

- The map is one picture with a label. Anything a tile does on a click must also be in a menu or a list beside it.
- Every square is at least 44px, on a phone too.

## Rules

- Put it in a `bm-frame`, from Layout, or it can't tell how much room it has.
- Never shade states by how much a family loses. It was built that way first, and it was unfair: a state can only take away help it gave, so the ones that help most came out darkest.
- Equal squares, because these are 51 sets of rules, not 51 areas of land.
- Write them in alphabetical order. On a phone that is how they are found, and nobody there needs the country's shape.
- The figure never goes. A shape with no number under it can't be quoted.
- A map earns its place because people look for their own state first. It is not for showing a pattern: these figures hardly follow geography.
