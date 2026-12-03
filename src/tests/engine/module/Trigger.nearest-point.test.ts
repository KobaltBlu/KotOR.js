/**
 * A trigger's use point is the nearest point on its polygon's edges, so a
 * creature walking up to a mine stops at its edge instead of stepping onto it.
 * A mine destroyed mid-update stops updating.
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
import { getUseRange } from '@engine/actions/use-range';

/** A 2 m square mine centred on (10, 0). */
function makeMine(): Trigger {
  const trigger = new Trigger();
  trigger.position.set(10, 0, 0);
  trigger.worldVertices = [
    new Vector3(9, -1, 0),
    new Vector3(11, -1, 0),
    new Vector3(11, 1, 0),
    new Vector3(9, 1, 0),
  ];
  return trigger;
}

describe('Trigger.getNearestPoint', () => {
  it('projects onto the nearest edge', () => {
    const p = makeMine().getNearestPoint(new Vector3(5, 0.5, 0));
    expect([p.x, p.y]).toEqual([9, 0.5]);
  });

  it('clamps to a corner past the end of an edge', () => {
    const p = makeMine().getNearestPoint(new Vector3(5, 5, 0));
    expect([p.x, p.y]).toEqual([9, 1]);
  });

  it('falls back to the trigger position without a polygon', () => {
    const trigger = makeMine();
    trigger.worldVertices = [];
    const p = trigger.getNearestPoint(new Vector3(5, 5, 0));
    expect([p.x, p.y]).toEqual([10, 0]);
  });
});

describe('getUseRange for a trigger', () => {
  it('uses the nearest polygon point, not the trigger origin', () => {
    const owner = {
      position: new Vector3(5, 0, 0),
      getAppearance: () => ({ perspace: 0.35, creperspace: 0.4, hitradius: 0.25 }),
    };
    const use = getUseRange(owner as any, makeMine());
    expect([use.point.x, use.point.y]).toEqual([9, 0]);
  });
});

describe('Trigger.update after its destroy', () => {
  it('stops once the base update has destroyed it', () => {
    const trigger = makeMine();
    trigger.destroyed = true;
    trigger.actionQueue = undefined as any;
    expect(() => trigger.update(0.016)).not.toThrow();
  });
});
