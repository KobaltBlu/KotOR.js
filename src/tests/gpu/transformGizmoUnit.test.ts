import { describe, expect, it } from '@jest/globals';
import { GIZMO_UNIT_PIXELS, transformGizmoPickShapes, transformGizmoUnit } from '@engine/render/gpu/TransformGizmoShapes';

/** Pixels one handle unit covers on screen. */
function pixels(depth: number, fov: number, height: number, size = 1): number {
  const worldPerPixel = (2 * depth * Math.tan((fov * Math.PI) / 360)) / height;
  return transformGizmoUnit(depth, fov, height, size) / worldPerPixel;
}

describe('transformGizmoUnit', () => {
  it('keeps the handle the same size on screen at any distance, field of view or viewport size', () => {
    for (const [depth, fov, height] of [[2, 50, 600], [40, 50, 600], [5, 30, 1080], [5, 75, 320]]) {
      expect(pixels(depth, fov, height)).toBeCloseTo(GIZMO_UNIT_PIXELS);
    }
  });

  it('scales with the handle size and stays finite at the camera', () => {
    expect(pixels(10, 50, 800, 0.5)).toBeCloseTo(GIZMO_UNIT_PIXELS / 2);
    expect(Number.isFinite(transformGizmoUnit(0, 50, 0, 1))).toBe(true);
    expect(transformGizmoUnit(0, 50, 0, 1)).toBeGreaterThan(0);
  });
});

describe('transformGizmoPickShapes rotate', () => {
  const axesOf = (show: { x?: boolean; y?: boolean; z?: boolean }) =>
    transformGizmoPickShapes('rotate', { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 1, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, show)
      .map((shape) => shape.axis);

  it('offers the view ring only when every axis is free', () => {
    expect(axesOf({})).toEqual(['X', 'Y', 'Z', 'E']);
    // Upright objects (creatures, doors, placeables...) turn about Z alone.
    expect(axesOf({ x: false, y: false, z: true })).toEqual(['Z']);
    // Cameras pitch and yaw but never roll.
    expect(axesOf({ x: true, y: false, z: true })).toEqual(['X', 'Z']);
  });
});
