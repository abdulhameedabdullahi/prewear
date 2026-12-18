# PreWear

**Your customers PreWear it. You only make what sells.**

PreWear lets Nigerian fashion designers find out which designs customers will pay for *before* they cut fabric. A designer shares one campaign link on WhatsApp or Instagram; each customer uploads one photo, sees every unreleased design on themselves through the Clothsy AI try-on API, reacts, and can place a refundable deposit in naira. The designer gets a demand report that says which design to produce first, in which colours and sizes.

Built for **HackTheFashion Global'26** (Try-On Commerce track).

## The flow

```
Designer: sign in → create campaign → add 2–5 designs → share on WhatsApp → live dashboard → close & produce
Customer: open link → consent (18+) → one photo → see yourself in every design → react → Paystack deposit → receipt
```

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
```

### API routes

| Route | Who | Does |
| --- | --- | --- |
| `POST /api/campaigns` | Designer | Create campaign |
| `PATCH /api/campaigns/:id` | Designer | Edit, publish, close |
| `POST /api/campaigns/:id/designs` | Designer | Add design and garment image |
| `GET /api/campaigns/:id/report` | Designer | Dashboard data and recommendation |
| `GET /api/campaigns/:id/export.csv` | Designer | Production sheet |
| `POST /api/designs/:id/cancel` | Designer | Cancel design, refund deposits |
| `POST /api/c/:slug/consent` | Customer | Record consent, start anonymous session |
| `POST /api/c/:slug/photo` | Customer | Upload photo, quality check (`PUT`: demo sample, `DELETE`: delete my photo) |
| `POST /api/c/:slug/tryons` | Customer | Start try-ons for all designs (cache and guard first) |
| `GET /api/tryons/:id` | Customer | Status and signed result URL |
| `POST /api/c/:slug/reactions` | Customer | Save reaction, colour, size or measurements |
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

Put three consenting adult model photos and the garment images in `scripts/demo-assets/` (git-ignored), copy `manifest.example.json` to `manifest.json`, then:

```bash
npm run seed:demo
```

Judges can then open `/c/demo`, pick a sample model and see every try-on straight from the cache, with 0 credits spent.

### Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run seed:demo` | Seed `/c/demo` |

## Privacy and security

Customer photos show faces and bodies, so PreWear treats them as sensitive personal data, designed to the Nigeria Data Protection Act 2023:

- **Consent first.** Plain-language screen (purpose, sent to Clothsy, AI-generated, exact deletion date), 18+ confirmation; stored with timestamp, text version and hashed IP.
- **Private by default.** Private buckets only; images served through signed URLs that expire after 10 minutes. Designers never see customer photos (no RLS policy grants it).
- **Deleted on schedule.** Photos and results are deleted `photo_retention_days` (default 7) after the campaign closes, and customers can delete theirs at any time.
- **Minimal data.** EXIF/GPS stripped on the phone and again on the server. Name and contact collected only at deposit time.
- **Keys on the server.** Paystack webhooks require a valid `x-paystack-signature` (HMAC-SHA512) and payment is confirmed with Paystack verify, idempotent by reference.
- **Abuse limits.** zod validation on every route, uploads checked by file signature, rate limits per session and IP, audit log for consent, deletion, payment and refund events.
- **Honest labelling.** Every try-on carries an "AI-generated preview" mark; the deposit screen says the preview shows style, not exact fit or fabric.

## Credit budget

The 100 Clothsy credits are the scarcest resource. Guards in code: one try-on per (photo, design) pair, at most 5 try-ons per customer session, a per-campaign cap set by the designer, and a global stop at 95 credits (counting in-flight try-ons). `/admin` shows credits used from `credit_ledger`.

## Licence

[MIT](LICENSE)
