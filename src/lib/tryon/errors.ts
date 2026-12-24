// Every Clothsy error code, mapped to what we do about it and what the shopper is told.
// Pure, so it is unit-tested; the pipeline applies it.

export type ClothsyAction =
  | "retake" // the shopper's photo was refused: ask for another, with tips
  | "hide_design" // the garment image was refused: no try-ons for this design until it's replaced
  | "requeue" // rate limited: back in the queue after Retry-After
  | "retry" // Clothsy-side trouble: retry with the same Idempotency-Key, then give up kindly
  | "credits" // out of credits: the demo-credits message
  | "fail"; // anything else: a plain failure message

export type ClothsyErrorPlan = { action: ClothsyAction; message: string };

export const RETAKE_TIPS = "Use a photo of just you, standing, facing the camera, in good light, with your whole body in the frame.";
export const TRY_AGAIN_SHORTLY = "Try-ons are busy right now. Please try again shortly.";
export const CREDITS_LOW_MESSAGE = "Demo credits have run out, so new try-ons are paused. You can still see the designs and reserve one.";
export const GARMENT_REJECTED_MESSAGE = "This design can’t be tried on yet: its photo wasn’t accepted. The designer has been told.";

const PLANS: Record<string, ClothsyErrorPlan> = {
  PERSON_PHOTO_REJECTED: { action: "retake", message: `We couldn’t use that photo. ${RETAKE_TIPS}` },
  IMAGE_REJECTED: { action: "retake", message: `We couldn’t use that photo. ${RETAKE_TIPS}` },
  GARMENT_REJECTED: { action: "hide_design", message: GARMENT_REJECTED_MESSAGE },
  RATE_LIMITED: { action: "requeue", message: "You’re in the queue. Your preview will start shortly." },
  UNAVAILABLE: { action: "retry", message: TRY_AGAIN_SHORTLY },
  INTERNAL_ERROR: { action: "retry", message: TRY_AGAIN_SHORTLY },
  START_FAILED: { action: "retry", message: TRY_AGAIN_SHORTLY },
  CONNECTION_ERROR: { action: "retry", message: TRY_AGAIN_SHORTLY },
  // Clothsy keeps uploads for 24 h: an expired image id is uploaded again on the retry.
  INVALID_IMAGE_ID: { action: "retry", message: TRY_AGAIN_SHORTLY },
  INSUFFICIENT_CREDITS: { action: "credits", message: CREDITS_LOW_MESSAGE },
  TRYON_FAILED: { action: "fail", message: `We couldn’t create this preview. ${RETAKE_TIPS}` },
};

export function planFor(code: string | undefined | null): ClothsyErrorPlan {
  return (code && PLANS[code]) || { action: "fail", message: "This preview didn’t work. Please try again in a moment." };
}

/** The code on an SDK error (ClothsyError.code), or CONNECTION_ERROR for a network failure. */
export function codeOf(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; name?: unknown };
    if (e.name === "ConnectionError") return "CONNECTION_ERROR";
    if (typeof e.code === "string" && e.code) return e.code;
  }
  return "UNKNOWN";
}
