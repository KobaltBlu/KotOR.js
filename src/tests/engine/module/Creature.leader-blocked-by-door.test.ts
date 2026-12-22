/**
 * The party leader walking into a closed door runs its OnBlocked script, which
 * opens the door (TSL 101PER: using the medbay console from the corridor walks
 * through the closed medbay door). Bumping a creature stays the player's to
 * resolve. A door that is not resting closed (swinging open, open, closing)
 * raises no OnBlocked for anyone, so the default AI never bashes a door the
 * walker is already opening.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleDoorAnimState } from '@core/enums/module/ModuleDoorAnimState';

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

function makeNpc(blocker: any){
  const npc: any = Object.create(Creature.prototype);
  const run = jest.fn();
  npc.scripts = { [ScriptHook.CreatureOnBlocked]: { run } };
  npc.movementState = { blockingObject: blocker };
  const leader = {};
  G.PartyManager = { party: [leader], getCurrentPlayer: () => leader };
  return { npc, run };
}

function makeDoor(animState: ModuleDoorAnimState){
  return { objectType: GameObjectType.GameObject | GameObjectType.Door, animState };
}

const notClosed = [
  ['opening', ModuleDoorAnimState.OPENING1],
  ['opening the other way', ModuleDoorAnimState.OPENING2],
  ['open', ModuleDoorAnimState.OPENED1],
  ['closing', ModuleDoorAnimState.CLOSING1],
] as const;

describe('Creature.onBlocked for the party leader', () => {
  it('runs OnBlocked when a door is in the way', () => {
    const door = makeDoor(ModuleDoorAnimState.CLOSED);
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

  it.each(notClosed)('does not run OnBlocked for a door that is %s', (_label, anim) => {
    const { leader, run } = makeLeader(makeDoor(anim));
    leader.onBlocked();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Creature.onBlocked for other creatures', () => {
  it('runs OnBlocked for a closed door', () => {
    const { npc, run } = makeNpc(makeDoor(ModuleDoorAnimState.CLOSED));
    npc.onBlocked();
    expect(run).toHaveBeenCalledWith(npc, 1009);
  });

  it.each(notClosed)('does not run OnBlocked for a door that is %s', (_label, anim) => {
    const { npc, run } = makeNpc(makeDoor(anim));
    npc.onBlocked();
    expect(run).not.toHaveBeenCalled();
  });
});
