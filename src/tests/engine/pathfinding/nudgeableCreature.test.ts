/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";

const mockParty: unknown[] = [];
const mockGameState: any = { PartyManager: { party: mockParty } };

jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { isCreatureNudgeable } from "@engine/pathfinding/nudgeableCreature";
import type { Creature } from "@engine/module/creature/Creature";

function creature(options: {
  id: number;
  party?: boolean;
  puppet?: boolean;
}): Creature {
  return {
    id: options.id,
    isDead: () => false,
    isPartyMember: () => !!options.party,
    isPuppet: !!options.puppet,
    getReputation: () => 50,
    actionQueue: [],
    combatRound: { roundPaused: false },
  } as unknown as Creature;
}

describe("isCreatureNudgeable", () => {
  const leader = creature({ id: 1, party: true });
  const follower = creature({ id: 2, party: true });
  const puppet = creature({ id: 3, puppet: true });
  const guard = creature({ id: 9 });
  const bystander = creature({ id: 10 });
  mockParty.push(leader, follower);

  it("pushes nobody in KotOR", () => {
    mockGameState.GameKey = GameEngineType.KOTOR;
    for(const mover of [leader, follower, guard]){
      for(const other of [leader, follower, puppet, bystander]){
        expect(isCreatureNudgeable(mover, other)).toBe(false);
      }
    }
  });

  it("lets only TSL's leader push, and only its companions and puppets", () => {
    mockGameState.GameKey = GameEngineType.TSL;
    expect(isCreatureNudgeable(leader, follower)).toBe(true);
    expect(isCreatureNudgeable(leader, puppet)).toBe(true);
    expect(isCreatureNudgeable(leader, bystander)).toBe(false);
    for(const mover of [follower, guard]){
      for(const other of [leader, puppet, bystander]){
        expect(isCreatureNudgeable(mover, other)).toBe(false);
      }
    }
  });

  it("doesn't let TSL's leader push during a conversation", () => {
    mockGameState.GameKey = GameEngineType.TSL;
    mockGameState.Mode = EngineMode.DIALOG;
    expect(isCreatureNudgeable(leader, follower)).toBe(false);
    expect(isCreatureNudgeable(leader, puppet)).toBe(false);
    mockGameState.Mode = EngineMode.INGAME;
    expect(isCreatureNudgeable(leader, follower)).toBe(true);
  });
});
