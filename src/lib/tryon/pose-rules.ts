/**
 * Rules applied to MediaPipe pose landmarks (src/lib/client/pose.ts runs the model in the browser).
 * Pure, so they are unit-tested without a model. Landmark indices are MediaPipe's 33-point
 * BlazePose layout: 11/12 shoulders, 23/24 hips. x and y are 0–1 across the image.
 */
export type Landmark = { x: number; y: number; visibility?: number };

export type PoseCode = "NO_PERSON" | "MULTIPLE_PEOPLE" | "BODY_NOT_VISIBLE";
export type PoseVerdict = { ok: true; people: number } | { ok: false; people: number; code: PoseCode; message: string };

/** MediaPipe's own visibility score; 0.5 is its usual "this point is in view" cut-off. */
export const MIN_VISIBILITY = 0.5;
/**
 * The same cut-off for a photo of the shopper's back. Seen from behind, MediaPipe scores the
 * shoulders and hips lower (it is trained mostly on people facing the camera), so a clear back
 * photo often lands between 0.3 and 0.5. No face is needed either way.
 */
export const MIN_VISIBILITY_BACK = 0.3;
const KEY_POINTS = { leftShoulder: 11, rightShoulder: 12, leftHip: 23, rightHip: 24 } as const;

export type PhotoSide = "front" | "back";

const inView = (p: Landmark | undefined, min: number) =>
  !!p && (p.visibility ?? 1) >= min && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/**
 * Shopper photo before upload: exactly one person, shoulders and hips in the frame. A back photo
 * (the shopper facing away) passes on its shoulders and hips alone: no face is required.
 */
export function evaluateShopperPoses(poses: Landmark[][], side: PhotoSide = "front"): PoseVerdict {
  const back = side === "back";
  const people = poses.length;
  if (people === 0) {
    return {
      ok: false,
      people,
      code: "NO_PERSON",
      message: back
        ? "We couldn’t see a person in that photo. Stand facing away from the camera, in good light, and try again."
        : "We couldn’t see a person in that photo. Take one of you, standing, in good light.",
    };
  }
  if (people > 1) {
    return { ok: false, people, code: "MULTIPLE_PEOPLE", message: "We can see more than one person. Take a photo with just you in it." };
  }
  const min = back ? MIN_VISIBILITY_BACK : MIN_VISIBILITY;
  if (!Object.values(KEY_POINTS).every((i) => inView(poses[0][i], min))) {
    return {
      ok: false,
      people,
      code: "BODY_NOT_VISIBLE",
      message: back
        ? "We need to see your shoulders and hips from behind. Step back so your back is in the frame from the knees up."
        : "We need to see your shoulders and hips. Step back so you’re in the frame from the knees up.",
    };
  }
  return { ok: true, people };
}

/** Try-on result before reveal: there must be someone in it. */
export const resultHasPerson = (poses: Landmark[][]) => poses.length > 0;
