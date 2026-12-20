/**
 * @jest-environment node
 *
 * The planar reflections publish what their mirrored cameras see, so rooms
 * and objects off the screen (a door behind the camera) stay drawn for the
 * window or water that reflects them.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Sphere, Vector3 } from "@math";
import { GPUCamera } from "@gpu";
import { ReflectionViews } from "@engine/render/ReflectionViews";

function lookingAt(eye: Vector3, target: Vector3): GPUCamera {
  const camera = new GPUCamera(55, 16 / 9, 0.1, 100, true);
  camera.setWorldMatrix(new Matrix4().lookAt(eye, target, new Vector3(0, 0, 1)).setPosition(eye));
  return camera;
}

describe("ReflectionViews", () => {
  afterEach(() => ReflectionViews.clear());

  it("see nothing until a reflection adds its view", () => {
    expect(ReflectionViews.count).toBe(0);
    expect(ReflectionViews.intersectsSphere(new Sphere(new Vector3(0, 10, 0), 1))).toBe(false);
  });

  it("see what any added view sees, and keep a copy of it", () => {
    const north = lookingAt(new Vector3(0, 0, 1), new Vector3(0, 10, 1));
    const south = lookingAt(new Vector3(0, 0, 1), new Vector3(0, -10, 1));
    ReflectionViews.add(north.frustum);
    ReflectionViews.add(south.frustum);
    // Moving the camera afterwards leaves the published view alone.
    north.setWorldMatrix(new Matrix4().lookAt(new Vector3(0, 0, 1), new Vector3(10, 0, 1), new Vector3(0, 0, 1)).setPosition(0, 0, 1));
    expect(ReflectionViews.count).toBe(2);
    expect(ReflectionViews.intersectsSphere(new Sphere(new Vector3(0, 10, 1), 1))).toBe(true);
    expect(ReflectionViews.intersectsBox(new Box3(new Vector3(-1, -12, 0), new Vector3(1, -10, 2)))).toBe(true);
    expect(ReflectionViews.intersectsSphere(new Sphere(new Vector3(20, 0, 1), 1))).toBe(false);
    ReflectionViews.clear();
    expect(ReflectionViews.intersectsSphere(new Sphere(new Vector3(0, 10, 1), 1))).toBe(false);
  });
});
