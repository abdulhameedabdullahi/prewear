# Badge
Status badges, the AI-generated preview label, collection numbers and overlines.

**Consumer provides:** a one- to three-word status in sentence case, and an icon where colour alone would carry meaning (Paid ✓).

**Rules**
- Status badges use the `*-subtle` ground with its matching text token; 24px tall, `radius-sm`, 12px semibold.
- `pw-ai`: `surface-inverse` with `text-inverse`, a small stitch mark and the exact words “AI-generated preview”. It sits on every try-on image, bottom-left, 12px from the edges, and is never removed, shrunk or recoloured.
- Collection number: `collection-no` style (Playfair italic) in `gold-text`: “No. 02 / 04”.
- Overline: `overline` style in `text-muted`, uppercase, tracking 0.14em; one per section.
