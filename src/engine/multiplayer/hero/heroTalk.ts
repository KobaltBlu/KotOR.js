import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { heroOf } from "@engine/multiplayer/hero/storyParty";
import { isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

/** Metres the player may have been moved for the swap to still be undone afterwards. */
const SAME_PLACE = 1;

/** Who is to stand in whose place for the conversation that is about to start. */
let arriving: { person: Creature; place: Creature } | undefined;
/** Known until the next conversation, for what the scripts at its end start. */
let starter: Creature | undefined;
let swapped: { person: Creature; place: Creature; x: number; y: number } | undefined;

/** The player among these whose conversation it is when it is private. In a game for one it makes no difference. */
export function privateOwnerOf(...people: GameObject[]): Creature | undefined {
  if(!isMultiplayerHost()) return undefined;
  for(const one of people){
    const owner = one === GameState.PartyManager.Player ? GameState.PartyManager.Player : heroOf(one);
    if(owner) return owner;
  }
  return undefined;
}

/** A guest who plays their companion speaks as their own hero in a private conversation. */
export function listenAsOwner(listener: GameObject, owner: Creature): GameObject {
  const played = guestLeaderOf(owner);
  if(played) arriving = { person: owner, place: played };
  return played && listener === played ? owner : listener;
}

/** A guest's hero, or the companion they play, is spoken to: the story talks to the player, as it does when a companion starts a conversation. */
export function listenForHero(listener: GameObject): GameObject {
  const { Player } = GameState.PartyManager;
  starter = Player && heroOf(listener);
  arriving = starter && { person: Player, place: listener as Creature };
  return starter ? Player : listener;
}

/** The guest's hero who started the conversation that is about to start or has started. */
export function heroWhoStarted(): Creature | undefined {
  return starter;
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

/** The one who talks stands where the one who was spoken to was, for as long as the conversation lasts. */
export function takeHeroPlace(): void {
  const pair = arriving;
  arriving = undefined;
  if(!pair) return;
  swapPlaces(pair.person, pair.place);
  swapped = { ...pair, x: pair.person.position.x, y: pair.person.position.y };
}

export function leaveHeroPlace(): void {
  const before = swapped;
  swapped = undefined;
  arriving = undefined;
  if(!before || !GameState.PartyManager.party.includes(before.place)) return;
  const { person, place } = before;
  // A script may have taken them somewhere else; then that is where they stay.
  if(Math.hypot(person.position.x - before.x, person.position.y - before.y) > SAME_PLACE) return;
  swapPlaces(person, place);
}
