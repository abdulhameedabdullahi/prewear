# Field
Text inputs, naira and unit affixes, help and error text, checkboxes and the photo upload zone.

**Consumer provides:** a visible label (never placeholder-only), optional help text, error text that says how to fix it, and `inputmode` for numbers (`numeric` for naira and phone).

**Rules**
- Inputs: 48px tall, `surface-raised` fill, 1px `line-strong` border, `radius-md`, 16px `body` text (stops iOS zoom). Focus: 2px `focus` ring.
- Naira: prefix ₦ inside the field; format with commas as the user types (₦45,000). No kobo.
- Phone: Nigerian format, 11 digits, shown as 0803 123 4567; store as +234.
- Errors: `pw-input--error` border plus `pw-error-text` with an icon and a fix, e.g. “Enter all 11 digits”.
- Upload zone: dashed `line-strong` border (the tacking stitch), camera icon in `accent`, one plain sentence of photo guidance, a secondary button. Compress to ≤1 MB before upload.
- Checkbox: native input tinted with `accent`, 20px, label to the right, whole row tappable.
