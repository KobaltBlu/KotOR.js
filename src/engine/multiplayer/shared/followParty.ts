import { GFFObject } from "@core/resource/GFFObject";
import type { Creature } from "@engine/module/creature/Creature";
import { travellingCompanions } from "@engine/multiplayer/hero/companionPick";
import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { GameState } from "@engine/runtime/GameState";

export interface PartyChange {
  joined: Creature[];
  /** Someone joined whom this machine knows nothing about. */
  isMissing: boolean;
  /** Resolves once everyone who joined can be seen. */
  ready: Promise<unknown>;
}

/** On a guest: puts the companions the host has in the party, and only those. */
export function followParty({ members }: SharedBody<SharedEvent.Party>): PartyChange {
  const { PartyManager, GameObjectManager } = GameState;
  const staying = new Set(members.map((m) => m.id));
  for(const creature of travellingCompanions()){
    if(staying.has(creature.id)) continue;
    // The party screen shows them as they were last.
    if(!creature.destroyed) PartyManager.NPCS[creature.npcId].template = creature.save();
    // If they are gone from the area as well, the word of that comes next.
    PartyManager.RemoveNPCById(creature.npcId, !creature.destroyed);
  }
  const change: PartyChange = { joined: [], isMissing: false, ready: Promise.resolve() };
  const loads: Promise<void>[] = [];
  for(const { id, npcId, data } of members){
    const npc = PartyManager.NPCS[npcId];
    if(!npc || PartyManager.party.some((c) => c?.id === id)) continue;
    const here = GameObjectManager.GetClientObjectById(id) as Creature | undefined;
    if(!here && !data.length){
      change.isMissing = true;
      continue;
    }
    if(data.length) npc.template = new GFFObject(data);
    npc.available = true;
    npc.gameObject = here as Creature;
    const index = PartyManager.CurrentMembers.push({ isLeader: false, memberID: npcId }) - 1;
    PartyManager.RebuildPortraitOrder();
    // They are in the party when this returns; only their model takes longer.
    loads.push(PartyManager.LoadPartyMember(index));
    const creature = PartyManager.GetPartyMemberByNPCId(npcId);
    if(creature) change.joined.push(creature);
  }
  change.ready = Promise.all(loads);
  return change;
}

export function followRoster({ npcId, isAvailable, isSelectable, data }: SharedBody<SharedEvent.Roster>): void {
  const npc = GameState.PartyManager.NPCS[npcId];
  if(!npc) return;
  npc.available = isAvailable;
  npc.canSelect = isSelectable;
  if(data.length) npc.template = new GFFObject(data);
}
