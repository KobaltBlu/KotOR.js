import { Box3, Raycaster, Vector3 } from "@math";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import * as staticWalkBlockers from "@engine/pathfinding/staticWalkBlockers";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    raycaster: new Raycaster(),
  },
}));

/** A wall across x = 1 that hides things from both sides. */
const wallAcross = {
  vertices: [new Vector3(1, 5, -9), new Vector3(1, 0, 9), new Vector3(1, -5, -9)],
  faces: [{ a: 0, b: 1, c: 2, blocksLineOfSight: true }, { a: 2, b: 1, c: 0, blocksLineOfSight: true }],
};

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

  it("asks only rooms the sight line reaches, and still finds what blocks it there", () => {
    const room = (left: number) => ({
      collisionManager: {
        walkmesh: {
          aabbNodes: [{}],
          ...wallAcross,
          box: new Box3(new Vector3(left, -5, -5), new Vector3(left + 10, 5, 5)),
          getFacesInBox: jest.fn(() => wallAcross.faces),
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
    let faces: any[] = wallAcross.faces;
    const look = jest.fn(() => faces);
    const room = { collisionManager: { walkmesh: { aabbNodes: [{}], ...wallAcross, getFacesInBox: look } } };
    const area = { doors: [], placeables: [], frameLosCache: new Map<string, boolean>(), wallLosMemo: new Map(), rooms: [room] } as any;
    const ask = (x: number, options = {}) => {
      area.frameLosCache.clear();
      return hasVisualLos(area, new Vector3(0, 0, 0), new Vector3(x, 0, 0), options);
    };
    expect([ask(2), ask(2), ask(2)]).toEqual([false, false, false]);
    expect(look).toHaveBeenCalledTimes(1);
    // The same to the millimetre is not the same place.
    expect(ask(2.0001)).toBe(false);
    expect(look).toHaveBeenCalledTimes(2);
    // Asked another way, the walls may answer otherwise.
    expect(ask(2, { everySurface: true })).toBe(false);
    expect(look).toHaveBeenCalledTimes(3);
    // Where it was blocked is worked out.
    const hitPoint = new Vector3();
    expect(ask(2, { hitPoint })).toBe(false);
    expect(hitPoint.x).toBeCloseTo(1);

    faces = [];
    expect([ask(3), ask(3)]).toEqual([true, true]);
    const clearCalls = look.mock.calls.length;
    const blockers = jest.spyOn(staticWalkBlockers, "isStaticWalkClearDetailed").mockReturnValue({ clear: false } as any);
    expect(ask(3)).toBe(false);
    blockers.mockRestore();
    expect(ask(3)).toBe(true);
    expect(look).toHaveBeenCalledTimes(clearCalls);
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
