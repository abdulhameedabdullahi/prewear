PreWear helps Nigerian fashion designers find out what customers will buy before they cut fabric. Customers see unreleased designs on their own photo and reserve them with a refundable deposit; designers get a plain recommendation of what to make first. The brand is **the New African Editorial**: a contemporary Lagos fashion house working with a European editorial studio. Fashion is the hero; the technology stays almost invisible.

Tagline: **Your customers PreWear it. You only make what sells.**

## Brand strategy

- **Positioning:** a pre-production demand platform for independent Nigerian labels, not a virtual fitting-room toy. It replaces Instagram polls and guesswork with deposits.
- **Promise to designers:** know what your customers want before you spend money making it.
- **Promise to customers:** see yourself in a design before it exists, and reserve it safely.
- **Personality:** sophisticated, confident, warm, artistic, exact. Premium without being intimidating.
- **Audience:** designers of Ankara, aso-ebi, kaftan, agbada, adire, buba and iro and contemporary African pieces in Lagos, Abuja and beyond, selling on Instagram and WhatsApp; their customers, mostly on Android phones on mobile data, wary of “what I ordered vs what I got”.
- **Difference:** other try-on products sell finished stock. PreWear works before production, and its proof is money committed, not likes.

## The idea: the tacking stitch

Before a tailor finishes a garment, they sew it loosely with a tacking (basting) stitch so the client can try it on. That dashed row of temporary stitches is PreWear’s signature: *tried on, not yet made*. It underlines “Pre” in the logo, traces the fitting-room frame while a try-on loads, edges the upload zone, divides sections and becomes the button loader. Use `.pw-stitch`: 2px high, 6px dash, 4px gap.

## Voice and content

Write like a thoughtful Nigerian fashion house: warm, clear, confident, never Silicon Valley.

- Plain Nigerian English, sentence case everywhere (buttons, titles, badges). British spelling: colour, cancelled, programme.
- Say what happens: “Pay ₦12,500 deposit”, not “Submit”. Speak to the reader as *you*; PreWear is *we*.
- Name the garments properly: Ankara, aso-ebi, agbada, adire, buba and iro, kaftan. Keep designers’ Yoruba, Hausa and Igbo names with their marks (Ìràwọ̀, Àṣẹ).
- Talk about “previews” and “your look”, not “AI generation”. Say “AI-generated preview” exactly where disclosure is needed.
- Light Pidgin only in celebration, at most once per flow (“E don land!” on a filled threshold). Never in consent, privacy, payment or errors.
- No emoji in the interface. No exclamation marks except in celebration.
- Money: ₦45,000 with commas, no kobo; ₦287k or ₦1.4m only on dashboard cards. Dates: 7 January 2027 or 7 Jan. Phone: 0803 123 4567.

| Situation | Write | Avoid |
| --- | --- | --- |
| Customer, start | See it on you before it’s made. | Try our AI-powered virtual try-on! |
| Customer, waiting | Bringing the design to life… | Generating image 47%… |
| Customer, reveal | Your look is ready. | Your AI render has completed. |
| Designer, dashboard | Make Design B first. | Insights: Design B has the highest conversion. |
| Designer, empty | Your first collection starts here. | No data available. |
| Payment | Fully refundable. If this design isn’t produced, your ₦12,500 goes back to the card or account you paid with. | Deposits may be eligible for refunds subject to terms. |
| Privacy | Only you can see your photo. It’s deleted on 7 Jan. | We take your privacy seriously. |
| Error | Payment didn’t go through. Nothing was charged. Try another card or pay by transfer. | Oops! Something went wrong. |

Words to use: design, collection, look, fitting room, reserve, deposit, make, produce, preview. Words to avoid: AI magic, revolutionary, seamless, leverage, users, content, render, “Oops”.

## Logo

The wordmark is “PreWear” in Playfair Display 500, the W in italic, with a tacking stitch under “Pre”. The monogram is an italic P in `paper` on an `oxblood` square with a gold stitch beneath it. See the Logo component for construction, clear space (the P height), minimum sizes (88px wordmark, 24px icon) and misuse. Always write PreWear: capital P and W, one word. Before launch, outline both marks as SVG paths so they render without fonts.

## Colour

Warm Paper dominates, Ink gives structure, Oxblood gives the brand its face, gold is a whisper, Stone separates. Roughly 70% `surface-page`/`surface-raised`, 20% `text-primary` and imagery, 7% `accent`, 3% `gold` and status colours.

- Page ground is `surface-page`; cards and inputs are `surface-raised`; placeholders and tracks are `surface-sunken`.
- Text is `text-primary`; secondary text is `text-muted`. Both pass 4.5:1 on every surface in both themes.
- `accent` (Oxblood) is for the one primary action, selected states, links and the RecommendationCard. Text on it is `on-accent`.
- `gold` is decorative only: stitches, fine rules, numerals 24px+ on Ink. It reads 2.3:1 on paper, so gold words use `gold-text`. Never put gold on `accent` in the Ink theme.
- `line` is for hairline dividers; anything a person must find (inputs, chips, upload zones) uses `line-strong` (3:1+).
- `status-success`, `-warning`, `-error`, `-info` always come with a word and icon, on their `-subtle` grounds. Error red and Oxblood are close in hue, so errors always carry an icon and words.
- `campaign-accent` lets a designer bring their own colour to campaign covers and share cards. It defaults to `accent`; check 3:1 against `surface-page` before saving it.
- Two themes: **Warm Paper** (light, default) and **Ink** (dark). The customer flow follows the phone’s setting; marketing pages stay Warm Paper.
- Never: purple-blue gradients, glassmorphism, neon, gradients of any kind on UI.

## Typography

Two families, both from Google Fonts. Playfair Display carries the editorial voice; DM Sans carries the interface. Cormorant Garamond was considered and left out: a third face adds noise without a job that Playfair italic can’t do.

| Style | Font | Size / line | Use |
| --- | --- | --- | --- |
| `display` | Playfair 400 | 56/60 (72/76 desktop) | Landing and campaign hero lines |
| `h1` | Playfair 400 | 40/46 (48/54 desktop) | Page titles, the recommendation |
| `h2` | Playfair 400 | 32/38 | Section titles, campaign names |
| `h3` | Playfair 500 | 24/30 | Design names in the gallery |
| `title` | Playfair 500 | 20/26 | Design names on cards |
| `numeral` | Playfair 400 | 48/48 | Big dashboard numbers |
| `collection-no` | Playfair italic | 16/22 | No. 02 / 04 |
| `h4` | DM Sans 600 | 18/26 | UI headings in cards |
| `body-lg` | DM Sans 400 | 18/28 | Lead paragraphs |
| `body` | DM Sans 400 | 16/24 | Default text, inputs |
| `body-sm` | DM Sans 400 | 14/20 | Meta, help, tables |
| `label` | DM Sans 500 | 14/20 | Form labels, chips |
| `button` | DM Sans 600 | 15/20 | Button labels |
| `caption` | DM Sans 500 | 12/16 | Captions, AI label, small print |
| `overline` | DM Sans 600 | 11/16, +0.14em, uppercase | One section label per block |

- Playfair only at 20px and above, never for paragraphs, forms or buttons.
- Headlines in regular weight (400–500); emphasis comes from size and italics, not bold.
- Numbers in tables use DM Sans with tabular figures.

## Layout, spacing and shape

- 8px grid: `space-1` (8) to `space-12` (96), with `space-0-5` (4) for icon gaps.
- Customer flow is a single column, max 480px wide, `space-2` gutters, the primary action full width and within thumb reach. Designer screens use a 12-column grid up to 1200px, `space-5` gutters.
- Editorial asymmetry on landing and campaign covers: large image on one side, headline offset, generous `space-12` above hero titles. Product screens stay calm and aligned.
- Radius: `radius-sm` badges and chips, `radius-md` buttons and inputs, `radius-lg` cards and images, `radius-xl` the recommendation card. `radius-full` only for swatches and avatars.
- Borders before shadows. `shadow-float` only for sheets, menus and the sticky pre-order bar.

## Textile language

Culture shows through the garments and a few precise graphic devices, never through clip-art.

- **Tacking stitch:** the signature, allowed anywhere (see above).
- **Aso-oke weave** (`.pw-weave`): a hairline woven grid for image placeholders, progress fills and the measurement ruler.
- **Adire dots** (`.pw-adire`): indigo resist dots at low strength, only in empty states and campaign cover art.
- **Ankara blocks:** bold blocks in `campaign-accent`, `gold` and `surface-inverse`, only on campaign covers and share images.
- One pattern per screen; a screen with photography uses only the stitch. No fabric scans as backgrounds, no map of Africa, no masks or tribal symbols, no patterns on buttons.

## Photography and imagery

The garments are the artwork. Every image should make the fabric and the cut legible.

- **Style:** contemporary Nigerian fashion editorial; natural or soft studio light that renders dark skin tones richly (expose for the skin, never wash it out); architectural or plain warm grounds; natural poses; real body diversity; visible fabric texture. Mix everyday contemporary pieces with occasion wear, not only ceremonial dress.
- **Garment images** (from designers): flat lay, mannequin or model on a plain ground, the garment filling 60–70% of the frame, no busy props.
- **Customer photo guidance:** one person, full body or knees up, facing a window or bright light, plain background.
- **Never:** heavy filters, skin smoothing, stock “African village” imagery, images of anyone under 18.

| Image | Ratio | Notes |
| --- | --- | --- |
| Campaign hero | 4:5 phone, 16:9 desktop | Crop on the garment, not the face |
| Garment (product) | 4:5 | `pw-weave` placeholder while loading |
| Try-on result | 3:4 | Matches the customer’s upload; AI label always on |
| Dashboard thumbnail | 1:1 | Centre on the garment |
| Designer profile | 1:1 | Shown in a circle |
| Share card (WhatsApp, Open Graph) | 1200×630 | Ankara blocks + design image + wordmark |

**AI disclosure:** every generated try-on carries the `pw-ai` label, “AI-generated preview”, bottom-left, and the designer’s original garment image is always one tap away. Never present a preview as a photo of the finished garment.

## Iconography

Lucide icons at 20px (16px in badges), 1.5px stroke, round caps, in `currentColor`: `text-primary`, or `accent` for leading icons in explanations. Outline style only. No emoji, no filled icon sets, no AI sparkles. Icons always sit next to words, except icon buttons, which carry an `aria-label`.

## Motion

Smooth and deliberate, never bouncy. Durations live in `components/bundle.css`: `--dur-fast` 150ms (hover, press), `--dur-base` 220ms (sheets, tabs), `--dur-reveal` 700ms (the try-on reveal), easing `--ease-out`. Fades and short slides only; horizontal swipe between designs. Under `prefers-reduced-motion`, nothing moves by itself: stitches stand still, headlines stop rotating, reveals appear at once.

## Signature moments

1. **The fitting room** (FittingRoom): while a try-on is made, a tacking stitch traces the frame and the headline moves through four lines, from “Preparing your fitting room…” to “Almost ready. Your look is taking shape…”. Show which designs are ready; never a fake percentage; a privacy line at the bottom.
2. **The reveal** (TryOnReveal): blur to sharp over 700ms, “Your look is ready” in `accent`, the AI label, and a compare control: You in it · The design · Your photo. The reactions sit right under the image.
3. **The recommendation** (RecommendationCard): the first and only oxblood block on the dashboard, an instruction in `h1` (“Make Design B first.”) and three facts in large numerals. Charts come after it, never before.

## Applying the brand

- **Campaign page:** the designer’s brand name and campaign title in `display`, a 4:5 hero, designs as ProductCards in two columns, one button: “See them on you”.
- **Consent and upload:** ConsentPanel then the Field upload zone. Calm, no imagery, no Pidgin.
- **Try-on gallery:** FittingRoom, then TryOnReveal with ReactionBar beneath; VariantPicker and Measurements open in a bottom sheet.
- **Payment:** PaymentSummary, then Paystack’s hosted page, then a receipt with “Delete my photo”.
- **Designer dashboard:** RecommendationCard first, then MetricCards per design, then the share link. Close-and-produce uses destructive buttons with refund wording.
- **Share cards:** Ankara blocks in `campaign-accent`, one garment image, the wordmark, the campaign name in Playfair.

## Accessibility

- Text meets 4.5:1 (3:1 at 24px+) on its stated grounds in both themes; control borders and focus rings meet 3:1.
- 2px `focus` ring with 2px offset on everything interactive; full keyboard use on designer screens.
- Touch targets 44px minimum; inputs 16px text.
- Status always has a word or icon, never colour alone.
- Alt text on try-on images names the design: “AI-generated preview of you in the Emerald kaftan set.”

## For developers

Tokens are CSS custom properties: `--surface-page`, `--accent`, `--space-2`, `--radius-lg` and so on. Copy `project/tokens.css` for colours, spacing and radii, and `project/components/bundle.css` for component classes (`pw-btn`, `pw-card`, `pw-stitch` …). Set `data-theme="light"` or `data-theme="dark"` on `<html>`.

Load the fonts with `next/font/google` (Playfair Display 400/500/600 with italics, DM Sans 400/500/600/700), then map tokens to Tailwind v4 in `globals.css`:

```css
@theme inline {
  --font-display: var(--font-playfair), Georgia, serif;
  --font-sans: var(--font-dm-sans), system-ui, sans-serif;
  --color-page: var(--surface-page);
  --color-raised: var(--surface-raised);
  --color-sunken: var(--surface-sunken);
  --color-inverse: var(--surface-inverse);
  --color-ink: var(--text-primary);
  --color-muted: var(--text-muted);
  --color-accent: var(--accent);
  --color-accent-hover: var(--accent-hover);
  --color-accent-subtle: var(--accent-subtle);
  --color-on-accent: var(--on-accent);
  --color-gold: var(--gold);
  --color-gold-text: var(--gold-text);
  --color-line: var(--line);
  --color-line-strong: var(--line-strong);
  --color-success: var(--status-success);
  --color-warning: var(--status-warning);
  --color-error: var(--status-error);
  --color-info: var(--status-info);
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
}
```

Then write `bg-page text-ink`, `bg-accent text-on-accent hover:bg-accent-hover`, `border-line-strong`, `font-display`. Keep the font variables from `next/font` named `--font-playfair` and `--font-dm-sans` so they don’t collide with the theme names.
