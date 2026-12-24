import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hslToHex, nearestNamedColour, PALETTE, paletteColour, REFERENCE_COLOURS, wantedColours } from "./palette.ts";

describe("palette", () => {
  it("has the 12 named colours, each with a hex, all in the reference list", () => {
    assert.deepEqual(
      PALETTE.map((c) => c.name),
      ["Emerald", "Forest green", "Mustard", "Burnt orange", "Wine", "Royal blue", "Navy", "Sky blue", "Blush pink", "Ivory", "Black", "Gold"],
    );
    for (const c of PALETTE) {
      assert.match(c.hex, /^#[0-9a-f]{6}$/);
      assert.ok(REFERENCE_COLOURS.some((r) => r.name === c.name && r.hex === c.hex));
    }
    assert.ok(REFERENCE_COLOURS.length >= 28 && REFERENCE_COLOURS.length <= 34);
    assert.equal(new Set(REFERENCE_COLOURS.map((c) => c.name)).size, REFERENCE_COLOURS.length, "names are unique");
  });

  it("finds a palette colour by name, any case", () => {
    assert.equal(paletteColour("royal BLUE")?.hex, "#2a4fb5");
    assert.equal(paletteColour("Indigo"), null);
  });
});

describe("snapping a suggested colour to a named colour (ΔE2000)", () => {
  it("groups close shades under one name", () => {
    assert.equal(nearestNamedColour("#7a1f2b").name, "Wine");
    assert.equal(nearestNamedColour("#80222e").name, "Wine");
    assert.equal(nearestNamedColour("#1e2b50").name, "Navy");
    assert.equal(nearestNamedColour("#2fb0ae").name, "Turquoise");
  });

  it("every reference colour snaps to itself", () => {
    for (const c of REFERENCE_COLOURS) assert.equal(nearestNamedColour(c.hex).name, c.name);
  });

  it("tells near neighbours apart", () => {
    assert.equal(nearestNamedColour("#c8282f").name, "Red");
    assert.equal(nearestNamedColour("#f9f9f6").name, "White");
    assert.equal(nearestNamedColour("#141414").name, "Black");
  });
});

describe("Colours customers want", () => {
  const offered = [
    { name: "Emerald", hex: "#1f7a4d" },
    { name: "Indigo", hex: "#2a3f7a" },
  ];

  it("counts offered and suggested colours, marking the ones not offered yet", () => {
    const rows = wantedColours(
      [
        { name: "Emerald", hex: "#1f7a4d", suggested: false },
        { name: "emerald", hex: null, suggested: false },
        { name: null, hex: "#7a1f2b", suggested: true },
        { name: null, hex: "#80222e", suggested: true },
        { name: null, hex: "#6e1f2e", suggested: true },
        { name: "Indigo", hex: "#2a3f7a", suggested: false },
      ],
      offered,
    );
    assert.deepEqual(rows, [
      { name: "Wine", hex: "#6e1f2e", offered: false, shoppers: 3 },
      { name: "Emerald", hex: "#1f7a4d", offered: true, shoppers: 2 },
      { name: "Indigo", hex: "#2a3f7a", offered: true, shoppers: 1 },
    ]);
  });

  it("a suggestion close to an offered colour counts as that colour", () => {
    const rows = wantedColours([{ name: null, hex: "#2b3e78", suggested: true }], offered);
    assert.deepEqual(rows, [{ name: "Indigo", hex: "#2a3f7a", offered: true, shoppers: 1 }]);
  });

  it("ignores offered names the design no longer has, and bad hex values", () => {
    assert.deepEqual(
      wantedColours(
        [
          { name: "Mustard", hex: "#d9a21b", suggested: false },
          { name: null, hex: "red", suggested: true },
          { name: null, hex: null, suggested: true },
        ],
        offered,
      ),
      [],
    );
  });

  it("ties: offered colours before not-offered ones, then by name", () => {
    const rows = wantedColours(
      [
        { name: null, hex: "#c0262d", suggested: true },
        { name: "Indigo", hex: null, suggested: false },
      ],
      offered,
    );
    assert.deepEqual(
      rows.map((r) => r.name),
      ["Indigo", "Red"],
    );
  });
});

describe("colour picker", () => {
  it("converts HSL to hex", () => {
    assert.equal(hslToHex(0, 1, 0.5), "#ff0000");
    assert.equal(hslToHex(120, 1, 0.25), "#008000");
    assert.equal(hslToHex(240, 1, 0.5), "#0000ff");
    assert.equal(hslToHex(0, 0, 1), "#ffffff");
    assert.equal(hslToHex(200, 0, 0), "#000000");
  });
});
