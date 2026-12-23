# VariantPicker
Colour swatches and size chips for choosing a design’s variant before reserving.

**Consumer provides:** the design’s colourways (name + garment colour as data, not tokens) and size list; the selected values; an optional “My measurements” chip when the designer sews to measure.

**Rules**
- Swatches: 44px circles (`radius-full`), 1px `line-strong` border so pale fabrics show; selected = 2px `text-primary` ring, offset 3px. Always print the colour name next to the label (“Colour · Emerald”): colour alone is not enough.
- Chips: 44px tall, `radius-sm`, `label` type; selected fills `text-primary` with `surface-page` text.
- Sizes follow the designer’s list (S–XXL or UK 8–20). “My measurements” opens Measurements.
- Use `aria-pressed` on every chip and swatch.
