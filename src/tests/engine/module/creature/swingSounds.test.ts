/**
 * Whose sounds a swing makes, and which of them.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { GameState } from '@engine/runtime/GameState';
import { SWWeaponSound } from '@engine/rules/SWWeaponSound';

const kept = GameState.SWRuleSet;
afterEach(() => { jest.restoreAllMocks(); GameState.SWRuleSet = kept; });

describe('swing sounds', () => {
  it('come from the main hand, a lightsaber in the off hand, or bare hands', () => {
    const [unarmed, sword, saber] = ['Unarmed', 'Sword', 'Lightsaber'].map((label) => SWWeaponSound.From2DA({ label }));
    (GameState as any).SWRuleSet = { weaponSounds: [unarmed, sword, saber] };
    const row = (RIGHTHAND?: any, LEFTHAND?: any) =>
      (Creature.prototype as any).getPlaySwingWeaponSound.call({ equipment: { RIGHTHAND, LEFTHAND } }).label;
    const blade = { weaponSound: sword, isLightsaber: () => false };
    const beam = { weaponSound: saber, isLightsaber: () => true };
    expect([row(), row(undefined, blade), row(blade), row(blade, blade), row(blade, beam)])
      .toEqual(['Unarmed', 'Unarmed', 'Sword', 'Sword', 'Lightsaber']);
  });

  it('are picked evenly', () => {
    const sounds = SWWeaponSound.From2DA({ swingtwirl0: 'a', swingtwirl1: 'b', swingtwirl2: 'c', clash0: 'd', clash1: 'e' });
    const random = jest.spyOn(Math, 'random');
    const pick = (value: number, get: () => string) => { random.mockReturnValue(value); return get(); };
    expect([0.2, 0.34, 0.9].map((value) => pick(value, () => sounds.getSwingTwirlResRef()))).toEqual(['a', 'b', 'c']);
    expect([0.4, 0.6].map((value) => pick(value, () => sounds.getClashResRef()))).toEqual(['d', 'e']);
  });
});

it('blades that meet flash only on a body with a place for it', () => {
  const spawn = jest.fn(() => undefined);
  const context = new Proxy({}, { get: spawn });
  const host: any = { model: { getNodeWorldPosition: () => false }, position: { x: 0, y: 0, z: 0 }, context };
  CreatureAnimationService.prototype.showLightSaberContactVisual.call({ host });
  expect(spawn).not.toHaveBeenCalled();
});
