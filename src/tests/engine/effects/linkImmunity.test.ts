/**
 * Which immunities stop which effects, alone or linked, and who is told.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { SWRuleSet: { racialTypeCount: 26 } };
const mockTold = jest.fn();
const mockTables = new Map<string, any>();
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/combat/combatLog', () => ({ sendFeedbackToBoth: (...a: any[]) => mockTold(...a) }));
jest.mock('@core/managers/TwoDAManager', () => ({ TwoDAManager: { datatables: mockTables } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));

import { GameEffectSetStateType as State } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { isLinkImmune } from '@engine/effects/linkImmunity';

// The shipped table's first columns, and some of its rows.
const TYPES = [
  'all', 'mind', 'poison', 'disease', 'fear', 'trap', 'paralysis', 'blindness', 'deafness', 'slow', 'entangle',
  'silence', 'stun', 'sleep', 'charm', 'dominate', 'confused', 'cursed', 'dazed', 'ability_dec',
];
const row = (...on: string[]) => Object.fromEntries(TYPES.map((type) => [type, on.includes(type) ? '1' : '0']));
const ROWS: Record<number, any> = {
  2: row('all', 'poison'), 3: row('all', 'ability_dec'), 18: row('all', 'paralysis', 'entangle'),
  19: row('mind', 'stun', 'dazed'), 21: row('stun', 'dazed'), 26: row('mind', 'stun', 'dazed'),
};

const creator = { creature: true };
const effect = (type: T, state = 0): any => ({ type, getInt: () => state, getCreator: () => creator });
const state = (value: State) => effect(T.EffectSetState, value);
const link = (effect1: any, effect2: any): any => ({ type: T.EffectLink, effect1, effect2 });
const immuneTo = (type: number, race = 26): any => ({
  effects: [{ type: T.EffectImmunity, getInt: (i: number) => [type, race, 0][i] }],
});

beforeEach(() => {
  mockTold.mockReset();
  mockState.GameKey = GameEngineType.KOTOR;
  mockTables.set('gameeffects', { columns: ['__rowlabel', 'label', ...TYPES], rows: ROWS });
});

describe('isLinkImmune', () => {
  it('a protected mind is safe from stuns, and both sides are told', () => {
    const target = immuneTo(1);
    expect(isLinkImmune(target, state(State.CUT_SCENE_STUNNED))).toBe(true);
    expect(mockTold).toHaveBeenCalledWith(target, creator, 0x84, [target]);
    expect(isLinkImmune(target, state(State.DROID_STUN))).toBe(false);
    expect(isLinkImmune(target, state(State.CUT_SCENE_PARALYZE))).toBe(false);
  });

  it('uses the effect, not its first number', () => {
    expect(isLinkImmune(immuneTo(2), effect(T.EffectPoison, 1))).toBe(true);
    expect(isLinkImmune(immuneTo(1), effect(T.EffectAbilityDecrease, 1))).toBe(false);
    expect(isLinkImmune(immuneTo(19), effect(T.EffectAbilityDecrease, 1))).toBe(true);
  });

  it('looks through links, but never at visuals', () => {
    const stun = state(State.CUT_SCENE_STUNNED);
    expect(isLinkImmune(immuneTo(12), link(effect(T.EffectVisualEffect, 12), link(effect(T.EffectVisualEffect), stun)))).toBe(true);
    expect(isLinkImmune(immuneTo(12), link(effect(T.EffectVisualEffect, 12), effect(T.EffectPoison)))).toBe(false);
  });

  it('immunity to everything stops what the table lists under all, without a message', () => {
    expect(isLinkImmune(immuneTo(0), effect(T.EffectPoison))).toBe(true);
    expect(mockTold).not.toHaveBeenCalled();
  });

  it('immunity against one race does not count', () => {
    expect(isLinkImmune(immuneTo(12, 6), state(State.CUT_SCENE_STUNNED))).toBe(false);
  });

  it('knows Mind Trick in TSL only', () => {
    expect(isLinkImmune(immuneTo(1), state(State.MIND_TRICK))).toBe(false);
    mockState.GameKey = GameEngineType.TSL;
    expect(isLinkImmune(immuneTo(1), state(State.MIND_TRICK))).toBe(true);
  });
});
