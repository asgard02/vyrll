export const UPLOAD_CLIP_RANGE = Object.freeze({ min: 60, max: 90 });

/** @param {number | null | undefined} durationSeconds */
export function isWholeUploadDuration(durationSeconds) {
  return typeof durationSeconds === "number" && durationSeconds > 0 && durationSeconds <= 120;
}
