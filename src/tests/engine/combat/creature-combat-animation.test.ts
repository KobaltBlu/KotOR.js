/**
 * Fights with beasts (appearance MODELTYPE S/L: kath hounds, kinrath,
 * cannoks) never use the c*aN duel set. The beast plays its claw clips and
 * whoever fights it plays the creature-fight set for their weapon.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { party: [] } } }));

import { resolveCreatureCombatMeleeAnimation } from '@engine/combat/combat-dueling';

const creature = (modeltype: string): any => ({
  objectType: GameObjectType.Creature,
  getAppearance: () => ({ modeltype }),
});

const beast = creature('S');
const human = creature('B');
const clips = (...names: string[]) => (name: string) => names.includes(name);
const first = () => 0.1;
const second = () => 0.9;

describe('creature combat melee animation', () => {
  it('plays a beast\'s claw clips in an engaged round when its model has them', () => {
    const options = { dueling: true, weaponDigit: 0, hasFeat: false, hasAnimation: clips('m0a1', 'm0a2', 'g0a1', 'g0a2') };
    expect(resolveCreatureCombatMeleeAnimation(beast, human, { ...options, random: first })).toBe('m0a1');
    expect(resolveCreatureCombatMeleeAnimation(beast, human, { ...options, random: second })).toBe('m0a2');
  });

  it('falls back to g0aN for a beast without m0a1, and outside engaged rounds', () => {
    expect(resolveCreatureCombatMeleeAnimation(beast, human, { dueling: true, weaponDigit: 0, hasFeat: false, hasAnimation: clips('g0a1'), random: first })).toBe('g0a1');
    expect(resolveCreatureCombatMeleeAnimation(beast, human, { dueling: false, weaponDigit: 0, hasFeat: false, hasAnimation: clips('m0a1'), random: second })).toBe('g0a2');
  });

  it('ignores feats for the beast', () => {
    expect(resolveCreatureCombatMeleeAnimation(beast, human, { dueling: true, weaponDigit: 0, hasFeat: true, hasAnimation: clips('m0a1'), random: first })).toBe('m0a1');
  });

  it('gives someone fighting a beast the creature-fight set for their weapon', () => {
    const at = (weaponDigit: number) => resolveCreatureCombatMeleeAnimation(human, beast, { dueling: true, weaponDigit, hasFeat: false, hasAnimation: () => true, random: first });
    expect(at(1)).toBe('g1a1');
    expect(at(2)).toBe('m2a1');
    expect(at(3)).toBe('m3a1');
    expect(at(4)).toBe('m4a1');
    expect(at(8)).toBe('g8a1');
    expect(at(5)).toBeUndefined();
  });

  it('leaves feats and unengaged rounds against a beast to the usual clips', () => {
    expect(resolveCreatureCombatMeleeAnimation(human, beast, { dueling: true, weaponDigit: 2, hasFeat: true, hasAnimation: () => true })).toBeUndefined();
    expect(resolveCreatureCombatMeleeAnimation(human, beast, { dueling: false, weaponDigit: 2, hasFeat: false, hasAnimation: () => true })).toBeUndefined();
  });

  it('does nothing when no beast is in the fight', () => {
    expect(resolveCreatureCombatMeleeAnimation(human, creature('F'), { dueling: true, weaponDigit: 2, hasFeat: false, hasAnimation: () => true })).toBeUndefined();
  });
});
