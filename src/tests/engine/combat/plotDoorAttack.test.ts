/**
 * Striking a door that can't be broken counts as failing to open it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const signal = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { ActionFactory: { ActionPhysicalAttacks: class { setParameter(){} } } },
}));
jest.mock('@engine/actions/lockPicking', () => ({ signalFailToOpen: (...args: unknown[]) => signal(...args) }));
jest.mock('@engine/pathfinding/forcePushLoco', () => ({ isForcePushRecovering: () => false }));

import { ActionCombat } from '@engine/actions/ActionCombat';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameState } from '@engine/runtime/GameState';

const { KOTOR, TSL } = GameEngineType;

function strike(game: GameEngineType, objectType: number, plot: boolean){
  (GameState as any).GameKey = game;
  const target = { id: 2, objectType, plot };
  const action = new ActionCombat();
  (action as any).owner = {
    id: 1, objectType: GameObjectType.Creature, getCommadable: () => true, setActivity: jest.fn(),
    actionQueue: { unshift: jest.fn() },
    combatRound: { scheduledActionList: [{ actionType: CombatActionType.ATTACK, target }], setPauseTimer: jest.fn() },
  };
  action.update();
  return signal.mock.calls.length;
}

describe('striking something that cannot be damaged', () => {
  beforeEach(() => { signal.mockClear(); });

  it.each([
    ['K1 plot door', KOTOR, GameObjectType.Door, true, 1],
    ['K1 ordinary door', KOTOR, GameObjectType.Door, false, 0],
    ['K1 plot container', KOTOR, GameObjectType.Placeable, true, 0],
    ['TSL plot door', TSL, GameObjectType.Door, true, 1],
    ['TSL plot container', TSL, GameObjectType.Placeable, true, 1],
    ['TSL plot creature', TSL, GameObjectType.Creature, true, 0],
  ])('%s', (_name, game, type, plot, expected) => {
    expect(strike(game as GameEngineType, type as number, plot as boolean)).toBe(expected);
  });
});
