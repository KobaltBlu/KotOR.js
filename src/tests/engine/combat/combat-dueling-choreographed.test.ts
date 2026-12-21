/**
 * Which pairs of fighters trade duel blows (the c*aN set).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const game: { GameKey: string } = { GameKey: "KOTOR" };
jest.mock('@engine/runtime/GameState', () => ({ GameState: game }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { FEAT_UNARMED_DUEL, resolveChoreographedState } from '@engine/combat/combat-dueling';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';

function fighter(wield?: WeaponWield, ranged = false, feats: number[] = []): any {
  const RIGHTHAND = wield === undefined ? undefined : {
    getWeaponWield: () => wield,
    isRangedWeapon: () => ranged,
  };
  return { equipment: { RIGHTHAND }, getHasFeat: (id: number) => feats.includes(id) };
}

describe('resolveChoreographedState', () => {
  it('duels two sword fighters', () => {
    game.GameKey = GameEngineType.KOTOR;
    expect(resolveChoreographedState(fighter(WeaponWield.ONE_HANDED_SWORD), fighter(WeaponWield.TWO_HANDED_SWORD))).toBe(true);
  });

  it('never duels with a stun baton, on either side', () => {
    game.GameKey = GameEngineType.KOTOR;
    expect(resolveChoreographedState(fighter(WeaponWield.STUN_BATON), fighter(WeaponWield.ONE_HANDED_SWORD))).toBe(false);
    expect(resolveChoreographedState(fighter(WeaponWield.ONE_HANDED_SWORD), fighter(WeaponWield.STUN_BATON))).toBe(false);
  });

  it('never duels a blaster', () => {
    game.GameKey = GameEngineType.KOTOR;
    expect(resolveChoreographedState(fighter(WeaponWield.ONE_HANDED_SWORD), fighter(WeaponWield.BLASTER_PISTOL, true))).toBe(false);
  });

  it('duels two unarmed fighters with the feat in TSL only', () => {
    const a = fighter(undefined, false, [FEAT_UNARMED_DUEL]);
    const b = fighter(undefined, false, [FEAT_UNARMED_DUEL]);
    game.GameKey = GameEngineType.TSL;
    expect(resolveChoreographedState(a, b)).toBe(true);
    expect(resolveChoreographedState(a, fighter(undefined))).toBe(false);
    expect(resolveChoreographedState(a, fighter(WeaponWield.ONE_HANDED_SWORD))).toBe(false);
    game.GameKey = GameEngineType.KOTOR;
    expect(resolveChoreographedState(a, b)).toBe(false);
  });
});
