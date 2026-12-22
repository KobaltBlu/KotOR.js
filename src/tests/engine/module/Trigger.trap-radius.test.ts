/**
 * Trap triggers go off within a 1 m sphere of their position in both games,
 * whatever their polygon. A placed mine's square is wound in order.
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
import { Trigger, TRAP_TRIGGER_RADIUS } from '@engine/module/Trigger';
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

describe('trap trigger radius', () => {
  it('is 1 m', () => {
    expect(TRAP_TRIGGER_RADIUS).toBe(1.0);
  });

  it('contains points within 1 m of the trap position in any direction', () => {
    const trap = makeTrap(new Vector3(10, 20, 0));
    expect(trap.containsPoint({ x: 10, y: 20.9, z: 0 })).toBe(true);
    expect(trap.containsPoint({ x: 10, y: 19.1, z: 0 })).toBe(true);
    expect(trap.containsPoint({ x: 10.7, y: 20.7, z: 0 })).toBe(true);
  });

  it('excludes points inside the square but more than 1 m away', () => {
    const trap = makeTrap(new Vector3(10, 20, 0));
    expect(trap.containsPoint({ x: 11.5, y: 21.5, z: 0 })).toBe(false);
    expect(trap.containsPoint({ x: 10, y: 21.2, z: 0 })).toBe(false);
  });

  it('measures height too', () => {
    const trap = makeTrap(new Vector3(0, 0, 0));
    expect(trap.containsPoint({ x: 0, y: 0, z: 0.5 })).toBe(true);
    expect(trap.containsPoint({ x: 0, y: 0, z: 1.5 })).toBe(false);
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
