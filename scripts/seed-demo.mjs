#!/usr/bin/env node
// F20: seed the public demo campaign (/c/demo) with pre-generated try-ons and sample demand,
// so judges can explore without spending Clothsy credits.
//
//   node --env-file=.env.local scripts/seed-demo.mjs scripts/demo-assets/manifest.json
//
// The manifest lists garment images and *consenting adult* model photos (see manifest.example.json).
// With CLOTHSY_MOCK=1 (or no key) the "try-on" is the garment image, so no credits are spent.
// With a real key it spends models × designs credits (PRD plan: 3 × 3 = 9).

import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { Clothsy } from "clothsy-ai";
import sharp from "sharp";
// The palette colours and their shades, shared with the app (Node runs the TypeScript as is).
import { PALETTE } from "../src/lib/palette.ts";

const manifestPath = process.argv[2];
if (!manifestPath) {
  console.error("Usage: node --env-file=.env.local scripts/seed-demo.mjs <manifest.json>");
  process.exit(1);
}
const baseDir = path.dirname(path.resolve(manifestPath));
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const mock = process.env.CLOTHSY_MOCK === "1" || !process.env.CLOTHSY_API_KEY;
const clothsy = mock ? null : new Clothsy();
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const token = () => randomBytes(24).toString("base64url");
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

async function watermark(buf) {
  const base = sharp(buf).resize({ width: 768, height: 1152, fit: "inside", withoutEnlargement: true });
  const { info } = await base.clone().toBuffer({ resolveWithObject: true });
  const svg = Buffer.from(
    `<svg width="${info.width}" height="${info.height}" xmlns="http://www.w3.org/2000/svg"><rect x="12" y="${info.height - 48}" rx="8" width="236" height="34" fill="rgba(0,0,0,0.55)"/><text x="26" y="${info.height - 25}" font-family="Arial" font-size="17" fill="#fff">Preview · AI-generated</text></svg>`,
  );
  return base.composite([{ input: svg }]).webp({ quality: 70 }).toBuffer();
}

const signed = async (bucket, p) =>
  must(await db.storage.from(bucket).createSignedUrl(p, 3600)).signedUrl;

// 1. Demo designer
const email = manifest.designerEmail ?? "demo@prewear.invalid";
let userId;
const created = await db.auth.admin.createUser({ email, email_confirm: true });
if (created.error) {
  const list = must(await db.auth.admin.listUsers({ perPage: 1000 }));
  userId = list.users.find((u) => u.email === email)?.id;
  if (!userId) throw created.error;
} else {
  userId = created.data.user.id;
}
await db.from("designers").upsert({ id: userId, email, brand_name: manifest.brand, whatsapp_number: manifest.whatsapp ?? null });

// 2. Sample campaigns. Deleting an old one cascades its rows but not its storage files, so
// remove visitor photos, try-on results and garment images first.
const removeAll = async (bucket, paths) => {
  const unique = [...new Set(paths.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) must(await db.storage.from(bucket).remove(unique.slice(i, i + 100)));
  return unique.length;
};
const inChunks = async (ids, fn) => {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...must(await fn(ids.slice(i, i + 100))));
  return out;
};
async function removeCampaign(slug) {
  const old = must(await db.from("campaigns").select("id, designer_id").eq("slug", slug).maybeSingle());
  if (!old) return;
  const shopperIds = must(await db.from("shoppers").select("id").eq("campaign_id", old.id)).map((s) => s.id);
  const photos = await inChunks(shopperIds, (ids) => db.from("photos").select("id, storage_path").in("shopper_id", ids));
  const results = await inChunks(
    photos.map((p) => p.id),
    (ids) => db.from("tryons").select("result_path").in("photo_id", ids).not("result_path", "is", null),
  );
  const files = [];
  for (const sub of ["", "/fabric", "/colours"]) {
    const list = must(await db.storage.from("garments").list(`${old.designer_id}/${old.id}${sub}`, { limit: 1000 }));
    files.push(...list.filter((f) => f.id).map((f) => `${old.designer_id}/${old.id}${sub}/${f.name}`));
  }
  const n = {
    photos: await removeAll("shopper-photos", photos.map((p) => p.storage_path).filter((p) => !p.startsWith("demo/sample-none/"))),
    results: await removeAll("tryon-results", results.map((r) => r.result_path)),
    garments: await removeAll("garments", files),
  };
  await db.from("campaigns").delete().eq("id", old.id);
  console.log(`Removed /c/${slug} and its files: ${n.photos} photos, ${n.results} previews, ${n.garments} garment images`);
}

const DAY = 864e5;
const daysFromNow = (d) => new Date(Date.now() + d * DAY).toISOString();
// The size each sample shopper says they usually wear (asked in the app, never guessed from a photo).
// Skewed to larger sizes, so the size curve has something to say against a size 10 sample. Every
// fourth shopper wears letter sizes; every sixth skipped the question.
const USUAL_NUMBERS = ["16", "18", "12", "16", "20", "10", "14", "16", "18", "12", "16", "8"];
const USUAL_LETTERS = ["M", "L", "XL", "L", "XXL", "S"];
const usualSizeFor = (i) => (i % 6 === 5 ? null : i % 4 === 3 ? USUAL_LETTERS[i % USUAL_LETTERS.length] : USUAL_NUMBERS[i % USUAL_NUMBERS.length]);

// Sample demand (fictional shoppers, no photos), written out exactly rather than drawn at random,
// so each campaign shows the verdicts it is meant to. Each answer is [before answer from the sample
// photo, after answer from the try-on, how many shoppers]; null before = skipped; null after = saw
// the try-on and left before answering again (counted as "no change"). `extraPieces`
// gives that many depositors a second piece. The dashboard labels every number "Sample data".
//
// Keyed by the garment's image in the manifest; a garment appears in a campaign only if it has a
// scenario there (and is listed in its "campaigns", when the manifest gives one).
//
// /c/demo is live (published 10 days ago, closing in 20: the pace projection is pieces × 3).
const LIVE = {
  "garments/wrap-dress.png": {
    // MAKE: 15 pieces from 13 people ≥ target 12. Cash gap: ₦135,000 of ₦429,000.
    // Colours they'd buy favour the sampled Emerald ("make most of them in Emerald"); 2 suggest
    // wine, too few for a CHANGE.
    minOrder: 12, breakEven: 10, moneyNeeded: 429_000, depositors: 13, extraPieces: 2,
    colourChoices: ["Emerald", "Emerald", "Mustard", "Emerald", "Emerald", "Mustard", "Emerald", "Emerald", "Emerald", "Mustard", "#7a1f2b", "#80222e"],
    answers: [
      ["yes", "buy", 6], ["maybe", "buy", 6], ["no", "buy", 3], [null, "buy", 1],
      ["maybe", "maybe", 5], ["yes", "maybe", 1], [null, "maybe", 2],
      ["no", "no", 8], [null, "no", 2], ["maybe", null, 2],
    ],
  },
  "garments/kaftan.png": {
    // CHANGE (provisional): 13 maybes against 4 buys, 3 pieces, target 10. And 7 of the 17
    // interested shoppers suggest shades of wine, which it isn't offered in.
    minOrder: 10, breakEven: 8, moneyNeeded: null, depositors: 3, extraPieces: 0,
    colourChoices: ["#7a1f2b", "#80222e", "Indigo", "#6e1f2e", "#76202d", "Indigo", "#7c1e30", "Sky blue", "#6a1c29", "#83242f", "#2bb3b1", "Indigo"],
    answers: [
      ["yes", "buy", 2], ["maybe", "buy", 2],
      ["maybe", "maybe", 7], ["yes", "maybe", 3], ["no", "maybe", 2], [null, "maybe", 1],
      ["no", "no", 10], ["yes", "no", 1], ["maybe", "no", 2], ["yes", null, 1],
    ],
  },
  "garments/adire-set.png": {
    // TARGET AT RISK: 2 pieces of 8 after 10 days; at this pace about 6 by closing.
    minOrder: 8, breakEven: 6, moneyNeeded: 380_000, depositors: 2, extraPieces: 0,
    answers: [
      ["yes", "buy", 2], ["no", "buy", 1],
      ["maybe", "maybe", 2], ["yes", "maybe", 1], [null, "maybe", 1],
      ["no", "no", 15], ["maybe", "no", 2], ["yes", "no", 1],
    ],
  },
  "garments/agbada.png": {
    // MAKE (men's): 7 pieces from 6 people ≥ target 6, a small run.
    minOrder: 6, breakEven: 5, moneyNeeded: 410_000, depositors: 6, extraPieces: 1,
    answers: [
      ["yes", "buy", 4], ["maybe", "buy", 3], ["no", "buy", 1],
      ["maybe", "maybe", 3], ["no", "no", 5], ["yes", null, 1],
    ],
  },
  "garments/senator.png": {
    // CHANGE (men's): 8 would buy and 3 maybe against a target of 8, only 2 pieces reserved; and
    // 6 of the 8 who picked a colour chose Navy, though it was sampled in Forest green.
    minOrder: 8, breakEven: 6, moneyNeeded: null, depositors: 2, extraPieces: 0,
    colourChoices: ["Navy", "Navy", "Forest green", "Navy", "Navy", "Navy", "Forest green", "Navy"],
    answers: [
      ["yes", "buy", 3], ["maybe", "buy", 3], ["no", "buy", 1], [null, "buy", 1],
      ["maybe", "maybe", 3], ["no", "no", 6], ["yes", "no", 1],
    ],
  },
  "garments/burgundy-gown.png": {
    // KEEP COLLECTING: 4 pieces of 10, on pace for about 12. 6 of the 9 who picked a colour
    // chose the sampled Wine ("make most of them in Wine").
    minOrder: 10, breakEven: 8, moneyNeeded: 760_000, depositors: 4, extraPieces: 0,
    colourChoices: ["Wine", "Wine", "Black", "Wine", "Emerald", "Wine", "Wine", "Gold", "Wine"],
    answers: [
      ["yes", "buy", 4], ["maybe", "buy", 2],
      ["maybe", "maybe", 2], [null, "maybe", 1],
      ["no", "no", 9], ["yes", "no", 1], ["maybe", null, 1],
    ],
  },
  "garments/lace-mermaid-gown.png": {
    // TARGET AT RISK: 1 piece of 6 after 10 days; at this pace about 3 by closing.
    minOrder: 6, breakEven: 5, moneyNeeded: 620_000, depositors: 1, extraPieces: 0,
    answers: [
      ["yes", "buy", 1], ["maybe", "buy", 1],
      ["maybe", "maybe", 2], [null, "maybe", 1],
      ["no", "no", 11], ["yes", "no", 2],
    ],
  },
  "garments/peplum-dress.png": {
    // MAKE: 11 pieces from 9 people ≥ target 10.
    minOrder: 10, breakEven: 8, moneyNeeded: 300_000, depositors: 9, extraPieces: 2,
    answers: [
      ["yes", "buy", 6], ["maybe", "buy", 4], ["no", "buy", 1],
      ["maybe", "maybe", 4], ["no", "no", 6], [null, "no", 2], ["yes", null, 1],
    ],
  },
  "garments/royal-kaftan.png": {
    // KEEP COLLECTING: 4 pieces from 3 people of 8, on pace for about 12. 5 of the 7 who picked
    // a colour chose the sampled Royal blue.
    minOrder: 8, breakEven: 6, moneyNeeded: 450_000, depositors: 3, extraPieces: 1,
    colourChoices: ["Royal blue", "Royal blue", "Emerald", "Royal blue", "Royal blue", "Navy", "Royal blue"],
    answers: [
      ["yes", "buy", 3], ["maybe", "buy", 2],
      ["maybe", "maybe", 2], ["no", "no", 8], ["yes", "no", 1], ["maybe", null, 1],
    ],
  },
  "garments/jumpsuit.png": {
    // KEEP COLLECTING: 5 pieces of 12, on pace for about 15.
    minOrder: 12, breakEven: 9, moneyNeeded: 410_000, depositors: 5, extraPieces: 0,
    answers: [
      ["yes", "buy", 5], ["maybe", "buy", 2],
      ["maybe", "maybe", 2], [null, "maybe", 1],
      ["no", "no", 10], ["yes", "no", 2],
    ],
  },
};
// An earlier campaign by the same designer, already closed: the verdicts after close.
const CLOSED = {
  "garments/wrap-dress.png": {
    // MAKE: 11 pieces ≥ target 10.
    minOrder: 10, breakEven: 10, moneyNeeded: 330_000, depositors: 10, extraPieces: 1,
    answers: [["yes", "buy", 7], ["maybe", "buy", 5], ["maybe", "maybe", 4], ["no", "no", 6], ["no", null, 2]],
  },
  "garments/kaftan.png": {
    // CHANGE: closed with 3 of 10; 8 maybes against 3 buys from 25 try-ons.
    minOrder: 10, breakEven: 7, moneyNeeded: null, depositors: 3, extraPieces: 0,
    answers: [["yes", "buy", 2], ["maybe", "buy", 1], ["maybe", "maybe", 6], ["yes", "maybe", 2], ["no", "no", 14]],
  },
  "garments/buba-iro.png": {
    // DROP: closed with 1 of 8; 2 of 20 (10%) would buy.
    minOrder: 8, breakEven: 5, moneyNeeded: null, depositors: 1, extraPieces: 0,
    answers: [["yes", "buy", 1], ["no", "buy", 1], ["maybe", "maybe", 3], ["no", "no", 13], ["yes", "no", 2]],
  },
};

async function seedCampaign({ slug, title, status, publishedDaysAgo, closesInDays, scenarios, withModels }) {
  await removeCampaign(slug);
  const campaign = must(
    await db
      .from("campaigns")
      .insert({
        designer_id: userId,
        slug,
        title,
        brand_name: manifest.brand,
        status,
        published_at: daysFromNow(-publishedDaysAgo),
        closes_at: daysFromNow(closesInDays),
        closed_at: status === "closed" ? daysFromNow(closesInDays) : null,
        deposit_pct: 20,
        tryon_cap: manifest.liveTryonCap ?? 20,
        is_demo: true,
      })
      .select()
      .single(),
  );

  // Designs: the manifest's garments that have a scenario in this campaign.
  const garments = manifest.garments.filter((g) => scenarios[g.image] && (!g.campaigns || g.campaigns.includes(slug)));
  const designs = [];
  const designScenarios = [];
  for (const [i, g] of garments.entries()) {
    const sc = scenarios[g.image];
    designScenarios.push(sc);
    const img = await sharp(await readFile(path.join(baseDir, g.image))).rotate().jpeg({ quality: 85 }).toBuffer();
    const p = `${userId}/${campaign.id}/${i}.jpg`;
    must(await db.storage.from("garments").upload(p, img, { contentType: "image/jpeg", upsert: true }));
    designs.push(
      must(
        await db
          .from("designs")
          .insert({
            campaign_id: campaign.id,
            position: i,
            title: g.title,
            description: g.description ?? null,
            price_ngn: g.priceNgn,
            audience: g.audience ?? "unisex",
            garment_image_path: p,
            colourways: g.colourways ?? [],
            // The colour of each colourway, for the shopper's on-phone colour preview.
            // Palette colours use the palette's shade; the designer's own colours their own.
            colour_details: (g.colourways ?? []).map((name) => ({
              name,
              hex: PALETTE.find((c) => c.name.toLowerCase() === name.toLowerCase())?.hex ?? g.colourHex?.[name] ?? null,
              photo_path: null,
            })),
            allow_suggestions: g.allowSuggestions ?? true,
            patterned: g.patterned ?? false,
            sizes: g.sizes ?? ["S", "M", "L", "XL", "XXL"],
            sample_size: g.sampleSize ?? null,
            allows_custom: g.allowsCustom ?? true,
            min_order_pieces: sc.minOrder ?? g.minOrder ?? g.threshold ?? 10,
            break_even_pieces: sc.breakEven ?? g.breakEven ?? g.threshold ?? 10,
            money_needed_ngn: sc.moneyNeeded ?? null,
          })
          .select()
          .single(),
      ),
    );
  }

  if (withModels) await seedModels(campaign, designs);

  // Sample shoppers: enough that the busiest design's audience doesn't cover everyone.
  const count = Math.max(manifest.sampleShoppers ?? 40, ...designScenarios.map((sc) => sc.answers.reduce((n, a) => n + a[2], 0) + 6));
  const start = Date.now() - publishedDaysAgo * DAY;
  const span = Math.max(1, Math.min(publishedDaysAgo, publishedDaysAgo + closesInDays)) * DAY;
  const shoppers = [];
  for (let i = 0; i < count; i++) {
    shoppers.push(
      must(
        await db
          .from("shoppers")
          .insert({
            campaign_id: campaign.id,
            session_token_hash: sha256(token()),
            name: `Sample shopper ${i + 1}`,
            phone: "+234 800 000 0000",
            usual_size: usualSizeFor(i),
          })
          .select()
          .single(),
      ),
    );
  }
  await db.from("link_opens").insert(Array.from({ length: Math.round(count * 1.5) }, () => ({ campaign_id: campaign.id })));

  // A sample shopper who "tried on" a design gets a photo record with no file (deleted_at set,
  // nothing stored) and a finished try-on without a result, so "valid try-ons" counts them.
  const photoOf = new Map();
  async function samplePhoto(s, when) {
    if (!photoOf.has(s.id)) {
      const row = must(
        await db
          .from("photos")
          .insert({ shopper_id: s.id, storage_path: `demo/sample-none/${s.id}.jpg`, sha256: sha256(`sample-${s.id}`), created_at: when, deleted_at: when })
          .select()
          .single(),
      );
      photoOf.set(s.id, row);
    }
    return photoOf.get(s.id);
  }

  // Exposure: every sample shopper saw every design (the "before" screen shows them all).
  must(
    await db
      .from("design_views")
      .insert(designs.flatMap((d) => shoppers.map((s) => ({ shopper_id: s.id, design_id: d.id, seen_at: new Date(start).toISOString() })))),
  );

  for (const [j, d] of designs.entries()) {
    const sc = designScenarios[j];
    const rows = sc.answers.flatMap(([before, after, n]) => Array.from({ length: n }, () => ({ before, after })));
    const offset = j * 5; // rotate audiences so they overlap but differ
    let depositors = sc.depositors;
    let extra = sc.extraPieces;
    // Deposits spread evenly over the time the campaign has been live, so the pace is honest.
    const buyers = rows.filter((r) => r.after === "buy").length;
    let k2 = 0;
    let c = 0; // interested shoppers so far, for colourChoices
    for (const [k, r] of rows.entries()) {
      // "This is the colour I'd buy", for interested shoppers in turn: an offered colourway's
      // name, or a "#hex" the shopper suggested. (null: they didn't mark one.)
      const pick = r.after === "buy" || r.after === "maybe" ? (sc.colourChoices?.[c++] ?? null) : null;
      const suggested = typeof pick === "string" && pick.startsWith("#");
      const chose = pick && !suggested ? pick : null;
      const choseHex = suggested ? pick : chose ? (d.colour_details.find((x) => x.name === chose)?.hex ?? null) : null;
      const s = shoppers[(k + offset) % shoppers.length];
      const when = new Date(start + ((k + 1) / (rows.length + 1)) * span).toISOString();
      const photo = await samplePhoto(s, when);
      must(
        await db.from("tryons").insert({
          photo_id: photo.id,
          photo_hash: photo.sha256,
          design_id: d.id,
          status: "done",
          created_at: when,
          finished_at: when,
          latency_ms: 0,
        }),
      );
      must(
        await db.from("reactions").insert({
          shopper_id: s.id,
          design_id: d.id,
          before_choice: r.before,
          before_at: when,
          choice: r.after,
          colour: chose,
          colour_hex: choseHex,
          colour_suggested: suggested,
          colours_viewed: chose ? [...new Set([d.colourways[0], chose])] : [],
          updated_at: when,
        }),
      );
      if (r.after === "buy" && depositors > 0) {
        depositors--;
        const quantity = extra > 0 ? 2 : 1;
        if (extra > 0) extra--;
        const paidAt = new Date(start + ((k2++ + 1) / (Math.max(buyers, sc.depositors) + 1)) * span).toISOString();
        must(
          await db.from("preorders").insert({
            shopper_id: s.id,
            design_id: d.id,
            quantity,
            amount_ngn: Math.round((d.price_ngn * campaign.deposit_pct) / 100) * quantity,
            colour: d.colourways.length ? d.colourways[k % 4 === 3 ? 1 % d.colourways.length : 0] : null,
            // Their own size when the design comes in it, else one from the design's list.
            size: d.sizes.includes(s.usual_size) ? s.usual_size : d.sizes[k % d.sizes.length],
            paystack_reference: `demo_${token().slice(0, 12)}`,
            status: "paid",
            paid_at: paidAt,
          }),
        );
      }
    }
    console.log(`  ✓ /c/${slug} · ${d.title}: ${rows.length} try-ons, ${sc.depositors} depositors`);
  }
  return campaign;
}

// Sample models (consenting adults) + pre-generated try-ons, for the live demo only.
async function seedModels(campaign, designs) {
  for (const model of manifest.models) {
    const photo = await sharp(await readFile(path.join(baseDir, model.image)))
      .rotate()
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    const hash = sha256(photo);
    const photoPath = `demo/${hash}.jpg`;
    must(await db.storage.from("shopper-photos").upload(photoPath, photo, { contentType: "image/jpeg", upsert: true }));
    const shopper = must(
      await db.from("shoppers").insert({ campaign_id: campaign.id, session_token_hash: sha256(token()), name: model.name }).select().single(),
    );
    must(await db.from("consents").insert({ shopper_id: shopper.id, consent_text_version: "demo-model-release" /* DEMO_MODEL_RELEASE in src/lib/consent.ts */, age_confirmed: true }));
    const photoRow = must(await db.from("photos").insert({ shopper_id: shopper.id, storage_path: photoPath, sha256: hash }).select().single());
    for (const d of designs) {
      const started = Date.now();
      let resultBuf;
      if (mock) {
        resultBuf = Buffer.from(await must(await db.storage.from("garments").download(d.garment_image_path)).arrayBuffer());
      } else {
        const r = await clothsy.tryons.run({
          person: { url: await signed("shopper-photos", photoPath) },
          garment: { url: await signed("garments", d.garment_image_path) },
          title: d.title,
          consent: true,
        });
        resultBuf = Buffer.from(await (await fetch(r.resultUrl)).arrayBuffer());
      }
      const resultPath = `${photoRow.id}/${d.id}.webp`;
      must(await db.storage.from("tryon-results").upload(resultPath, await watermark(resultBuf), { contentType: "image/webp", upsert: true }));
      const t = must(
        await db
          .from("tryons")
          .insert({ photo_id: photoRow.id, photo_hash: hash, design_id: d.id, status: "done", result_path: resultPath, latency_ms: Date.now() - started, finished_at: new Date().toISOString() })
          .select()
          .single(),
      );
      if (!mock) await db.from("credit_ledger").insert({ tryon_id: t.id, credits: 1, reason: "seed.demo" });
      console.log(`  ✓ ${model.name} × ${d.title}`);
    }
  }
}

await seedCampaign({ slug: "demo", title: manifest.title, status: "live", publishedDaysAgo: 10, closesInDays: 20, scenarios: LIVE, withModels: true });
await seedCampaign({
  slug: "demo-closed",
  title: manifest.closedTitle ?? "November Ankara drop",
  status: "closed",
  publishedDaysAgo: 40,
  closesInDays: -10,
  scenarios: CLOSED,
  withModels: false,
});

console.log(`\nSample campaigns ready: ${process.env.NEXT_PUBLIC_APP_URL ?? ""}/c/demo (live) and /c/demo-closed (closed). ${mock ? "Mock" : "Clothsy"} try-ons for models.`);
