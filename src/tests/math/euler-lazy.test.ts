/**
 * @jest-environment node
 *
 * A node's Euler rotation follows its quaternion when read, not on every
 * quaternion write; what it reads must match converting at once.
 */
import { describe, expect, it } from '@jest/globals';
import { Node } from '@gpu/scene/Node';
import { Euler, Quaternion, Vector3 } from '@math';

const turn = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));

describe('lazy node rotation', () => {
  it('reads the angles of the quaternion as last written', () => {
    const node = new Node();
    const held = node.rotation;
    node.quaternion.copy(turn(0.1, 0.2, 0.3));
    node.quaternion.slerp(turn(0.4, -0.5, 0.6), 0.5);
    const expected = new Euler().setFromQuaternion(node.quaternion);
    expect(held.x).toBeCloseTo(expected.x, 12);
    expect(held.y).toBeCloseTo(expected.y, 12);
    expect(held.z).toBeCloseTo(expected.z, 12);
    expect(held.toArray().slice(0, 3)).toEqual([held.x, held.y, held.z]);
  });

  it('does not convert on writes nobody reads', () => {
    const node = new Node();
    let conversions = 0;
    const resolve = node.rotation._resolveCallback.bind(node.rotation);
    node.rotation._onResolve(() => { conversions++; resolve(); });
    for (let i = 0; i < 10; i++) node.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), i * 0.1);
    expect(conversions).toBe(0);
    void node.rotation.z;
    void node.rotation.x;
    expect(conversions).toBe(1);
  });

  it('keeps the quaternion when one angle is set on stale angles', () => {
    const node = new Node();
    node.quaternion.copy(turn(0.3, 0.2, 0.1));
    node.rotation.z = 0.5;
    const expected = turn(0.3, 0.2, 0.5);
    expect(node.quaternion.angleTo(expected)).toBeLessThan(1e-6);
  });

  it('reorders stale angles as the eager conversion did', () => {
    const lazy = new Node();
    lazy.quaternion.copy(turn(0.3, 0.2, 0.1));
    lazy.rotation.order = 'ZYX';

    const eager = new Euler(0.3, 0.2, 0.1);
    eager.order = 'ZYX';
    const expected = new Quaternion().setFromEuler(eager);
    expect(lazy.quaternion.angleTo(expected)).toBeLessThan(1e-6);
  });

  it('writes the quaternion from angles set whole', () => {
    const node = new Node();
    node.quaternion.copy(turn(1, 1, 1));
    node.rotation.set(0, 0, Math.PI / 2);
    expect(node.quaternion.angleTo(turn(0, 0, Math.PI / 2))).toBeLessThan(1e-6);
    expect(node.rotation.z).toBeCloseTo(Math.PI / 2);
  });
});
