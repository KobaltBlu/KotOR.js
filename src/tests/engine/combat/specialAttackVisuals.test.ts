/**
 * Special attacks flash on the weapon: which visual, on which hand, and where.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { TwoDAManager: { datatables: new Map([['visualeffects', {
    getByID: (id: number) => ({ imp_impact_node: id === 4038 ? '****' : `vfx_${id}` }),
  }]]) } },
}));

import { getSpecialAttackVisual, playSpecialAttackVisual } from '@engine/combat/specialAttackVisuals';
import { CombatFeatType as Feat } from '@core/enums/combat/CombatFeatType';

describe('getSpecialAttackVisual', () => {
  it.each([
    [Feat.IMPROVED_POWER_ATTACK, 4027, 4012],
    [Feat.MASTER_POWER_ATTACK, 4028, 4019],
    [Feat.IMPROVED_CRITICAL_STRIKE, 4025, 4014],
    [Feat.MASTER_CRITICAL_STRIKE, 4026, 4018],
    [Feat.IMPROVED_FLURRY, 4030, 4021],
    [Feat.MASTER_FLURRY, 4031, 4017],
  ])('melee feat %i has one visual for blades and one for double blades', (feat, blade, staff) => {
    expect([1, 2, 3, 4, 5].map((digit) => getSpecialAttackVisual(feat, digit))).toEqual([0, blade, staff, blade, 0]);
  });

  it.each([
    [Feat.IMPROVED_POWER_BLAST, 4013],
    [Feat.MASTER_POWER_BLAST, 4029],
    [Feat.SNIPER_SHOT, 4038],
    [Feat.IMPROVED_SNIPER_SHOT, 4015],
    [Feat.MASTER_SNIPER_SHOT, 4020],
    [Feat.IMPROVED_RAPID_SHOT, 4022],
    [Feat.MASTER_RAPID_SHOT, 4016],
  ])('ranged feat %i looks the same from every blaster', (feat, row) => {
    expect([5, 6, 7].map((digit) => getSpecialAttackVisual(feat, digit))).toEqual([row, row, row]);
  });

  it.each([Feat.POWER_ATTACK, Feat.CRITICAL_STRIKE, Feat.FLURRY, Feat.POWER_BLAST, Feat.RAPID_SHOT, 0, -1])(
    'feat %i shows nothing', (feat) => {
      expect([2, 3, 4, 5, 6, 7].some((digit) => getSpecialAttackVisual(feat, digit))).toBe(false);
    });
});

describe('playSpecialAttackVisual', () => {
  const right = { playSpecialAttackVisual: jest.fn() };
  const left = { playSpecialAttackVisual: jest.fn() };
  const holder = (digit: number): any => ({
    getCombatAnimationWeaponType: () => digit, equipment: { RIGHTHAND: right, LEFTHAND: left },
  });
  beforeEach(() => jest.clearAllMocks());

  it('one weapon plays it on the main hand only', () => {
    playSpecialAttackVisual(holder(2), Feat.IMPROVED_FLURRY, false);
    expect(right.playSpecialAttackVisual).toHaveBeenCalledWith('vfx_4030', '');
    expect(left.playSpecialAttackVisual).not.toHaveBeenCalled();
  });

  it.each([[4, Feat.IMPROVED_FLURRY, false, 'vfx_4030', ''], [6, Feat.MASTER_RAPID_SHOT, true, 'vfx_4016', 'bullethook']])(
    'two weapons (%i) both play it', (digit, feat, ranged, resRef, node) => {
      playSpecialAttackVisual(holder(digit), feat, ranged);
      expect(right.playSpecialAttackVisual).toHaveBeenCalledWith(resRef, node);
      expect(left.playSpecialAttackVisual).toHaveBeenCalledWith(resRef, node);
    });

  it('a row without a model plays nothing', () => {
    playSpecialAttackVisual(holder(7), Feat.SNIPER_SHOT, true);
    expect(right.playSpecialAttackVisual).not.toHaveBeenCalled();
  });
});
