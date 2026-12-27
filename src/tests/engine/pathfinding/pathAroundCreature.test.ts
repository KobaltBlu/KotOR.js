/**
 * buildPathAroundCreature — FindEntryAndExit miss must not splice (return 0).
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { ComputedPath } from "@engine/pathfinding/ComputedPath";
import { PathPoint } from "@engine/pathfinding/PathPoint";
import { buildPathAroundCreature, computeHexPoints } from "@engine/pathfinding/pathAroundCreature";
import type { Creature } from "@engine/module/creature/Creature";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] as any[] },
    GameObjectManager: { GetObjectById: (): undefined => undefined },
  },
}));

jest.mock("@engine/combat/attackRange", () => ({
  getCreaturePersonalSpace: () => 0.4,
}));

let mockLine: (from: Vector3, to: Vector3) => { ok: boolean; blockingCreatureId?: number } = () => ({ ok: true });
jest.mock("@engine/pathfinding/walkLineClear", () => ({
  hasWalkLineClear: (_area: unknown, from: Vector3, to: Vector3) => mockLine(from, to),
}));

jest.mock("@engine/pathfinding/openWalkLocation", () => ({
  computeHeightAtPoint: (_area: unknown, p: Vector3) => p.z,
}));

function makeCreature(
  pos: Vector3,
  pathPoints: Vector3[],
  id = 1
): Creature {
  const path = ComputedPath.FromVector3List(pathPoints);
  return {
    id,
    position: pos.clone(),
    rotation: { z: 0 },
    area: {
      creatures: [],
      isPointWalkable: () => true,
      getNearestWalkablePoint: (p: Vector3) => p.clone(),
    },
    getFacing: () => 0,
    getComputedPath: () => path,
  } as unknown as Creature;
}

describe("buildPathAroundCreature", () => {
  it("does not splice when FindEntryAndExit misses (engine return 0)", () => {
    // Path and blocker are far apart — no segment crosses the hex
    const creature = makeCreature(
      new Vector3(0, 0, 0),
      [new Vector3(1, 0, 0), new Vector3(2, 0, 0)]
    );
    const blocker = {
      id: 9,
      position: new Vector3(100, 100, 0),
    } as unknown as Creature;

    const before = creature.getComputedPath()!.points.map((p) => p.vector.clone());
    const result = buildPathAroundCreature(creature, blocker);

    expect(result.spliced).toBe(false);
    const after = creature.getComputedPath()!.points;
    expect(after.length).toBe(before.length);
    expect(after[0].vector.x).toBeCloseTo(before[0].x);
    expect(after[after.length - 1].vector.x).toBeCloseTo(before[before.length - 1].x);
  });

  it("splices a hex detour when creature→dest crosses the blocker (prepended live pos)", () => {
    // Remaining path is only the destination (after pop); blocker sits beside the mover
    const dest = new Vector3(10, 0, 0);
    const creature = makeCreature(new Vector3(0, 0, 0), [dest]);
    const blocker = {
      id: 9,
      position: new Vector3(0.5, 0.7, 0),
    } as unknown as Creature;
    creature.area.creatures = [blocker];

    const result = buildPathAroundCreature(creature, blocker);

    expect(result.spliced).toBe(true);
    const pts = creature.getComputedPath()!.points;
    expect(pts.length).toBeGreaterThan(1);
    // Next walk target must not remain the far destination alone at index 0
    const first = pts[0].vector;
    const distFirst = Math.hypot(first.x - 0, first.y - 0);
    const distDest = Math.hypot(dest.x - 0, dest.y - 0);
    expect(distFirst).toBeLessThan(distDest);
  });

  it("from inside the hex, detours from the nearest corner and keeps the path past the crossing", () => {
    // 204TEL Vivarium: the PC stands beside Moza; the plotted path squeezes
    // past her, leaves the hex once heading east, then runs on to the office.
    const blockerPos = new Vector3(-29.05, -25.39, 0);
    const tail = [
      new Vector3(-22.4, -26, 0),
      new Vector3(-22.5, -28.3, 0),
      new Vector3(-64.8, -40.1, 0),
    ];
    const creature = makeCreature(new Vector3(-29.84, -25.59, 0), [
      new Vector3(-29.42, -25.99, 0),
      new Vector3(-29.43, -25.84, 0),
      new Vector3(-29.07, -26.09, 0),
      ...tail,
    ]);
    const blocker = { id: 9, position: blockerPos } as unknown as Creature;
    creature.area.creatures = [blocker];

    const result = buildPathAroundCreature(creature, blocker);

    expect(result.spliced).toBe(true);
    const pts = creature.getComputedPath()!.points.map((p) => p.vector);
    // Nothing left to walk sits inside the two creatures' personal space.
    for(const p of pts){
      expect(p.distanceTo(blockerPos)).toBeGreaterThan(0.8);
    }
    // The route past the crossing survives instead of a straight line to the end.
    expect(pts.slice(-3).map((p) => [p.x, p.y])).toEqual(tail.map((p) => [p.x, p.y]));
    // The detour starts at the hex corner nearest the walker.
    expect(pts[0].distanceTo(creature.position)).toBeLessThan(1.5);
  });

  it("does not grow the path unboundedly across repeated miss attempts", () => {
    const creature = makeCreature(
      new Vector3(0, 0, 0),
      [new Vector3(5, 0, 0)]
    );
    const blocker = {
      id: 9,
      position: new Vector3(50, 50, 0),
    } as unknown as Creature;

    for(let i = 0; i < 20; i++){
      buildPathAroundCreature(creature, blocker);
    }
    expect(creature.getComputedPath()!.points.length).toBe(1);
  });
});

describe("which way round", () => {
  afterEach(() => { mockLine = () => ({ ok: true }); });

  const route = () => [new Vector3(0.1, 0, 0), new Vector3(5, 0, 0)];
  const detourY = (creature: Creature) => {
    const ys = creature.getComputedPath()!.points.map((p) => p.vector.y);
    return ys.reduce((far, y) => Math.abs(y) > Math.abs(far) ? y : far, 0);
  };
  const facing = (x: number) => ({ getFacingVector: () => new Vector3(x, 0, 0) });
  const pair = (blockerFacing: number) => {
    const creature = Object.assign(makeCreature(new Vector3(-5, 0, 0), route()), facing(1));
    const blocker = { id: 9, position: new Vector3(0, 0.05, 0), ...facing(blockerFacing) } as unknown as Creature;
    creature.area.creatures = [blocker];
    return { creature, blocker };
  };

  it("alternates sides from one detour to the next", () => {
    const { creature, blocker } = pair(1);
    expect(buildPathAroundCreature(creature, blocker).spliced).toBe(true);
    const first = detourY(creature);
    creature.getComputedPath()!.points = ComputedPath.FromVector3List(route()).points;
    expect(buildPathAroundCreature(creature, blocker).spliced).toBe(true);
    expect(Math.sign(detourY(creature))).toBe(-Math.sign(first));
  });

  it("gives a creature met head-on the same side, one going the same way the other", () => {
    const met = pair(-1);
    buildPathAroundCreature(met.creature, met.blocker);
    expect(met.blocker.detourOtherSide).toBe(met.creature.detourOtherSide);
    const followed = pair(1);
    buildPathAroundCreature(followed.creature, followed.blocker);
    expect(followed.blocker.detourOtherSide).toBe(!followed.creature.detourOtherSide);
  });

  it.each([[0.3, false], [0.3, true], [-0.3, false], [-0.3, true]])("starts at the near side of somebody %s m off a long leg (other side first: %s)", (y, detourOtherSide) => {
    const creature = Object.assign(makeCreature(new Vector3(-5, 0, 0), [new Vector3(5, 0, 0)]), { getFacing: () => -Math.PI / 2, detourOtherSide });
    const blocker = { id: 9, position: new Vector3(0, y, 0) } as unknown as Creature;
    creature.area.creatures = [blocker];
    expect(buildPathAroundCreature(creature, blocker).spliced).toBe(true);
    const points = creature.getComputedPath()!.points.map((p) => p.vector);
    expect(points[0].x).toBeLessThan(-0.7);
    expect(points[points.length - 2].x).toBeGreaterThan(0.7);
  });

  it("puts a corner of the hexagon straight in front of the walker", () => {
    const [front] = computeHexPoints(new Vector3(0, 0, 0), Math.cos(Math.PI / 6), -Math.PI / 2);
    expect(front.x).toBeCloseTo(-1);
    expect(front.y).toBeCloseTo(0);
  });

  it("goes the other way when the first is blocked, and nowhere when both are", () => {
    const open = pair(1);
    buildPathAroundCreature(open.creature, open.blocker);
    const usual = Math.sign(detourY(open.creature));

    const half = pair(1);
    mockLine = (from, to) => ({ ok: Math.sign(from.y + to.y) !== usual });
    expect(buildPathAroundCreature(half.creature, half.blocker).spliced).toBe(true);
    expect(Math.sign(detourY(half.creature))).toBe(-usual);

    const shut = pair(1);
    mockLine = () => ({ ok: false });
    expect(buildPathAroundCreature(shut.creature, shut.blocker).spliced).toBe(false);
  });
});
