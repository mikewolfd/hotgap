# Wordmark

The name, its corner mark and the tagline.

```html
<div class="bm-stack">
  <a class="bm-wordmark" href="#wordmark"><span>The Benefits Meter<span class="bm-wordmark__tagline">Run it before you say yes.</span></span></a>
  <p class="bm-wordmark"><span>The Benefits Meter</span></p>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-wordmark` | On the link home, or on a `<p>` on paper. |
| `bm-wordmark__tagline` | The second line. Leave it out on a phone. |

## Rules

- Always the full name with "The", on one line.
- There is no logo file. The corner mark is drawn in CSS. Don't draw, trace or export one.
- `--bm-brand` is for this mark and nothing else.
