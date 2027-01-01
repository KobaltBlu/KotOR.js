import { describe, expect, jest, test } from '@jest/globals';
jest.mock('@engine/managers/CameraShakeManager', () => ({ CameraShakeManager: { cacheCamera: undefined as unknown, cache: {} } }));
import { StageCamera } from '@engine/spell-stage/StageCamera';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Vector3 } from '@math';

const seen = (stage: StageCamera, aspect: number, point: Vector3) => {
  const camera = new PerspectiveCamera(65, aspect, 0.1, 100);
  stage.place(camera);
  return point.project(camera);
};

describe('the camera of the spell stage', () => {
  test.each([2, 1.3, 0.6])('has the caster on the left and the target on the right, at a width of %s', (aspect) => {
    const stage = new StageCamera();
    const caster = seen(stage, aspect, new Vector3(0, -3, 1));
    const target = seen(stage, aspect, new Vector3(0, 3, 1));
    expect(caster.x).toBeLessThan(-0.2);
    expect(target.x).toBeGreaterThan(0.2);
    expect(Math.max(Math.abs(caster.x), Math.abs(target.x))).toBeLessThan(1);
  });

  test.each([2, 1.4, 1.16, 0.6])('has room for a ring on the floor around the target, at a width of %s', (aspect) => {
    const stage = new StageCamera();
    const camera = new PerspectiveCamera(55, aspect, 0.1, 100);
    stage.place(camera);
    for (let turn = 0; turn < 2 * Math.PI; turn += 0.2) {
      const edge = new Vector3(1.7 * Math.cos(turn), 3 + 1.7 * Math.sin(turn), 0).project(camera);
      expect(Math.max(Math.abs(edge.x), Math.abs(edge.y))).toBeLessThan(0.95);
    }
  });

  test('never goes under the floor, nor closer or further than it can be of use', () => {
    const stage = new StageCamera();
    stage.turn(0, -10);
    const camera = new PerspectiveCamera(65, 1.5, 0.1, 100);
    stage.place(camera);
    expect(camera.position.z).toBeGreaterThan(0);
    for (let i = 0; i < 50; i++) stage.zoom(0.5);
    expect(stage.view.distance).toBe(1.5);
    for (let i = 0; i < 50; i++) stage.zoom(2);
    expect(stage.view.distance).toBe(14);
  });

  test('tells when it was moved, and goes back to where it began', () => {
    const moved = jest.fn();
    const stage = new StageCamera(moved);
    const begun = { ...stage.view };
    stage.turn(1, 0.2);
    stage.zoom(1.5);
    stage.reset();
    expect(stage.view).toEqual(begun);
    expect(moved).toHaveBeenCalledTimes(3);
  });

  test('can watch one place, which is then where it goes back to', () => {
    const stage = new StageCamera();
    const spot = new Vector3(0, 3, 1.7);
    stage.startAt(spot, 5);
    for (const again of [false, true]) {
      if (again) { stage.turn(1, 0.2); stage.zoom(1.5); stage.reset(); }
      const { x, y } = seen(stage, 1.5, spot.clone());
      expect(x).toBeCloseTo(0);
      expect(y).toBeCloseTo(0);
      expect(stage.view.distance).toBe(5);
    }
  });
});
