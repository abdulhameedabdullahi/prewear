#!/usr/bin/env node
/**
 * How well do our try-on checks tell good results from bad ones? Re-scores a folder of labelled
 * cases with the same code the server runs (src/lib/tryon/checks.ts and fidelity.ts). Makes no
 * API calls and spends no credits.
 *
 *   node scripts/eval-fidelity.mjs [dir]
 *       Score every case in dir (default scripts/eval-cases) and write dir/report.md and
 *       dir/gallery.html.
 *
 *   node --env-file=.env.local scripts/eval-fidelity.mjs --export [dir] [--limit 30]
 *       Copy the latest real try-ons (person photo, garment, result, landmarks, latency) from
 *       Supabase into dir, one folder each, labelled "unlabelled". Open gallery.html, then set
 *       "label" to "good" or "bad" and "category" in each case.json, and score again.
 *
 * A case is a folder holding person.*, garment.* and result.* (JPEG, PNG or WebP) and a
 * case.json:
 *   { "label": "good" | "bad", "category": "print" | "plain" | "dark-skin" | ...,
 *     "latencyMs": 21000,           optional: submitted → shown, for the median
 *     "personPose": [33 points],    optional: the shopper photo's landmarks (colour box, silhouette)
 *     "resultPose": [33 points],    optional: the result's landmarks (silhouette)
 *     "aiLabelFound": true,         optional: from the original bytes (our stored copies lose it)
 *     "note": "..." }
 *
 * The case folder holds real shopper photos: it is gitignored. Delete it when you're done.
 */
import { mkdir, readdir, readFile, writeFile, stat } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { verifyResult } from "../src/lib/tryon/checks.ts";
import { decide, FIDELITY, silhouetteDrift, silhouetteOf } from "../src/lib/tryon/fidelity.ts";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--limit"));
const dir = resolve(positional[0] ?? "scripts/eval-cases");

if (flag("--export")) await exportCases(dir, Number(opt("--limit", "30")));
else await score(dir);

// ---------------------------------------------------------------- scoring

async function findImage(caseDir, base) {
  for (const ext of ["jpg", "jpeg", "png", "webp"]) {
    const p = join(caseDir, `${base}.${ext}`);
    if (await stat(p).then(() => true, () => false)) return p;
  }
  return null;
}

async function score(root) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const cases = [];
  for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const caseDir = join(root, e.name);
    const meta = JSON.parse(await readFile(join(caseDir, "case.json"), "utf8").catch(() => "{}"));
    const [person, garment, result] = await Promise.all(["person", "garment", "result"].map((b) => findImage(caseDir, b)));
    if (!result) {
      console.warn(`skip ${e.name}: no result image`);
      continue;
    }
    const report = await verifyResult(await readFile(result), {
      person: person ? await readFile(person) : undefined,
      garment: garment ? await readFile(garment) : undefined,
      personPose: meta.personPose ?? null,
    });
    let flags = [...report.reasons];
    // Our stored results are re-encoded copies without Clothsy's XMP: use the label as received.
    if (typeof meta.aiLabelFound === "boolean") {
      flags = flags.filter((f) => f !== "NO_AI_LABEL");
      if (!meta.aiLabelFound) flags.push("NO_AI_LABEL");
    }
    const before = silhouetteOf(meta.personPose);
    const after = silhouetteOf(meta.resultPose);
    const silhouette = before && after ? silhouetteDrift(before, after) : null;
    if (silhouette && silhouette.drift > FIDELITY.maxSilhouetteDrift) flags.push("SILHOUETTE_DRIFT");
    if (meta.resultPose === null || meta.personFound === false) flags.push("NO_PERSON_IN_RESULT");
    const decision = decide(flags);
    cases.push({
      name: e.name,
      label: meta.label ?? "unlabelled",
      category: meta.category ?? "uncategorised",
      note: meta.note ?? "",
      latencyMs: meta.latencyMs ?? null,
      files: { person, garment, result },
      shown: !decision.hide,
      flags,
      deltaE: report.colour?.meanDeltaE ?? null,
      box: report.colour?.box ?? null,
      drift: silhouette?.drift ?? null,
      distanceToGarment: report.distanceToGarment,
      distanceToPerson: report.distanceToPerson,
    });
  }
  if (!cases.length) {
    console.log(`No cases in ${root}. Export some with --export, or add folders by hand (see the top of this file).`);
    return;
  }

  const labelled = cases.filter((c) => c.label === "good" || c.label === "bad");
  const falseAccepts = labelled.filter((c) => c.label === "bad" && c.shown);
  const falseRejects = labelled.filter((c) => c.label === "good" && !c.shown);
  const byCategory = new Map();
  for (const c of labelled) {
    const row = byCategory.get(c.category) ?? { n: 0, pass: 0, falseAccepts: 0, falseRejects: 0 };
    row.n++;
    const right = (c.label === "good") === c.shown;
    if (right) row.pass++;
    if (c.label === "bad" && c.shown) row.falseAccepts++;
    if (c.label === "good" && !c.shown) row.falseRejects++;
    byCategory.set(c.category, row);
  }
  const latencies = cases.map((c) => c.latencyMs).filter((n) => typeof n === "number").sort((a, b) => a - b);
  const median = latencies.length ? latencies[Math.floor((latencies.length - 1) / 2)] : null;

  const md = [
    `# Try-on fidelity eval`,
    ``,
    `${cases.length} cases, ${labelled.length} labelled. Scored ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC with the`,
    `server's own checks. Limits: colour ΔE2000 > ${FIDELITY.maxColourDeltaE}, silhouette drift > ${FIDELITY.maxSilhouetteDrift * 100}%,`,
    `hidden with ${FIDELITY.softFlagsToHide}+ soft flags or any hard one.`,
    ``,
    `| | |`,
    `|---|---|`,
    `| Correct | ${labelled.length - falseAccepts.length - falseRejects.length} of ${labelled.length} |`,
    `| False accepts (bad result shown) | ${falseAccepts.length} |`,
    `| False rejects (good result hidden) | ${falseRejects.length} |`,
    `| Median latency, submitted → shown | ${median == null ? "–" : `${(median / 1000).toFixed(1)} s`} (${latencies.length} cases with timings) |`,
    ``,
    `## By category`,
    ``,
    `| Category | Cases | Pass | Fail | False accepts | False rejects |`,
    `|---|---|---|---|---|---|`,
    ...[...byCategory].map(([k, r]) => `| ${k} | ${r.n} | ${r.pass} | ${r.n - r.pass} | ${r.falseAccepts} | ${r.falseRejects} |`),
    ``,
    `## Every case`,
    ``,
    `| Case | Label | Category | Shown | Flags | ΔE | Drift |`,
    `|---|---|---|---|---|---|---|`,
    ...cases.map(
      (c) =>
        `| ${c.name} | ${c.label} | ${c.category} | ${c.shown ? "yes" : "**hidden**"} | ${c.flags.join(", ") || "–"} | ${c.deltaE ?? "–"}${c.box ? ` (${c.box})` : ""} | ${c.drift == null ? "–" : `${Math.round(c.drift * 100)}%`} |`,
    ),
    ``,
  ].join("\n");
  await writeFile(join(root, "report.md"), md);

  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
  const img = (p, alt) => (p ? `<figure><img src="${esc(relative(root, p).replaceAll("\\", "/"))}" alt="${alt}"><figcaption>${alt}</figcaption></figure>` : "");
  const verdictOf = (c) =>
    c.label === "unlabelled" ? "unlabelled" : (c.label === "good") === c.shown ? "right" : c.shown ? "false accept" : "false reject";
  const html = `<!doctype html><meta charset="utf-8"><title>Try-on fidelity eval</title>
<style>
  body{font:14px/1.5 system-ui,sans-serif;margin:24px;color:#1d1b18;background:#faf8f4}
  .case{background:#fff;border:1px solid #e3ddd3;border-radius:10px;padding:14px;margin:0 0 16px}
  .imgs{display:flex;gap:10px;flex-wrap:wrap}
  figure{margin:0} img{height:240px;border-radius:6px;background:#eee} figcaption{font-size:12px;color:#6f675c}
  .tag{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;margin-right:6px;background:#eee}
  .right{background:#dcefe0} .false{background:#f7d9d4} .unlabelled{background:#eee}
  code{font-size:12px}
</style>
<h1>Try-on fidelity eval</h1>
<p>${cases.length} cases. ${falseAccepts.length} false accepts, ${falseRejects.length} false rejects. See report.md for the tables.</p>
${cases
  .map((c) => {
    const v = verdictOf(c);
    return `<section class="case"><h3>${esc(c.name)}</h3>
<p><span class="tag ${v.startsWith("false") ? "false" : v}">${v}</span><span class="tag">${esc(c.label)}</span><span class="tag">${esc(c.category)}</span>
<span class="tag">${c.shown ? "shown" : "hidden"}</span> flags: <code>${esc(c.flags.join(", ") || "none")}</code> · ΔE ${c.deltaE ?? "–"} · drift ${c.drift == null ? "–" : `${Math.round(c.drift * 100)}%`}${c.note ? ` · ${esc(c.note)}` : ""}</p>
<div class="imgs">${img(c.files.person, "person")}${img(c.files.garment, "garment")}${img(c.files.result, "result")}</div></section>`;
  })
  .join("\n")}`;
  await writeFile(join(root, "gallery.html"), html);

  console.log(md);
  console.log(`\nWrote ${join(root, "report.md")} and ${join(root, "gallery.html")}`);
}

// ---------------------------------------------------------------- export from Supabase

async function exportCases(root, limit) {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Run with --env-file=.env.local (needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).");
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await db
    .from("tryons")
    .select("id, status, clothsy_id, result_path, checks, timings, latency_ms, created_at, photos!inner(storage_path, pose, deleted_at), designs!inner(title, garment_image_path)")
    .in("status", ["done", "suspect"])
    .not("clothsy_id", "like", "mock_%")
    .not("result_path", "is", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = (data ?? []).filter((r) => !r.photos.storage_path.startsWith("demo/"));
  await mkdir(root, { recursive: true });
  let n = 0;
  for (const r of rows) {
    if (r.photos.deleted_at) {
      console.warn(`skip ${r.id}: the shopper photo was deleted`);
      continue;
    }
    const caseDir = join(root, `${r.created_at.slice(0, 10)}-${r.id.slice(0, 8)}`);
    await mkdir(caseDir, { recursive: true });
    const save = async (bucket, path, base) => {
      const { data: blob, error: e } = await db.storage.from(bucket).download(path);
      if (e || !blob) return console.warn(`  ${base}: ${e?.message ?? "missing"}`);
      const ext = path.split(".").pop();
      await writeFile(join(caseDir, `${base}.${ext}`), Buffer.from(await blob.arrayBuffer()));
    };
    await Promise.all([
      save("photos", r.photos.storage_path, "person"),
      save("garments", r.designs.garment_image_path, "garment"),
      save("results", r.result_path, "result"),
    ]);
    const t = r.timings ?? {};
    const existing = JSON.parse(await readFile(join(caseDir, "case.json"), "utf8").catch(() => "{}"));
    await writeFile(
      join(caseDir, "case.json"),
      JSON.stringify(
        {
          label: existing.label ?? "unlabelled",
          category: existing.category ?? "uncategorised",
          note: existing.note ?? `${r.designs.title}; shown to the shopper as ${r.status}`,
          latencyMs: t.submitted && t.shown ? t.shown - t.submitted : r.latency_ms,
          personPose: r.photos.pose ?? undefined,
          resultPose: r.checks?.browser ? (r.checks.browser.landmarks ?? null) : undefined,
          personFound: r.checks?.browser?.personFound,
          aiLabelFound: r.checks?.result?.aiLabel?.found,
        },
        null,
        2,
      ),
    );
    n++;
  }
  console.log(`Exported ${n} real try-ons to ${root}. Label each case.json ("good" or "bad", and a category), then run:\n  node scripts/eval-fidelity.mjs ${relative(process.cwd(), root) || "."}`);
}
