import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import type { Item } from "@engine/module/Item";
import type { DLGNode } from "@engine/dialog/DLGNode";
import type { StatusUpdate } from "@engine/rules/StatusSummary";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import type { PlayerAction } from "@engine/multiplayer/player-actions/playerAction";
import type { PazaakHooks } from "@engine/multiplayer/pazaak/PazaakHooks";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { heroWhoSpokeTo } from "@engine/multiplayer/hero/heroTalk";
import { privateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";
import type { LogList } from "@engine/multiplayer/shared/sharedLog";
import type { ConversationLook, TalkMove } from "@engine/multiplayer/shared/ConversationSeat";

type Role = 'single' | 'host' | 'guest';

/** Full-screen menus a script on the host can open for a guest. Sent, so never renumber one. */
export enum RemoteScreen {
  Store = 1,
  Workbench = 2,
  Chemicals = 3,
  LevelUp = 4,
  GalaxyMap = 5,
}

export interface RemoteScreenRequest {
  screen: RemoteScreen;
  /** The store, or the one item to work on. */
  target?: number;
  markUp?: number;
  markDown?: number;
  noCreate?: boolean;
  noUpgrade?: boolean;
  /** Recipe table to use in place of the usual one. */
  recipes?: string;
}

/** Another player in the game. */
export interface Fellow {
  id: number;
  name: string;
}

/** A line for the messages screen. */
export interface LogLine {
  list: LogList;
  words: string;
  /** Who said it, in a conversation. */
  speaker?: string;
  color?: number;
  type?: number;
}

/** What the running multiplayer game wants to hear from the engine. */
export interface MultiplayerHooks {
  /** Moves a creature another machine is in charge of. Returns false to leave it to the engine. */
  drive?(creature: Creature, delta: number): boolean;
  /** Guest: something the player asked for that is not in their character's queue. */
  order?(order: Order): void;
  /** Host: a guest's character opened this container. */
  container?(creature: Creature, container: GameObject): void;
  /** Host: a guest is looking into this container. */
  isInUse?(container: GameObject): boolean;
  /** Host: a script opens a menu for a guest. */
  screen?(creature: Creature, request: RemoteScreenRequest): void;
  /** Host: a line was spoken over someone's head. */
  bark?(entry: DLGNode, screenX: number, screenY: number): void;
  /** Host: a script put a line of the talk table on screen. */
  barkLine?(strRef: number): void;
  /** Host: a script keeps players from using things for a moment. */
  clicksHeld?(seconds: number): void;
  /** Host: a script opened a message box. */
  messageBox?(strRef: number, icon: string): void;
  /** Host: a script shows what a datapad says. */
  datapad?(item: Item): void;
  /** Host: a script faded the screen, or has it stay as it is. */
  scriptFaded?(): void;
  /** Host: the party is on its way to another area, and this one is still as it was. */
  areaLeft?(): void;
  /** Host: a tutorial message is due, whether or not the host has seen it. */
  tip?(id: number): void;
  /** Guest: this player has seen a tutorial message. */
  tipSeen?(id: number): void;
  /** This player answers, skips or leaves. Returns false to leave it to the engine. */
  talk?(move: TalkMove, reply: number): boolean;
  /** What this player is shown about whose turn it is. */
  conversation?(): ConversationLook | undefined;
  /** A new character is finished. Returns true when the game is not to begin yet; `begin` starts it. */
  heroMade?(begin: () => void): boolean;
  /** What a player is asked before they go back to the main menu, which ends their part in the game. */
  leaveQuestion?(): string;
  /** Host: why nothing may happen yet in an area that was just entered. */
  holdsStart?(): string;
  /** Host: the game was saved in this folder and slot; `isLeaving` when on the way to another area. */
  saved?(dir: string, slot: number, name: string, isLeaving: boolean): Promise<void>;
  movies?: MovieHooks;
  /** Host: a script ended the game, as at the end of the story. */
  storyEnded?(): void;
  /** Host: a script started the credits. */
  credits?(isTransparent: boolean, music: string): void;
  /** Guest: a new level was asked for. Returns true when their character has to pick a Jedi class first. */
  picksPath?(creature: Creature): boolean;
  /** The other players this one can hand things to. */
  others?(): Fellow[];
  give?(item: Item, player: number, count: number): void;
  giveCredits?(amount: number, player: number): void;
  /** What this player can do with another one, whose character this is. Undefined for anyone else. */
  playerActions?(creature: Creature): PlayerAction[] | undefined;
  actOnPlayer?(creature: Creature, action: string): void;
  /** Host: a script signalled a user-defined event. True when it asks for something between two players. */
  signalled?(from: { id: number }, to: { id: number }, event: number): boolean;
  /** Host: something was written to the messages screen. */
  log?(line: LogLine): void;
  /** Host: a companion was swayed, which players are told of. */
  influence?(npcId: number, isGain: boolean): void;
  /** Host: the guest with this bag got or lost something. */
  gained?(bag: Bag, news: BagNews): void;
  /** Host: things that are seen but are not objects. */
  visuals?: VisualHooks;
  pazaak?: PazaakHooks;
  /** Guest: the object ids of their hero and companion. */
  characters?(): number[];
  /** Host: the player is done choosing the party. True when `goOn`, which carries the story on, has to wait and is called later. */
  partyPicked?(goOn?: () => void): boolean;
  /** A guest's character walked into the way out. `goOn` takes everyone there. */
  exit?(creature: Creature, exit: GameObject, goOn: () => void): void;
}

/** Something for the status summary of the player it belongs to. `name` is empty when it has none. */
export interface BagNews {
  update: StatusUpdate;
  value: number;
  name: string;
}

/** A movie that all players watch at the same time. */
export interface MovieHooks {
  /** A script wants movies played. True when that has to wait until everyone is in the area. */
  holds?(): boolean;
  /** This machine began to play one. */
  started(name: string, skippable: boolean): void;
  /** This machine's is at its end. Resolves when the others are done too; undefined when nobody else watches. */
  ended(): Promise<void> | undefined;
  /** This player wants to skip it. Returns false when that is up to them alone. */
  skip(): boolean;
  notice(): string;
}

/** How a shared sound is played. Sent, so never reuse a number. */
export enum HeardAs {
  Blow = 0,
  Voice = 1,
  Script = 2,
}

/** What floats over something in a fight. Sent, so never reuse a number. */
export enum Floats {
  Done = 0,
  Taken = 1,
  Healed = 2,
  /** The amount is the string to show. */
  Word = 3,
}

export interface VisualHooks {
  /** An effect was put on something. */
  onObject(object: GameObject, effect: GameEffect): void;
  atPlace(effect: GameEffect, position: Vector3): void;
  groundMark(position: Vector3): void;
  bolt(shooter: Creature, attack: CombatAttackData, target: Vector3): void;
  /** A melee blow landed. */
  hit(attacker: Creature, attack: CombatAttackData): void;
  /** Something made a sound that no animation makes by itself. */
  sound(object: GameObject, heardAs: HeardAs, resRef: string): void;
  /** Each player sees only what their own game says concerns them. */
  float(target: GameObject, what: Floats, source: GameObject | undefined, amount: number): void;
  castStarted(cast: SpellCastInstance): void;
  castReleased(cast: SpellCastInstance, flightMs: number): void;
  castStopped(cast: SpellCastInstance): void;
}

let role: Role = 'single';
let hooks: MultiplayerHooks = {};
const remoteCreatures = new Set<number>();

export function setMultiplayerRole(next: Role, nextHooks: MultiplayerHooks = {}): void {
  role = next;
  hooks = nextHooks;
  if(next === 'single') remoteCreatures.clear();
}

/** A guest shows what the host's game does and runs no rules, scripts or AI of its own. */
export function isMultiplayerGuest(): boolean {
  return role === 'guest';
}

export function isMultiplayerHost(): boolean {
  return role === 'host';
}

export function isMultiplayer(): boolean {
  return role !== 'single';
}

/** The creatures people on other machines play. */
export function setRemoteCreatures(ids: Iterable<number>): void {
  remoteCreatures.clear();
  for(const id of ids) remoteCreatures.add(id);
}

/** A person on another machine plays this creature, so the AI leaves it alone. */
export function isRemotelyPlayed(creature: { id: number } | undefined): boolean {
  return !!creature && remoteCreatures.has(creature.id);
}

/** One of a guest's characters: the one they play, or their other one, who follows it. */
export function isGuestsOwn(creature: { id: number } | undefined): boolean {
  return isRemotelyPlayed(creature) || !!guestLeaderOf(creature);
}

export function driveRemoteCreature(creature: Creature, delta: number): boolean {
  return hooks.drive?.(creature, delta) ?? false;
}

export function sendOrder(order: Order): void {
  hooks.order?.(order);
}

/** True when the other players have a say in this, so the engine must not do it by itself. */
export function isTalkShared(move: TalkMove, reply = -1): boolean {
  return hooks.talk?.(move, reply) ?? false;
}

export function conversationLook(): ConversationLook | undefined {
  return hooks.conversation?.();
}

/** Set while the host waits for guests to arrive in a new area, so that nobody misses how it begins. */
export function startNotice(): string {
  return hooks.holdsStart?.() ?? '';
}

/** True when a finished character is for someone else's game, or the others are still making theirs. */
export function holdsNewGame(begin: () => void): boolean {
  return hooks.heroMade?.(begin) ?? false;
}

/** True when a guest is shown the Jedi classes before anything else about their character. */
export function mustPickPath(creature: Creature): boolean {
  return role === 'guest' && (hooks.picksPath?.(creature) ?? false);
}

export function openRemoteContainer(creature: Creature, container: GameObject): void {
  hooks.container?.(creature, container);
}

/** A guest still has it open, so it must not shut yet. */
export function isContainerInUse(container: GameObject): boolean {
  return hooks.isInUse?.(container) ?? false;
}

let leave: (() => void) | undefined;

export function onLeaveMultiplayer(handler: (() => void) | undefined): void {
  leave = handler;
}

/** The player goes back to the main menu, which ends their part in the game. */
export function leaveMultiplayer(): void {
  leave?.();
}

/** True when the player is asked first: `goBack` then opens the main menu, and they are out of the game. */
export function asksBeforeLeaving(goBack: () => void): boolean {
  const question = hooks.leaveQuestion?.();
  if(!question) return false;
  // The game reads <...> in its text as a token to fill in.
  GameState.MenuManager.InGameConfirm.showConfirmString(question.replace(/[<>]/g, ''), () => {
    goBack();
    leaveMultiplayer();
  });
  return true;
}

/** True on a guest, who is told that this is up to the host. */
export function isLeftToHost(): boolean {
  if(role !== 'guest') return false;
  GameState.MenuManager.InGameConfirm?.fromString('Only the host can do that.');
  return true;
}

/** True on a guest: only the host can save, for everyone at once, so they are asked to. */
export function askHostToSave(): boolean {
  if(role !== 'guest') return false;
  sendOrder(makeOrder(OrderKind.AskToSave));
  GameState.MenuManager.InGameConfirm?.fromString('The host has been asked to save the game.');
  return true;
}

/** True on a guest: everyone leaves together, so the host is asked. */
export function askHostToLeave(): boolean {
  if(role !== 'guest') return false;
  sendOrder(makeOrder(OrderKind.AskToLeave));
  return true;
}

/** True on a guest: the host is asked to take the party to the planet picked on the galaxy map. */
export function askHostToTravel(planet: number): boolean {
  if(role !== 'guest') return false;
  sendOrder(makeOrder(OrderKind.Travel, { value: planet }));
  return true;
}

/** Walking on against a door reports it with every step, so the host hears of it this often at most. */
const EXIT_INTERVAL_MS = 1000;
let exitToldAt = -Infinity;

/** On a guest: their character steps through the way out, which only the host can act on. */
export function reportExit(object: GameObject, exit: GameObject): void {
  const now = performance.now();
  if(role !== 'guest' || object !== GameState.PartyManager.party[0] || now - exitToldAt < EXIT_INTERVAL_MS) return;
  exitToldAt = now;
  sendOrder(makeOrder(OrderKind.Exit, { target: exit.id }));
}

/** True when a guest's character walks into the way out of the area: the host decides whether everyone goes. */
export function asksToGoOn(object: GameObject, exit: GameObject, goOn: () => void): boolean {
  if(role !== 'host' || !hooks.exit || !isRemotelyPlayed(object)) return false;
  hooks.exit(object as Creature, exit, goOn);
  return true;
}

/** The game was saved; the others get a save of their own from it. */
export async function shareSave(dir: string, slot: number, name: string, isLeaving: boolean): Promise<void> {
  if(role === 'host') await hooks.saved?.(dir, slot, name, isLeaving);
}

export function otherPlayers(): Fellow[] {
  return hooks.others?.() ?? [];
}

/** On a guest: everyone they may play. */
export function guestCharacters(): number[] {
  return hooks.characters?.() ?? [];
}

/** On a guest: asks to go on as another of their characters, or as whichever they aren't playing. */
export function askToPlay(creature?: { id: number }): void {
  const playing = GameState.PartyManager.party[0]?.id;
  const id = guestCharacters().find((c) => c !== playing && (!creature || c === creature.id));
  if(id !== undefined) sendOrder(makeOrder(OrderKind.Play, { target: id }));
}

/** True when `goOn` has to wait for a guest, and will be called later. */
export function tellPartyPicked(goOn?: () => void): boolean {
  return hooks.partyPicked?.(goOn) ?? false;
}

/** Hands some of an item to another player. */
export function giveTo(player: number, item: Item, count = 1): void {
  hooks.give?.(item, player, count);
}

/** Hands credits to another player. */
export function giveCreditsTo(player: number, amount: number): void {
  hooks.giveCredits?.(amount, player);
}

/** A line at the edge of the screen that needs no answer. */
export function showNotice(words: string): void {
  // Behind an open menu it would not be seen, but would take that menu's clicks.
  if(GameState.Mode === EngineMode.INGAME) GameState.MenuManager.InGameBark?.barkFromString(words);
}

/** Tells this player what they were handed. */
export function showGift(from: string, item: string): void {
  GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.ITEM_RECEIVED);
  showNotice(`${from} gave you: ${item}`);
}

/** What this player can do with the player whose character this is. Undefined for anyone else, and always in a single-player game. */
export function playerActionsOn(creature: Creature): PlayerAction[] | undefined {
  return hooks.playerActions?.(creature);
}

/** Asks the host for it, who decides. When it can't be done now, this player is told why. */
export function actOnPlayer(creature: Creature, id: string): void {
  const action = playerActionsOn(creature)?.find((a) => a.id === id);
  if(!action) return;
  if(action.obstacle) showNotice(`${action.obstacle}.`);
  else hooks.actOnPlayer?.(creature, id);
}

/** True when a script's user-defined event asks for something between two players. */
export function isPlayerRequest(from: { id: number } | undefined, to: { id: number } | undefined, event: number): boolean {
  return !!from && !!to && (hooks.signalled?.(from, to, event) ?? false);
}

export function sharedMovies(): MovieHooks | undefined {
  return hooks.movies;
}

/** Undefined in a single-player game, where Pazaak is the game's own. */
export function sharedPazaak(): PazaakHooks | undefined {
  return hooks.pazaak;
}

export function tellStoryEnded(): void {
  hooks.storyEnded?.();
}

export function tellCredits(isTransparent: boolean, music: string): void {
  hooks.credits?.(isTransparent, music);
}

export function openRemoteScreen(creature: Creature, request: RemoteScreenRequest): void {
  hooks.screen?.(creature, request);
}

/** Whoever the script is about: the one in a private talk, whose own script it is, or who used or spoke to its object. Only when a guest plays them. */
export function remoteUserOf(caller: unknown): Creature | undefined {
  if(role !== 'host') return undefined;
  if(!privateSpeaker() && isRemotelyPlayed(caller as Creature | undefined)) return caller as Creature;
  const user = privateSpeaker() ?? (caller as { lastUsedBy?: Creature } | undefined)?.lastUsedBy
    ?? heroWhoSpokeTo(caller) ?? GameState.CutsceneManager.listener;
  // A hero stays the one the script is about while their guest plays a companion.
  return isGuestsOwn(user) ? user as Creature : undefined;
}

/** The host's listener for shots, powers and other visuals; undefined on any other machine. */
export function sharedVisuals(): VisualHooks | undefined {
  return role === 'host' ? hooks.visuals : undefined;
}

/** The rules run on the host alone, so the others read there what came of them. */
export function shareLog(line: LogLine): void {
  if(role === 'host') hooks.log?.(line);
}

export function shareInfluenceChange(npcId: number, isGain: boolean): void {
  if(role === 'host') hooks.influence?.(npcId, isGain);
}

/** What went in or out of a guest's bag is news for them, not for the host. True when it was a guest's. */
export function tellBagOwner(bag: Bag | undefined, update: StatusUpdate, value = 0, name = ''): boolean {
  if(!bag) return false;
  const state = GameState.StatusSummaryManager?.state;
  if(state && state.suppressed > 0) state.suppressed--;
  else if(role === 'host') hooks.gained?.(bag, { update, value, name });
  return true;
}

export function shareBark(entry: DLGNode, screenX: number, screenY: number): void {
  if(role === 'host') hooks.bark?.(entry, screenX, screenY);
}

export function shareBarkLine(strRef: number): void {
  if(role === 'host') hooks.barkLine?.(strRef);
}

export function shareClicksHeld(seconds: number): void {
  if(role === 'host') hooks.clicksHeld?.(seconds);
}

export function shareMessageBox(strRef: number, icon: string): void {
  if(role === 'host') hooks.messageBox?.(strRef, icon);
}

export function shareDatapad(item: Item): void {
  if(role === 'host') hooks.datapad?.(item);
}

export function shareScriptFade(): void {
  if(role === 'host') hooks.scriptFaded?.();
}

export function tellAreaLeft(): void {
  if(role === 'host') hooks.areaLeft?.();
}

export function shareTip(id: number): void {
  if(role === 'host') hooks.tip?.(id);
}

export function tellTipSeen(id: number): void {
  if(role === 'guest') hooks.tipSeen?.(id);
}
