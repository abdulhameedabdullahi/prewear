# Button
Every tappable action: primary, secondary, tertiary, destructive, icon, on-accent, loading and disabled.

**Consumer provides:** a label in sentence case that says the outcome (“Pay ₦9,000 deposit”, not “Submit”), an optional Lucide icon at 20px, and `aria-label` on icon-only buttons.

**Variants**
- `pw-btn--primary`: `accent` fill, `on-accent` text, `accent-hover` on hover. One per screen.
- `pw-btn--secondary`: `line-strong` border, `text-primary` label; hover fills `surface-sunken`.
- `pw-btn--tertiary`: underlined `accent` text for low-weight links inside flows.
- `pw-btn--destructive`: `status-error` outline. Always pair with words (“Delete my photo”, “Cancel and refund”).
- `pw-btn--on-accent`: inverted, for actions inside the recommendation card.
- `pw-btn--icon`: 48×48, icon only, with `aria-label`.
- Loading: replace the icon with `.pw-loader` (the moving tacking stitch), keep the width, set `aria-busy`. No circular spinners.
- Disabled: 45% opacity and `disabled`; say nearby why it is disabled.

**Sizing:** 48px tall minimum, `space-3` side padding, `radius-md`, `button` type style. Full width (`pw-btn--block`) on phones for the main action.
