/**
 * The handles on the stage: what is dragged on the screen is where the part goes in the model.
 */
import { describe, expect, it } from '@jest/globals';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Matrix4, Quaternion, Vector3 } from '@math';
import { aimed, directionOf, fan, fromScreen, restingParent, spreadAt, toScreen } from '@apps/forge/spell-designer/handles';

const [WIDTH, HEIGHT] = [800, 600];
/** From the side, as the stage's is. */
function camera() {
  const seen = new PerspectiveCamera(55, WIDTH / HEIGHT, 0.1, 100);
  seen.up.set(0, 0, 1);
  seen.position.set(6, 3, 2.5);
  seen.lookAt(0, 3, 1.7);
  seen.updateMatrixWorld(true);
  seen.updateProjectionMatrix();
  return seen;
}
const parent = () => new Matrix4().compose(new Vector3(0, 3, 1), new Quaternion().setFromAxisAngle(new Vector3(0.3, 1, 0.2).normalize(), 1.1), new Vector3(1, 1, 1));
const near = (a: Vector3, b: Vector3, off = 1e-3) => expect(a.distanceTo(b)).toBeLessThan(off);

describe('the handles on the stage', () => {
  it('put a part right under the pointer, as far away as it was', () => {
    const seen = camera();
    const origin = new Vector3(0.4, 3.2, 1.1);
    const point = fromScreen({ x: 520, y: 180 }, origin, seen, WIDTH, HEIGHT);
    const at = toScreen(point, seen, WIDTH, HEIGHT)!;
    expect([at.x, at.y]).toEqual([expect.closeTo(520, 1), expect.closeTo(180, 1)]);
    const still = toScreen(origin, seen, WIDTH, HEIGHT)!;
    near(fromScreen(still, origin, seen, WIDTH, HEIGHT), origin);
  });

  it('see nothing behind the camera', () => {
    expect(toScreen(new Vector3(12, 3, 2.5), camera(), WIDTH, HEIGHT)).toBeUndefined();
  });

  it('turn a part so its particles go where it is aimed, whatever it hangs on', () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.7);
    for (const way of [new Vector3(0, 0, 1), new Vector3(1, -2, 0.5), new Vector3(0, -1, -1)]) {
      const next = aimed(parent(), turn, way);
      near(directionOf(parent(), next), way.clone().normalize());
      expect(next.length()).toBeCloseTo(1, 5);
    }
  });

  it('widen to the angle that the pointer is at', () => {
    const seen = camera();
    const origin = new Vector3(0, 3, 1.7);
    for (const direction of [new Vector3(0, 0, 1), new Vector3(0, 1, 0), new Vector3(0.9, 0.2, 0.4).normalize()]) {
      for (const degrees of [20, 90, 200, 300]) {
        const [edge] = fan(origin, direction, 1, seen, [degrees * Math.PI / 360]);
        const at = toScreen(edge, seen, WIDTH, HEIGHT)!;
        expect(spreadAt(at, origin, direction, 1, seen, WIDTH, HEIGHT) * 180 / Math.PI).toBeCloseTo(degrees, 3);
      }
    }
  });

  it('know where a part hangs while there is nothing to see', () => {
    const top = { position: new Vector3(9, 9, 9), quaternion: new Quaternion() };
    const point = { position: new Vector3(1, 0, 0), quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2), parent: top };
    const place = restingParent({ parent: point } as never, new Matrix4().makeTranslation(0, 3, 0));
    near(new Vector3(1, 0, 0).applyMatrix4(place), new Vector3(1, 4, 0));
  });
});
