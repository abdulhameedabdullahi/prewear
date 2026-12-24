/** v2 (back view): the text now covers a photo of your back as well as your front. */
export const CONSENT_TEXT_VERSION = "2026-12-28.v2";

/**
 * Consent version the seed script stores for the demo's sample models (signed model releases).
 * Their photos are kept when a demo campaign's visitor photos are deleted. Keep in step with
 * scripts/seed-demo.mjs.
 */
export const DEMO_MODEL_RELEASE = "demo-model-release";

export function deletionDate(closesAt: string | Date, retentionDays: number) {
  const d = new Date(closesAt);
  d.setDate(d.getDate() + retentionDays);
  return d;
}

/** Plain-language consent copy. Bump CONSENT_TEXT_VERSION whenever this changes. */
export function consentPoints(brand: string, deleteOn: string) {
  return [
    `Your photos (your front, and your back if you ask for a back view) are used only to show you ${brand}'s new designs on you. Nothing else.`,
    "They are sent to Clothsy AI, our try-on partner, to make the previews.",
    "The pictures you see are AI-generated previews. They show the style, not the exact fit or fabric.",
    `${brand} never sees your photos. They only see your reactions and, if you pay a deposit, your order.`,
    `Your photos and previews are deleted automatically on ${deleteOn}. You can delete them sooner at any time.`,
  ];
}
