/**
 * A trigger thinner than one step still notices who walks over it.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: { RegisterObject: jest.fn() },
    FactionManager: { factions: new Map() },
    SWRuleSet: { portraits: [] as unknown[], traps: [] as unknown[] },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
  },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { Vector3 } from '@math';
import { Trigger } from '@engine/module/Trigger';
import { AreaSubAreaPositionFanout, crossesXYPolygon } from '@engine/module/occupancy';

function makeTrigger(minX: number, maxX: number, log: string[], name: string): Trigger {
  const trigger = new Trigger();
  trigger.worldVertices = [[minX, -5], [maxX, -5], [maxX, 5], [minX, 5]].map(([x, y]) => new Vector3(x, y, 0));
  trigger.box.setFromPoints(trigger.worldVertices);
  trigger.onEnter = () => { log.push(`${name} in`); };
  trigger.onExit = () => { log.push(`${name} out`); };
  return trigger;
}

function setUp(){
  const log: string[] = [];
  const thin = makeTrigger(2, 2.1, log, 'thin');
  const wide = makeTrigger(-1, 10, log, 'wide');
  const area: any = { triggers: [thin], areaOfEffects: [], encounters: [] };
  const creature: any = { id: 1, area, position: new Vector3(1, 0, 0) };
  const walk = (x: number) => {
    const from = creature.position.clone();
    creature.position.x = x;
    AreaSubAreaPositionFanout.update(creature, from);
  };
  return { log, thin, wide, area, creature, walk };
}

describe('walking over a thin trigger in one step', () => {
  it('goes in and out of it while inside another zone', () => {
    const { log, wide, area, creature, walk } = setUp();
    area.triggers.push(wide);
    AreaSubAreaPositionFanout.update(creature);
    walk(3);
    expect(log).toEqual(['wide in', 'thin in', 'thin out']);
  });

  it('counts when the step ends in another zone', () => {
    const { log, area, walk } = setUp();
    area.encounters.push({ isInside: () => false, isInsideBoundingBox: () => true, isCrossedBy: () => false });
    walk(3);
    expect(log).toEqual(['thin in', 'thin out']);
  });

  it('goes unnoticed with no other zone around', () => {
    const { log, walk } = setUp();
    walk(3);
    expect(log).toEqual([]);
  });

  it('goes unnoticed on a jump', () => {
    const { log, wide, area, creature } = setUp();
    area.triggers.push(wide);
    AreaSubAreaPositionFanout.update(creature);
    creature.position.x = 3;
    AreaSubAreaPositionFanout.update(creature);
    expect(log).toEqual(['wide in']);
  });

  it('enters only once when the step ends inside', () => {
    const { log, walk } = setUp();
    walk(2.05);
    expect(log).toEqual(['thin in']);
    walk(3);
    expect(log).toEqual(['thin in', 'thin out']);
  });

  it('notices a trigger with no width at all', () => {
    const { log, wide, area, creature, walk } = setUp();
    area.triggers[0] = makeTrigger(2, 2, log, 'line');
    area.triggers.push(wide);
    AreaSubAreaPositionFanout.update(creature);
    walk(3);
    expect(log).toEqual(['wide in', 'line in', 'line out']);
  });
});

it('a trigger drawn as a single line has no inside', () => {
  const trigger = new Trigger();
  trigger.worldVertices = [new Vector3(0, 0, 0), new Vector3(10, 10, 0)];
  trigger.box.setFromPoints(trigger.worldVertices);
  expect(trigger.containsPoint({ x: 3, y: 8 })).toBe(false);
  expect(trigger.isCrossedBy({ x: 3, y: 8 }, { x: 8, y: 3 })).toBe(true);
});

it('a line that stops short does not cross', () => {
  const square = [{ x: 2, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 2, y: 1 }];
  expect(crossesXYPolygon({ x: 0, y: 0.5 }, { x: 1.9, y: 0.5 }, square)).toBe(false);
  expect(crossesXYPolygon({ x: 0, y: 0.5 }, { x: 2.5, y: 0.5 }, square)).toBe(true);
  expect(crossesXYPolygon({ x: 2.2, y: 0.5 }, { x: 2.5, y: 0.5 }, square)).toBe(false);
});
