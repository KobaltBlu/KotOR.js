import { Box3, Raycaster, Vector3 } from "@math";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import * as staticWalkBlockers from "@engine/pathfinding/staticWalkBlockers";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    raycaster: new Raycaster(),
  },
}));

describe("hasVisualLos spatial filtering and memo", () => {
  it("raycasts only candidate faces and memoizes the result for the frame", () => {
    const candidateFace = { materialIndex: 0 };
    const getFacesInBox = jest.fn(() => [candidateFace]);
    const raycast = jest.fn((..._args: any[]): any[] => []);
    const area = {
      doors: [],
      placeables: [],
      frameLosCache: new Map<string, boolean>(),
      rooms: [
        {
          collisionManager: {
            walkmesh: {
              aabbNodes: [{}],
              faces: [{ materialIndex: 0 }, { materialIndex: 1 }],
              getFacesInBox,
              raycast,
            },
          },
        },
      ],
    } as any;

    const from = new Vector3(0, 0, 0);
    const to = new Vector3(2, 0, 0);

    expect(hasVisualLos(area, from, to, { eyeHeight: 1, ignoreSource: { id: 1 } as any })).toBe(true);
    expect(hasVisualLos(area, from, to, { eyeHeight: 1, ignoreSource: { id: 1 } as any })).toBe(true);

    expect(getFacesInBox).toHaveBeenCalledTimes(1);
    expect(raycast).toHaveBeenCalledTimes(1);
    expect(raycast.mock.calls[0][1]).toEqual([candidateFace]);
  });

  it("asks only rooms the sight line reaches, and still finds what blocks it there", () => {
    const wall = { blocksLineOfSight: true };
    const room = (left: number) => ({
      collisionManager: {
        walkmesh: {
          aabbNodes: [{}],
          faces: [wall],
          box: new Box3(new Vector3(left, -5, -5), new Vector3(left + 10, 5, 5)),
          getFacesInBox: jest.fn(() => [wall]),
          raycast: jest.fn((..._args: any[]): any[] => [{ distance: 1, face: wall }]),
        },
      },
    });
    const near = room(-5), far = room(50);
    const area = (rooms: any[]) => ({ doors: [], placeables: [], frameLosCache: new Map<string, boolean>(), rooms }) as any;
    const from = new Vector3(0, 0, 0), to = new Vector3(2, 0, 0);

    expect(hasVisualLos(area([far]), from, to)).toBe(true);
    expect(far.collisionManager.walkmesh.getFacesInBox).not.toHaveBeenCalled();
    expect(hasVisualLos(area([far, near]), from, to)).toBe(false);
  });

  it("asks the walls once about ends that stay put, and doors every time", () => {
    const wall = { blocksLineOfSight: true };
    let hits: any[] = [];
    const raycast = jest.fn((..._args: any[]): any[] => hits);
    const room = { collisionManager: { walkmesh: { aabbNodes: [{}], faces: [wall], getFacesInBox: jest.fn(() => [wall]), raycast } } };
    const area = { doors: [], placeables: [], frameLosCache: new Map<string, boolean>(), wallLosMemo: new Map(), rooms: [room] } as any;
    const ask = (x: number, options = {}) => {
      area.frameLosCache.clear();
      return hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(x, 0, 0), options);
    };
    hits = [{ distance: 1, face: wall }];
    expect([ask(2), ask(2), ask(2)]).toEqual([false, false, false]);
    expect(raycast).toHaveBeenCalledTimes(1);
    // The same to the millimetre is not the same place.
    expect(ask(2.0001)).toBe(false);
    expect(raycast).toHaveBeenCalledTimes(2);
    // Where it was blocked is worked out.
    const hitPoint = new Vector3();
    expect(ask(2, { hitPoint })).toBe(false);
    expect(hitPoint.x).toBeCloseTo(1);

    hits = [];
    expect([ask(3), ask(3)]).toEqual([true, true]);
    const clearCalls = raycast.mock.calls.length;
    const blockers = jest.spyOn(staticWalkBlockers, "isStaticWalkClearDetailed").mockReturnValue({ clear: false } as any);
    expect(ask(3)).toBe(false);
    blockers.mockRestore();
    expect(ask(3)).toBe(true);
    expect(raycast).toHaveBeenCalledTimes(clearCalls);
  });

  it("does not reuse memoized results after the frame cache is cleared", () => {
    const raycast = jest.fn((..._args: any[]): any[] => []);
    const area = {
      doors: [],
      placeables: [],
      frameLosCache: new Map<string, boolean>(),
      rooms: [
        {
          collisionManager: {
            walkmesh: {
              aabbNodes: [{}],
              faces: [{}],
              getFacesInBox: jest.fn(() => [{}]),
              raycast,
            },
          },
        },
      ],
    } as any;

    hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(2, 0, 0), { eyeHeight: 1 });
    area.frameLosCache.clear();
    hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(2, 0, 0), { eyeHeight: 1 });

    expect(raycast).toHaveBeenCalledTimes(2);
  });
});
