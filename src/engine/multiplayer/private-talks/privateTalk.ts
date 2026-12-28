import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import { withBag, withStandIn } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { isPrivateGlobal } from "@engine/multiplayer/private-talks/privateThings";
import { callsCommand, GET_NEXT_PC } from "@engine/nwscript/scriptCalls";

/**
 * A private talk is between one player and whoever they speak to. While its
 * scripts run, that player is the first one, and the globals that mods list as
 * private are theirs. The host's are the game's own globals; a guest's are kept
 * apart, on top of those.
 */
export type GlobalType = 'Boolean' | 'Number' | 'String';
export type GlobalValue = boolean | number | string;

export interface OwnGlobal {
  type: GlobalType;
  name: string;
  value: GlobalValue;
}

/** A guest's own values, by the global's name in lower case. */
export type OwnGlobals = Map<string, OwnGlobal>;

let owners: ReadonlyMap<number, OwnGlobals> = new Map();
let speaker: Creature | undefined;

/** Says whose values each guest's hero has, by object id. */
export function setGlobalOwners(next: ReadonlyMap<number, OwnGlobals>): void {
  owners = next;
}

/** The player whose private talk the running script belongs to. */
export function privateSpeaker(): Creature | undefined {
  return speaker;
}

/** Whether this player's private talk leaves the story everyone shares alone. */
export const isApart = (creature: Creature | undefined): boolean => !!creature && owners.has(creature.id);

/** Does `work` as part of this player's private talk, or of none when undefined. `work` must not wait for anything. */
export function withPrivateSpeaker<T>(creature: Creature | undefined, work: () => T): T {
  if(creature === speaker) return work();
  const before = speaker;
  speaker = creature;
  try{
    return work();
  }finally{
    speaker = before;
  }
}

interface Talk {
  privateOwner?: Creature;
  bag?: Bag;
  payer?: Bag;
}

type Script = Parameters<typeof callsCommand>[0];

/** Runs a script of this conversation. */
export function withTalk<T>(talk: Talk | undefined, script: Script, work: () => T): T {
  // A new item goes into the bag in use, so with the starter's the host would never get theirs.
  const bag = talk?.payer && meansEachPlayer(script) ? undefined : talk?.bag;
  return withPrivateSpeaker(talk?.privateOwner, () => withBag(bag, () => withPayer(talk, script, work)));
}

/** A script that goes through all players means each of them, not whoever started the conversation. */
const meansEachPlayer = (script: Script): boolean => callsCommand(script, GET_NEXT_PC);

/** Runs a script with whoever started the conversation as the one who pays and is paid. */
function withPayer<T>(talk: Talk | undefined, script: Script, work: () => T): T {
  if(!talk?.payer) return work();
  return withStandIn(meansEachPlayer(script) ? undefined : talk.payer, work);
}

/** Asks a condition of this conversation. */
export function askInTalk(talk: Talk | undefined, script: Script, ask: () => boolean): boolean {
  // Only a private talk's conditions are asked on behalf of whoever started it.
  return talk?.privateOwner ? withTalk(talk, script, ask) : withPayer(talk, script, ask);
}

/** The running script's player's own value, or undefined when they have none and the shared one counts. */
export function readOwnGlobal<T extends GlobalValue>(type: GlobalType, name: string): T | undefined {
  if(!speaker || !isPrivateGlobal(name)) return undefined;
  const own = owners.get(speaker.id)?.get(name.toLowerCase());
  return own?.type === type ? own.value as T : undefined;
}

/** Returns false when the value is for the game itself. The story setting it anew for everyone ends what guests had of their own. */
export function writeOwnGlobal(type: GlobalType, name: string, value: GlobalValue): boolean {
  if(!owners.size || !isPrivateGlobal(name)) return false;
  const key = name.toLowerCase();
  if(!speaker) for(const own of owners.values()) own.delete(key);
  const own = speaker && owners.get(speaker.id);
  own?.set(key, { type, name, value });
  return !!own;
}

/** Remembers the values a player has for themselves. The returned function puts them back, for a talk that was broken off. */
export function rememberGlobals(creature: Creature): () => void {
  const own = owners.get(creature.id);
  if(own){
    const before = [...own];
    return () => {
      own.clear();
      for(const [name, entry] of before) own.set(name, entry);
    };
  }
  // The host's are the game's own.
  const { Boolean: flags, Number: numbers, String: texts } = GameState.GlobalVariableManager.Globals;
  const before = [...flags.values(), ...numbers.values(), ...texts.values()]
    .filter((entry) => isPrivateGlobal(entry.name))
    .map((entry) => ({ entry, value: entry.value }));
  return () => { for(const { entry, value } of before) entry.value = value; };
}
