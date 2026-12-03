/**
 * The party leader walking into a closed door runs its OnBlocked script, which
 * opens the door (TSL 101PER: using the medbay console from the corridor walks
 * through the closed medbay door). Bumping a creature stays the player's to
 * resolve.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Creature } from '@engine/module/Creature';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const G = GameState as any;
const savedParty = G.PartyManager;

afterEach(() => {
  G.PartyManager = savedParty;
  jest.restoreAllMocks();
});

function makeLeader(blocker: any){
  const leader: any = Object.create(Creature.prototype);
  const run = jest.fn();
  leader.scripts = { [ScriptHook.CreatureOnBlocked]: { run } };
  leader.movementState = { blockingObject: blocker };
  G.PartyManager = { party: [leader], getCurrentPlayer: () => leader };
  return { leader, run };
}

describe('Creature.onBlocked for the party leader', () => {
  it('runs OnBlocked when a door is in the way', () => {
    const door = { objectType: GameObjectType.GameObject | GameObjectType.Door };
    const { leader, run } = makeLeader(door);
    leader.onBlocked();
    expect(run).toHaveBeenCalledWith(leader, 2009);
  });

  it('does not run OnBlocked when a creature is in the way', () => {
    const other = { objectType: GameObjectType.GameObject | GameObjectType.Creature };
    const { leader, run } = makeLeader(other);
    leader.onBlocked();
    expect(run).not.toHaveBeenCalled();
  });
});
