/**
 * A projectile's model points along its flight.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Quaternion, Vector3 } from '@math';
import { faceAlongFlight } from '@engine/combat/faceAlongFlight';

describe('faceAlongFlight', () => {
  it.each([[1, 0, 0], [0, -1, 0], [-1, 2, 3], [2, 1, -1]])('points +Y along (%d, %d, %d) without rolling', (x, y, z) => {
    const model = { quaternion: new Quaternion() };
    const from = new Vector3(4, 5, 6);
    const flight = new Vector3(x, y, z);
    faceAlongFlight(model, from, from.clone().add(flight));
    const forward = new Vector3(0, 1, 0).applyQuaternion(model.quaternion);
    expect(forward.distanceTo(flight.normalize())).toBeLessThan(1e-5);
    expect(new Vector3(1, 0, 0).applyQuaternion(model.quaternion).z).toBeCloseTo(0);
  });
});
