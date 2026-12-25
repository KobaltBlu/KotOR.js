import { Box3, Raycaster, Vector3 } from "@math";
import { hasVisualLos } from "@engine/pathfinding/visualLos";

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
