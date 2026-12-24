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

// 2. Fresh demo campaign. Deleting the old one cascades its rows but not its storage files,
// so remove visitor photos, try-on results and garment images first.
const old = must(await db.from("campaigns").select("id, designer_id").eq("slug", "demo").maybeSingle());
if (old) {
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
  const shopperIds = must(await db.from("shoppers").select("id").eq("campaign_id", old.id)).map((s) => s.id);
  const photos = await inChunks(shopperIds, (ids) => db.from("photos").select("id, storage_path").in("shopper_id", ids));
  const results = await inChunks(
    photos.map((p) => p.id),
    (ids) => db.from("tryons").select("result_path").in("photo_id", ids).not("result_path", "is", null),
  );
  const garments = must(await db.storage.from("garments").list(`${old.designer_id}/${old.id}`, { limit: 1000 }));
  const n = {
    photos: await removeAll("shopper-photos", photos.map((p) => p.storage_path)),
    results: await removeAll("tryon-results", results.map((r) => r.result_path)),
    garments: await removeAll("garments", garments.map((f) => `${old.designer_id}/${old.id}/${f.name}`)),
  };
  console.log(`Removed the previous demo's files: ${n.photos} photos, ${n.results} previews, ${n.garments} garment images`);
}
await db.from("campaigns").delete().eq("slug", "demo");
const campaign = must(
  await db
    .from("campaigns")
    .insert({
      designer_id: userId,
      slug: "demo",
      title: manifest.title,
      brand_name: manifest.brand,
      status: "live",
      closes_at: new Date(Date.now() + 60 * 864e5).toISOString(),
      deposit_pct: 20,
      tryon_cap: manifest.liveTryonCap ?? 20,
      is_demo: true,
    })
    .select()
    .single(),
);

// 3. Designs
const designs = [];
for (const [i, g] of manifest.garments.entries()) {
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
          garment_image_path: p,
          colourways: g.colourways ?? [],
          sizes: g.sizes ?? ["S", "M", "L", "XL", "XXL"],
          allows_custom: g.allowsCustom ?? true,
          threshold: g.threshold ?? 10,
        })
        .select()
        .single(),
    ),
  );
}

// 4. Sample models (consenting adults) + pre-generated try-ons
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
    await db
      .from("shoppers")
      .insert({ campaign_id: campaign.id, session_token_hash: sha256(token()), name: model.name })
      .select()
      .single(),
  );
  must(await db.from("consents").insert({ shopper_id: shopper.id, consent_text_version: "demo-model-release" /* DEMO_MODEL_RELEASE in src/lib/consent.ts */, age_confirmed: true }));
  const photoRow = must(
    await db.from("photos").insert({ shopper_id: shopper.id, storage_path: photoPath, sha256: hash }).select().single(),
  );

  for (const d of designs) {
    const started = Date.now();
    let resultBuf;
    if (mock) {
      resultBuf = must(await db.storage.from("garments").download(d.garment_image_path));
      resultBuf = Buffer.from(await resultBuf.arrayBuffer());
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
        .insert({
          photo_id: photoRow.id,
          photo_hash: hash,
          design_id: d.id,
          status: "done",
          result_path: resultPath,
          latency_ms: Date.now() - started,
          finished_at: new Date().toISOString(),
        })
        .select()
        .single(),
    );
    if (!mock) await db.from("credit_ledger").insert({ tryon_id: t.id, credits: 1, reason: "seed.demo" });
    console.log(`  ✓ ${model.name} × ${d.title}`);
  }
}

// 5. Sample demand (fictional shoppers, no photos), written out exactly rather than drawn at
// random, so the dashboard shows one design of each verdict: the 1st garment MAKE, the 2nd
// CHANGE, the 3rd DROP (judged on the demo's closing day; see Report.verdictsAsOf). Each entry is
// [before answer from the sample photo, after answer from the try-on, how many shoppers]; a null
// before = skipped. The dashboard labels every number from these shoppers "Sample data".
const SCENARIOS = [
  {
    // MAKE: 12 deposits ≥ threshold 10. Try-on effect: 9 of 29 moved up, 1 down.
    deposits: 12,
    answers: [
      ["yes", "buy", 6], ["maybe", "buy", 6], ["no", "buy", 3], [null, "buy", 1],
      ["maybe", "maybe", 5], ["yes", "maybe", 1], [null, "maybe", 2],
      ["no", "no", 8], [null, "no", 2],
    ],
  },
  {
    // CHANGE: 13 maybes, only 4 buys and 3 deposits. Try-on effect: 2 up, 4 down.
    deposits: 3,
    answers: [
      ["yes", "buy", 2], ["maybe", "buy", 2],
      ["maybe", "maybe", 7], ["yes", "maybe", 3], ["no", "maybe", 2], [null, "maybe", 1],
      ["no", "no", 10], ["yes", "no", 1], ["maybe", "no", 2],
    ],
  },
  {
    // DROP: 1 deposit < 30% of threshold 8; 2 of 25 (8%) would buy. Try-on effect: 1 up, 2 down.
    deposits: 1,
    answers: [
      ["yes", "buy", 1], ["no", "buy", 1],
      ["maybe", "maybe", 2], ["yes", "maybe", 1], [null, "maybe", 1],
      ["no", "no", 15], ["maybe", "no", 3], ["yes", "no", 1],
    ],
  },
];
const SIZES = ["M", "M", "M", "L", "S", "XL", "L", "M"];
// Enough shoppers that the busiest design's audience doesn't cover everyone.
const sampleCount = Math.max(manifest.sampleShoppers ?? 40, ...SCENARIOS.map((sc) => sc.answers.reduce((n, a) => n + a[2], 0) + 6));
const day = 864e5;
const sampleShoppers = [];
for (let i = 0; i < sampleCount; i++) {
  const s = must(
    await db
      .from("shoppers")
      .insert({ campaign_id: campaign.id, session_token_hash: sha256(token()), name: `Sample shopper ${i + 1}`, phone: "+234 800 000 0000" })
      .select()
      .single(),
  );
  await db.from("link_opens").insert({ campaign_id: campaign.id });
  sampleShoppers.push(s);
}
await db.from("link_opens").insert(Array.from({ length: Math.round(sampleCount / 2) }, () => ({ campaign_id: campaign.id })));

// A sample shopper who "tried on" a design gets a photo record with no file (deleted_at set,
// nothing stored) and a finished try-on without a result, so "tried on" counts them.
const photoOf = new Map();
async function samplePhoto(s, when) {
  if (!photoOf.has(s.id)) {
    const hash = sha256(`sample-${s.id}`);
    const row = must(
      await db
        .from("photos")
        .insert({ shopper_id: s.id, storage_path: `demo/sample-none/${s.id}.jpg`, sha256: hash, created_at: when, deleted_at: when })
        .select()
        .single(),
    );
    photoOf.set(s.id, row);
  }
  return photoOf.get(s.id);
}

for (const [j, d] of designs.entries()) {
  const sc = SCENARIOS[j];
  if (!sc) continue;
  const rows = sc.answers.flatMap(([before, after, n]) => Array.from({ length: n }, () => ({ before, after })));
  // Rotate which shoppers tried which design, so the designs' audiences overlap but differ.
  const offset = j * 5;
  let deposits = sc.deposits;
  for (const [k, r] of rows.entries()) {
    const s = sampleShoppers[(k + offset) % sampleShoppers.length];
    const when = new Date(Date.now() - (3 - (k % 3)) * day + k * 60_000).toISOString();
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
    const colour = d.colourways.length ? d.colourways[k % 4 === 3 ? 1 % d.colourways.length : 0] : null;
    const size = SIZES[k % SIZES.length];
    must(
      await db.from("reactions").insert({
        shopper_id: s.id,
        design_id: d.id,
        before_choice: r.before,
        before_at: when,
        choice: r.after,
        updated_at: when,
      }),
    );
    if (r.after === "buy" && deposits > 0) {
      deposits--;
      must(
        await db.from("preorders").insert({
          shopper_id: s.id,
          design_id: d.id,
          amount_ngn: Math.round((d.price_ngn * campaign.deposit_pct) / 100),
          colour,
          size,
          paystack_reference: `demo_${token().slice(0, 12)}`,
          status: "paid",
          paid_at: when,
        }),
      );
    }
  }
  console.log(`  ✓ sample demand for ${d.title}: ${rows.length} try-ons, ${sc.deposits} deposits`);
}

console.log(`\nDemo campaign ready at ${process.env.NEXT_PUBLIC_APP_URL ?? ""}/c/demo (${mock ? "mock" : "Clothsy"} try-ons)`);
