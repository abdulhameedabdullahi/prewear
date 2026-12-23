# FittingRoom
The 10–30 second wait while a try-on is generated, presented as a fitting room rather than a spinner.

**Consumer provides:** the queue of designs with their states (ready, dressing you now, next), the garment thumbnail for the current design, and the deletion date.

**Rules**
- A 3:4 frame on `pw-weave` traced by an `accent` tacking stitch that slowly travels; the garment thumbnail sits bottom-right.
- One headline that changes every 3.5 s, in this order: “Preparing your fitting room…”, “Getting your selected look ready…”, “Bringing the design to life…”, “Almost ready. Your look is taking shape…”. Stop on the last.
- Show which design is in progress and which are ready. Never show a percentage: the API gives none.
- When the first design is ready, let the customer open it while the rest continue.
- Reduced motion: the stitch stands still and the headline does not rotate.
- `aria-live="polite"` on the container so screen readers hear progress.
