# Layout

The frame of a page, and the helpers for arranging things inside it.

```html
<a class="bm-skip-link" href="#main">Skip to the answer</a>
<div class="bm-page">
  <header class="bm-page__header">
    <a class="bm-wordmark" href="/"><span>The Benefits Meter</span></a>
    <button class="bm-button bm-button--text" type="button" lang="es">Español</button>
  </header>
  <main class="bm-page__main" id="main">
    <h1 class="bm-page-title">A page with no verdict</h1>
    <p>Plain text needs no class, and neither does <a href="#layout">a link</a>.</p>
    <div class="bm-grid">
      <section class="bm-card"><div class="bm-card__body"><h2 class="bm-card__title">Cards</h2></div></section>
      <section class="bm-card"><div class="bm-card__body"><h2 class="bm-card__title">Side by side</h2></div></section>
    </div>
    <div class="bm-stack">
      <div class="bm-row">
        <span class="bm-label">Compare</span>
        <span>Things in a row, 8px apart, wrapping when they must.</span>
      </div>
      <div class="bm-frame"><p>A figure that changes with its room goes in here.</p></div>
      <p class="bm-caption">A caption<span class="bm-sr-only">, with words only a screen reader hears</span>.</p>
    </div>
  </main>
  <footer class="bm-footer"><p>These are estimates from public rules.</p></footer>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-root` | Put it on `<body>`, or on the part of a page that uses the system. Sets the font, text color, background and link color, and nothing outside it changes. |
| `bm-page` | One centered sheet, at most 1280px wide. It has no padding: the three parts below do. Directly inside `bm-root`, so the canvas shows on either side. |
| `bm-page__header` | The strip along the top. |
| `bm-page__main` | The `<main>`: the page's gutter, and 16px between items. |
| `bm-skip-link` | The first thing in the page. Hidden until it has focus. |
| `bm-grid` | Cards side by side, as many as fit. |
| `bm-stack` | A column with 16px between items. |
| `bm-row` | A row with 8px between items that wraps. |
| `bm-frame` | Around a figure that is drawn one way where there is room and another where there isn't, so it can tell: StateMap and Gains. |
| `bm-page-title` | The title of a page or panel that has no verdict. |
| `bm-label` | The one small uppercase label. Used for "Compare" and nothing else so far. |
| `bm-caption` | Small muted text under or beside something. |
| `bm-sr-only` | Text for screen readers only. |

## Rules

- Use the helpers for spacing between components. Components carry no outside margin.
- For a strip of your own inside `bm-page`, use `var(--bm-gutter)` as its side padding, so its edges line up with the rest.
- Your own layout CSS is expected. Give it your own prefix, not `bm-`.
