/**
 * Last fully visible row of a list box whose rows differ in height, laid out
 * down from `topIndex`: the row before the first one whose bottom edge passes
 * the viewport, or the last row when every row below the top fits.
 *
 * @param tops           Each row's top edge, measured down from the viewport top.
 * @param heights        Each row's height.
 * @param topIndex       The row the layout is anchored to at the top.
 * @param viewportHeight The inner height rows must fit in.
 */
export function unequalBottomVisibleIndex(
  tops: readonly number[],
  heights: readonly number[],
  topIndex: number,
  viewportHeight: number,
): number {
  const count = heights.length;
  for (let i = topIndex + 1; i < count; i++) {
    if (tops[i] + heights[i] > viewportHeight) {
      return i - 1;
    }
  }
  return count - 1;
}
