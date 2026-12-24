// Unit tests for the try-on checks. Every fixture is generated here with sharp: no real photos,
// no network, no credits. Run with `npm test`.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FIDELITY } from "./fidelity.ts";
import sharp from "sharp";
import {
  THRESHOLDS,
  checkFile,
  checkGarmentPhoto,
  checkNotSameImage,
  checkShopperPhoto,
  checkTryonInputs,
  dHash,
  hamming,
  readAiLabel,
  sniffType,
  verifyResult,
  relativeSharpness,
  type CheckResult,
} from "./checks.ts";

// ---------------------------------------------------------------- fixtures

type RGB = { r: number; g: number; b: number };

const solid = (width: number, height: number, background: RGB, format: "jpeg" | "png" = "jpeg") =>
  sharp({ create: { width, height, channels: 3, background } })[format]().toBuffer();

/** A detailed, sharp "photo": a checkerboard with coloured blocks (lots of edges). */
async function detailed(width: number, height: number, seed = 1, format: "jpeg" | "png" = "jpeg") {
  const cell = 24;
  const rects: string[] = [];
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      const v = (x / cell + y / cell + seed) % 2 ? 40 : 210;
      const tint = ((x * 7 + y * 13 + seed * 31) % 90) - 45;
      rects.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="rgb(${v + tint / 2},${v},${v - tint / 2})"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects.join("")}</svg>`;
  return sharp(Buffer.from(svg))[format]().toBuffer();
}

/** A fake "person": a figure (head, torso, legs) in front of a horizon-split background. */
async function person(width = 600, height = 900, outfit = { top: "#d0d0d0", legs: "#202a44" }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height * 0.6}" fill="#8fb3d9"/>
    <rect y="${height * 0.6}" width="${width}" height="${height * 0.4}" fill="#6b5b45"/>
    <circle cx="${width / 2}" cy="${height * 0.18}" r="${width * 0.09}" fill="#7a4a2a"/>
    <rect x="${width * 0.36}" y="${height * 0.27}" width="${width * 0.28}" height="${height * 0.33}" fill="${outfit.top}"/>
    <rect x="${width * 0.38}" y="${height * 0.6}" width="${width * 0.1}" height="${height * 0.32}" fill="${outfit.legs}"/>
    <rect x="${width * 0.52}" y="${height * 0.6}" width="${width * 0.1}" height="${height * 0.32}" fill="${outfit.legs}"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/** A fake garment on a plain light background; `scale` is roughly how much of the frame it fills. */
async function garment({ width = 800, height = 1000, scale = 0.7, background = "#f4f1ec" } = {}) {
  const gw = width * scale;
  const gh = height * scale;
  const x = (width - gw) / 2;
  const y = (height - gh) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="${background}"/>
    <path d="M${x + gw * 0.3},${y} L${x + gw * 0.7},${y} L${x + gw},${y + gh * 0.25} L${x + gw * 0.82},${y + gh * 0.35}
             L${x + gw * 0.8},${y + gh} L${x + gw * 0.2},${y + gh} L${x + gw * 0.18},${y + gh * 0.35} L${x},${y + gh * 0.25} Z"
          fill="#b5452b"/>
    <path d="M${x + gw * 0.3},${y + gh * 0.5} L${x + gw * 0.7},${y + gh * 0.5}" stroke="#e8b04a" stroke-width="18"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

const codes = (r: CheckResult) => r.failures.map((f) => f.code);
const XMP_LABEL = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
    Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia"/>
</rdf:RDF></x:xmpmeta>`;

// ---------------------------------------------------------------- file

describe("sniffType", () => {
  it("reads the signature, not the name", async () => {
    assert.equal(sniffType(await solid(10, 10, { r: 1, g: 2, b: 3 }, "jpeg")), "image/jpeg");
    assert.equal(sniffType(await solid(10, 10, { r: 1, g: 2, b: 3 }, "png")), "image/png");
    assert.equal(sniffType(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).webp().toBuffer()), null);
    assert.equal(sniffType(Buffer.from("GIF89a not really")), null);
  });
});

describe("checkFile", () => {
  it("accepts a portrait JPEG and a square PNG", async () => {
    assert.deepEqual(codes(await checkFile(await detailed(600, 900), "person")), []);
    assert.deepEqual(codes(await checkFile(await detailed(600, 600, 1, "png"), "garment")), []);
  });

  it("refuses anything that isn't really a JPEG or PNG", async () => {
    const webp = await sharp({ create: { width: 600, height: 900, channels: 3, background: "#888" } }).webp().toBuffer();
    const r = await checkFile(webp, "person");
    assert.equal(r.ok, false);
    assert.deepEqual(codes(r), ["UNSUPPORTED_FILE"]);
    assert.match(r.failures[0].message, /JPEG or PNG/);
  });

  it("refuses files over 4 MB before decoding them", async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(THRESHOLDS.maxBytes)]);
    assert.deepEqual(codes(await checkFile(big, "person")), ["FILE_TOO_LARGE"]);
  });

  it("refuses a JPEG signature with nothing decodable behind it", async () => {
    assert.deepEqual(codes(await checkFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(100)]), "person")), ["UNREADABLE"]);
  });

  it("refuses images under 512 px on the short side", async () => {
    assert.deepEqual(codes(await checkFile(await detailed(511, 900), "person")), ["TOO_SMALL"]);
    assert.deepEqual(codes(await checkFile(await detailed(512, 900), "person")), []);
  });

  it("refuses landscape images, with advice for the right person", async () => {
    const shopper = await checkFile(await detailed(900, 600), "person");
    const designer = await checkFile(await detailed(900, 600), "garment");
    assert.deepEqual(codes(shopper), ["LANDSCAPE"]);
    assert.match(shopper.failures[0].message, /upright/);
    assert.match(designer.failures[0].message, /portrait/);
  });
});

// ---------------------------------------------------------------- shopper photo

describe("checkShopperPhoto", () => {
  it("passes a sharp, well-lit photo with no EXIF", async () => {
    const r = await checkShopperPhoto(await detailed(600, 900));
    assert.deepEqual(codes(r), []);
    assert.equal(r.metrics.exif, false);
  });

  it("refuses a dark photo", async () => {
    assert.ok(codes(await checkShopperPhoto(await solid(600, 900, { r: 15, g: 15, b: 20 }))).includes("TOO_DARK"));
  });

  it("asks for better light, not a steadier hand, when a photo is dark", async () => {
    const dark = await sharp(await detailed(600, 900)).linear(0.12, 0).jpeg().toBuffer();
    assert.deepEqual(codes(await checkShopperPhoto(dark)), ["TOO_DARK"]);
  });

  it("doesn't call a dark-skinned person in dark clothes, in good light, too dark", async () => {
    // Most of the frame dark (skin, hair, clothes), a bright wall behind: the average is low,
    // but the photo is well exposed. Judged on the whole frame, it passes.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900">
      <rect width="600" height="900" fill="#e8e4dc"/>
      <rect x="60" y="60" width="480" height="840" fill="#3a2418"/>
      <rect x="120" y="300" width="360" height="600" fill="#1c1c22"/></svg>`;
    const photo = await sharp(await detailed(600, 900))
      .composite([{ input: await sharp(Buffer.from(svg)).png().toBuffer(), blend: "multiply" }])
      .jpeg()
      .toBuffer();
    const r = await checkShopperPhoto(photo);
    assert.ok(Number(r.metrics.luminance) < 60, `mean ${r.metrics.luminance}`);
    assert.ok(!codes(r).includes("TOO_DARK"), JSON.stringify(r.metrics));
  });

  it("scores sharpness the same in dim light: dimness never reads as blur", async () => {
    const photo = await detailed(600, 900);
    const dim = await sharp(photo).linear(0.35, 0).jpeg().toBuffer();
    const [a, b] = [await relativeSharpness(photo), await relativeSharpness(dim)];
    assert.ok(Math.abs(a - b) / a < 0.25, `bright ${a}, dim ${b}`);
    assert.ok(!codes(await checkShopperPhoto(dim)).includes("BLURRY"));
  });

  it("refuses a washed-out photo", async () => {
    assert.ok(codes(await checkShopperPhoto(await solid(600, 900, { r: 250, g: 250, b: 250 }))).includes("TOO_BRIGHT"));
  });

  it("refuses a blurry photo but not the same photo sharp", async () => {
    const sharpPhoto = await detailed(600, 900);
    const blurred = await sharp(sharpPhoto).blur(8).jpeg().toBuffer();
    const a = await checkShopperPhoto(sharpPhoto);
    const b = await checkShopperPhoto(blurred);
    assert.ok(!codes(a).includes("BLURRY"), `sharp scored ${a.metrics.sharpness}`);
    assert.ok(codes(b).includes("BLURRY"), `blurred scored ${b.metrics.sharpness}`);
    assert.ok(Number(a.metrics.sharpness) > THRESHOLDS.minRelativeSharpness * 3);
  });

  it("refuses a photo that still carries EXIF data", async () => {
    const withExif = await sharp(await detailed(600, 900))
      .withExif({ IFD0: { Make: "TestPhone", Model: "GPS leak" } })
      .jpeg()
      .toBuffer();
    const r = await checkShopperPhoto(withExif);
    assert.deepEqual(codes(r), ["EXIF_PRESENT"]);
    assert.equal(r.metrics.exif, true);
  });

  it("each failure carries a plain-English message", async () => {
    const r = await checkShopperPhoto(await solid(600, 900, { r: 5, g: 5, b: 5 }));
    for (const f of r.failures) assert.ok(f.message.length > 20 && f.severity === "block", f.code);
  });
});

// ---------------------------------------------------------------- garment photo

describe("checkGarmentPhoto", () => {
  it("passes a garment that fills the frame on a plain background", async () => {
    const r = await checkGarmentPhoto(await garment({ scale: 0.8 }));
    assert.deepEqual(codes(r), []);
    assert.equal(r.metrics.plainBackground, true);
    assert.ok(Number(r.metrics.coverage) >= THRESHOLDS.garmentWarnCoverage);
  });

  it("refuses a tiny garment in a big empty frame", async () => {
    const r = await checkGarmentPhoto(await garment({ scale: 0.3 }));
    assert.equal(r.ok, false);
    assert.deepEqual(codes(r), ["GARMENT_TOO_SMALL"]);
    assert.match(r.failures[0].message, /Crop closer/);
  });

  it("adds a loosely cropped garment with a tip, without blocking it", async () => {
    const r = await checkGarmentPhoto(await garment({ scale: 0.65 }));
    assert.equal(r.ok, true);
    assert.deepEqual(codes(r), ["GARMENT_LOOSE_CROP"]);
    assert.equal(r.failures[0].severity, "warn");
    const coverage = Number(r.metrics.coverage);
    assert.ok(coverage >= THRESHOLDS.garmentBlockCoverage && coverage < THRESHOLDS.garmentWarnCoverage, `coverage ${coverage}`);
  });

  it("refuses a landscape garment photo", async () => {
    assert.ok(codes(await checkGarmentPhoto(await garment({ width: 1200, height: 800 }))).includes("GARMENT_NOT_PORTRAIT"));
  });

  it("only warns (doesn't block) on a busy background", async () => {
    const r = await checkGarmentPhoto(await detailed(800, 1000));
    assert.deepEqual(codes(r), ["GARMENT_BUSY_BACKGROUND"]);
    assert.equal(r.failures[0].severity, "warn");
    assert.equal(r.ok, true);
  });
});

// ---------------------------------------------------------------- same image

describe("dHash and checkNotSameImage", () => {
  it("puts a re-encoded copy within a few bits and different pictures far apart", async () => {
    const g = await garment();
    const copy = await sharp(g).jpeg({ quality: 60 }).toBuffer();
    assert.ok(hamming(await dHash(g), await dHash(copy)) <= THRESHOLDS.sameImageDistance);
    assert.ok(hamming(await dHash(g), await dHash(await person())) > THRESHOLDS.resultSameDistance);
  });

  it("refuses the garment uploaded as the shopper photo", async () => {
    const g = await garment();
    const r = await checkNotSameImage(await sharp(g).png().toBuffer(), g);
    assert.deepEqual(codes(r), ["SAME_IMAGE"]);
    assert.match(r.failures[0].message, /photo of yourself/);
  });

  it("accepts a real shopper photo", async () => {
    assert.deepEqual(codes(await checkNotSameImage(await person(), await garment())), []);
  });
});

describe("checkTryonInputs", () => {
  it("passes a person and a garment", async () => {
    const r = await checkTryonInputs(await person(), await garment());
    assert.equal(r.ok, true);
    assert.ok(Number(r.metrics.distanceToGarment) > THRESHOLDS.sameImageDistance);
  });

  it("stops before the provider when either file is wrong or they're the same", async () => {
    const g = await garment();
    assert.deepEqual(codes(await checkTryonInputs(g, g)), ["SAME_IMAGE"]);
    assert.deepEqual(codes(await checkTryonInputs(await person(900, 600), g)), ["LANDSCAPE"]);
    assert.deepEqual(codes(await checkTryonInputs(await person(), Buffer.from("nope"))), ["UNSUPPORTED_FILE"]);
  });
});

// ---------------------------------------------------------------- results

describe("verifyResult", () => {
  it("passes a real-looking result: the shopper, wearing the garment's colours, AI-labelled", async () => {
    const result = await sharp(await person(768, 1024, { top: "#b5452b", legs: "#b5452b" }))
      .withXmp(XMP_LABEL)
      .webp()
      .toBuffer();
    const r = await verifyResult(result, { garment: await garment(), person: await person() });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.reasons, []);
    assert.equal(r.format, "webp");
    assert.ok(r.colour!.meanDeltaE <= FIDELITY.maxColourDeltaE, `ΔE ${r.colour!.meanDeltaE}`);
    assert.equal(r.colour!.box, "fallback");
    assert.ok(r.distanceToGarment! > THRESHOLDS.resultSameDistance && r.distanceToPerson! > THRESHOLDS.resultSameDistance);
  });

  it("flags the wrong colour, but one soft flag alone doesn't hide the result", async () => {
    const blue = await sharp(await person(768, 1024, { top: "#2140a8", legs: "#2140a8" })).withXmp(XMP_LABEL).jpeg().toBuffer();
    const r = await verifyResult(blue, { garment: await garment(), person: await person() });
    assert.deepEqual(r.reasons, ["COLOUR_MISMATCH"]);
    assert.ok(r.colour!.meanDeltaE > FIDELITY.maxColourDeltaE, `ΔE ${r.colour!.meanDeltaE}`);
    assert.equal(r.ok, true);
  });

  it("hides a result with two soft flags: wrong colour and no AI label", async () => {
    const blue = await sharp(await person(768, 1024, { top: "#2140a8", legs: "#2140a8" })).jpeg().toBuffer();
    const r = await verifyResult(blue, { garment: await garment(), person: await person() });
    assert.deepEqual(r.reasons, ["COLOUR_MISMATCH", "NO_AI_LABEL"]);
    assert.equal(r.ok, false);
  });

  it("measures colour where the shopper's landmarks put the body", async () => {
    // Body on the left third of the frame: the fallback box (the middle) would miss it.
    const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    Object.assign(pose, {
      11: { x: 0.12, y: 0.25, visibility: 1 },
      12: { x: 0.28, y: 0.25, visibility: 1 },
      23: { x: 0.14, y: 0.55, visibility: 1 },
      24: { x: 0.26, y: 0.55, visibility: 1 },
    });
    const img = await sharp(
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900">
        <rect width="600" height="900" fill="#2140a8"/><rect x="60" y="200" width="120" height="420" fill="#b5452b"/></svg>`),
    )
      .withXmp(XMP_LABEL)
      .jpeg()
      .toBuffer();
    const withPose = await verifyResult(img, { garment: await garment(), personPose: pose });
    assert.equal(withPose.colour!.box, "pose");
    assert.ok(!withPose.reasons.includes("COLOUR_MISMATCH"), JSON.stringify(withPose.colour));
    const without = await verifyResult(img, { garment: await garment() });
    assert.ok(without.reasons.includes("COLOUR_MISMATCH"), JSON.stringify(without.colour));
  });

  it("flags a 'result' that is the garment image (what the mock returns)", async () => {
    const g = await garment();
    const r = await verifyResult(g, { garment: g, person: await person() });
    assert.equal(r.ok, false);
    assert.ok(r.reasons.includes("RESULT_EQUALS_GARMENT"));
    assert.equal(r.distanceToGarment, 0);
  });

  it("flags a lightly re-encoded copy of the garment too", async () => {
    const g = await garment();
    const copy = await sharp(g).resize(768).webp({ quality: 70 }).toBuffer();
    const r = await verifyResult(copy, { garment: g });
    assert.ok(r.reasons.includes("RESULT_EQUALS_GARMENT"));
    assert.equal(r.ok, false);
  });

  it("flags the shopper photo sent back unchanged", async () => {
    const p = await person();
    const r = await verifyResult(p, { garment: await garment(), person: p });
    assert.ok(r.reasons.includes("RESULT_EQUALS_PERSON"));
    assert.equal(r.ok, false);
  });

  it("doesn't flag the same person, pose and background in new clothes (a real try-on)", async () => {
    // A figure whose outfit fills about half the frame, as in a real full-body photo. The new
    // outfit has the same brightness but a different colour: invisible to dHash (greyscale), as
    // close as a copy, which is exactly how the first real try-ons were wrongly hidden.
    const dressed = (outfit: string) =>
      sharp(
        Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
          <rect width="600" height="800" fill="#c8c8c4"/>
          <circle cx="300" cy="110" r="60" fill="#5a3a24"/>
          <path d="M150,180 L450,180 L500,760 L100,760 Z" fill="${outfit}"/></svg>`),
      )
        .jpeg({ quality: 90 })
        .toBuffer();
    const before = await dressed("#d0d0d0"); // grey, luminance 208
    const after = await sharp(await dressed("#f0c8a0")).withXmp(XMP_LABEL).jpeg().toBuffer(); // peach, luminance 207
    const r = await verifyResult(after, { garment: await garment(), person: before });
    assert.ok(!r.reasons.includes("RESULT_EQUALS_PERSON"));
    assert.ok(r.distanceToPerson! <= THRESHOLDS.resultSameDistance, `dHash distance ${r.distanceToPerson}`);
    assert.ok(r.colourDiffToPerson! >= THRESHOLDS.resultMinColourDifference, `colour difference ${r.colourDiffToPerson}`);
    assert.equal(r.ok, true, JSON.stringify(r));
  });

  it("flags a blank image", async () => {
    const r = await verifyResult(await solid(768, 1024, { r: 128, g: 128, b: 128 }), { garment: await garment() });
    assert.ok(r.reasons.includes("BLANK_RESULT"));
    assert.equal(r.stdev, 0);
  });

  it("flags bytes that don't decode, and an image too small to be a try-on", async () => {
    assert.deepEqual((await verifyResult(Buffer.from("<html>error</html>"), {})).reasons, ["BLANK_RESULT"]);
    const tiny = await verifyResult(await detailed(200, 200), {});
    assert.ok(tiny.reasons.includes("BLANK_RESULT"));
    assert.equal(tiny.ok, false);
  });

  it("skips the comparisons it has no reference for", async () => {
    const r = await verifyResult(await detailed(768, 1024), {});
    assert.equal(r.distanceToGarment, null);
    assert.equal(r.distanceToPerson, null);
  });

  it("finds Clothsy's AI label in the XMP and reports when it's missing", async () => {
    const labelled = await sharp(await detailed(768, 1024)).withXmp(XMP_LABEL).jpeg().toBuffer();
    const a = await verifyResult(labelled, {});
    assert.equal(a.aiLabel.found, true);
    assert.match(a.aiLabel.digitalSourceType!, /compositeWithTrainedAlgorithmicMedia$/);
    assert.deepEqual((await verifyResult(await detailed(768, 1024), {})).aiLabel, { found: false, digitalSourceType: null });
  });

  it("a missing AI label alone doesn't hide a result", async () => {
    const r = await verifyResult(await person(768, 1024, { top: "#b5452b", legs: "#b5452b" }), { garment: await garment() });
    assert.equal(r.aiLabel.found, false);
    assert.deepEqual(r.reasons, ["NO_AI_LABEL"]);
    assert.equal(r.ok, true);
  });
});

describe("readAiLabel", () => {
  it("reads the element form of the property as well as the attribute form", () => {
    const xmp = Buffer.from("<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>");
    assert.equal(readAiLabel(Buffer.alloc(0), xmp).found, true);
    assert.equal(readAiLabel(Buffer.from("DigitalSourceType=\"digitalCapture\""), undefined).found, false);
  });
});
