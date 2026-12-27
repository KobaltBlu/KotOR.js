/**
 * Creatures standing where something solid appears are moved clear of it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Box3, Vector3 } from '@math';

const inTheWay = (p: { x: number, y: number }) => Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
const findOpen = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { party: [] as any[] } } }));
jest.mock('@engine/pathfinding/safeWalkPoint', () => ({ isSafeWalkPoint: (_a: any, p: any) => !inTheWay(p) }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (...args: any[]) => findOpen(...args) }));

import { GameState } from '@engine/runtime/GameState';
import { budgeCreatures } from '@engine/pathfinding/budgeCreatures';

const box = new Box3(new Vector3(-1, -1, 0), new Vector3(1, 1, 1));
const creature = (x: number, y: number, dead = false): any => ({ position: new Vector3(x, y, 0), isDead: () => dead });

beforeEach(() => {
  findOpen.mockReset();
  findOpen.mockImplementation((_area: any, center: any, out: any) => { out.copy(center); return true; });
});

describe('budgeCreatures', () => {
  it('moves whoever is in the way a metre out from the middle, the party included', () => {
    const npc = creature(0.5, 0);
    const member = creature(0, -0.5);
    (GameState as any).PartyManager.party = [member];
    budgeCreatures({ creatures: [npc] } as any, new Vector3(), box);
    expect(npc.position.toArray()).toEqual([1.5, 0, 0]);
    expect(member.position.toArray()).toEqual([0, -1.5, 0]);
    expect((findOpen.mock.calls[0] as any[])[3]).toMatchObject({ radius: 10, owner: npc });
  });

  it('leaves alone the dead, those standing clear, and anyone with nowhere to go', () => {
    (GameState as any).PartyManager.party = [];
    const dead = creature(0, 0.5, true);
    const clear = creature(2, 0);
    budgeCreatures({ creatures: [dead, clear] } as any, new Vector3(), box);
    expect(findOpen).not.toHaveBeenCalled();
    findOpen.mockImplementation(() => false);
    const stuck = creature(0.5, 0);
    budgeCreatures({ creatures: [stuck] } as any, new Vector3(), box);
    expect(stuck.position.x).toBe(0.5);
  });
});
