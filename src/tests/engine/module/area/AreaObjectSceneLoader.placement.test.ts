/**
 * Where creatures and waypoints of an area end up when it loads.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

const search = jest.fn<(area: any, center: Vector3, out: Vector3, options: any) => boolean>();
const floorAt = jest.fn<() => number>();
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (a: any, b: any, c: any, d: any) => search(a, b, c, d) }));
jest.mock('@engine/pathfinding/walkLineClear', () => ({ getWalkHeightAt: () => floorAt(), WalkLineHitCode: {} }));
jest.mock('@engine/pathfinding/staticBlockerGrid', () => ({ invalidateStaticBlockerGrid: jest.fn() }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/loaders/MDLLoader', () => ({ MDLLoader: { loader: { prefetch: jest.fn() } } }));
jest.mock('@engine/odyssey/OdysseyWalkMesh', () => ({ OdysseyWalkMesh: class {} }));
jest.mock('@engine/module/area/AreaRoom', () => ({ AreaRoom: class {} }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({
  getDefaultAreaLoadContext: () => { throw new Error('pass a context'); },
}));

import { AreaObjectSceneLoader } from '@engine/module/area/AreaObjectSceneLoader';

const group = { add: jest.fn() };
const context: any = { getSceneGroups: () => ({ creatures: group, waypoints: group }) };

function creature(x: number): any {
  const self: any = {
    position: new Vector3(x, 0, 0), model: { userData: {} }, container: {},
    load: jest.fn(), setFacing: jest.fn(), getXOrientation: () => 0, getYOrientation: () => 1, getTag: () => 'c',
    getCurrentRoom: jest.fn(), settleWalkableAttachment: jest.fn(), update: jest.fn(), computeBoundingBox: jest.fn(),
    loadModel: async () => self.model,
  };
  return self;
}

beforeEach(() => { search.mockReset(); floorAt.mockReset(); });

describe('creatures of an area', () => {
  it('are put on the nearest spot with room, minding only those placed before them', async () => {
    const seen: any[] = [];
    search.mockImplementation((area, center, out, options) => {
      seen.push({ creatures: [...area.creatures], doors: area.doors, placeables: area.placeables, radius: options.radius });
      out.copy(center).setY(2);
      return true;
    });
    const a = creature(1), b = creature(1);
    await AreaObjectSceneLoader.loadCreatures({ creatures: [a, b], doors: [{}], placeables: [{}] } as any, context);
    expect(seen).toEqual([
      { creatures: [], doors: [], placeables: [], radius: 20 },
      { creatures: [a], doors: [], placeables: [], radius: 20 },
    ]);
    expect(b.position.toArray()).toEqual([1, 2, 0]);
  });

  it('stay where they are when there is no such spot', async () => {
    search.mockImplementation((_area, _center, out) => { out.set(9, 9, 9); return false; });
    const a = creature(1);
    await AreaObjectSceneLoader.loadCreatures({ creatures: [a] } as any, context);
    expect(a.position.toArray()).toEqual([1, 0, 0]);
  });
});

describe('waypoints of an area', () => {
  it.each([[5.1, 5.1], [NaN, 0]])('rest on the floor (%s)', async (floor, z) => {
    floorAt.mockReturnValue(floor);
    const waypoint: any = {
      position: new Vector3(1, 2, 20), rotation: { z: 0 }, load: jest.fn(), getTag: () => 'wp',
      getXOrientation: () => 0, getYOrientation: () => 1, attachToRoom: jest.fn(), getCurrentRoom: jest.fn(),
    };
    await AreaObjectSceneLoader.loadWaypoints({ waypoints: [waypoint], rooms: [], areaMap: { addMapNote: jest.fn() } } as any, context);
    expect(waypoint.position.toArray()).toEqual([1, 2, z]);
  });
});
