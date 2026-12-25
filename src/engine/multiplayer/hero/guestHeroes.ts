import * as path from "path";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { createDefaultPartyFollowInfo } from "@engine/module/creature/Creature";
import type { Creature } from "@engine/module/creature/Creature";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { FIRST_HERO_NUMBER } from "@engine/multiplayer/hero/storyParty";
import { makeStarterHero } from "@engine/multiplayer/hero/starterHero";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

const MAX_HEROES = 16;
const STARTER_WEAPON = 'g_w_shortswrd01';
const OWNER_FIELD = 'HeroOwner';
const MODULE_FIELD = 'HeroModule';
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
}

const heroes: GuestHero[] = [];

/** Kept beside the save's own files, which stay as they would be without guests. */
const fileOf = (dir: string, index: number) => path.join(dir, `GUESTHERO${index}.utc`);

const setText = (template: GFFObject, label: string, value: string): void => {
  template.RootNode.removeFieldByLabel(label);
  template.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, label)).setValue(value);
};

const textOf = (template: GFFObject, label: string): string =>
  template.RootNode.hasField(label) ? String(template.getFieldByLabel(label).getValue()) : '';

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
    hero = { owner, number: FIRST_HERO_NUMBER + heroes.length, template: makeStarterHero(owner), module: '' };
    heroes.push(hero);
    // In the party's bag and not in hand, as the first scenes are played without weapons.
    const weapon = GameState.Module.Area.Item.FromResRef(STARTER_WEAPON);
    if(weapon){
      // Straight into the bag: being told of a new item would hold up the opening scene.
      weapon.load();
      GameState.InventoryManager.inventory.push(weapon);
      weapon.setPossessor(GameState.PartyManager.Player);
    }
  }
  return hero;
}

export async function saveGuestHeroes(dir: string): Promise<void> {
  for(let i = 0; i < heroes.length; i++){
    const hero = heroes[i];
    if(hero.live) hero.template = hero.live.save();
    setText(hero.template, OWNER_FIELD, hero.owner);
    setText(hero.template, MODULE_FIELD, hero.live ? GameState.module?.filename ?? '' : hero.module);
    await GameFileSystem.writeFile(fileOf(dir, i), hero.template.getExportBuffer());
  }
}

export async function loadGuestHeroes(dir: string): Promise<void> {
  forgetGuestHeroes();
  for(let i = 0; i < MAX_HEROES; i++){
    const file = fileOf(dir, i);
    if(!await GameFileSystem.exists(file)) return;
    const template = new GFFObject(await GameFileSystem.readFile(file));
    heroes.push({ owner: textOf(template, OWNER_FIELD), number: FIRST_HERO_NUMBER + i, template, module: textOf(template, MODULE_FIELD) });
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
