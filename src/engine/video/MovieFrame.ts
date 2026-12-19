/**
 * The movie being shown, as the renderer reads it: the decoded frame's Y, U
 * and V planes (one byte per texel, rows top-down, padded to the stride),
 * the share of each plane's width that is picture, and a revision bumped
 * with every new frame.
 */
export interface MovieFrame {
  /** Showing now (between start and end of playback). */
  visible: boolean;
  /** Picture size in pixels (for fitting it to the screen). */
  width: number;
  height: number;
  y: Uint8Array;
  u: Uint8Array;
  v: Uint8Array;
  /** Luma plane size in texels (stride × padded rows). */
  yWidth: number;
  yHeight: number;
  /** Chroma plane size in texels. */
  cWidth: number;
  cHeight: number;
  /** Picture width ÷ plane width, for luma and chroma. */
  yScale: number;
  uvScale: number;
  revision: number;
}

/**
 * Picture rows ÷ plane rows, for luma and chroma. The planes are padded below
 * the picture (chroma to a whole 8-row block: 184 rows for a 360-row movie),
 * so stretching a plane over the picture would push its colour upward,
 * worst at the bottom of the frame.
 */
export function movieRowScales(frame: Pick<MovieFrame, 'height' | 'yHeight' | 'cHeight'>): [number, number] {
  const luma = frame.yHeight > 0 ? Math.min(1, frame.height / frame.yHeight) : 1;
  const chroma = frame.cHeight > 0 ? Math.min(1, ((frame.height + 1) >> 1) / frame.cHeight) : 1;
  return [luma, chroma];
}
