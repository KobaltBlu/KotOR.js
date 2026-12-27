/**
 * Beams point from the caster's hand to the target and do not turn with the hand.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it } from '@jest/globals';
import { Node } from '@gpu';
import { Vector3 } from '@math';
import { EffectBeam } from '@engine/effects/EffectBeam';

describe('beam direction', () => {
  it('turns the beam to the target and holds it while the hand turns', () => {
    const hand = new Node();
    hand.position.set(1, 0, 1);
    hand.rotation.set(0.4, 1.1, -0.3);
    const target = new Node();
    target.position.set(1, 6, 1);
    const beam = new Node();
    hand.add(beam);
    const effect = new EffectBeam() as any;
    effect.model = Object.assign(beam, { emitterTarget: target });
    effect.aimed = effect.takeAim();
    const facing = () => {
      effect.holdAim();
      beam.updateWorldMatrix(true, false);
      return new Vector3(0, 0, 1).transformDirection(beam.matrixWorld).distanceTo(new Vector3(0, 1, 0));
    };
    expect(facing()).toBeLessThan(1e-6);
    hand.rotation.set(-1, 0.2, 2);
    expect(facing()).toBeLessThan(1e-6);
  });
});
