/**
 * An item queued in combat: TSL keeps a friendly item, a grenade or a rocket on
 * its target. K1 uses all of them on the spot.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

class ItemCast { params: any[] = []; setParameter(i: number, _t: unknown, v: unknown){ this.params[i] = v; } }
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', ActionFactory: { get ActionItemCastSpell(){ return ItemCast; } } },
}));
jest.mock('@engine/combat/CombatRound', () => ({ CombatRound: { ROUND_LENGTH: 3000 } }));
jest.mock('@engine/pathfinding/forcePushLoco', () => ({ isForcePushRecovering: () => false }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { ActionCombat } from '@engine/actions/ActionCombat';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { GameState } from '@engine/runtime/GameState';

function castOf(game: GameEngineType, itemType: number, hostilesetting: number, over: any = {}){
  (GameState as any).GameKey = game;
  const queue: ItemCast[] = [];
  const action = new ActionCombat();
  (action as any).owner = {
    id: 1, getCommadable: () => true, setActivity: jest.fn(), actionQueue: { unshift: (a: ItemCast) => queue.push(a) },
    combatRound: { scheduledActionList: [{
      actionType: CombatActionType.ITEM_CAST_SPELL, target: { id: 2, isDead: () => false, position: { x: 1, y: 2, z: 3 } },
      spell: { id: 5, forcehostile: 0, hostilesetting }, item: { id: 3, baseItem: { itemType } }, ...over,
    }] },
  };
  action.update();
  return queue[0].params;
}

const { KOTOR, TSL } = GameEngineType;
const NONE = GameObjectConstant.OBJECT_INVALID;

describe('queued item target', () => {
  it.each([
    ['TSL friendly item', TSL, 0, 0, 2],
    ['TSL grenade', TSL, 6, 1, 2],
    ['TSL rocket', TSL, 0x31, 1, 2],
    ['TSL other hostile item', TSL, 0, 1, NONE],
    ['K1 friendly item', KOTOR, 0, 0, NONE],
    ['K1 grenade', KOTOR, 6, 1, NONE],
  ])('%s', (_name, game, itemType, hostile, expected) => {
    expect(castOf(game as GameEngineType, itemType as number, hostile as number)[0]).toBe(expected);
  });

  it('goes to the spot it was ordered at, even with a hostile power', () => {
    const spell = { id: 5, forcehostile: 1, hostilesetting: 1 };
    expect(castOf(KOTOR, 6, 1, { spell }).slice(2, 5)).toEqual([1, 2, 3]);
    const cast = castOf(KOTOR, 6, 1, { spell, targetPosition: { x: 7, y: 8, z: 0 } });
    expect([cast[0], ...cast.slice(2, 5)]).toEqual([NONE, 7, 8, 0]);
  });
});
