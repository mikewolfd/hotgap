# Verdict

The answer to "what would this pay leave her with?", in one sentence.

Built from Band. The preview is the product's own markup: copy it from `preview.html` in this folder.

## The sentences

| When | Sentence |
| --- | --- |
| Today | "At $18.27 an hour she keeps about $3,837 a month" |
| A raise | "At $20.27 an hour she'd earn $346 a month more than at $18.27 and keep about $26 of it" |
| A loss | "At $26.50 an hour she'd keep about $2,245 a month less than at $18.27" |
| Beside a drop | "At $26.30 an hour she'd keep about $97 a month more or about $2,270 a month less than at $18.27" |
| Beside a drop, one side equal | "At $51.38 an hour she'd keep about $235 a month more than at $11.38, or about the same" |
| More than the raise | "At $13 an hour she'd earn $87 a month more and keep about $136 a month more than at $12" |
| Less pay, less kept | "At $12 an hour she'd keep about $136 a month less than at $13" |
| Longer weeks | "If every week were 50 hours at $18.27, she'd earn $792 a month more than at 40 hours and keep about $40 of it" |

Under a comparison, the biggest other change, in a verb: "The biggest change besides pay: food money (SNAP) goes down $101 a month."

The tone is `bad` when she would keep over $50 a month less, or might. It is `warn` when she keeps under a quarter of the raise, or the page can't tell which side of a drop she is on. Otherwise it is `good`.

## Accessibility

- The headline is the page's `<h1>`.
- When it changes, put the same words in a `role="status"` element.

## Rules

- Open on today's pay. Nothing is compared until the person picks something.
- Answer the pay that was typed, to the cent.
- Both sides of a comparison go in the headline.
- When the data can't say which side of a drop a pay is on, give both answers and say why.
- Say what happens, never what to do.
