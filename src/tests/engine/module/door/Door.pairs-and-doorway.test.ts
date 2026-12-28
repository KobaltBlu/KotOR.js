/**
 * Two doors that name each other move together, a closed door runs OnClosed,
 * and nobody is left standing inside a door.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/pathfinding/safeWalkPoint', () => ({ isSafeWalkPoint: jest.fn((_area: any, _point: any, who: any) => !who.stuck) }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({
  findOpenWalkLocation: jest.fn((_area: any, center: any, out: any) => { out.copy(center); return true; }),
}));
jest.mock('@engine/combat/nearestActionPoint', () => {
  const { Vector3 } = jest.requireActual('@math') as any;
  return { getNearestActionPoint: jest.fn(() => new Vector3(0, -1, 0)) };
});

import { Box3, Vector3 } from '@math';
import { GFFObject } from '@core/resource/GFFObject';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { clearDoorway } from '@engine/module/door/clearDoorway';
import { Door } from '@engine/module/door/Door';
import { applyTrapTableScript } from '@engine/module/trapTableScript';
import { setDefaultRuntimeContext } from '@engine/runtime/context/defaultRuntimeContext';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
let doors: Record<string, any>;

function leaf(tag: string, linkedTo: string): any {
  const door: any = new Door(new GFFObject());
  Object.assign(door, { tag, linkedTo, linkedToFlags: 1, playObjectSound: jest.fn(), updateCollisionState: jest.fn() });
  return doors[tag] = door;
}

beforeEach(() => {
  doors = {};
  state.GameObjectManager = { GetObjectByTag: (tag: string) => doors[tag] };
  state.CursorManager = {};
});

describe('paired doors', () => {
  it('open and close together, and only the one that was closed runs OnClosed', () => {
    const left = leaf('left', 'right'), right = leaf('right', 'left');
    const closed = [left, right].map((door) => (door.scripts[ScriptHook.DoorOnClosed] = { run: jest.fn() }));
    left.openDoor(undefined);
    expect(left.alsoOpenState).toBe(ModuleDoorOpenState.OPEN2);
    expect(right.alsoOpenState).toBe(ModuleDoorOpenState.OPEN2);
    for(const door of [left, right]) door.moveToNextOpenState();
    left.closeDoor(undefined);
    expect(right.alsoOpenState).toBe(ModuleDoorOpenState.CLOSED);
    expect(closed.map((script) => script.run.mock.calls.length)).toEqual([1, 0]);
  });

  it('a destroyed one stays destroyed', () => {
    const left = leaf('left', 'right'), right = leaf('right', 'left');
    right.openState = right.alsoOpenState = ModuleDoorOpenState.DESTROYED;
    left.openDoor(undefined);
    expect(right.alsoOpenState).toBe(ModuleDoorOpenState.DESTROYED);
  });

  it('a link to a place that is no door here changes nothing', () => {
    const door = leaf('exit', 'from_13');
    expect(() => door.openDoor(undefined)).not.toThrow();
    expect(door.alsoOpenState).toBe(ModuleDoorOpenState.OPEN2);
  });
});

describe('the doorway', () => {
  const who = (x: number, over: any = {}): any => ({ position: new Vector3(x, 0, 0), stuck: true, isDead: () => false, setPosition: jest.fn(), ...over });
  const door = (open: boolean, creatures: any[]): any => ({
    position: new Vector3(0, 0, 0), box: new Box3(new Vector3(-1, -0.2, 0), new Vector3(1, 0.2, 3)), isOpen: () => open, area: { creatures },
  });
  const placed = (creature: any) => creature.setPosition.mock.calls.map(([p]: any) => [p.x, p.y]);

  it('puts whoever is stuck beside a closed door', () => {
    const stuck = who(0.5), free = who(0.5, { stuck: false }), far = who(5), dead = who(0.5, { isDead: () => true });
    clearDoorway(door(false, [stuck, free, far, dead]));
    expect([stuck, free, far, dead].map(placed)).toEqual([[[0, -1]], [], [], []]);
  });

  it('pushes them away from an open one', () => {
    const stuck = who(0.5);
    clearDoorway(door(true, [stuck]));
    expect(placed(stuck)).toEqual([[1.5, 0]]);
  });
});

it('a mined object without a trap script takes the one for its kind of mine', () => {
  setDefaultRuntimeContext({ getTrapRow: () => ({ trapscript: 'k_trp_generic' }) } as any);
  const hook = ScriptHook.DoorOnTrapTriggered;
  const script = (trapFlag: boolean, own: string) => {
    const target: any = { trapFlag, trapType: 1, scriptResRefs: { [hook]: own } };
    applyTrapTableScript(target, hook);
    return target.scriptResRefs[hook];
  };
  expect([script(true, ''), script(true, 'default'), script(true, 'mine'), script(false, '')]).toEqual(['k_trp_generic', 'k_trp_generic', 'mine', '']);
});
