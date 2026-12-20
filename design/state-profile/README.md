# State profile

A mock of one page per state, for reporters and policy people. Open [index.html](index.html): Colorado, for five families.

It asks the same seven questions of every state and family, and each question picks its own answer:

1. Is it enough to live on?
2. What does the help add? Names the biggest.
3. Does more pay leave them better off? Names what shrinks the most between the poverty line and twice that.
4. How does the help end? Names the biggest drop on that way out first, then any bigger one later.
5. Who actually gets it? Answers for the help named above.
6. How many families does this touch?
7. Who can change it, and what would it cost?

Each is marked "We know", "Partly" or "Not yet", and a missing answer says what is missing.

## Why not just the biggest

Picking the biggest benefit or drop put child care on almost every page for one family, and missed what makes most climbs slow. Across 51 places and 12 families on the live site's data, the biggest help, the biggest drop and the biggest loss on the way out were the same benefit 142 times in 612.

Health coverage is kept out of the comparison. It is worth more than any other help nearly everywhere, but it isn't money a family can spend.

## Choices somebody could question

- A drop counts as sudden at $100 a month, and as big at $500.
- The headline is a big drop on the way out if there is one. If not, it is how little of a raise is kept, when that is under 20¢ of each extra dollar. If not, it is the first big drop after that.
- "The way out" runs from the 2026 poverty line for the family's size to twice that. Alaska and Hawaii have higher lines, which this doesn't use yet.
- Who sets each rule is our own summary. A policy expert hasn't checked it.

## Where the figures come from

- The families: [system/pricing](../system/pricing/price.mts), which says how to make `colorado.json` and `couple.json` again.
- Child care help, who gets it and what it would cost: [Colorado Department of Early Childhood, budget hearing, December 3, 2026](https://content.leg.colorado.gov/sites/default/files/FY2027-28_earhrg_0.pdf).
- Tax credits, who claims them: [IRS, tax year 2023](https://www.irs.gov/tax-professionals/eitc-central/eitc-participation-rate-by-state). It has every state.

## Still missing

How many families earn near each drop, what a basic budget costs, who gets food help, and what it would cost to let help fade out slowly. Outside Colorado, also who gets child care help.

Built and tested with the design system: `npm test` in [design/system](../system).
