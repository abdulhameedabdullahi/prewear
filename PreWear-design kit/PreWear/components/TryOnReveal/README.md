# TryOnReveal
The moment a customer sees themselves in a design: a blur-to-sharp reveal with the AI label and a three-way comparison.

**Consumer provides:** the try-on result (3:4), the designer’s garment image, the customer’s original photo, the design name, and its position in the campaign.

**Rules**
- Reveal: the image goes from 16px blur and 40% opacity to sharp over `--dur-reveal` (700ms) once loaded. Reduced motion: it appears at once.
- Overline “Your look is ready” in `accent`; then the image is the hero, full width on phones.
- `pw-ai` label always on the image, bottom-left.
- Compare control (`pw-seg`): You in it · The design · Your photo. The garment reference is always one tap away.
- Swipe or arrow buttons move between designs; keep the reaction buttons (ReactionBar) directly under the image.
