# PickStates

The strip that says which states the page is about.

Built from Layout and Field. The preview is the product's own markup: copy it from `preview.html` in this folder.

## Accessibility

- Each menu has its own label, "State" and "Compare it with", in `bm-sr-only`.
- Choosing doesn't move the focus. The new finding is said in a `role="status"` element.

## Rules

- Directly under the header, where ComparePays sits on the calculator. That strip always says what the page is about.
- The first menu starts on "Every state", which is the map. The second appears once a state is picked.
- Each choice changes the address, so it can be shared, and Back undoes it.
