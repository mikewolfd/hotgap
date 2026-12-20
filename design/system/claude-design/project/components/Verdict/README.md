# Verdict

The answer to "what would this pay leave her with?", in one sentence.

Built from Band. The preview is the product's own markup: copy it from `preview.html` in this folder.

## The sentences

| When | Sentence |
| --- | --- |
| Today | "At $18.27 an hour she keeps about $3,008 a month, plus $9,976 at tax time" |
| A raise | "At $20.27 an hour she'd keep about $107 a month more than at $18.27, but get a tax refund about $967 smaller" |
| A raise that ends up behind | "At $50.25 an hour she'd keep about $740 a month more than at $18.27, but get a tax refund about $9,976 smaller" |
| Beside a drop | "At $49.75 an hour she'd keep about $1,658 a month more or about $141 a month less than at $18.27" |
| Beside a drop, one side equal | "At $51 an hour she'd keep about $235 a month more than at $11.07, or about the same" |
| Less pay, less kept | "At $12 an hour she'd keep about $79 a month less than at $13, and get a tax refund about $678 smaller" |
| Longer weeks | "If every week were 50 hours at $18.27, she'd keep about $240 a month more than at 40 hours, but get a tax refund about $2,428 smaller" |

Under it, the two together, so a smaller refund is never left out: "That averages $3,839 a month", or "She'd earn $346 a month more. With the refund counted in, she comes out about $27 a month ahead." Then the biggest other change in a month, in a verb: "The biggest change besides pay: food money (SNAP) goes down $101 a month."

The tone is `bad` when she comes out over $50 a month behind, or might. It is `warn` when she comes out about even, or the page can't tell which side of a drop she is on. Otherwise it is `good`.

## Accessibility

- The headline is the page's `<h1>`.
- When it changes, put the same words in a `role="status"` element.

## Rules

- Open on today's pay. Nothing is compared until the person picks something.
- Answer the pay that was typed, to the cent.
- Both sides of a comparison go in the headline.
- When the data can't say which side of a drop a pay is on, give both answers and say why.
- Say what happens, never what to do.
- The paycheck first, then the refund, then the total. With the total in the headline, people read it as the paycheck, and asked which of the two figures was true.
- Never say tax credits go down by the month. They come once, as a refund, and that is when a smaller one is felt.
