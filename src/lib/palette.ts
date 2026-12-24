// Colours: the built-in palette designers tick, the longer reference list shoppers' suggested
// colours are grouped by, and the "Colours customers want" tally. Pure (no app imports), so it
// is unit-tested and runs in the browser, on the server and in the seed script's numbers.
import { deltaE2000, rgbToLab, type Lab } from "./tryon/fidelity.ts";

export type NamedColour = { name: string; hex: string };

/**
 * The 12 common fabric colours a designer can tick for a design, no photo needed. Their hex is
 * what the on-phone colour preview paints, so keep each one a typical dyed-cloth shade.
 */
export const PALETTE: readonly NamedColour[] = [
  { name: "Emerald", hex: "#1f7a4d" },
  { name: "Forest green", hex: "#1f4d2e" },
  { name: "Mustard", hex: "#d9a21b" },
  { name: "Burnt orange", hex: "#c25a1c" },
  { name: "Wine", hex: "#6e1f2e" },
  { name: "Royal blue", hex: "#2a4fb5" },
  { name: "Navy", hex: "#1f2a4d" },
  { name: "Sky blue", hex: "#87b9e0" },
  { name: "Blush pink", hex: "#f2c4c4" },
  { name: "Ivory", hex: "#efe6d2" },
  { name: "Black", hex: "#1a1a1a" },
  { name: "Gold", hex: "#c9a13b" },
];

/**
 * Named fabric colours a shopper's suggested colour is snapped to (nearest by ΔE2000), so
 * "#7a1f2b" and "#80222e" both count as "Wine". Includes the whole palette with the same hex, so
 * a suggestion close to a palette colour gets that colour's name. Add names here to split a
 * group (e.g. "Teal" out of "Emerald"); every name should be one a designer would dye to.
 */
export const REFERENCE_COLOURS: readonly NamedColour[] = [
  ...PALETTE,
  { name: "Olive", hex: "#6b6b2a" },
  { name: "Mint", hex: "#98d7b5" },
  { name: "Teal", hex: "#1f6f6f" },
  { name: "Turquoise", hex: "#2bb3b1" },
  { name: "Indigo", hex: "#2a3f7a" },
  { name: "Lilac", hex: "#b9a2d6" },
  { name: "Purple", hex: "#5b2a7a" },
  { name: "Plum", hex: "#6b2a55" },
  { name: "Red", hex: "#c0262d" },
  { name: "Coral", hex: "#f0745d" },
  { name: "Fuchsia", hex: "#c8307a" },
  { name: "Rust", hex: "#a2441f" },
  { name: "Orange", hex: "#f08a1c" },
  { name: "Yellow", hex: "#f2d03b" },
  { name: "Beige", hex: "#d8c3a0" },
  { name: "White", hex: "#f8f8f5" },
  { name: "Brown", hex: "#6b4a2e" },
  { name: "Chocolate", hex: "#3e2a1e" },
  { name: "Grey", hex: "#8a8a8a" },
  { name: "Charcoal", hex: "#3a3a3a" },
];

export const isHexColour = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** "#7a1f2b" to Lab. */
export function hexToLab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  return rgbToLab((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

const referenceLab = REFERENCE_COLOURS.map((c) => ({ ...c, lab: hexToLab(c.hex) }));

/** The reference colour nearest to `hex` by ΔE2000. */
export function nearestNamedColour(hex: string): NamedColour {
  const lab = hexToLab(hex);
  let best = referenceLab[0];
  let bestDistance = Infinity;
  for (const c of referenceLab) {
    const d = deltaE2000(lab, c.lab);
    if (d < bestDistance) [best, bestDistance] = [c, d];
  }
  return { name: best.name, hex: best.hex };
}

/** The palette entry with this name (any letter case), if it is one. */
export const paletteColour = (name: string) => PALETTE.find((c) => c.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

/** A shopper's "This is the colour I'd buy": an offered colourway, or a colour they suggested. */
export type ColourChoice = { name: string | null; hex: string | null; suggested: boolean };

export type WantedColour = {
  /** The colourway's name, or the reference name a suggestion snapped to. */
  name: string;
  /** For the swatch: the colourway's own hex, or the reference colour's. */
  hex: string | null;
  offered: boolean;
  shoppers: number;
};

/**
 * "Colours customers want" for one design: offered colourways and suggested colours, one row
 * per name, most wanted first. A suggestion that snaps to a colour the design already offers
 * counts as that colour (the shopper found it with the picker).
 */
export function wantedColours(choices: ColourChoice[], offered: { name: string; hex: string | null }[]): WantedColour[] {
  const rows = new Map<string, WantedColour>();
  const add = (name: string, hex: string | null, isOffered: boolean) => {
    const key = name.toLowerCase();
    const row = rows.get(key) ?? { name, hex, offered: isOffered, shoppers: 0 };
    row.shoppers++;
    rows.set(key, row);
  };
  for (const c of choices) {
    if (!c.suggested) {
      const match = offered.find((o) => o.name.toLowerCase() === c.name?.toLowerCase());
      if (match) add(match.name, match.hex, true);
      continue;
    }
    if (!isHexColour(c.hex)) continue;
    const snapped = nearestNamedColour(c.hex);
    const match = offered.find((o) => o.name.toLowerCase() === snapped.name.toLowerCase());
    if (match) add(match.name, match.hex, true);
    else add(snapped.name, snapped.hex, false);
  }
  return [...rows.values()].sort((a, b) => b.shoppers - a.shoppers || Number(b.offered) - Number(a.offered) || a.name.localeCompare(b.name));
}

/** HSL (h 0–360, s and l 0–1) to "#rrggbb", for the shopper's colour picker. */
export function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
}
