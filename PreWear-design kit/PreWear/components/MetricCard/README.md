# MetricCard
Single numbers and per-design demand rows that sit under the RecommendationCard.

**Consumer provides:** a label, the value, an optional change or context line; for a design row, its letter and name, the four funnel counts (opened, tried on, would buy, deposits) and the threshold.

**Rules**
- Numbers in `numeral` (Playfair) for single metrics, `h4` (DM Sans) inside rows; captions in lowercase `text-muted`.
- Naira abbreviates above ₦100,000 (₦287k, ₦1.4m) on cards; exact amounts in tables and exports.
- Threshold bars: `pw-progress`, `accent` fill with a faint weave, on `surface-sunken`. Pair every bar with words.
- Positive change in `status-success` with a sign; never colour alone.
- No pie charts, gauges or 3D charts.
