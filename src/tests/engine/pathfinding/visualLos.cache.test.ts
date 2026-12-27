import { Raycaster, Vector3 } from "@math";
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

  it("sees past placeables when asked, and keeps the two answers apart", () => {
    const blockers = jest.requireActual<typeof import("@engine/pathfinding/staticWalkBlockers")>("@engine/pathfinding/staticWalkBlockers");
    const clear = jest.spyOn(blockers, "isStaticWalkClearDetailed")
      .mockImplementation((_area, _from, _to, options) => ({ clear: !!options?.ignoreObjectIds?.includes(9) }));
    const area = { doors: [], placeables: [{ id: 9 }], rooms: [], frameLosCache: new Map<string, boolean>() } as any;
    const [from, to] = [new Vector3(0, 0, 0), new Vector3(2, 0, 0)];
    expect(hasVisualLos(area, from, to)).toBe(false);
    expect(hasVisualLos(area, from, to, { seePastPlaceables: true })).toBe(true);
    clear.mockRestore();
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
