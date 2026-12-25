/**
 * Idle look tracking must preserve post-anim hturn.x (female +/-0.1745 cancel).
 * Active look must not accumulate pitch across frames.
 * Tiny Euler drift must not bake look into the anim baseline.
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { Vector3 } from '@math';
import { Node } from '@gpu/scene/Node';
import { appliedHeadLookPitch, applyHeadTrackingToHturn, headLookPitch, headWorldPitch, stripHeadTrackingFromHturn } from '@engine/module/creature/applyHeadTrackingToHturn';

function makeHturn(x: number, z = 0) {
  return { rotation: { x, z }, userData: {} as Record<string, unknown> };
}

describe('applyHeadTrackingToHturn', () => {
  test('idle look (yaw/pitch ~0) preserves female hturn bind cancel', () => {
    const hturn = makeHturn(0.1745, 0.02);
    applyHeadTrackingToHturn(hturn, 0, 0);
    expect(hturn.rotation.x).toBeCloseTo(0.1745);
    expect(hturn.rotation.z).toBeCloseTo(0.02);
  });

  test('active yaw replaces z; active pitch adds onto anim x once', () => {
    const hturn = makeHturn(0.1745, 0);
    applyHeadTrackingToHturn(hturn, 0.3, -0.1);
    expect(hturn.rotation.z).toBeCloseTo(0.3);
    expect(hturn.rotation.x).toBeCloseTo(0.0745);
  });

  test('repeated frames with constant pitch do not accumulate (listen-style sticky bone)', () => {
    const hturn = makeHturn(0.1745, 0);
    for(let i = 0; i < 100; i++){
      // Anim did not overwrite hturn (sticky pose from last compose)
      applyHeadTrackingToHturn(hturn, 0.05, -0.11);
    }
    expect(hturn.rotation.x).toBeCloseTo(0.1745 - 0.11);
    expect(Math.abs(hturn.rotation.x)).toBeLessThan(1);
  });

  test('anim overwrite each frame still applies full look pitch', () => {
    const hturn = makeHturn(0.1745, 0);
    for(let i = 0; i < 50; i++){
      hturn.rotation.x = 0.1745; // anim reset
      hturn.rotation.z = 0;
      applyHeadTrackingToHturn(hturn, 0.2, -0.11);
    }
    expect(hturn.rotation.x).toBeCloseTo(0.1745 - 0.11);
    expect(hturn.rotation.z).toBeCloseTo(0.2);
  });

  test('clearing look restores anim baseline', () => {
    const hturn = makeHturn(0.1745, 0);
    applyHeadTrackingToHturn(hturn, 0.2, -0.11);
    applyHeadTrackingToHturn(hturn, 0, 0);
    expect(hturn.rotation.x).toBeCloseTo(0.1745);
    expect(hturn.rotation.z).toBeCloseTo(0);
  });

  test('small x drift after compose does not double pitch', () => {
    const hturn = makeHturn(0, 0);
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);
    expect(hturn.rotation.x).toBeCloseTo(-0.05);
    expect(hturn.userData._hturnAnimX).toBeCloseTo(0);

    // Euler/quat noise larger than the old 1e-4 threshold
    hturn.rotation.x += 2e-4;
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);

    expect(hturn.userData._hturnAnimX).toBeCloseTo(0);
    expect(hturn.rotation.x).toBeCloseTo(-0.05);
  });

  test('small z drift after compose does not bake look yaw into anim baseline', () => {
    const hturn = makeHturn(0, 0);
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);
    expect(hturn.rotation.z).toBeCloseTo(0.05);
    expect(hturn.userData._hturnAnimZ).toBeCloseTo(0);

    hturn.rotation.z += 2e-4;
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);

    expect(hturn.userData._hturnAnimZ).toBeCloseTo(0);
    expect(hturn.rotation.z).toBeCloseTo(0.05);
  });

  test('strip then anim reset then apply does not double pitch', () => {
    const hturn = makeHturn(0, 0);
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);
    expect(hturn.rotation.x).toBeCloseTo(-0.05);

    stripHeadTrackingFromHturn(hturn);
    expect(hturn.rotation.x).toBeCloseTo(0);

    hturn.rotation.x = 0;
    hturn.rotation.z = 0;
    applyHeadTrackingToHturn(hturn, 0.05, -0.05);

    expect(hturn.userData._hturnAnimX).toBeCloseTo(0);
    expect(hturn.rotation.x).toBeCloseTo(-0.05);
  });

  test('strip before apply prevents blend-remnant baseline bake', () => {
    const hturn = makeHturn(0, 0);
    applyHeadTrackingToHturn(hturn, 0, -0.2618);
    expect(hturn.rotation.x).toBeCloseTo(-0.2618);

    // Contaminated mid-blend remnant (would bake without strip)
    hturn.rotation.x = -0.20;
    stripHeadTrackingFromHturn(hturn);
    expect(hturn.rotation.x).toBeCloseTo(0);

    applyHeadTrackingToHturn(hturn, 0, -0.2618);
    expect(hturn.userData._hturnAnimX).toBeCloseTo(0);
    expect(hturn.rotation.x).toBeCloseTo(-0.2618);
  });
});

describe('headLookPitch', () => {
  const limit = Math.PI / 3;

  test('takes the animation bow out, so the head ends level with a level target', () => {
    // Listen bows the neck 0.227 down; last frame's look put 0.095 more on top.
    const pitch = headLookPitch(0, -0.322, -0.095, limit);
    expect(pitch).toBeCloseTo(0.227);
    // The head then points where the target is: posed bow plus look.
    expect(-0.227 + pitch).toBeCloseTo(0);
  });

  test('aims up and down with the target, within the limit', () => {
    expect(headLookPitch(0.2, 0, 0, limit)).toBeCloseTo(0.2);
    expect(headLookPitch(-0.3, 0, 0, limit)).toBeCloseTo(-0.3);
    expect(headLookPitch(2, 0, 0, limit)).toBeCloseTo(limit);
  });

  test('reads the head world pitch from its forward axis and the look already applied', () => {
    const down = -0.3;
    const elements = [1, 0, 0, 0, 0, Math.cos(down), Math.sin(down), 0, 0, -Math.sin(down), Math.cos(down), 0, 0, 0, 0, 1];
    expect(headWorldPitch({ elements })).toBeCloseTo(down);
    const hturn = makeHturn(0.1745);
    expect(appliedHeadLookPitch(hturn)).toBe(0);
    applyHeadTrackingToHturn(hturn, 0.2, -0.1);
    expect(appliedHeadLookPitch(hturn)).toBeCloseTo(-0.1);
  });
});

describe('head tracking on a scene node', () => {
  /** The writes the long way: every angle set and the matrix composed each time. */
  function longWay(node: Node, yaw: number, pitch: number, state: { x: number; z: number }) {
    node.rotation.set(state.x + (Math.abs(pitch) > 0.001 ? pitch : 0), node.rotation.y, Math.abs(yaw) > 0.001 ? yaw : state.z);
    node.updateMatrix();
  }

  test('leaves a settled head alone and still lands on the same matrix', () => {
    const node = new Node(), other = new Node(), state = { x: 0, z: 0 };
    let skipped = 0;
    for(let frame = 0; frame < 300; frame++){
      const yaw = frame % 100 < 40 ? 0 : Math.sin(frame / 9), pitch = frame % 100 < 60 ? 0 : 0.2;
      stripHeadTrackingFromHturn(node as never);
      other.rotation.set(state.x, other.rotation.y, state.z);
      // A clip that turns the neck now and then.
      if(frame % 25 === 0){
        for(const n of [node, other]) n.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.1 + frame / 1000);
        state.x = other.rotation.x;
        state.z = other.rotation.z;
      }
      if(!applyHeadTrackingToHturn(node as never, yaw, pitch)) skipped++;
      longWay(other, yaw, pitch, state);
      node.matrix.elements.forEach((v, i) => expect(v).toBeCloseTo(other.matrix.elements[i], 12));
    }
    expect(skipped).toBeGreaterThan(60);
  });

  test('a write from elsewhere is not mistaken for its own', () => {
    const node = new Node();
    applyHeadTrackingToHturn(node as never, 0, 0);
    expect(applyHeadTrackingToHturn(node as never, 0, 0)).toBe(false);
    node.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.5);
    expect(applyHeadTrackingToHturn(node as never, 0, 0)).toBe(true);
    expect(node.rotation.z).toBeCloseTo(0.5);
    // Moved, not turned: its matrix still has to follow.
    node.position.set(1, 2, 3);
    expect(applyHeadTrackingToHturn(node as never, 0, 0)).toBe(true);
    expect(node.matrix.elements[12]).toBe(1);
  });
});
