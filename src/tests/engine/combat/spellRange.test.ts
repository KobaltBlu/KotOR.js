/**
 * resolve spell range / spell-range helpers.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: undefined as any,
  },
}));

import {
  getCounterSpellRange,
  getSpellReach,
  isWithinSpellCastRange,
  normalizeSpellRangeLetter,
  resolveSpellCastRange,
} from '@engine/combat/spellRange';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const creature = (creperspace: number): any => ({
  objectType: GameObjectType.GameObject | GameObjectType.Creature, getAppearance: () => ({ creperspace }),
});

describe('resolve spell range personal remap', () => {
  it('engine: P remaps to T before primary lookup', () => {
    expect(normalizeSpellRangeLetter('P')).toBe('T');
    expect(normalizeSpellRangeLetter('p')).toBe('T');
    expect(normalizeSpellRangeLetter('T')).toBe('T');
    expect(normalizeSpellRangeLetter('M')).toBe('M');
  });

  it('P and T share Touch primary fallback (2.25)', () => {
    expect(resolveSpellCastRange('P')).toBe(2.25);
    expect(resolveSpellCastRange('T')).toBe(2.25);
  });

  it('same-object is always in range; P uses Touch distance for others', () => {
    expect(isWithinSpellCastRange('P', 99, true)).toBe(true);
    expect(isWithinSpellCastRange('P', 1.0, false)).toBe(true);
    expect(isWithinSpellCastRange('P', 3.0, false)).toBe(false);
  });
});

describe('how far a power reaches', () => {
  it('counts the room both creatures take up', () => {
    const rancor = creature(2.6);
    expect(getSpellReach('S', creature(0.6), rancor)).toBeCloseTo(13);
    expect(isWithinSpellCastRange('S', 12.9, false, creature(0.6), rancor)).toBe(true);
    expect(isWithinSpellCastRange('S', 13.1, false, creature(0.6), rancor)).toBe(false);
  });

  it('counts only the caster when aimed at a door or a spot', () => {
    expect(getSpellReach('S', creature(0.6), { objectType: GameObjectType.GameObject | GameObjectType.Door } as any)).toBeCloseTo(10.5);
    expect(getSpellReach('S', creature(0.6))).toBeCloseTo(10.5);
  });

  it('includes its very edge', () => {
    expect(isWithinSpellCastRange('S', 10, false)).toBe(true);
  });

  it('is long for countering a power', () => {
    expect(getCounterSpellRange()).toBe(28);
  });
});
