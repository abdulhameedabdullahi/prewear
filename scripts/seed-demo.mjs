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

// 5. Sample demand so the dashboard tells a story (fictional shoppers, no photos).
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const weights = manifest.garments.map((g) => g.demand ?? 0.3);
for (let i = 0; i < (manifest.sampleShoppers ?? 30); i++) {
  const s = must(
    await db
      .from("shoppers")
      .insert({ campaign_id: campaign.id, session_token_hash: sha256(token()), name: `Sample shopper ${i + 1}`, phone: "+234 800 000 0000" })
      .select()
      .single(),
  );
  await db.from("link_opens").insert({ campaign_id: campaign.id });
  for (const [j, d] of designs.entries()) {
    const r = Math.random();
    const choice = r < weights[j] ? "buy" : r < weights[j] + 0.25 ? "maybe" : "no";
    const colour = d.colourways.length ? pick(d.colourways) : null;
    const size = pick(["M", "M", "L", "S", "XL"]);
    await db.from("reactions").insert({ shopper_id: s.id, design_id: d.id, choice, colour, size });
    if (choice === "buy" && Math.random() < 0.6) {
      await db.from("preorders").insert({
        shopper_id: s.id,
        design_id: d.id,
        amount_ngn: Math.round((d.price_ngn * campaign.deposit_pct) / 100),
        colour,
        size,
        paystack_reference: `demo_${token().slice(0, 12)}`,
        status: "paid",
        paid_at: new Date().toISOString(),
      });
    }
  }
}

console.log(`\nDemo campaign ready at ${process.env.NEXT_PUBLIC_APP_URL ?? ""}/c/demo (${mock ? "mock" : "Clothsy"} try-ons)`);
