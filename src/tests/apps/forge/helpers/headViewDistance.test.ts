import { describe, expect, test } from "@jest/globals";
import { headViewDistance } from "@apps/forge/helpers/headViewDistance";

const head = { x: 0.2, y: 0.24, z: 0.34 };
/** The part of the view the nearest side of the head takes up, across and down. */
const filled = (size: typeof head, fov: number, aspect: number): [number, number] => {
  const away = headViewDistance(size, fov, aspect) - size.y / 2;
  const tall = 2 * away * Math.tan((fov * Math.PI) / 360);
  return [size.x / (tall * aspect), size.z / tall];
};

describe("headViewDistance", () => {
  test.each([[1.8], [1], [0.3]])("a head fits a view of shape %f and fills it one way", (aspect) => {
    const [across, down] = filled(head, 50, aspect);
    expect(Math.max(across, down)).toBeCloseTo(0.85);
  });

  test("a wide head, like a twi'lek's, still fits", () => {
    const [across] = filled({ x: 0.9, y: 0.5, z: 0.3 }, 50, 1.2);
    expect(across).toBeCloseTo(0.85);
  });

  test("a view with no size yet gives a usable distance", () => {
    expect(headViewDistance(head, 50, 0)).toBeGreaterThan(0);
    expect(Number.isFinite(headViewDistance(head, 50, NaN))).toBe(true);
  });
});
