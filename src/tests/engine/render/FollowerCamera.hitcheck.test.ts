/**
 * FollowerCamera.hitCheckCamera: walls under the camera line and in other rooms.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Box3, Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { getViewportWidth: () => 1280, getViewportHeight: () => 720 } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));

import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';

/** A wall in the plane x = wallX, spanning z [0, top], facing the origin. */
function wallRoom(wallX: number, top: number){
  const walkmesh = {
    aabbNodes: [1],
    box: new Box3(new Vector3(wallX - 0.1, -50, 0), new Vector3(wallX + 0.1, 50, top)),
    getAABBCollisionFaces: () => [{}],
    raycast(raycaster: any){
      const { origin, direction } = raycaster.ray;
      if(Math.abs(direction.x) < 1e-6) return [];
      const t = (wallX - origin.x) / direction.x;
      const z = origin.z + direction.z * t;
      if(t < 0 || t > raycaster.far || z < 0 || z > top) return [];
      return [{ distance: t }];
    },
  };
  return { collisionManager: { walkmesh } } as any;
}

function openRoom(){
  return { collisionManager: { walkmesh: {
    aabbNodes: [1], box: new Box3(new Vector3(-50, -50, 0), new Vector3(50, 50, 5)),
    getAABBCollisionFaces: () => [{}], raycast: (): unknown[] => [],
  } } } as any;
}

function cameraDistance(followeeRoom: any, rooms: any[], originZ: number){
  const followee = { room: followeeRoom, position: new Vector3(), getFacing: () => 0 } as any;
  const area = { rooms, doors: [], creatures: [] } as any;
  FollowerCamera.facing = 0;
  const origin = new Vector3(0, 0, originZ);
  const out = FollowerCamera.hitCheckCamera(area, followee, origin, new Vector3(3.2, 0, originZ), new Vector3());
  return Math.hypot(out.x - origin.x, out.y - origin.y);
}

describe('FollowerCamera.hitCheckCamera', () => {
  it('keeps full distance with nothing in the way', () => {
    const room = openRoom();
    expect(cameraDistance(room, [room], 2.08)).toBeCloseTo(3.2, 3);
  });

  it('stops at a wall whose walkmesh tops out just under the camera line', () => {
    const room = wallRoom(0.58, 2.0);
    expect(cameraDistance(room, [room], 2.08)).toBeLessThan(1);
  });

  it('stops at a wall that belongs to the neighbouring room', () => {
    const own = openRoom();
    const next = wallRoom(1.5, 4);
    expect(cameraDistance(own, [own, next], 1.5)).toBeLessThan(1.5);
  });
});

describe('FollowerCamera.shrinkDistanceByCreatures', () => {
  const at = (x: number) => ({
    position: new Vector3(x, 0, 0),
    creatureAppearance: { cameraspace: 0.5, perspace: 0.3 },
    getAppearance(){ return this.creatureAppearance; },
  }) as any;
  const shrink = (creatures: any[], party: any[]) => {
    (GameState as any).PartyManager = { party };
    FollowerCamera.facing = 0;
    return FollowerCamera.shrinkDistanceByCreatures({ creatures } as any, {} as any, new Vector3(), 3);
  };

  it('stops just in front of a party member the camera would sit in', () => {
    expect(shrink([], [at(3.2)])).toBeCloseTo(2.699, 4);
  });

  it('uses the camera space of other creatures and leaves far ones alone', () => {
    expect(shrink([at(2.8)], [])).toBeCloseTo(2.299, 4);
    expect(shrink([at(3.6)], [])).toBe(3);
  });
});
