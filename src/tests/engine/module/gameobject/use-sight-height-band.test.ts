/**
 * The sight check for using a door or placeable only counts collision faces
 * that reach the line between the user's eyes and the use point. A low crate
 * next to a locker's use point lies below that line and must not stop the
 * use (both games test the line at eye height and skip faces outside it).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

const detailedMock = jest.fn((..._args: any[]) => ({ clear: true }));

jest.mock('@engine/pathfinding/static-walk-blockers', () => ({
  isStaticWalkClearDetailed: (...args: unknown[]) => detailedMock(...args),
}));
jest.mock('@engine/pathfinding/visual-los', () => ({
  hasVisualLos: () => true,
}));
jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: () => false,
}));

import { GameObjectPerceptionService } from '@engine/module/gameobject/GameObjectPerceptionService';

function makeService(z: number){
  const host: any = {
    id: 1,
    spawned: true,
    area: {},
    position: new Vector3(89.85, 38.42, z),
  };
  const runtime: any = { isReadyToProcessEvents: () => true };
  return new GameObjectPerceptionService(host, runtime);
}

describe('use-range sight check height band', () => {
  beforeEach(() => detailedMock.mockClear());

  it('tests objects only at the eye-height line between user and use point', () => {
    const service = makeService(3);
    const locker: any = { id: 4492, position: new Vector3(88.9, 38.24, 3) };
    service.hasLineOfSight(locker, 10, {
      ignorePerceptionRange: true,
      eyeHeight: 1.5,
      ignoreObject: locker,
      toPosition: new Vector3(88.9, 38.9, 3),
      skipRoomWalkmesh: true,
    });

    expect(detailedMock).toHaveBeenCalledTimes(1);
    const opts = detailedMock.mock.calls[0][3] as any;
    expect(opts.zBand).toEqual({ min: 4.5, max: 4.5 });
    expect(opts.ignoreObjectIds).toEqual([1, 4492]);
  });

  it('spans both eye heights when the use point is lower than the user', () => {
    const service = makeService(3);
    const chest: any = { id: 7, position: new Vector3(88, 38, 2) };
    service.hasLineOfSight(chest, 10, {
      ignorePerceptionRange: true,
      eyeHeight: 1.5,
      ignoreObject: chest,
      toPosition: new Vector3(88.5, 38.5, 2),
      skipRoomWalkmesh: true,
    });

    const opts = detailedMock.mock.calls[0][3] as any;
    expect(opts.zBand).toEqual({ min: 3.5, max: 4.5 });
  });
});
