import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

/** Metres the player may have been moved for the swap to still be undone afterwards. */
const SAME_PLACE = 1;

let speaker: Creature | undefined;
/** Known until the next conversation, for what the scripts at its end start. */
let starter: Creature | undefined;
let swapped: { hero: Creature; x: number; y: number } | undefined;

/** The player among these whose conversation it is when it is private. In a game for one it makes no difference. */
export function privateOwnerOf(...people: GameObject[]): Creature | undefined {
  if(!isMultiplayerHost()) return undefined;
  return people.find((one): one is Creature => isGuestHero(one) || one === GameState.PartyManager.Player);
}

/** A guest's hero is spoken to: the story talks to the player, as it does when a companion starts a conversation. */
export function listenForHero(listener: GameObject): GameObject {
  const { Player } = GameState.PartyManager;
  speaker = Player && isGuestHero(listener) ? listener : undefined;
  starter = speaker;
  return speaker ? Player : listener;
}

/** The guest's hero who started the latest conversation, if it was with this object. */
export function heroWhoSpokeTo(object: unknown): Creature | undefined {
  return starter && object && object === GameState.CutsceneManager.owner ? starter : undefined;
}

function swapPlaces(a: Creature, b: Creature): void {
  const { x, y, z } = a.position;
  const facing = a.getFacing();
  a.setPosition(b.position.x, b.position.y, b.position.z);
  a.setFacing(b.getFacing(), true);
  b.setPosition(x, y, z);
  b.setFacing(facing, true);
  for(const creature of [a, b]) creature.getCurrentRoom();
}

/** The player stands where the hero was for as long as the conversation lasts. */
export function takeHeroPlace(): void {
  const hero = speaker;
  const { Player } = GameState.PartyManager;
  speaker = undefined;
  if(!hero || !Player) return;
  swapPlaces(Player, hero);
  swapped = { hero, x: Player.position.x, y: Player.position.y };
}

export function leaveHeroPlace(): void {
  const before = swapped;
  swapped = undefined;
  speaker = undefined;
  const { Player, party } = GameState.PartyManager;
  if(!before || !Player || !party.includes(before.hero)) return;
  // A script may have taken the player somewhere else; then that is where they stay.
  if(Math.hypot(Player.position.x - before.x, Player.position.y - before.y) > SAME_PLACE) return;
  swapPlaces(Player, before.hero);
}
