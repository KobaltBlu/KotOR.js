/**
 * A creature sent to its place in a formation, by a script.
 * @jest-environment node
 */
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameObjectType } from '@core/enums/module/GameObjectType';
import { setCreatureFormation } from '@engine/pathfinding/partyFormation';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

class Order {
  params: any[] = [];
  setParameter(i: number, _type: number, value: any){ this.params[i] = value; }
}

it('walks right up to its place without a time limit, then looks where the leader looks', () => {
  Object.assign(GameState as any, {
    SWRuleSet: { formations: [{ angles: [0, 180], distances: [0, 2] }] },
    ActionFactory: { ActionMoveToPoint: Order, ActionChangeFacingPoint: Order },
  });
  const orders: Order[] = [];
  const objectType = GameObjectType.GameObject | GameObjectType.Creature;
  const leader: any = { objectType, position: new Vector3(10, 10, 0), getXOrientation: () => 1, getYOrientation: () => 0 };
  const follower: any = {
    objectType, position: new Vector3(0, 0, 0), actionQueue: { add: (order: Order) => orders.push(order) },
    clearAllActions: jest.fn(),
  };
  expect(setCreatureFormation(leader, follower, 0, 1)).toBe(true);
  const [move, face] = orders;
  expect([move.params[6], move.params[8]]).toEqual([0, 0]);
  expect(face.params[0]).toBeCloseTo(move.params[0] + 1, 6);
  expect(face.params[1]).toBeCloseTo(move.params[1], 6);
});
