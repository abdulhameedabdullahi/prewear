# PreWear

**Your customers PreWear it. You only make what sells.**

PreWear lets Nigerian fashion designers find out which designs customers will pay for *before* they cut fabric. A designer shares one campaign link on WhatsApp or Instagram; each customer uploads one photo, sees every unreleased design on themselves through the Clothsy AI try-on API, reacts, and can place a refundable deposit in naira. The designer gets a demand report that says which design to produce first, in which colours and sizes.

Built for **HackTheFashion Global'26** (Try-On Commerce track).

**Live:** [prewear.vercel.app](https://prewear.vercel.app) · **Demo campaign:** [prewear.vercel.app/c/demo](https://prewear.vercel.app/c/demo)

![PreWear landing page: "Your customers PreWear it. You only make what sells."](docs/screenshots/landing.png)

## Screenshots

| What the shopper sees | What the designer sees |
| --- | --- |
| ![The campaign page: every unreleased design as a "Concept design" card, with "See them on you"](docs/screenshots/shopper-designs.png) | ![The designer's campaign editor: a design card with sizes, price and target pieces](docs/screenshots/designer-designs.png) |

| How it works | Questions |
| --- | --- |
| ![How it works: share your new designs, customers see them on themselves, make what sells](docs/screenshots/how-it-works.png) | ![Questions: where the deposit goes, test-mode payments, preview not a fit guarantee](docs/screenshots/questions.png) |

## The flow

```
Designer: sign in → create campaign → add 2–5 designs → share on WhatsApp → live dashboard → close & produce
Customer: open link → consent (18+) → one photo → see yourself in every design → react → Paystack deposit → receipt
```

## Features

**For shoppers**

- **See it on yourself.** One photo, then a real Clothsy AI try-on of every design in the campaign, each labelled "AI-generated preview".
- **Sample vs. you.** Shoppers answer once from the designer's sample photo, then again after the try-on, so the designer sees what the try-on changed.
- **Colours.** Every colour a design is offered in shows as a named swatch, plus "Suggest a colour" (a hue wheel and lightness slider). Any colour previews instantly on the shopper's own try-on, on the phone, with no credits. They can mark "This is the colour I'd buy".
- **Back view.** On designs with a back photo, "See the back (uses 1 try-on)" makes a real try-on from a photo of the shopper's back. Front and back sit on one card the shopper can flip.
- **Sizes.** "What size do you usually wear?" (optional, never guessed from the photo) and "will it suit my size?".
- **Refundable deposits** in naira through Paystack (test mode), with a receipt.

**For designers**

- **Campaign editor.** 2–5 designs per campaign, each with sizes, price, target pieces, colours from a 12-colour palette or their own, an optional real fabric photo per colour and an optional back photo.
- **One clear verdict per design:** MAKE, CHANGE, DROP, TARGET AT RISK or KEEP COLLECTING, from the designer's own minimum order and break-even, with the reason in one sentence.
- **Colours customers want.** Suggested colours are grouped under the nearest of 32 named fabric colours (ΔE2000), and colours not offered yet are marked, e.g. "Wine (not offered yet): 7 shoppers". Enough demand turns into a CHANGE: "Consider adding wine."
- **Size curve** against the sample size, and a **production sheet** with pieces by size and colour (printable, or CSV).
- **Act on the verdict.** MAKE marks a design in production and lists depositors to message; CHANGE copies it into a v2 draft campaign to test again; DROP cancels it and refunds deposits.

## Stack

| Layer | Choice |
| --- | --- |
| Web app | Next.js 16 (App Router, Cache Components) + TypeScript |
| UI | Tailwind CSS v4, mobile-first |
| Data & files | Supabase Postgres (RLS on every table) + private Storage buckets |
| Designer auth | Supabase magic link |
| Try-on | `clothsy-ai` SDK (async create + poll), with a credit-free mock |
| Payments | Paystack **test mode** (card, bank transfer, USSD) |
| Images | Canvas resize on the phone; `sharp` for EXIF stripping, WebP and watermark |
| Jobs | Vercel Cron (photo deletion, campaign auto-close) |

Every call to Clothsy and Paystack runs on the server; the browser never holds a key.

## Project layout

```
src/
  app/
    page.tsx                     landing
    signin/                      magic-link sign-in
    dashboard/                   designer: campaigns, editor, share sheet, live report
    c/[slug]/                    customer: consent → photo → try-on gallery → deposit, receipt
    admin/                       credits used, latency, errors
    api/                         route handlers (see below)
  lib/
    tryon/provider.ts            Clothsy client + mock with the same interface
    tryon/pipeline.ts            cache by (photo hash, design), parallel starts, poll, store result
    tryon/credit-guard.ts        per-shopper cap, per-campaign cap, global hard stop
    paystack.ts                  initialise, verify, refund, webhook HMAC
    report.ts                    demand stats + plain-sentence recommendation
    shopper-session.ts           anonymous session: HTTP-only cookie, only the hash stored
    consent.ts                   versioned consent copy and deletion date
  proxy.ts                       refreshes designer session, guards /dashboard and /admin
supabase/migrations/             schema, RLS policies, private buckets
scripts/seed-demo.mjs            seeds the /c/demo campaign
assets/garments/                 the demo's garment images
docs/screenshots/                screenshots in this README
```

### API routes

| Route | Who | Does |
| --- | --- | --- |
| `POST /api/campaigns` | Designer | Create campaign |
| `PATCH /api/campaigns/:id` | Designer | Edit, publish, close |
| `POST /api/campaigns/:id/designs` | Designer | Add design, garment image and optional back photo |
| `GET /api/campaigns/:id/report` | Designer | Dashboard data and recommendation |
| `GET /api/campaigns/:id/export.csv` | Designer | Production sheet |
| `POST /api/designs/:id/cancel` | Designer | Cancel design, refund deposits (DROP) |
| `POST /api/designs/:id/produce` | Designer | Mark the design "In production" (MAKE) |
| `POST /api/designs/:id/revise` | Designer | Copy the design into a v2 draft campaign (CHANGE) |
| `GET /api/designs/:id/deposits` | Designer | Depositors on one design |
| `POST /api/c/:slug/consent` | Customer | Record consent, start anonymous session |
| `GET /api/c/:slug/me` | Customer | Where the shopper is in the flow, to resume after a reload |
| `POST /api/c/:slug/before` | Customer | Answer to a design's sample photo, before the try-on |
| `POST /api/c/:slug/photo` | Customer | Upload a front or back photo, quality check (`PUT`: demo sample, `DELETE`: delete my photo) |
| `POST /api/c/:slug/tryons` | Customer | Start try-ons for all designs, or one back view (cache and guard first) |
| `GET /api/tryons/:id` | Customer | Status and signed result URL |
| `POST /api/c/:slug/reactions` | Customer | Save reaction, colour, size or measurements |
| `POST /api/c/:slug/colours` | Customer | Colours previewed, and the colour they'd buy (offered or suggested) |
| `POST /api/c/:slug/size` | Customer | The size they usually wear (optional) |
| `POST /api/c/:slug/views` · `/shares` | Customer | Designs seen, try-ons saved or shared (counts only) |
| `POST /api/c/:slug/judge` | Customer | Judge mode: lift the per-shopper caps for this session (`JUDGE_CODE`) |
| `POST /api/c/:slug/preorders` | Customer | Initialise Paystack deposit |
| `POST /api/webhooks/paystack` | Paystack | Verify signature, mark paid / refunded |
| `GET /api/cron/cleanup` | Vercel Cron | Delete expired photos, close campaigns |

## Getting started

Requirements: Node 22+, a Supabase project (or the Supabase CLI for local), a Paystack **test** account.

```bash
npm install
cp .env.example .env.local        # fill in the values
```

1. **Database.** Apply `supabase/migrations/*.sql` (`supabase db push`, or paste into the SQL editor). This creates the tables, RLS policies and the private `garments`, `shopper-photos` and `tryon-results` buckets.
2. **Auth.** In Supabase → Authentication → URL configuration, add `http://localhost:3000/auth/callback` (and your Vercel URL) to the redirect URLs.
3. **Clothsy.** Leave `CLOTHSY_MOCK=1` while building; the mock returns the garment image after ~5 s and spends no credits. Set `CLOTHSY_API_KEY` and remove `CLOTHSY_MOCK` to go live.
4. **Paystack.** Put your `sk_test_...` key in `PAYSTACK_SECRET_KEY` (live keys are refused) and point the test webhook at `https://<your-app>/api/webhooks/paystack`.
5. Run it:

```bash
npm run dev
```

### Demo campaign

The demo's garment images are in `assets/garments/`. Copy them to `scripts/demo-assets/garments/` (git-ignored, along with any consenting adult model photos), copy `manifest.example.json` to `manifest.json`, then:

```bash
mkdir -p scripts/demo-assets/garments && cp assets/garments/*.png scripts/demo-assets/garments/
cp scripts/demo-assets/manifest.example.json scripts/demo-assets/manifest.json
npm run seed:demo
```

This seeds two campaigns marked "Sample data": `/c/demo` (live, 10 designs) and `/c/demo-closed` (closed), with sample shoppers written out so the dashboard shows every verdict, a size curve and a "not offered yet" colour. Re-running it deletes and rebuilds both campaigns, including any real visits to them. With sample models in the manifest, their try-ons are pre-generated, so judges see them straight from the cache with 0 credits spent.

### Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm test` | Unit tests (verdicts, colours, sizes, caps, checks, queue) |
| `npm run seed:demo` | Seed `/c/demo` |
| `node scripts/eval-fidelity.mjs` | Score the try-on checks offline against labelled cases (no credits) |

## Privacy and security

Customer photos show faces and bodies, so PreWear treats them as sensitive personal data, designed to the Nigeria Data Protection Act 2023:

- **Consent first.** Plain-language screen (purpose, front and back photos sent to Clothsy, AI-generated, exact deletion date), 18+ confirmation; stored with timestamp, text version and hashed IP. A new consent version asks again.
- **Private by default.** Private buckets only; images served through signed URLs that expire after 10 minutes. Designers never see customer photos (no RLS policy grants it).
- **Deleted on schedule.** Photos and results are deleted `photo_retention_days` (default 7) after the campaign closes, and customers can delete theirs at any time.
- **Minimal data.** EXIF/GPS stripped on the phone and again on the server. Name and contact collected only at deposit time.
- **Keys on the server.** Paystack webhooks require a valid `x-paystack-signature` (HMAC-SHA512) and payment is confirmed with Paystack verify, idempotent by reference.
- **Abuse limits.** zod validation on every route, uploads checked by file signature, rate limits per session and IP, audit log for consent, deletion, payment and refund events.
- **Honest labelling.** Every try-on carries an "AI-generated preview" mark; the deposit screen says the preview shows style, not exact fit or fabric.

## Credit budget

The 100 Clothsy credits are the scarcest resource. Guards in code (all in `src/lib/tryon/caps.ts`):

- one try-on per (photo, design) pair, and a near-identical photo reuses the earlier result;
- at most 2 try-ons per shopper per design (a back view counts as one) and 10 per shopper per campaign;
- at most 15 try-ons per IP address per hour;
- a per-campaign cap set by the designer;
- a global stop at 95 credits, counting in-flight try-ons, with a "demo credits running low" notice from 80.

Failed try-ons are refunded by Clothsy and don't count. `/admin` shows credits used from `credit_ledger`, with back views counted separately. The mock (`CLOTHSY_MOCK=1`) spends nothing and works on Vercel too.

## Deploying on Vercel

Import the repository; Next.js is detected. Add every variable from `.env.example` (set `NEXT_PUBLIC_APP_URL` to the Vercel URL), apply the migrations to the Supabase project, add `https://<your-app>/**` to Supabase → Authentication → URL configuration (and set the Site URL to it, or magic links point at localhost), and point the Paystack test webhook at `https://<your-app>/api/webhooks/paystack`. `vercel.json` schedules the daily cleanup cron.

## Licence

[MIT](LICENSE)
