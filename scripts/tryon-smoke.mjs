#!/usr/bin/env node
// Smoke test for the real try-on path. Spends 1 Clothsy credit per run (at most 2).
//
//   node --env-file=.env.local scripts/tryon-smoke.mjs [--person scripts/demo-assets/person.jpg]
//        [--garment scripts/demo-assets/garments/kaftan.png] [--runs 1] [--dry-run]
//
// Runs the same input checks as the app first, so a bad photo costs nothing; then uploads both
// images (free), runs one try-on, verifies the result with verifyResult() and saves, under
// scripts/demo-assets/out/ (gitignored): the result exactly as received, and a side-by-side
// person | garment | result image. Prints the provider, latency and the verification report.
// --dry-run stops after the input checks: nothing is sent to Clothsy.
//
// Needs Node 22.18+ (it imports src/lib/tryon/checks.ts directly). Never prints the API key.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { Clothsy } from "clothsy-ai";
import {
  THRESHOLDS,
  checkFile,
  checkGarmentPhoto,
  checkNotSameImage,
  checkShopperPhoto,
  verifyResult,
} from "../src/lib/tryon/checks.ts";

const MAX_RUNS = 2;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values: args } = parseArgs({
  options: {
    person: { type: "string", default: "scripts/demo-assets/person.jpg" },
    garment: { type: "string", default: "scripts/demo-assets/garments/kaftan.png" },
    runs: { type: "string", default: "1" },
    "dry-run": { type: "boolean", default: false },
  },
});
const runs = Number(args.runs);
if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS) fail(`--runs must be 1 or ${MAX_RUNS} (each run spends 1 credit).`);

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}
const read = (p) => {
  try {
    return readFileSync(resolve(root, p));
  } catch {
    return fail(`Can't read ${p}. Put a test photo there or pass --person / --garment.`);
  }
};
const showFailures = (label, r) => {
  const line = r.failures.length ? r.failures.map((f) => `${f.severity === "block" ? "✖" : "!"} ${f.code}: ${f.message}`).join("\n    ") : "✔ passed";
  console.log(`  ${label.padEnd(16)} ${line}`);
  console.log(`  ${"".padEnd(16)} ${JSON.stringify(r.metrics)}`);
};

// 1. Prepare both images exactly as the app does (lib/images.ts normalisePhoto / normaliseGarment).
const person = await sharp(read(args.person)).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
const garment = await sharp(read(args.garment)).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();

// 2. Input checks: nothing is sent if one blocks.
console.log("Input checks");
const checks = [
  ["person file", await checkFile(person, "person")],
  ["person photo", await checkShopperPhoto(person)],
  ["garment file", await checkFile(garment, "garment")],
  ["garment photo", await checkGarmentPhoto(garment)],
  ["same image", await checkNotSameImage(person, garment)],
];
for (const [label, r] of checks) showFailures(label, r);
console.log("  (The one-person / shoulders-and-hips check runs in the browser; it isn't repeated here.)");
if (checks.some(([, r]) => !r.ok)) fail("An input check failed: nothing was sent to Clothsy, no credit spent.");
if (args["dry-run"]) {
  console.log("\nDry run: stopping before anything is sent to Clothsy.");
  process.exit(0);
}

// 3. The real provider. The mock can't be smoke-tested against itself.
const key = process.env.CLOTHSY_API_KEY ?? "";
if (!key.startsWith("clothsy_")) fail("CLOTHSY_API_KEY is missing or doesn't start with clothsy_. Run with --env-file=.env.local.");
const clothsy = new Clothsy({ apiKey: key, timeoutMs: 30_000 });
const before = await clothsy.account.credits();
console.log(`\nProvider: Clothsy (real) · credits before: ${before} · runs: ${runs}`);
if (typeof before === "number" && before < runs) fail("Not enough Clothsy credits.");

const out = join(root, "scripts/demo-assets/out");
mkdirSync(out, { recursive: true });
const [personUp, garmentUp] = await Promise.all([
  clothsy.images.upload(new Uint8Array(person), { contentType: "image/jpeg", filename: "person.jpg" }),
  clothsy.images.upload(new Uint8Array(garment), { contentType: "image/jpeg", filename: "garment.jpg" }),
]);
console.log(`Uploaded: person ${personUp.id}, garment ${garmentUp.id} (free, kept 24 h)`);

for (let run = 1; run <= runs; run++) {
  const started = Date.now();
  const request = {
    person: { imageId: personUp.id },
    garment: { imageId: garmentUp.id },
    title: "PreWear smoke test",
    consent: true,
    idempotencyKey: `smoke-${started}-${run}`,
  };
  console.log(`\nRun ${run}: request ${JSON.stringify(request)}`);
  let done;
  try {
    const created = await clothsy.tryons.create(request);
    done = await clothsy.tryons.waitFor(created.id, { onStatus: (t) => process.stdout.write(`  ${t.status}…\r`) });
  } catch (error) {
    console.log(`  ✖ ${error?.code ?? "ERROR"}: ${error?.message} (failed try-ons are refunded)`);
    continue;
  }
  const latency = Date.now() - started;
  console.log(`  response: ${JSON.stringify({ id: done.id, status: done.status, message: done.message ?? null, resultUrl: "(public for 24 h, not printed)" })}`);

  // 4. Verify the bytes exactly as received, and keep them as received (the AI label lives in the XMP).
  const res = await fetch(done.resultUrl);
  if (!res.ok) fail(`Couldn't download the result: HTTP ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  const report = await verifyResult(raw, { garment, person });
  const ext = report.format === "jpeg" ? "jpg" : (report.format ?? "bin");
  const resultFile = join(out, `result-${run}.${ext}`);
  writeFileSync(resultFile, raw);

  const tile = (buf) => sharp(buf).resize({ height: 640, width: 480, fit: "contain", background: "#ffffff" }).toBuffer();
  const tiles = await Promise.all([tile(person), tile(garment), tile(raw)]);
  const compareFile = join(out, `compare-${run}.jpg`);
  await sharp({ create: { width: 480 * 3 + 32, height: 640, channels: 3, background: "#ffffff" } })
    .composite(tiles.map((input, i) => ({ input, left: i * (480 + 16), top: 0 })))
    .jpeg({ quality: 85 })
    .toFile(compareFile);

  console.log(`  latency: ${(latency / 1000).toFixed(1)} s (create → success)`);
  console.log(`  verification: ${report.ok ? "✔ PASSED" : `✖ SUSPECT (${report.reasons.join(", ")})`}`);
  console.log(`  ${JSON.stringify(report)}`);
  console.log(`  thresholds: result counts as "the same" at dHash ≤ ${THRESHOLDS.resultSameDistance}; blank below σ ${THRESHOLDS.resultMinStdev}`);
  console.log(`  saved: ${resultFile}\n         ${compareFile}`);
}

console.log(`\nCredits after: ${await clothsy.account.credits()} (was ${before})`);
