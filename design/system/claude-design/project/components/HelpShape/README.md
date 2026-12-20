# HelpShape

How much of a bill is covered as pay rises, as one solid shape.

```html
<ul class="bm-help-shapes" role="list">
  <li class="bm-help-shapes__item">
    <svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V0H150V100Z"></path></svg>
    <p><strong>A lot of help, and it lasts.</strong> In New Mexico it lasts past $150,000 a year.</p>
  </li>
  <li class="bm-help-shapes__item">
    <svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V6L10,2.7L22,1.3L110,0.9L111,100Z"></path><line class="bm-help-shape__mark" x1="98" y1="0" x2="98" y2="100"></line></svg>
    <p><strong>A lot of help, then a sudden stop.</strong> In Maryland it lasts to $111,000 a year, then stops all at once.</p>
  </li>
  <li class="bm-help-shapes__item">
    <svg class="bm-help-shape" viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0,100V0H12L14,7.4L28,22.7L46,42.7L47,52L54,57.6L55,68.8L61,74.7L62,87.3L73,100Z"></path><line class="bm-help-shape__mark" x1="41" y1="0" x2="41" y2="100"></line></svg>
    <p><strong>No sudden stop.</strong> In Indiana it fades out by $73,000 a year.</p>
  </li>
</ul>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-help-shape` | The `<svg>`, with one `<path>` in it. The pale box behind is the whole bill. |
| `bm-help-shape__mark` | A `<line>` where a family applying now is cut off, when that is sooner than where help ends. |
| `bm-help-shapes` | A list of them, each with its words. |
| `bm-help-shapes__item` | One shape, larger, and what it shows. |

## Accessibility

- The shape is hidden from a screen reader, so the words beside it, or the picture's label, must say what it shows.

## Rules

- Pay runs left to right on the same scale in every shape. Full height is the whole bill, never the most any one state pays.
- Show the share of the bill, not dollars. Child care costs twice as much in some places, and a bigger bill is not more help.
- Two facts, and both are in the outline: the area is how much help there is, and the right edge is how it ends. Never color one shape as better than another.
- Mark where a new family is cut off. Without it, the shape promises help to people who could not get in, and two of six readers made that their one change.
- Use real places as the examples, picked by a rule, so they stay true when the figures change.
