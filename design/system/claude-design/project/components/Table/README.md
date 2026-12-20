# Table

Figures in columns, with the change from the first column under each one.

```html
<div class="bm-card">
  <div class="bm-table-scroll" role="region" aria-label="Monthly money, side by side" tabindex="0">
    <table class="bm-table">
      <caption class="bm-sr-only">Money in and out each month</caption>
      <thead>
        <tr>
          <th scope="col">Each month</th>
          <th scope="col">Now<span class="bm-table__rate">$18.27/hr</span></th>
          <th scope="col">$20.27/hr</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Pay from work</th>
          <td>$3,167</td>
          <td>$3,513<span class="bm-change bm-change--up"><span class="bm-sr-only">, change </span>+$346</span></td>
        </tr>
        <tr>
          <th scope="row">Taxes<span class="bm-table__note">payroll, federal, state</span></th>
          <td>−$307</td>
          <td>−$350<span class="bm-change bm-change--down"><span class="bm-sr-only">, change </span>−$43</span></td>
        </tr>
        <tr>
          <th scope="row">School meals</th>
          <td>$93</td>
          <td>$93<span class="bm-change"><span class="bm-sr-only">, no change</span><span aria-hidden="true">–</span></span></td>
        </tr>
        <tr class="bm-table__total">
          <th scope="row">She keeps</th>
          <td>$3,839</td>
          <td>$3,866<span class="bm-change bm-change--up"><span class="bm-sr-only">, change </span>+$27</span></td>
        </tr>
      </tbody>
    </table>
  </div>
</div>
```

## Classes

| Class | What it is |
| --- | --- |
| `bm-table-scroll` | Wraps the table so a wide one scrolls by itself. |
| `bm-table` | The `<table>`. |
| `bm-table__rate` | A small figure under a column heading. |
| `bm-table__note` | Small text under a row heading. |
| `bm-table__total` | The last `<tr>`. |
| `bm-change` | The change under a figure. On its own it means no change. |
| `bm-change--up` | It went up. |
| `bm-change--down` | It went down. |

## Accessibility

- A `<caption>`, `scope="col"` and `scope="row"` are required.
- Put ", change " in `bm-sr-only` before each change, so it isn't read as a second amount.
- A table that compares anything needs the `role="region"`, `aria-label` and `tabindex="0"` shown here. With doubled text on a phone it scrolls, and that is how a keyboard reaches it.

## Rules

- Show every row. A table that hides one can't add up.
- A change is the two figures shown, subtracted.
- Use a true minus sign (−), not a hyphen.
