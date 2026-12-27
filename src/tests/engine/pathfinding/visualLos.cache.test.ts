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

  it("only works out where the view is blocked for a caller who asks", () => {
    const blockers = jest.requireActual<typeof import("@engine/pathfinding/staticWalkBlockers")>("@engine/pathfinding/staticWalkBlockers");
    const look = jest.spyOn(blockers, "isStaticWalkClearDetailed").mockImplementation((_area, _from, _to, options) => {
      options?.hit?.hitPoint.set(1, 0, 1.5);
      return { clear: false };
    });
    const area = { doors: [], placeables: [], rooms: [], frameLosCache: new Map<string, boolean>() } as any;
    const [from, to, hitPoint] = [new Vector3(0, 0, 0), new Vector3(2, 0, 0), new Vector3()];
    expect(hasVisualLos(area, from, to)).toBe(false);
    expect(look.mock.calls[0][3]?.hit).toBeUndefined();
    expect(hasVisualLos(area, from, to, { hitPoint })).toBe(false);
    expect(hitPoint).toMatchObject({ x: 1, y: 0, z: 1.5 });
    look.mockRestore();
  });

  it("keeps the answers for spots a few millimetres apart separate", () => {
    const getFacesInBox = jest.fn((): any[] => []);
    const area = {
      doors: [], placeables: [], frameLosCache: new Map<string, boolean>(),
      rooms: [{ collisionManager: { walkmesh: { faces: [{}], getFacesInBox } } }],
    } as any;
    for(const x of [2, 2.003, -2, 2]) hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(x, 0, 0));
    expect(getFacesInBox).toHaveBeenCalledTimes(3);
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
