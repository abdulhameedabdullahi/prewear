// Sizes: the shopper's own size (asked, never guessed from the photo), the designer's size curve,
// the "outside your sample size" note and pieces to cut by size and colour. Pure, so it is
// unit-tested and shared by the dashboard, the production sheet and the API.

/** The size note needs at least this many reserved pieces with a size: fewer says little. */
export const MIN_PIECES_FOR_SIZE_NOTE = 5;

/** ...and at least this share of them must sit away from the sample size. */
export const OUTSIDE_SAMPLE_SHARE = 0.5;

/**
 * "Away from the sample" starts this many steps along the designer's size list: with sizes
 * 8, 10, 12, 14, 16 and a size 10 sample, 2 steps means 14 and above (or 6 and below). One step
 * (a 12 against a 10) is normal grading, not a reason to change the cut.
 */
export const FAR_SIZE_STEPS = 2;

/** The "Sample vs. you" size-group filter shows "too few answers" below this many shoppers. */
export const SIZE_GROUP_MIN_ANSWERS = 5;

/**
 * Letter sizes on the UK women's scale, so they fall into the same size groups as numbers.
 * An approximation (brands differ, and men's letters aren't dress sizes): tune it here.
 */
export const LETTER_TO_UK: Record<string, number> = {
  XXS: 4, XS: 6, S: 10, M: 12, L: 16, XL: 18, XXL: 20, "3XL": 22, "4XL": 24, "5XL": 26,
};

export const SIZE_GROUPS = [
  { key: "small", label: "Up to 12", max: 12 },
  { key: "mid", label: "14–18", max: 18 },
  { key: "large", label: "20+", max: Infinity },
] as const;
export type SizeGroupKey = (typeof SIZE_GROUPS)[number]["key"];

/** "UK 16" → 16, "2XL" → 20, "M" → 12; null for anything else ("Free size"). */
export function sizeNumber(size: string | null | undefined): number | null {
  if (!size) return null;
  const s = size.trim().toUpperCase().replace(/^UK\s*/, "");
  const n = Number(s);
  if (s && Number.isFinite(n)) return n;
  const letters = s.replace(/^2XL$/, "XXL").replace(/^2XS$/, "XXS");
  return LETTER_TO_UK[letters] ?? null;
}

export function sizeGroup(size: string | null | undefined): SizeGroupKey | null {
  const n = sizeNumber(size);
  if (n === null) return null;
  return SIZE_GROUPS.find((g) => n <= g.max)!.key;
}

/** Sizes compared without case or spaces, so "uk 16" in a deposit matches "UK 16" on the list. */
const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();

/** All the sizes a shopper may pick from, in the designers' order, without repeats. */
export function sizeChoices(lists: string[][]) {
  const out: string[] = [];
  for (const list of lists) for (const s of list) if (!out.some((o) => same(o, s))) out.push(s);
  return out;
}

export type SizeRow = { size: string; wouldBuy: number; pieces: number; isSample: boolean };

export type SizeCurveInput = {
  /** The designer's size list, in order. */
  sizes: string[];
  sampleSize: string | null;
  /** The usual size of each shopper who said "I'd buy this" (null: they didn't say). */
  buyerSizes: (string | null)[];
  /** Paid, unrefunded deposits (made-to-measure ones have no size). */
  deposits: { size: string | null; quantity: number }[];
};

/** One row per size on the designer's list: who'd buy in that size and pieces reserved. */
export function sizeCurve(input: SizeCurveInput): SizeRow[] {
  return input.sizes.map((size) => ({
    size,
    wouldBuy: input.buyerSizes.filter((b) => same(b, size)).length,
    pieces: input.deposits.filter((d) => same(d.size, size)).reduce((n, d) => n + d.quantity, 0),
    isSample: same(size, input.sampleSize),
  }));
}

const pieces = (n: number) => `${n} piece${n === 1 ? "" : "s"}`;

/**
 * When reserved pieces sit away from the sample size: "6 of 9 pieces reserved are size 16 and
 * above. Your sample is a size 10. Cut more large sizes." The cut point is the largest size
 * (or smallest, below the sample) that still holds OUTSIDE_SAMPLE_SHARE of the pieces, so the
 * message is as specific as the numbers allow. null when there's nothing to say.
 */
export function outsideSampleNote(rows: SizeRow[]): string | null {
  const sample = rows.findIndex((r) => r.isSample);
  const total = rows.reduce((n, r) => n + r.pieces, 0);
  if (sample < 0 || total < MIN_PIECES_FOR_SIZE_NOTE) return null;
  const sampleName = rows[sample].size;

  // Above the sample: from the largest size down, the first cut point holding enough pieces.
  let above = 0;
  for (let i = rows.length - 1; i >= sample + FAR_SIZE_STEPS; i--) {
    above += rows[i].pieces;
    if (above >= OUTSIDE_SAMPLE_SHARE * total) {
      return `${above} of ${pieces(total)} reserved are size ${rows[i].size} and above. Your sample is a size ${sampleName}. Cut more large sizes.`;
    }
  }
  let below = 0;
  for (let i = 0; i <= sample - FAR_SIZE_STEPS; i++) {
    below += rows[i].pieces;
    if (below >= OUTSIDE_SAMPLE_SHARE * total) {
      return `${below} of ${pieces(total)} reserved are size ${rows[i].size} and below. Your sample is a size ${sampleName}. Cut more small sizes.`;
    }
  }
  return null;
}

export const MADE_TO_MEASURE = "Made to measure";
export const NO_COLOUR = "No colour chosen";

export type PieceMatrix = {
  /** Row labels: the designer's sizes that have pieces, then other sizes, then made to measure. */
  sizes: string[];
  colours: string[];
  /** cells[size][colour] = pieces. */
  cells: Record<string, Record<string, number>>;
  sizeTotals: Record<string, number>;
  colourTotals: Record<string, number>;
  total: number;
};

/** Pieces to cut, by size and colour, from paid deposits. */
export function pieceMatrix(
  deposits: { size: string | null; colour: string | null; quantity: number; custom?: boolean }[],
  designSizes: string[],
  designColours: string[],
): PieceMatrix {
  const sizeOf = (d: (typeof deposits)[number]) =>
    d.custom || !d.size ? MADE_TO_MEASURE : (designSizes.find((s) => same(s, d.size)) ?? d.size);
  const colourOf = (d: (typeof deposits)[number]) => (d.colour ? (designColours.find((c) => same(c, d.colour)) ?? d.colour) : NO_COLOUR);

  const cells: Record<string, Record<string, number>> = {};
  const sizeTotals: Record<string, number> = {};
  const colourTotals: Record<string, number> = {};
  let total = 0;
  for (const d of deposits) {
    const s = sizeOf(d);
    const c = colourOf(d);
    cells[s] ??= {};
    cells[s][c] = (cells[s][c] ?? 0) + d.quantity;
    sizeTotals[s] = (sizeTotals[s] ?? 0) + d.quantity;
    colourTotals[c] = (colourTotals[c] ?? 0) + d.quantity;
    total += d.quantity;
  }
  const used = Object.keys(sizeTotals);
  const ordered = [
    ...designSizes.filter((s) => used.includes(s)),
    ...used.filter((s) => !designSizes.includes(s) && s !== MADE_TO_MEASURE),
    ...(used.includes(MADE_TO_MEASURE) ? [MADE_TO_MEASURE] : []),
  ];
  const usedColours = Object.keys(colourTotals);
  const colours = [
    ...designColours.filter((c) => usedColours.includes(c)),
    ...usedColours.filter((c) => !designColours.includes(c) && c !== NO_COLOUR),
    ...(usedColours.includes(NO_COLOUR) ? [NO_COLOUR] : []),
  ];
  return { sizes: ordered, colours, cells, sizeTotals, colourTotals, total };
}
