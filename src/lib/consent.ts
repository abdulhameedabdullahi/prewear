export const CONSENT_TEXT_VERSION = "2026-12-18.v1";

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
    `Your photo is used only to show you ${brand}'s new designs on you. Nothing else.`,
    "It is sent to Clothsy AI, our try-on partner, to make the preview.",
    "The pictures you see are AI-generated previews. They show the style, not the exact fit or fabric.",
    `${brand} never sees your photo. They only see your reactions and, if you pay a deposit, your order.`,
    `Your photo and previews are deleted automatically on ${deleteOn}. You can delete them sooner at any time.`,
  ];
}
