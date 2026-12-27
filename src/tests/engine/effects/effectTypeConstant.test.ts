/**
 * @jest-environment node
 *
 * Scripts know effects by their EFFECT_TYPE_* number (nwscript.nss), which
 * is not the number the engine keeps.
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { getEffectTypeConstant } from '@engine/effects/effectTypeConstant';
import { getForceResistanceBonus } from '@engine/effects/effectBonuses';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const effect = (type: number, first = 0) => ({ type, getInt: (i: number) => i ? 0 : first }) as any;

describe('GetEffectType', () => {
  it.each([
    ['EffectPoison', 31], ['EffectVisualEffect', 75], ['EffectHaste', 36], ['EffectDisguise', 62],
    ['EffectDamageResistance', 1], ['EffectAreaOfEffect', 20], ['EffectSkillIncrease', 54],
    ['EffectDamageImmunityIncrease', 44], ['EffectDamageShield', 60], ['EffectForceJump', 77],
  ] as [keyof typeof GameEffectType, number][])('%s is %p to a script', (name, constant) => {
    expect(getEffectTypeConstant(effect(GameEffectType[name] as number))).toBe(constant);
  });

  it.each([[1, 24], [2, 25], [3, 35], [4, 29], [5, 27], [6, 30], [16, 79], [18, 80], [19, 81], [7, 0]])(
    'state %p is %p', (state, constant) => {
      expect(getEffectTypeConstant(effect(GameEffectType.EffectSetState, state))).toBe(constant);
    });

  it('is 0 for no effect and for kinds without a name, and the command uses it', () => {
    expect(getEffectTypeConstant(undefined)).toBe(0);
    expect(getEffectTypeConstant(effect(GameEffectType.EffectKnockdown))).toBe(0);
    const action = (NWScriptDefK1.Actions as any)[170].action;
    expect(action.call({}, [effect(GameEffectType.EffectPoison)])).toBe(31);
    expect(action.call({}, [undefined])).toBe(0);
  });
});

describe('Force resistance', () => {
  const up = (n: number) => effect(GameEffectType.EffectForceResistanceIncrease, n);
  const down = (n: number) => effect(GameEffectType.EffectForceResistanceDecrease, n);
  it.each([
    [[up(10), up(15)], 15],
    [[up(15), down(5), down(4)], 10],
    [[up(5), down(9)], 0],
    [[up(500)], 128],
    [[], 0],
  ])('case %#', (effects, expected) => {
    expect(getForceResistanceBonus({ effects } as any)).toBe(expected);
  });
});
