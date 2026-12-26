import type { Creature } from "@engine/module/creature/Creature";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { guestCharacters, isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { GameState } from "@engine/runtime/GameState";

/** Stands for nobody, where a companion's number is expected. */
export const NO_COMPANION = -1;

const isCompanion = (creature: Creature | undefined): creature is Creature => (creature?.npcId ?? -1) >= 0 && !isGuestHero(creature);

const companions = (): Creature[] => GameState.PartyManager.party.filter(isCompanion);

/** The number of the companion this guest has; undefined for anyone else. */
export function ownCompanion(): number | undefined {
  if(!isMultiplayerGuest()) return undefined;
  return companions().find((c) => guestCharacters().includes(c.id))?.npcId;
}

/** On a guest: a companion in the party who is not theirs to change. */
export function isHostsCompanion(npcId: number): boolean {
  return isMultiplayerGuest() && npcId !== ownCompanion() && companions().some((c) => c.npcId === npcId);
}

/** How many companions this player may have picked in all, the others' included. */
export function mostCompanions(): number {
  const { MaxNPCCount } = GameState.PartyManager;
  if(!isMultiplayerGuest()) return MaxNPCCount;
  return Math.min(MaxNPCCount, companions().filter((c) => isHostsCompanion(c.npcId)).length + 1);
}

/** True when the host has filled every place, so a guest has nobody to pick. */
export function isPartyTaken(): boolean {
  return companions().filter((c) => isHostsCompanion(c.npcId)).length >= GameState.PartyManager.MaxNPCCount;
}

/** Host: whether a guest without a companion could pick one now. */
export function hasOpenPlace(): boolean {
  const { MaxNPCCount, MaxPartyCount, IsAvailable, IsSelectable, SwitchedPlayerNPC } = GameState.PartyManager;
  if(GameState.module?.area?.unescapable || (SwitchedPlayerNPC ?? -1) >= 0 || companions().length >= MaxNPCCount) return false;
  const here = new Set(companions().map((c) => c.npcId));
  return Array.from({ length: MaxPartyCount }, (_, npcId) => npcId).some((npcId) => !here.has(npcId) && IsAvailable(npcId) && IsSelectable(npcId));
}

/** Host: throws when the party screen would not let a guest swap the companion they have for this one. */
export function checkPick(npcId: number, current: number | undefined): void {
  const { MaxNPCCount, IsAvailable, IsSelectable, IsNPCInParty, SwitchedPlayerNPC } = GameState.PartyManager;
  if(GameState.CutsceneManager.active) throw new OrderRefused('Wait until the conversation is over');
  if(GameState.module?.area?.unescapable || (SwitchedPlayerNPC ?? -1) >= 0) throw new OrderRefused('The party can\'t change here');
  if(current !== undefined && !IsSelectable(current)) throw new OrderRefused('That companion has to stay');
  if(npcId === NO_COMPANION) return;
  if(IsNPCInParty(npcId)) throw new OrderRefused('That companion is with the host');
  if(!IsAvailable(npcId) || !IsSelectable(npcId)) throw new OrderRefused('That companion can\'t come');
  if(companions().filter((c) => c.npcId !== current).length >= MaxNPCCount) throw new OrderRefused('The host has filled every place in the party');
}
