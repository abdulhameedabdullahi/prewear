# RecommendationCard
The hero of the designer dashboard: which design to produce first and the three facts behind it.

**Consumer provides:** the recommended design’s name, deposit count, threshold, naira committed, top size, top colour, the runner-up, and the last update time.

**Rules**
- Always first on the dashboard, full width on phones, never below a chart.
- `accent` fill with `on-accent` text; `radius-xl`; `space-4` padding. The only oxblood block on the page.
- Headline in `h1`, as an instruction: “Make Design B first.”
- Three facts in `numeral` (Playfair 48) with short captions; the colour name in italic.
- Threshold bar fills with `on-accent` and states the count in words (“14 of 10 deposits · threshold met”).
- When nothing has reached its threshold, say so plainly: “No design has reached 10 deposits yet. Design B is closest with 6.”
