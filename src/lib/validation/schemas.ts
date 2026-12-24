import { z } from "zod";

export const campaignCreate = z.object({
  title: z.string().trim().min(2).max(80),
  brandName: z.string().trim().min(2).max(60),
  closesAt: z.coerce.date().refine((d) => d.getTime() > Date.now(), "Closing date must be in the future"),
  depositPct: z.number().int().min(5).max(100).default(20),
  photoRetentionDays: z.number().int().min(1).max(30).default(7),
  tryonCap: z.number().int().min(0).max(95).default(30),
});

export const campaignPatch = z.object({
  title: z.string().trim().min(2).max(80).optional(),
  brandName: z.string().trim().min(2).max(60).optional(),
  closesAt: z.coerce.date().optional(),
  depositPct: z.number().int().min(5).max(100).optional(),
  photoRetentionDays: z.number().int().min(1).max(30).optional(),
  tryonCap: z.number().int().min(0).max(95).optional(),
  action: z.enum(["publish", "close"]).optional(),
});

const list = z.array(z.string().trim().min(1).max(40)).max(12);

export const designFields = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(600).optional(),
  priceNgn: z.coerce.number().int().min(500).max(10_000_000),
  audience: z.enum(["women", "men", "unisex"], { error: "Choose who the design is for: women, men or unisex" }),
  colourways: list.default([]),
  sizes: list.default([]),
  /** The size the physical sample was made in: one of sizes (checked in parseDesignForm). */
  sampleSize: z.string().trim().max(20).optional(),
  allowsCustom: z.boolean().default(false),
  // The verdict's target is max(minimum order, break-even), in pieces.
  minOrderPieces: z.coerce.number().int().min(1, "Minimum order must be at least 1 piece").max(10_000).default(10),
  breakEvenPieces: z.coerce.number().int().min(1, "Break-even must be at least 1 piece").max(10_000).default(10),
  moneyNeededNgn: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
});

export const consentBody = z.object({
  ageConfirmed: z.literal(true, { error: "You must be 18 or older" }),
  consent: z.literal(true, { error: "Tick the box to agree" }),
  consentTextVersion: z.string().min(1),
});

const inches = z.number().min(10).max(80);
export const measurements = z.object({ bust: inches, waist: inches, hip: inches, length: inches });
export type Measurements = z.infer<typeof measurements>;

export const reactionBody = z.object({
  designId: z.uuid(),
  choice: z.enum(["buy", "maybe", "no"]),
  colour: z.string().max(40).optional(),
  size: z.string().max(20).optional(),
  measurements: measurements.optional(),
});

/** Most pieces one reservation can hold (a shopper buying for family, say). */
export const MAX_PIECES_PER_RESERVATION = 5;

export const preorderBody = z
  .object({
    designId: z.uuid(),
    quantity: z.number().int().min(1).max(MAX_PIECES_PER_RESERVATION).default(1),
    name: z.string().trim().min(2).max(80),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{10,16}$/, "Enter a valid phone number")
      .optional(),
    email: z.email().optional(),
    colour: z.string().max(40).optional(),
    /** The colour's shade, and whether it's one the shopper suggested (then colour is left out). */
    colourHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .transform((v) => v.toLowerCase())
      .optional(),
    colourSuggested: z.boolean().optional(),
    size: z.string().max(20).optional(),
    measurements: measurements.optional(),
  })
  .refine((b) => b.phone || b.email, "Add a phone number or email so we can refund or update you");

/** "From this photo, would you buy it?" before any try-on. null = skipped. */
/** MediaPipe Pose landmarks from the browser: 33 points, each a fraction of the frame. */
export const poseSchema = z
  .array(z.object({ x: z.number().min(-1).max(2), y: z.number().min(-1).max(2), visibility: z.number().min(0).max(1).optional() }))
  .length(33);

export const beforeBody = z.object({
  answers: z
    .array(z.object({ designId: z.uuid(), choice: z.enum(["yes", "maybe", "no"]).nullable() }))
    .max(5),
});
