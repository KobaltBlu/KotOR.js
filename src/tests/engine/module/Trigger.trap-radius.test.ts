/**
 * Trap triggers go off within a sphere around their position, whatever their
 * polygon. Its radius is the TrapRadius row of ranges.2da, 1.5 m in both games. A placed mine's square is wound in order.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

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
import { GameState } from '@engine/runtime/GameState';
import { Trigger, getTrapTriggerRadius } from '@engine/module/Trigger';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { containsXYPolygon } from '@engine/module/occupancy';
import { applyTrapGroundGeometry } from '@engine/module/game-object/trapGroundGeometry';

function makeTrap(at: Vector3): Trigger {
  const trigger = new Trigger();
  trigger.type = ModuleTriggerType.TRAP;
  trigger.position.copy(at);
  applyTrapGroundGeometry(trigger);
  trigger.worldVertices = trigger.vertices.map((v: Vector3) => v.clone().add(at));
  trigger.box.setFromPoints(trigger.worldVertices);
  return trigger;
}

beforeEach(() => {
  const ranges: any[] = [];
  ranges[17] = { primaryRange: 1.5 };
  (GameState.SWRuleSet as any).ranges = ranges;
});

describe('trap trigger radius', () => {
  it('comes from ranges.2da, 1 m without the row', () => {
    expect(getTrapTriggerRadius()).toBe(1.5);
    (GameState.SWRuleSet as any).ranges = [];
    expect(getTrapTriggerRadius()).toBe(1.0);
  });

  it('contains points within 1.5 m of the trap position in any direction', () => {
    const trap = makeTrap(new Vector3(10, 20, 0));
    expect(trap.containsPoint({ x: 10, y: 21.4, z: 0 })).toBe(true);
    expect(trap.containsPoint({ x: 10, y: 18.6, z: 0 })).toBe(true);
    expect(trap.containsPoint({ x: 11, y: 21, z: 0 })).toBe(true);
  });

  it('excludes points inside the square but more than 1.5 m away', () => {
    const trap = makeTrap(new Vector3(10, 20, 0));
    expect(trap.containsPoint({ x: 11.5, y: 21.5, z: 0 })).toBe(false);
    expect(trap.containsPoint({ x: 10, y: 21.6, z: 0 })).toBe(false);
  });

  it('measures height too', () => {
    const trap = makeTrap(new Vector3(0, 0, 0));
    expect(trap.containsPoint({ x: 0, y: 0, z: 1.4 })).toBe(true);
    expect(trap.containsPoint({ x: 0, y: 0, z: 1.6 })).toBe(false);
  });

  it('leaves other triggers on the polygon test', () => {
    const trigger = makeTrap(new Vector3(0, 0, 0));
    trigger.type = ModuleTriggerType.GENERIC;
    expect(trigger.containsPoint({ x: 1.5, y: 1.5, z: 0 })).toBe(true);
  });
});

describe('placed mine square', () => {
  it('winds its corners in order so the whole square is inside', () => {
    const trap = makeTrap(new Vector3(0, 0, 0));
    for(const p of [{ x: 0, y: 1.5 }, { x: 0, y: -1.5 }, { x: 1.5, y: 0 }, { x: -1.5, y: 0 }, { x: 1.9, y: 1.9 }]){
      expect(containsXYPolygon(p, trap.worldVertices)).toBe(true);
    }
  });
});
