# ReactionBar
The three answers a customer gives each design: I’d buy this, Maybe, Not for me.

**Consumer provides:** the design id, the current answer, and what happens next (“I’d buy this” opens VariantPicker and PaymentSummary).

**Rules**
- “I’d buy this” is the only primary button, full width; Maybe and Not for me share the row below as secondary buttons.
- Exact wording, sentence case. No hearts, thumbs or emoji.
- Selected answer: the chosen button keeps its fill and shows a check; the others stay available to change.
- One line of reassurance under the buttons in `text-muted`.
