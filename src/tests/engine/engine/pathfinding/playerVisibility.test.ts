/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const clearLosMock = jest.fn((..._args: any[]) => true);

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] as unknown[] },
  },
}));

jest.mock("@engine/pathfinding/visualLos", () => ({
  hasVisualLos: (...args: unknown[]) => clearLosMock(...(args as Parameters<typeof clearLosMock>)),
}));

import {
  COUNT_VISIBLE_EYE_Z,
  COUNT_VISIBLE_RANGE_SQ,
  countPlayerVisibility,
} from "@engine/pathfinding/playerVisibility";
import { GameState } from "@engine/runtime/GameState";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

function makePlayer(x: number, y: number, z = 0): Creature {
  return {
    position: new Vector3(x, y, z),
    isDead: () => false,
    isPC: 1,
    isPartyMember: () => true,
    id: Math.random(),
  } as unknown as Creature;
}

describe("countPlayerVisibility", () => {
  beforeEach(() => {
    clearLosMock.mockReset();
    clearLosMock.mockReturnValue(true);
    (GameState.PartyManager as { party: unknown[] }).party = [];
  });

  it("gates at dist² < 900 (30 m) before LOS", () => {
    const near = makePlayer(0, 0, 0);
    const far = makePlayer(40, 0, 0); // 40² = 1600 > 900
    const area = { creatures: [near, far] } as unknown as Area;
    const point = new Vector3(0, 0, 0);

    const n = countPlayerVisibility(area, point, 0x60);
    expect(n).toBe(1);
    expect(clearLosMock).toHaveBeenCalledTimes(1);
    expect(COUNT_VISIBLE_RANGE_SQ).toBe(900);
  });

  it("raises both endpoints by eye Z +1.5 for visual LOS / hasVisualLos", () => {
    const player = makePlayer(1, 2, 3);
    const area = { creatures: [player] } as unknown as Area;
    const point = new Vector3(4, 5, 6);

    countPlayerVisibility(area, point, 0x60);
    expect(clearLosMock).toHaveBeenCalledTimes(1);
    const from = clearLosMock.mock.calls[0][1] as Vector3;
    const to = clearLosMock.mock.calls[0][2] as Vector3;
    expect(from.z).toBeCloseTo(3 + COUNT_VISIBLE_EYE_Z);
    expect(to.z).toBeCloseTo(6 + COUNT_VISIBLE_EYE_Z);
  });

  it("counts area PCs even when not in party list", () => {
    const pc = makePlayer(0, 0, 0);
    const area = { creatures: [pc] } as unknown as Area;
    expect(countPlayerVisibility(area, new Vector3(0, 0, 0))).toBe(1);
  });
});
