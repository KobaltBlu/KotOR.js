/**
 * Which moment of a piece makes its picture, and where in it that is.
 */
import { expect, it } from '@jest/globals';
import { bestStill, type Frame } from '@apps/forge/spell-designer/pickStill';

const SIZE = 40;
/** A dark frame with squares in it, each from a corner and so many pixels wide. */
function frame(...squares: [x: number, y: number, wide: number, color?: [number, number, number]][]): Frame {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4).fill(20);
  for (const [x, y, wide, color = [220, 120, 30]] of squares) {
    for (let j = y; j < y + wide; j++) for (let i = x; i < x + wide; i++) pixels.set(color, (j * SIZE + i) * 4);
  }
  return pixels;
}

it('is nothing when there is nothing to see', () => {
  expect(bestStill([frame(), frame([3, 3, 1])], frame(), SIZE)).toBeUndefined();
});

it('is the one with the most in it, and says where', () => {
  const still = bestStill([frame([10, 10, 4]), frame([20, 0, 20]), frame([10, 10, 8])], frame(), SIZE)!;
  expect(still.index).toBe(1);
  // To the right and up.
  expect(still.x).toBeCloseTo(0.5, 1);
  expect(still.y).toBeCloseTo(0.5, 1);
  expect(still.half).toBeCloseTo(0.5, 1);
});

it('is rather a full one than one that is far apart', () => {
  const apart = frame([0, 0, 5], [35, 0, 5], [0, 35, 5], [35, 35, 5]);
  expect(bestStill([apart, frame([15, 15, 10])], frame(), SIZE)?.index).toBe(1);
});

it('is rather one with colors in it than one that is all white', () => {
  expect(bestStill([frame([10, 10, 20, [255, 255, 255]]), frame([10, 10, 20])], frame(), SIZE)?.index).toBe(1);
});
