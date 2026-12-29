import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { guestCharacters, isGuestsOwn, isMultiplayerGuest, isMultiplayerHost, isRemotelyPlayed } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

/** Heroes made for guests carry numbers from here on, well above every companion's. */
export const FIRST_HERO_NUMBER = 1000;

export function isGuestHero(creature: unknown): creature is Creature {
  return ((creature as Creature | undefined)?.npcId ?? -1) >= FIRST_HERO_NUMBER;
}

/** The party the story was written for: the player and their companions, without guests' heroes. */
export function storyParty(party = GameState.PartyManager.party): Creature[] {
  return party.some(isGuestHero) ? party.filter((member) => !isGuestHero(member)) : party;
}

/** This player's own hero, on the machine of a guest who has one, whoever they play right now. */
export function ownHero(): Creature | undefined {
  if(!isMultiplayerGuest()) return undefined;
  const { party } = GameState.PartyManager;
  if(isGuestHero(party[0])) return party[0];
  return party.find((member) => isGuestHero(member) && guestCharacters().includes(member.id));
}

/** Host: the hero of the guest who plays this character. */
export function heroOf(creature: GameObject | undefined): Creature | undefined {
  if(isGuestHero(creature)) return creature;
  return creature && GameState.PartyManager.party.find((member) => isGuestHero(member) && guestLeaderOf(member) === creature);
}

/** Whose name the conversation uses for the player, when it is not the main character's. */
export function namedInTalk(): Creature | undefined {
  const privateOwner = GameState.CutsceneManager?.privateOwner;
  return privateOwner && (isMultiplayerGuest() || isGuestHero(privateOwner)) ? privateOwner : ownHero();
}

/** Who plays the player's part in a conversation on this machine: each player sees their own hero in it. */
export function inTalk<T extends GameObject | undefined>(object: T): T | Creature {
  const { Player } = GameState.PartyManager;
  return Player && object?.id === Player.id ? ownHero() ?? object : object;
}

/** What another player's character wears is theirs to change. */
export function isDressedHere(creature: Creature): boolean {
  if(isMultiplayerGuest()) return creature === GameState.PartyManager.party[0];
  return !isMultiplayerHost() || !(isGuestHero(creature) || isGuestsOwn(creature));
}

/** In a conversation the other players' heroes stay out of the picture, as each would stand in the same place. A private one shows whose it is. */
export function isOutOfShot(object: GameObject): boolean {
  if(!object.isPM || GameState.Mode !== EngineMode.DIALOG || !(isMultiplayerHost() || isMultiplayerGuest())) return false;
  const { privateOwner } = GameState.CutsceneManager;
  if(privateOwner) return object !== privateOwner && (isGuestHero(object) || object === GameState.PartyManager.Player);
  const own = ownHero();
  if(isGuestHero(object)) return object !== own;
  return !!own && object === GameState.PartyManager.Player;
}

interface RunningScript {
  scriptKey?: string;
  caller?: unknown;
}

/** Scripts that answer someone using their door or container. */
const USE_HOOKS = new Set<string>([ScriptHook.DoorOnFailToOpen, ScriptHook.DoorOnOpen, ScriptHook.DoorOnClick, ScriptHook.PlaceableOnUsed]);

/** Scripts that decide how a character fights, follows and answers calls for help. */
const BEHAVIOUR_HOOKS = new Set<string>([
  ScriptHook.CreatureOnHeartbeat, ScriptHook.CreatureOnNotice, ScriptHook.CreatureOnEndRound, ScriptHook.CreatureOnAttacked,
  ScriptHook.CreatureOnDamaged, ScriptHook.CreatureOnBlocked, ScriptHook.CreatureOnDialog, ScriptHook.CreatureOnSpellAt,
]);

/**
 * The party with its leader first, as a script sees it. Some doors open only
 * for the right leader, so to them a guest leads when their companion does the using.
 * A guest's characters behave as if the one their guest plays were leading.
 */
export function partySeenBy(script: RunningScript): Creature[] {
  const party = storyParty();
  if(isMultiplayerHost() && BEHAVIOUR_HOOKS.has(script.scriptKey ?? '')){
    const self = script.caller as Creature | undefined;
    const leader = isRemotelyPlayed(self) ? self : guestLeaderOf(self);
    return leader ? [leader, ...party.filter((member) => member !== leader)] : party;
  }
  const user = USE_HOOKS.has(script.scriptKey ?? '') ? (script.caller as { lastUsedBy?: Creature } | undefined)?.lastUsedBy : undefined;
  if(!isMultiplayerHost() || !user || !isRemotelyPlayed(user) || !party.includes(user)) return party;
  return [user, ...party.filter((member) => member !== user)];
}

/** The hook of a multiplayer mod's scripts about one guest's hero. */
export const HERO_HOOK = 'MultiplayerHero';

/**
 * Whoever walked in or out, as a script sees it: a guest's hero counts as the leader. Traps still hit the one who stepped on them.
 * A multiplayer mod's script is about `hero`, though the area last saw someone else.
 */
export function walkerSeenBy(script: RunningScript, walker: GameObject | undefined, hero?: GameObject): GameObject | undefined {
  if(script.scriptKey === HERO_HOOK) return hero;
  if(!isGuestHero(walker) || (script.caller as { type?: number } | undefined)?.type === ModuleTriggerType.TRAP) return walker;
  return storyParty()[0] ?? walker;
}

/**
 * A guest's hero counts as a player's character while their own arrival script
 * runs. That script hands random loot to anyone who is neither a player nor a
 * companion, and the hero would carry it straight into the party's purse.
 */
export function isHeroArriving(script: RunningScript, creature: GameObject): boolean {
  return script.scriptKey === ScriptHook.CreatureOnSpawn && script.caller === creature && isGuestHero(creature);
}
