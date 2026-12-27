/**
 * What stands between a lens flare and the camera hides it, as in both games.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const mockState: any = {};
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));

import { Box3, Raycaster, Vector3 } from '@math';
import { Node } from '@gpu/scene/Node';
import { OdysseyModelClass } from '@core/enums/odyssey/OdysseyModelClass';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import { sceneHitCheckSegment } from '@engine/render/sceneHitCheck';

/** A wall across the line at `x`, its front towards the light at x = 0. */
const wall = (x: number, extra: Record<string, unknown> = {}) => {
  const model = new Node();
  const part = Object.assign(new Node(), {
    odysseyModelNode: {
      type: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh,
      vertices: [x, -5, -5, x, 5, 5, x, 5, -5, x, -5, 5], faceIndices: [0, 1, 2, 0, 3, 1], faceCount: 2,
    },
  });
  model.add(part);
  return Object.assign(model, extra);
};
const object = (x: number, y = 0, extra: Record<string, unknown> = {}) =>
  ({ model: wall(x, extra), box: new Box3(new Vector3(x - 1, y - 1, 0), new Vector3(x + 1, y + 1, 2)) });
const blocked = (area: any, from = 0, to = 10) =>
  sceneHitCheckSegment({ rooms: [], ...area }, new Vector3(from, 0, 1), new Vector3(to, 0, 1), new Raycaster());

describe('objects', () => {
  it('any placeable, creature, door or party member on the line blocks it', () => {
    for(const kind of ['placeables', 'creatures', 'doors']) expect(blocked({ [kind]: [object(4)] })).toBe(true);
    mockState.PartyManager = { party: [object(4)] };
    expect(blocked({})).toBe(true);
    mockState.PartyManager = undefined;
    expect(blocked({ doors: [{ ...object(4), isOpen: () => true }] })).toBe(true);
  });

  it('one past the end, off the line or seen from behind does not', () => {
    expect(blocked({ placeables: [object(12)] })).toBe(false);
    expect(blocked({ placeables: [object(4, 50)] })).toBe(false);
    expect(blocked({ placeables: [object(4)] }, 10, 0)).toBe(false);
  });

  it('effect models, rippling ones and ones faded away let the line through', () => {
    expect(blocked({ creatures: [object(4, 0, { modelHeader: { classification: OdysseyModelClass.EFFECT } })] })).toBe(false);
    expect(blocked({ creatures: [object(4, 0, { distortion: true })] })).toBe(false);
    expect(blocked({ creatures: [object(4, 0, { opacity: 0.2 })] })).toBe(false);
  });
});

describe('rooms', () => {
  const room = (face: Record<string, unknown>) => ({
    rooms: [{ collisionManager: { walkmesh: {
      faces: [face],
      raycast: (_ray: unknown, faces: any[], filter: (face: any) => boolean) => faces.filter(filter).map((f) => ({ face: f, distance: 4 })),
    } } }],
  });

  it('every surface facing the light blocks, floors too, but not trigger outlines', () => {
    const normal = new Vector3(-1, 0, 0);
    expect(blocked(room({ materialIndex: 4, normal, blocksLineOfSight: false }))).toBe(true);
    expect(blocked(room({ materialIndex: 30, normal }))).toBe(false);
    expect(blocked(room({ materialIndex: 4, normal: new Vector3(1, 0, 0) }))).toBe(false);
  });
});
