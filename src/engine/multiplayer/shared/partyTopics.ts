import type { Creature } from "@engine/module/creature/Creature";
import { travellingCompanions } from "@engine/multiplayer/hero/companionPick";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GEAR_SLOTS, gearIn, itemMark } from "@engine/multiplayer/shared/sharedTopics";
import { GameState } from "@engine/runtime/GameState";

/** All there is to know about a party member that a guest doesn't have. */
function describe(creature: Creature, known: Map<number, string>): Uint8Array {
  for(const slot of GEAR_SLOTS){
    const item = gearIn(creature, slot);
    if(item) known.set(item.id, itemMark(item));
  }
  return creature.save().getExportBuffer();
}

/** The companion who has just taken the main character's place. */
export function standInTopic(leader: Creature): SharedTopic {
  return {
    key: 'leader',
    kind: SharedEvent.StandIn,
    mark: String(leader.id),
    encode: (known) => encodeShared(SharedEvent.StandIn, { id: leader.id, npcId: leader.npcId, data: describe(leader, known) }),
  };
}

/** The companions in the party. Those a guest doesn't have yet come with all there is to know about them. */
function companionsTopic(): SharedTopic {
  const companions = travellingCompanions();
  return {
    key: 'party',
    kind: SharedEvent.Party,
    mark: companions.map((c) => c.id).join(),
    encode: (known, present) => {
      const members = companions.map((creature) => {
        const { id, npcId } = creature;
        if(present.has(id)) return { id, npcId, data: new Uint8Array(0) };
        return { id, npcId, data: describe(creature, known) };
      });
      present.clear();
      for(const { id } of members) present.add(id);
      return encodeShared(SharedEvent.Party, { members });
    },
  };
}

/** Whether this companion can be picked on the party screen. */
function rosterTopic(npcId: number): SharedTopic {
  const { PartyManager } = GameState;
  const isAvailable = PartyManager.IsAvailable(npcId);
  const isSelectable = PartyManager.IsSelectable(npcId);
  return {
    key: `roster:${npcId}`,
    kind: SharedEvent.Roster,
    mark: `${isAvailable}/${isSelectable}`,
    encode: () => encodeShared(SharedEvent.Roster, {
      npcId, isAvailable, isSelectable,
      data: (isAvailable && !PartyManager.IsNPCInParty(npcId) && PartyManager.NPCS[npcId]?.template?.getExportBuffer()) || new Uint8Array(0),
    }),
  };
}

/** Sent ahead of everything else, so that a companion is in the party before anything is said about them. */
export function partyTopics(): SharedTopic[] {
  const { MaxPartyCount } = GameState.PartyManager;
  return [companionsTopic(), ...Array.from({ length: MaxPartyCount }, (_, npcId) => rosterTopic(npcId))];
}
