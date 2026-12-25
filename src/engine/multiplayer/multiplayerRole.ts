import { ScriptHook } from "@core/enums/module/ScriptHook";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { SpellCastInstance } from "@engine/combat/SpellCastInstance";
import type { DLGNode } from "@engine/dialog/DLGNode";
import type { GameEffect } from "@engine/effects/GameEffect";
import type { Vector3 } from "@math";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import type { Order } from "@engine/multiplayer/orders/Order";
import type { ConversationLook, TalkMove } from "@engine/multiplayer/shared/ConversationSeat";

type Role = 'single' | 'host' | 'guest';

/** Full-screen menus a script on the host can open for a guest. Sent, so never renumber one. */
export enum RemoteScreen {
  Store = 1,
  Workbench = 2,
  Chemicals = 3,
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

/** What the running multiplayer game wants to hear from the engine. */
export interface MultiplayerHooks {
  /** Moves a creature another machine is in charge of. Returns false to leave it to the engine. */
  drive?(creature: Creature, delta: number): boolean;
  /** Guest: something the player asked for that is not in their character's queue. */
  order?(order: Order): void;
  /** Host: a guest's character opened this container. */
  container?(creature: Creature, container: GameObject): void;
  /** Host: a script opens a menu for a guest. */
  screen?(creature: Creature, request: RemoteScreenRequest): void;
  /** Host: a guest's character is in or can see this room. */
  watches?(room: AreaRoom): boolean;
  /** Host: a line was spoken over someone's head. */
  bark?(entry: DLGNode, screenX: number, screenY: number): void;
  /** This player answers, skips or leaves. Returns false to leave it to the engine. */
  talk?(move: TalkMove, reply: number): boolean;
  /** What this player is shown about whose turn it is. */
  conversation?(): ConversationLook | undefined;
  /** Host: things that are seen but are not objects. */
  visuals?: VisualHooks;
}

export interface VisualHooks {
  /** An effect was put on something. */
  onObject(object: GameObject, effect: GameEffect): void;
  atPlace(effect: GameEffect, position: Vector3): void;
  groundMark(position: Vector3): void;
  bolt(shooter: Creature, attack: CombatAttackData, target: Vector3): void;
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

/** The creatures people on other machines play. */
export function setRemoteCreatures(ids: Iterable<number>): void {
  remoteCreatures.clear();
  for(const id of ids) remoteCreatures.add(id);
}

/** A person on another machine plays this creature, so the AI leaves it alone. */
export function isRemotelyPlayed(creature: { id: number } | undefined): boolean {
  return !!creature && remoteCreatures.has(creature.id);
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

export function openRemoteContainer(creature: Creature, container: GameObject): void {
  hooks.container?.(creature, container);
}

let leave: (() => void) | undefined;

export function onLeaveMultiplayer(handler: (() => void) | undefined): void {
  leave = handler;
}

/** The player goes back to the main menu, which ends their part in the game. */
export function leaveMultiplayer(): void {
  leave?.();
}

/** True on a guest, who is told that this is up to the host. */
export function isLeftToHost(): boolean {
  if(role !== 'guest') return false;
  GameState.MenuManager.InGameConfirm?.fromString('Only the host can do that.');
  return true;
}

export function openRemoteScreen(creature: Creature, request: RemoteScreenRequest): void {
  hooks.screen?.(creature, request);
}

/** Whoever used or spoke to the script's object, when a guest plays them. */
export function remoteUserOf(caller: unknown): Creature | undefined {
  if(role !== 'host') return undefined;
  const user = (caller as { lastUsedBy?: Creature } | undefined)?.lastUsedBy ?? GameState.CutsceneManager.listener;
  return isRemotelyPlayed(user) ? user as Creature : undefined;
}

/** Scripts that answer someone using their door or container. */
const USE_HOOKS = new Set<string>([ScriptHook.DoorOnFailToOpen, ScriptHook.DoorOnOpen, ScriptHook.DoorOnClick, ScriptHook.PlaceableOnUsed]);

/**
 * The party with its leader first, as a script sees it. Some doors open only
 * for the right leader, so to them a guest leads when their character does the using.
 */
export function partySeenBy(script: { scriptKey?: string; caller?: unknown }): Creature[] {
  const { party } = GameState.PartyManager;
  const user = USE_HOOKS.has(script.scriptKey ?? '') ? (script.caller as { lastUsedBy?: Creature } | undefined)?.lastUsedBy : undefined;
  if(role !== 'host' || !user || !isRemotelyPlayed(user) || !party.includes(user)) return party;
  return [user, ...party.filter((member) => member !== user)];
}

/** The host's own camera may be elsewhere; the rooms around a guest are live too. */
export function isRoomWatchedRemotely(room: AreaRoom): boolean {
  return hooks.watches?.(room) ?? false;
}

/** The host's listener for shots, powers and other visuals; undefined on any other machine. */
export function sharedVisuals(): VisualHooks | undefined {
  return role === 'host' ? hooks.visuals : undefined;
}

export function shareBark(entry: DLGNode, screenX: number, screenY: number): void {
  if(role === 'host') hooks.bark?.(entry, screenX, screenY);
}
