import * as path from "path";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { createDefaultPartyFollowInfo } from "@engine/module/creature/Creature";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { heroLeaves } from "@engine/multiplayer/mods/heroScripts";
import { FIRST_HERO_NUMBER } from "@engine/multiplayer/hero/storyParty";
import {
  COMPANION_FIELD, CREDITS_FIELD, ENTERED_FIELD, LIGHTSABER_FIELD, INFO_FILE, MULTIPLAYER_FILE, NEW_FIELD, newMultiplayerFile, numberOf, readMultiplayerFile, replaceList, setField, setText,
  structsIn, textOf, ROBE_FIELD,
} from "@engine/multiplayer/guest-saves/multiplayerFile";
import { describeGlobals, GLOBALS_FIELD, readGlobals } from "@engine/multiplayer/guest-saves/ownGlobals";
import { readTips, TIPS_FIELD, writeTips } from "@engine/multiplayer/guest-saves/seenTips";
import { describeHero } from "@engine/multiplayer/hero/describeHero";
import type { OwnGlobals } from "@engine/multiplayer/private-talks/privateTalk";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

/** Metres around the leader in which a hero looks for room to stand. */
const ARRIVAL_RADIUS = 10;
const ARRIVAL_DISTANCE = 1.5;

export interface GuestHero {
  /** The player it was made for. */
  owner: string;
  number: number;
  template: GFFObject;
  /** The area the template's position belongs to; empty when it has to be placed anew. */
  module: string;
  live?: Creature;
  /** The companion this player has besides their hero, whichever of the two they play. */
  companion?: number;
  /** What this player carries, apart from story items and credits, which everyone shares. */
  readonly bag: Bag;
  /** What private talks have set for this player alone. */
  readonly globals: OwnGlobals;
  /** The tutorial messages this player has seen. */
  readonly tips: Set<number>;
  /** Has yet to be given what a multiplayer mod has for a new hero. */
  isNew?: boolean;
  /** The area a mod was told they came into, until it is told that they left. */
  enteredIn?: string;
  /** What they were already given as a Jedi. */
  hasRobe?: boolean;
  hasLightsaber?: boolean;
}

const heroes: GuestHero[] = [];

/** The same from one save of this game to the next, so guests can tell which of their own a new one replaces. */
let campaign = '';

/** Area names are written in either case, depending on where they were read from. */
const isHere = (hero: GuestHero): boolean =>
  !!hero.module && hero.module.toLowerCase() === GameState.module?.filename?.toLowerCase();

export function forgetGuestHeroes(): void {
  heroes.length = 0;
  campaign = '';
}

export function campaignId(): string {
  return campaign ||= crypto.randomUUID();
}

/** What the hero is called, in the game or out of it. */
export function heroName(hero: GuestHero): string {
  const name = hero.template.RootNode.getFieldByLabel('FirstName')?.getCExoLocString()?.getValue();
  return hero.live?.getName() || name || hero.owner;
}

/** The hero that this creature is, while it is in the area. */
export const heroBehind = (creature: Creature): GuestHero | undefined => heroes.find(({ live }) => live === creature);

/** Its place in the list a save holds. */
export const placeOf = (hero: GuestHero): number => heroes.indexOf(hero);

/**
 * The hero this player had before, if any. `current` is the one they have
 * now, which no longer counts once another game was loaded.
 */
export function findHero(owner: string, taken: (hero: GuestHero) => boolean, current?: GuestHero): GuestHero | undefined {
  if(current && heroes.includes(current)) return current;
  return heroes.find((h) => h.owner === owner && !taken(h));
}

/** In a game from before players had credits of their own, everyone gets the same share once. */
export function shareOutCredits(hero: GuestHero): void {
  if(hero.bag.credits !== undefined) return;
  const waiting = heroes.filter(({ bag }) => bag.credits === undefined).length;
  const share = Math.floor(GameState.PartyManager.Gold / (waiting + 1));
  hero.bag.credits = share;
  GameState.PartyManager.Gold -= share;
}

/** Takes in a character that was just made. */
export function addHero(owner: string, template: GFFObject): GuestHero {
  const hero: GuestHero = { owner, number: FIRST_HERO_NUMBER + heroes.length, template, module: '', bag: { items: [], credits: 0 }, globals: new Map(), tips: new Set(), isNew: true };
  heroes.push(hero);
  return hero;
}

/** Writes the guests' part of a save. A save made without guests gets no such file. */
export async function saveGuestHeroes(dir: string): Promise<void> {
  if(!heroes.length) return;
  const file = newMultiplayerFile(await GameFileSystem.readFile(path.join(dir, INFO_FILE)));
  setText(file.RootNode, 'Campaign', campaignId());
  const list = file.RootNode.addField(new GFFField(GFFDataType.LIST, 'Heroes'));
  for(const hero of heroes){
    if(hero.live) hero.template = describeHero(hero.live);
    const entry = new GFFStruct();
    setText(entry, 'Owner', hero.owner);
    setText(entry, 'Module', hero.live ? GameState.module?.filename ?? '' : hero.module);
    if(hero.enteredIn) setText(entry, ENTERED_FIELD, hero.enteredIn);
    entry.addField(new GFFField(GFFDataType.STRUCT, 'Character')).addChildStruct(hero.template.RootNode);
    const items = entry.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
    for(const item of hero.bag.items) items.addChildStruct(item.save());
    if(hero.bag.credits !== undefined) setField(entry, GFFDataType.DWORD, CREDITS_FIELD, hero.bag.credits);
    replaceList(entry, GLOBALS_FIELD, describeGlobals(hero.globals));
    writeTips(entry, TIPS_FIELD, hero.tips);
    for(const [label, isGiven] of [[ROBE_FIELD, hero.hasRobe], [LIGHTSABER_FIELD, hero.hasLightsaber], [NEW_FIELD, hero.isNew]] as const){
      if(isGiven) entry.addField(new GFFField(GFFDataType.BYTE, label)).setValue(1);
    }
    if(hero.companion !== undefined) setField(entry, GFFDataType.INT, COMPANION_FIELD, hero.companion);
    list.addChildStruct(entry);
  }
  await GameFileSystem.writeFile(path.join(dir, MULTIPLAYER_FILE), file.getExportBuffer());
}

function itemFrom(struct: GFFStruct): Item {
  const item = new GameState.Module.Area.Item(GFFObject.FromStruct(struct));
  item.initProperties();
  item.load();
  return item;
}

export async function loadGuestHeroes(dir: string): Promise<void> {
  forgetGuestHeroes();
  const name = path.join(dir, MULTIPLAYER_FILE);
  if(!await GameFileSystem.exists(name)) return;
  const file = readMultiplayerFile(await GameFileSystem.readFile(name), await GameFileSystem.readFile(path.join(dir, INFO_FILE)));
  if(!file) return;
  campaign = textOf(file, 'Campaign');
  for(const entry of structsIn(file, 'Heroes')){
    heroes.push({
      owner: textOf(entry, 'Owner'), number: FIRST_HERO_NUMBER + heroes.length, module: textOf(entry, 'Module'),
      template: GFFObject.FromStruct(entry.getFieldByLabel('Character').getChildStructs()[0]),
      bag: { items: structsIn(entry, 'ItemList').map(itemFrom), credits: entry.hasField(CREDITS_FIELD) ? numberOf(entry, CREDITS_FIELD) : undefined },
      companion: entry.hasField(COMPANION_FIELD) ? numberOf(entry, COMPANION_FIELD) : undefined,
      hasRobe: entry.hasField(ROBE_FIELD), hasLightsaber: entry.hasField(LIGHTSABER_FIELD),
      enteredIn: entry.hasField(ENTERED_FIELD) ? textOf(entry, ENTERED_FIELD) : undefined,
      isNew: entry.hasField(NEW_FIELD), globals: readGlobals(entry), tips: readTips(entry, TIPS_FIELD),
    });
  }
}

/** Puts a hero next to the leader. */
export function bringToLeader(creature: Creature): void {
  const leader = GameState.PartyManager.Player ?? GameState.PartyManager.party[0];
  if(!leader || leader === creature) return;
  const behind = leader.getFacing() - Math.PI / 2;
  const place = new Vector3(Math.cos(behind), Math.sin(behind), 0).multiplyScalar(ARRIVAL_DISTANCE).add(leader.position);
  const open = new Vector3();
  const found = findOpenWalkLocation(GameState.module.area, place, open, { radius: ARRIVAL_RADIUS, owner: creature });
  creature.setPosition(found ? open : leader.position);
  creature.setFacing(leader.getFacing(), true);
  creature.getCurrentRoom();
}

/** Loads the model as the creature looks in the end: a script may undress them meanwhile, which cuts the first attempt short. */
async function loadFinalModel(creature: Creature): Promise<Creature['model']> {
  for(;;){
    const attempt = creature.modelLoadGeneration + 1;
    const model = await creature.loadModel();
    if(creature.destroyed || creature.modelLoadGeneration === attempt) return model;
  }
}

/** Adds the hero to the party in the area that is loaded. */
export function enterHero(hero: GuestHero): void {
  const { PartyManager, module } = GameState;
  PartyManager.ClaimObjectId(hero.template);
  const creature: Creature = new GameState.Module.Area.Creature(hero.template);
  hero.live = creature;
  // Their things may have missed an area change while they were away.
  for(const item of hero.bag.items) GameState.GameObjectManager.RegisterObject(item);
  creature.isPM = true;
  creature.npcId = hero.number;
  creature.load();
  creature.partyFollowInfo ??= createDefaultPartyFollowInfo();
  if(creature.getHP() < 1) creature.setHP(1);
  PartyManager.party.push(creature);
  module.area.assignArea(creature);
  const isPlaced = isHere(hero);
  hero.module = '';
  if(!isPlaced) bringToLeader(creature);
  void loadFinalModel(creature).then((model) => {
    if(!model || creature.destroyed) return;
    model.userData.gameObject = creature;
    model.hasCollision = true;
    GameState.group.party.add(creature.container);
    creature.getCurrentRoom();
    creature.onSpawn();
  }).catch((e: unknown) => console.error('Could not show a guest\'s hero', e));
}

/** Whether the hero is with the party in this area. One that a script threw out is made ready to come back. */
export function isPresent(hero: GuestHero): boolean {
  if(!hero.live) return false;
  if(GameState.PartyManager.party.includes(hero.live)) return true;
  if(!hero.live.destroyed) hero.live.destroy();
  hero.live = undefined;
  hero.module = '';
  return false;
}

/** On a guest: everyone the host had with them when the game was packed up. */
export function enterSavedHeroes(): void {
  for(const hero of heroes) if(!hero.live && isHere(hero)) enterHero(hero);
}

/** The area is going away: keeps the hero as it is now for the next one. */
export function keepHero(creature: Creature): void {
  const hero = heroBehind(creature);
  if(!hero) return;
  hero.template = describeHero(creature);
  hero.live = undefined;
  hero.module = '';
}

/** The whole party is about to go to another area. */
export function leaveArea(): void {
  for(const hero of heroes) heroLeaves(hero);
}

/** The game goes on without guests. */
export function benchAll(): void {
  for(const hero of heroes) benchHero(hero);
}

/** Its player has left: the hero waits in the save until they are back. */
export function benchHero(hero: GuestHero): void {
  const creature = hero.live;
  if(!creature) return;
  heroLeaves(hero);
  keepHero(creature);
  const { party } = GameState.PartyManager;
  const index = party.indexOf(creature);
  if(index >= 0) party.splice(index, 1);
  creature.destroy();
}
