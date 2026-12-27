/**
 * Knockdowns in each game, and states on plot characters.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { SWRuleSet: { racialTypeCount: 26 } };
const mockRebalance = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/combat/combatLog', () => ({ sendFeedbackToBoth: jest.fn() }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));
jest.mock('@engine/effects/linkImmunity', () => ({ isLinkImmune: () => false }));
jest.mock('@engine/effects/setStateEffect', () => ({
  ...(jest.requireActual('@engine/effects/setStateEffect') as object),
  applySetAIStateChild: (): void => undefined,
  rebalanceSetState: (...args: any[]) => mockRebalance(...args),
}));

import { GameEffectSetStateType as State } from '@core/enums/effects/GameEffectSetStateType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureAnimState as Pose } from '@core/enums/module/ModuleCreatureAnimState';
import { EffectKnockdown, knockdownPose } from '@engine/effects/EffectKnockdown';
import { EffectSetState } from '@engine/effects/EffectSetState';
import { Vector3 } from '@math';

const creatureAt = (x = 0, y = 0, rest: any = {}): any => ({
  creature: true, position: new Vector3(x, y, 0), getFacingVector: () => new Vector3(0, 1, 0),
  effects: [], addEffect: jest.fn(), setAnimationState: jest.fn(), setCommadable: jest.fn(), ...rest,
});
const knock = (target: any, attacker?: any) => {
  const effect = new EffectKnockdown();
  if(attacker) effect.setCreator(attacker);
  effect.object = target;
  effect.onApply();
  return effect;
};

beforeEach(() => {
  mockRebalance.mockReset();
  mockState.GameKey = GameEngineType.TSL;
  mockState.GameEffectFactory = { EffectSetState };
});

describe('knockdown', () => {
  it('only counts as facing the attacker within 45 degrees', () => {
    const target = creatureAt();
    expect(knockdownPose(target, creatureAt(0, 3))).toBe(Pose.KNOCKED_DOWN2);
    expect(knockdownPose(target, creatureAt(3, 0))).toBe(Pose.KNOCKED_DOWN);
    expect(knockdownPose(target, creatureAt(0, -3))).toBe(Pose.KNOCKED_DOWN);
    expect(knockdownPose(target)).toBe(Pose.KNOCKED_DOWN2);
  });

  it('adds the knockdown state in TSL', () => {
    const target = creatureAt();
    knock(target, creatureAt(0, 3));
    expect(target.addEffect.mock.calls[0][0].getInt(0)).toBe(State.KNOCKDOWN);
  });

  it('only stops orders in K1, until the creature is up', () => {
    mockState.GameKey = GameEngineType.KOTOR;
    const target = creatureAt();
    const effect = knock(target, creatureAt(0, 3));
    expect(target.addEffect).not.toHaveBeenCalled();
    expect(target.setCommadable).toHaveBeenLastCalledWith(0);
    effect.onRemove();
    expect(target.setCommadable).toHaveBeenLastCalledWith(1);
  });

  it('an immunity against one race leaves the others able to knock down', () => {
    const effects = [{ type: GameEffectType.EffectImmunity, getInt: (i: number) => [0x1c, 5, 0][i] }];
    expect(knock(creatureAt(0, 0, { effects }), creatureAt(0, 3, { race: 6 })).applied).toBe(true);
    expect(knock(creatureAt(0, 0, { effects }), creatureAt(0, 3, { race: 5 })).applied).toBeFalsy();
  });
});

describe('states on plot characters', () => {
  it.each([State.SLEEP, State.CUT_SCENE_PARALYZE, State.CUT_SCENE_STUNNED])('state %i holds them', (state) => {
    const effect = new EffectSetState();
    effect.setInt(0, state);
    effect.object = creatureAt(0, 0, { plot: true });
    effect.onApply();
    expect(effect.applied).toBe(true);
    expect(mockRebalance).toHaveBeenCalled();
  });
});
