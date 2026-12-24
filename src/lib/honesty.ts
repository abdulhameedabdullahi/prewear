/**
 * The plain statements PreWear makes about what is real and what isn't. One copy of each, so
 * every screen says exactly the same thing. Pure: used by client and server components alike.
 */

/** Payments run in Paystack test mode (sk_test_ keys only). */
export const SIMULATED_DEPOSIT = "Simulated deposit, no real money moved";
export const SIMULATED_REFUND = "Simulated refund (test mode)";

/** What would happen with real money. Receipt and FAQ. */
export const REAL_USE_DEPOSIT =
  "In real use, your deposit goes to the designer’s own Paystack account, is refundable in full if the design is dropped, and refunds reach you within 10 business days. PreWear never holds your money.";

export const MEASUREMENTS_NOTE = "Sent to the designer only. The preview doesn’t use your measurements.";
export const PREVIEW_NOTE = "A visual preview, not a fit guarantee.";

/** Labels on images. */
export const SAMPLE_MODEL_LABEL = "Sample model (AI-generated)";
export const CONCEPT_DESIGN_LABEL = "Concept design";
