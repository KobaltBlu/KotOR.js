import { Raycaster, Vector3 } from "@math";
import { hasVisualLos } from "@engine/pathfinding/visualLos";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    raycaster: new Raycaster(),
  },
}));

describe("hasVisualLos spatial filtering and memo", () => {
  it("tests only candidate faces and memoizes the result for the frame", () => {
    const getFacesInBox = jest.fn((): any[] => []);
    const area = {
      doors: [],
      placeables: [],
      frameLosCache: new Map<string, boolean>(),
      rooms: [
        {
          collisionManager: {
            walkmesh: {
              aabbNodes: [{}],
              vertices: [new Vector3(1, 5, -9), new Vector3(1, 0, 9), new Vector3(1, -5, -9)],
              faces: [{ a: 0, b: 1, c: 2, blocksLineOfSight: true }, { a: 2, b: 1, c: 0, blocksLineOfSight: true }],
              getFacesInBox,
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
    const getFacesInBox = jest.fn((): any[] => []);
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
              getFacesInBox,
            },
          },
        },
      ],
    } as any;

    hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(2, 0, 0), { eyeHeight: 1 });
    area.frameLosCache.clear();
    hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(2, 0, 0), { eyeHeight: 1 });

    expect(getFacesInBox).toHaveBeenCalledTimes(2);
  });
});
