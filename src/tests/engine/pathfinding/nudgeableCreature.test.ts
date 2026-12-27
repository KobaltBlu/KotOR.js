/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";

const mockParty: unknown[] = [];

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: () => mockParty[0],
      party: mockParty,
    },
  },
}));

import { isCreatureNudgeable } from "@engine/pathfinding/nudgeableCreature";
import type { Creature } from "@engine/module/creature/Creature";

function creature(options: {
  id: number;
  party?: boolean;
  queueLength?: number;
}): Creature {
  return {
    id: options.id,
    isDead: () => false,
    isPartyMember: () => !!options.party,
    getReputation: () => 50,
    actionQueue: Array.from({ length: options.queueLength ?? 0 }),
    combatRound: { roundPaused: false },
  } as unknown as Creature;
}

describe("isCreatureNudgeable", () => {
  it("lets companions bump idle friends, but not whoever the player controls", () => {
    const leader = creature({ id: 1, party: true });
    const follower = creature({ id: 2, party: true });
    const ambient = creature({ id: 9 });
    mockParty.length = 0;
    mockParty.push(leader, follower);

    expect(isCreatureNudgeable(follower, ambient)).toBe(true);
    expect(isCreatureNudgeable(leader, ambient)).toBe(false);
    expect(isCreatureNudgeable(ambient, follower)).toBe(false);
  });

  it("leaves someone who is fighting or busy where they are", () => {
    const mover = creature({ id: 20 });
    mockParty.length = 0;
    const fighter = creature({ id: 21 });
    (fighter as any).combatData = { combatState: true };
    expect(isCreatureNudgeable(mover, fighter)).toBe(false);
    expect(isCreatureNudgeable(mover, creature({ id: 22, queueLength: 1 }))).toBe(false);
  });

  it("still allows idle non-party friendly NPCs to bump other idle world creatures", () => {
    const mover = creature({ id: 20 });
    const ambient = creature({ id: 21 });
    mockParty.length = 0;

    expect(isCreatureNudgeable(mover, ambient)).toBe(true);
  });
});
