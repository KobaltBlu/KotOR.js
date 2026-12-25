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
import { FIRST_HERO_NUMBER } from "@engine/multiplayer/hero/storyParty";
import { makeStarterHero } from "@engine/multiplayer/hero/starterHero";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

const STARTER_WEAPON = 'g_w_shortswrd01';
/** The one file a save has more when it was made with guests. Without it the save is an ordinary one. */
const FILE = 'MULTIPLAYER.res';
const FILE_VERSION = 1;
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
  /** What this player carries, apart from story items and credits, which everyone shares. */
  readonly bag: Bag;
}

const heroes: GuestHero[] = [];

const addText = (struct: GFFStruct, label: string, value: string): void => {
  struct.addField(new GFFField(GFFDataType.CEXOSTRING, label)).setValue(value);
};

const textOf = (struct: GFFStruct, label: string): string =>
  struct.hasField(label) ? String(struct.getFieldByLabel(label).getValue()) : '';

const structsIn = (struct: GFFStruct, label: string): GFFStruct[] =>
  struct.hasField(label) ? struct.getFieldByLabel(label).getChildStructs() : [];

/** Area names are written in either case, depending on where they were read from. */
const isHere = (hero: GuestHero): boolean =>
  !!hero.module && hero.module.toLowerCase() === GameState.module?.filename?.toLowerCase();

export function forgetGuestHeroes(): void {
  heroes.length = 0;
}

/**
 * The hero this player had before, or a new one. `current` is the one they
 * have now, which no longer counts once another game was loaded.
 */
export function heroFor(owner: string, taken: (hero: GuestHero) => boolean, current?: GuestHero): GuestHero {
  if(current && heroes.includes(current)) return current;
  let hero = heroes.find((h) => h.owner === owner && !taken(h));
  if(!hero){
    hero = { owner, number: FIRST_HERO_NUMBER + heroes.length, template: makeStarterHero(owner), module: '', bag: [] };
    heroes.push(hero);
    // In their bag and not in hand, as the first scenes are played without weapons.
    const weapon = GameState.Module.Area.Item.FromResRef(STARTER_WEAPON);
    if(weapon){
      // Straight into the bag: being told of a new item would hold up the opening scene.
      weapon.load();
      hero.bag.push(weapon);
    }
  }
  return hero;
}

/** Writes the guests' part of a save. A save made without guests gets no such file. */
export async function saveGuestHeroes(dir: string): Promise<void> {
  if(!heroes.length) return;
  const file = new GFFObject();
  file.FileType = 'MPS ';
  file.RootNode.addField(new GFFField(GFFDataType.DWORD, 'Version')).setValue(FILE_VERSION);
  const list = file.RootNode.addField(new GFFField(GFFDataType.LIST, 'Heroes'));
  for(const hero of heroes){
    if(hero.live) hero.template = hero.live.save();
    const entry = new GFFStruct();
    addText(entry, 'Owner', hero.owner);
    addText(entry, 'Module', hero.live ? GameState.module?.filename ?? '' : hero.module);
    entry.addField(new GFFField(GFFDataType.STRUCT, 'Character')).addChildStruct(hero.template.RootNode);
    const items = entry.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
    for(const item of hero.bag) items.addChildStruct(item.save());
    list.addChildStruct(entry);
  }
  await GameFileSystem.writeFile(path.join(dir, FILE), file.getExportBuffer());
}

function itemFrom(struct: GFFStruct): Item {
  const item = new GameState.Module.Area.Item(GFFObject.FromStruct(struct));
  item.initProperties();
  item.load();
  return item;
}

export async function loadGuestHeroes(dir: string): Promise<void> {
  forgetGuestHeroes();
  const name = path.join(dir, FILE);
  if(!await GameFileSystem.exists(name)) return;
  const { RootNode } = new GFFObject(await GameFileSystem.readFile(name));
  if(RootNode.getFieldByLabel('Version')?.getValue() !== FILE_VERSION) return;
  for(const entry of structsIn(RootNode, 'Heroes')){
    heroes.push({
      owner: textOf(entry, 'Owner'), number: FIRST_HERO_NUMBER + heroes.length, module: textOf(entry, 'Module'),
      template: GFFObject.FromStruct(entry.getFieldByLabel('Character').getChildStructs()[0]),
      bag: structsIn(entry, 'ItemList').map(itemFrom),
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

/** Adds the hero to the party in the area that is loaded. */
export function enterHero(hero: GuestHero): void {
  const { PartyManager, module } = GameState;
  PartyManager.ClaimObjectId(hero.template);
  const creature: Creature = new GameState.Module.Area.Creature(hero.template);
  hero.live = creature;
  // Their things may have missed an area change while they were away.
  for(const item of hero.bag) GameState.GameObjectManager.RegisterObject(item);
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
  void creature.loadModel().then((model) => {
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
  const hero = heroes.find((h) => h.live === creature);
  if(!hero) return;
  hero.template = creature.save();
  hero.live = undefined;
  hero.module = '';
}

/** The game goes on without guests. */
export function benchAll(): void {
  for(const hero of heroes) benchHero(hero);
}

/** Its player has left: the hero waits in the save until they are back. */
export function benchHero(hero: GuestHero): void {
  const creature = hero.live;
  if(!creature) return;
  keepHero(creature);
  const { party } = GameState.PartyManager;
  const index = party.indexOf(creature);
  if(index >= 0) party.splice(index, 1);
  creature.destroy();
}
