/** Pixels from the top left, as red, green, blue and alpha. */
export type Frame = Uint8ClampedArray<ArrayBuffer>;

export interface Still {
  /** Which of the frames. */
  index: number;
  /** Where its middle is, and how far it goes from there: -1 to 1 is the whole frame, up and right. */
  x: number;
  y: number;
  half: number;
}

/** How much a pixel has to differ to count, of the 765 it could. */
const SEEN = 24;
/** Pixels that differ, for there to be anything to see. */
const FEWEST = 3;
/** What is left out at each end, such as the one spark that flew furthest. */
const STRAY = 0.02;

/** Less than this much of the frame is no better for being smaller. */
const SMALLEST = 0.15;

/** From where to where most of it is. */
function rangeOf(sums: Float64Array): [from: number, to: number] {
  const all = sums.reduce((sum, value) => sum + value, 0);
  const edge = (values: Float64Array): number => {
    let sum = 0;
    return Math.max(0, values.findIndex((value) => (sum += value) > all * STRAY));
  };
  return [edge(sums), sums.length - edge(sums.slice().reverse())];
}

/** The frame that has the most to see of what `empty` does not have, and where in it that is. Each is `size` pixels to a side. */
export function bestStill(frames: readonly Frame[], empty: Frame, size: number): Still | undefined {
  let best: { index: number; score: number; across: Float64Array; down: Float64Array } | undefined;
  frames.forEach((frame, index) => {
    const [across, down] = [new Float64Array(size), new Float64Array(size)];
    let score = 0;
    let seen = 0;
    for (let i = 0; i < size * size; i++) {
      const [r, g, b] = [frame[i * 4], frame[i * 4 + 1], frame[i * 4 + 2]];
      const differs = Math.abs(r - empty[i * 4]) + Math.abs(g - empty[i * 4 + 1]) + Math.abs(b - empty[i * 4 + 2]);
      if (differs < SEEN) continue;
      seen++;
      const weight = Math.min(1, differs / 255);
      across[i % size] += weight;
      down[Math.floor(i / size)] += weight;
      // All white has nothing in it to see.
      score += Math.min(r, g, b) > 245 ? weight * 0.3 : weight;
    }
    if (seen < FEWEST) return;
    // The further apart it is, the smaller all of it will be in the picture.
    const [[left, right], [top, bottom]] = [rangeOf(across), rangeOf(down)];
    score /= Math.max(right - left, bottom - top, size * SMALLEST);
    if (score > (best?.score ?? 0)) best = { index, score, across, down };
  });
  if (!best) return undefined;
  const [left, right] = rangeOf(best.across);
  const [top, bottom] = rangeOf(best.down);
  const at = (from: number, to: number): number => (from + to) / size - 1;
  return { index: best.index, x: at(left, right), y: -at(top, bottom), half: Math.max(right - left, bottom - top) / size };
}
