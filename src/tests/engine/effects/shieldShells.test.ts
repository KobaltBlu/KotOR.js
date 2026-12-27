/**
 * Several glowing shells on one creature: the newest shows, and the one under
 * it comes back when it ends.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';

const on = (object: any): any => Object.assign(Object.create(EffectVisualEffect.prototype), { object });

describe('shells and distortion', () => {
  it('a short shell leaves the energy shield under it', () => {
    const creature: any = { objectType: GameObjectType.Creature, forceShieldTexture: '' };
    const [shield, jolt] = [on(creature), on(creature)];
    shield.applyBumpedOutShell(1401);
    const glow = creature.forceShieldTexture;
    jolt.applyBumpedOutShell(1405);
    expect(creature.forceShieldTexture).not.toBe(glow);
    jolt.removeBumpedOutShell();
    expect(creature.forceShieldTexture).toBe(glow);
    shield.removeBumpedOutShell();
    expect(creature.forceShieldTexture).toBe('');
  });

  it('an object stays distorted until the last effect ends', () => {
    const object: any = {};
    const [first, second] = [on(object), on(object)];
    first.applyDistortionProgFX(1800);
    second.applyDistortionProgFX(1800);
    first.removeDistortionProgFX();
    expect(object.distortion).toBe(true);
    second.removeDistortionProgFX();
    expect(object.distortion).toBe(false);
  });
});
