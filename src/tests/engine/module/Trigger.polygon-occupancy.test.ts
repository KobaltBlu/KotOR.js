/**
 * A creature is inside a trigger only when it stands inside the trigger's
 * polygon, not merely inside the polygon's bounding box.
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
import { containsXYPolygon } from '@engine/module/occupancy';

/** An L: the 4x4 square at the origin minus its top-right 2x2 quarter. */
const L = [
  new Vector3(0, 0, 0),
  new Vector3(4, 0, 0),
  new Vector3(4, 2, 0),
  new Vector3(2, 2, 0),
  new Vector3(2, 4, 0),
  new Vector3(0, 4, 0),
];

function makeL(): Trigger {
  const trigger = new Trigger();
  trigger.worldVertices = L.map(v => v.clone());
  trigger.box.setFromPoints(trigger.worldVertices);
  return trigger;
}

describe('containsXYPolygon', () => {
  it('finds points inside each arm of a concave polygon', () => {
    expect(containsXYPolygon({ x: 3, y: 1 }, L)).toBe(true);
    expect(containsXYPolygon({ x: 1, y: 3 }, L)).toBe(true);
  });

  it('rejects the notch of a concave polygon', () => {
    expect(containsXYPolygon({ x: 3, y: 3 }, L)).toBe(false);
  });

  it('counts a point level with a vertex once', () => {
    expect(containsXYPolygon({ x: 1, y: 2 }, L)).toBe(true);
    expect(containsXYPolygon({ x: -1, y: 2 }, L)).toBe(false);
  });

  it('rejects points outside and degenerate polygons', () => {
    expect(containsXYPolygon({ x: 5, y: 1 }, L)).toBe(false);
    expect(containsXYPolygon({ x: 0, y: 0 }, L.slice(0, 2))).toBe(false);
  });
});

describe('Trigger.containsPoint', () => {
  it('excludes a point inside the box but outside the polygon', () => {
    const trigger = makeL();
    expect(trigger.containsPoint({ x: 3, y: 3 })).toBe(false);
    expect(trigger.containsPoint({ x: 3, y: 1 })).toBe(true);
  });

  it('decides occupancy by the polygon', () => {
    const trigger = makeL();
    const inNotch = { position: new Vector3(3, 3, 0) } as any;
    const inArm = { position: new Vector3(1, 3, 0) } as any;
    trigger.updateObjectInside(inNotch);
    trigger.updateObjectInside(inArm);
    expect(trigger.isInside(inNotch)).toBe(false);
    expect(trigger.isInside(inArm)).toBe(true);
  });
});
