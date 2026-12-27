/**
 * A mine is set on a door from the door's use point. The use point of a wide
 * door is further from its centre than arm's reach, so measuring to the centre
 * would queue the same walk forever.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const objects = new Map<number, unknown>();

class FakeAction {
  params: unknown[] = [];
  constructor(public actionId: number, public groupId: number){}
  setParameter(i: number, _t: number, v: unknown){ this.params[i] = v; }
}
class FakeMove extends FakeAction {}
class FakePlay extends FakeAction {}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    ActionFactory: {
      get ActionMoveToPoint(){ return FakeMove; },
      get ActionPlayAnimation(){ return FakePlay; },
    },
    PartyManager: { party: [] as unknown[], getCurrentPlayer: (): unknown => undefined },
    GameObjectManager: {
      GetClientObjectById: (id: number) => objects.get(id),
      GetObjectById: (id: number) => objects.get(id),
    },
    GUITimingBarManager: { stopFor: () => {}, start: () => {} },
  },
}));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: { plantGroundTrap: jest.fn() } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => o?.kind === 'creature' }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: (o: any) => o?.kind === 'door' }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));
jest.mock('@engine/module/guards/isTrigger', () => ({ isTrigger: () => false }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: (o: any) => o?.kind === 'item' }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: (o: any) => !!o?.kind }));
jest.mock('@engine/combat/attackRange', () => ({
  getPathPersonalSpace: () => 0.35,
  getCreaturePersonalSpace: () => 0.4,
}));
jest.mock('@engine/combat/nearestActionPoint', () => ({
  getNearestActionPoint: () => ({ x: 0, y: -2.5, z: 0 }),
}));
jest.mock('@engine/actions/mineSkill', () => ({
  MineSkillResult: { SUCCESS: 0, FAIL: 1, FAIL_TRIGGER: 2, OWNED: 3 },
  resolveMineSetCheck: () => ({ result: 0 }),
  reportMineCheck: () => {},
  signalTrapTriggered: () => {},
}));
jest.mock('@engine/actions/mineItem', () => ({ holdsMineItem: () => true, takePlantedMine: jest.fn() }));

import { ActionSetMine } from '@engine/actions/ActionSetMine';
import { takePlantedMine } from '@engine/actions/mineItem';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';

const GROUP = 7;

function setup(position: { x: number; y: number; z: number }){
  const front: FakeAction[] = [];
  const owner = {
    kind: 'creature', position, front,
    actionQueue: { addFront: (a: FakeAction) => { front.unshift(a); } },
    setFacingObject: () => {},
    playSoundSet: jest.fn(),
    hasLineOfSight: () => true,
  };
  const action = new ActionSetMine(undefined, GROUP);
  (action as any).owner = owner;
  action.setParameter(0, ActionParameterType.DWORD, 1);
  return { owner, action, front };
}

describe('ActionSetMine reach', () => {
  const door = { kind: 'door', id: 2, position: { x: 0, y: 0, z: 0 }, addTrap: jest.fn() };

  beforeEach(() => {
    door.addTrap.mockClear();
    objects.clear();
    objects.set(1, { kind: 'item', properties: [{ is: () => true, subType: 15 }] });
    objects.set(2, door);
  });

  it('sets the mine from the use point, though the centre is out of reach', () => {
    const { action, front } = setup({ x: 0, y: -3, z: 0 });
    action.setParameter(1, ActionParameterType.DWORD, 2);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(front).toHaveLength(1);
    expect(front[0]).toBeInstanceOf(FakePlay);
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(door.addTrap).toHaveBeenCalledTimes(1);
  });

  it.each([[GameEngineType.KOTOR, 1], [GameEngineType.TSL, 0]])('on a door that has one already uses up the mine, and replaces the first in KotOR only (%s)', (game, set) => {
    const { action } = setup({ x: 0, y: -3, z: 0 });
    objects.set(3, { ...door, id: 3, trapFlag: true });
    action.setParameter(1, ActionParameterType.DWORD, 3);
    (takePlantedMine as jest.Mock).mockClear();
    (GameState as any).GameKey = game;
    action.update(0);
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    (GameState as any).GameKey = undefined;
    expect(door.addTrap).toHaveBeenCalledTimes(set);
    expect(takePlantedMine).toHaveBeenCalledTimes(1);
  });

  it('walks to the use point first, in the same action group', () => {
    const { action, front } = setup({ x: 0, y: -12, z: 0 });
    action.setParameter(1, ActionParameterType.DWORD, 2);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(front[0]).toBeInstanceOf(FakeMove);
    expect(front[0].params.slice(0, 2)).toEqual([0, -2.5]);
    expect(front[0].groupId).toBe(GROUP);
  });

  it('walks within reach of the chosen spot for a ground mine, in the same group', () => {
    const { action, front } = setup({ x: 0, y: 0, z: 0 });
    action.setParameter(2, ActionParameterType.FLOAT, 5);
    action.setParameter(3, ActionParameterType.FLOAT, 0);
    action.setParameter(4, ActionParameterType.FLOAT, 0);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(front[0]).toBeInstanceOf(FakeMove);
    expect(front[0].params[0]).toBe(5);
    expect(front[0].groupId).toBe(GROUP);
  });
});
