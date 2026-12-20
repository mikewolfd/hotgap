# ShareImage

The page as one picture, ready for a post: the finding, the map or the chart, and where it came from.

The preview is the product's own markup: copy it from `preview.html` in this folder.

## Classes

| Class | What it is |
| --- | --- |
| `bm-share-image` | The `<svg>`, as wide as the space it is in. |

## Rules

- It has to work with nothing around it. The finding, the name, the family, the places and the rules date are all in the picture, because a screenshot loses everything else.
- 1200 wide, and as tall as it needs. A phone shows it at about a third of that, so nothing is drawn smaller than 25, with one exception: the figures on the map's squares. 51 don't fit, so the words above say the finding.
- A raise in every state is a list here, name, dots and figures. A dot with no amount can't be quoted.
- The map says how to read a square in the space above it. Somewhere else, there is no page beside it to learn from.
- Who it is about goes straight under the finding. The first question is always "which family?"
- It says what it assumes: that the family is signed up and has a child care spot.
- It keeps the money scale. A shape with no figures beside it can't be checked.
- It prints the site's address, once there is one.
- Only what the page shows, from the same data. Never a rounder number or a stronger word.
- Sizes are attributes on the SVG, because it leaves the page. Colors are still tokens.
- Put the fonts and the tokens inside the SVG before turning it into a PNG. A picture can't see the page's styles.
- On a phone, offer the share sheet. Elsewhere, download it.
