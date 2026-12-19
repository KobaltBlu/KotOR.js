/**
 * Squared XY distance below which a face-toward request keeps the current
 * facing. A target this close (most often the creature itself, e.g. a medpac
 * used on the user) has no meaningful direction, so the turn is skipped.
 */
export const FACE_TOWARD_MIN_DIST_SQ = 1e-5;

/**
 * True when (toX, toY) is far enough from (fromX, fromY) to turn toward it.
 */
export function canFaceToward(fromX: number, fromY: number, toX: number, toY: number): boolean {
  const dx = toX - fromX;
  const dy = toY - fromY;
  return dx * dx + dy * dy >= FACE_TOWARD_MIN_DIST_SQ;
}
