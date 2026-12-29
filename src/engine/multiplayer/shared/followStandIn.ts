import { GFFObject } from "@core/resource/GFFObject";
import type { Creature } from "@engine/module/creature/Creature";
import { benchAll } from "@engine/multiplayer/hero/guestHeroes";
import { setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";
import type { SharedBody, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { GameState } from "@engine/runtime/GameState";

/** On a guest: a companion takes the main character's place, as on the host. The guests' heroes stay out of it. */
export function followStandIn({ id, npcId, data }: SharedBody<SharedEvent.StandIn>): Creature | undefined {
  const { PartyManager, GameObjectManager } = GameState;
  const npc = PartyManager.NPCS[npcId];
  const player = PartyManager.Player;
  if(!npc || !player) return undefined;
  setRemoteCreatures([]);
  benchAll();
  // The guest's hero led on this machine.
  const { party } = PartyManager;
  const index = party.indexOf(player);
  if(index >= 0) party.splice(index, 1);
  party.unshift(player);
  // They may already stand here as anyone else in the area does.
  GameObjectManager.GetClientObjectById(id)?.destroy();
  GameObjectManager.RemoveObjectById(id);
  npc.template = new GFFObject(data);
  // Only companions who can be picked can take the place, and word of that comes later.
  npc.available = true;
  return PartyManager.SwitchPlayerCharacter(npcId);
}
