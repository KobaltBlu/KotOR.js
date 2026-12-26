/**
 * How far AdjustAlignment is asked to move an alignment (positive is light
 * side). Towards neutral it stops at 50; the other two are not limited by how
 * much room the alignment has left.
 * @param goodEvil - alignment before the shift, 0 dark to 100 light
 * @param points - points the script gives
 * @param direction - 1 neutral, 2 light, 3 dark
 */
export function getAlignmentShift(goodEvil: number, points: number, direction: number): number {
  const amount = Math.abs(points || 0);
  if(direction === 1){
    return goodEvil > 50 ? -Math.min(amount, goodEvil - 50) : Math.min(amount, 50 - goodEvil);
  }
  if(direction === 2) return amount;
  if(direction === 3) return -amount;
  return 0;
}
