import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Creature } from "@engine/module/creature/Creature";
import { isDressedHere } from "@engine/multiplayer/hero/storyParty";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";

/** Companions built from their stored template because they have no creature in the area. */
const stored = new Map<number, Creature>();

/** Forget the stored companions, so the next look at their gear reads their templates again. */
export function releaseStoredCompanions(): void {
  stored.clear();
}

/** A recruited companion's creature: the one in the area, else one built from its template. */
function companionCreature(npcId: number): Creature | undefined {
  const manager = GameState.PartyManager;
  const live = manager.party.find((member) => member?.npcId === npcId)
    ?? manager.GetLiveNPCObject(npcId)
    ?? manager.findSpawnedNPC(npcId);
  if(live){
    stored.delete(npcId);
    return live;
  }
  const known = stored.get(npcId);
  if(known) return known;

  const template = manager.NPCS[npcId]?.template;
  if(!template) return undefined;
  const creature = new GameState.Module.Area.Creature(manager.TemplateWithoutObjectIds(template)) as Creature;
  creature.npcId = npcId;
  creature.load();
  // It only holds gear: it is not in the area, so it takes no side in it.
  GameState.FactionManager?.RemoveCreatureFromFaction?.(creature);
  stored.set(npcId, creature);
  return creature;
}

/**
 * Everyone whose gear the workbench reaches: the player, then each recruited
 * companion, in the party or not. K1 leaves out companions who can't be picked
 * for the party. TSL offers only the active party while a companion is played
 * in the player's place.
 */
export function gearOwners(): Creature[] {
  const manager = GameState.PartyManager;
  if(!manager) return [];
  // A guest changes only the gear of the character they play.
  if(isMultiplayerGuest()) return (manager.party || []).filter((member) => member && isDressedHere(member)) as Creature[];
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const player = manager.Player as Creature | undefined;
  if(!player || (tsl && manager.SwitchedPlayerNPC >= 0)) return (manager.party || []).filter((member) => member && isDressedHere(member)) as Creature[];

  const owners = [player];
  const count = tsl ? 12 : 9;
  for(let npcId = 0; npcId < count; npcId++){
    const npc = manager.NPCS?.[npcId];
    if(!npc?.available || (!tsl && !npc.canSelect)) continue;
    const creature = companionCreature(npcId);
    if(creature && !owners.includes(creature)) owners.push(creature);
  }
  return owners.filter(isDressedHere);
}

/** The player or a companion who is not in the active party. */
export function isAwayFromParty(creature: Creature): boolean {
  const manager = GameState.PartyManager;
  if(!manager || manager.party?.includes(creature)) return false;
  return creature === manager.Player || creature.npcId >= 0;
}

/** Keep a gear change on a companion who has no creature in the area. */
export function storeCompanionGear(creature: Creature | undefined): void {
  if(!creature || stored.get(creature.npcId) !== creature) return;
  const npc = GameState.PartyManager.NPCS[creature.npcId];
  npc.template = creature.save();
  void GameState.PartyManager.ExportPartyMemberTemplate(creature.npcId, npc.template);
}
