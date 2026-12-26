import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { ERFObject } from "@core/resource/ERFObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import {
  describeLocker, INFO_FILE, LIGHTSABER_FIELD, MULTIPLAYER_FILE, newMultiplayerFile, numberOf, readLocker, readMultiplayerFile, replaceList, ROBE_FIELD,
  setField, setText, structsIn, textOf,
} from "@engine/multiplayer/guest-saves/multiplayerFile";

import { describeGlobals, GLOBALS_FIELD, readGlobals, swapGlobals } from "@engine/multiplayer/guest-saves/ownGlobals";
import { COMPANION_GEAR_FIELD, readPlaces } from "@engine/multiplayer/hero/companionGear";
import { CRYSTAL_TAG, JEDI_PATHS } from "@engine/multiplayer/hero/jediTraining";
import { LOCKERS_FIELD, PRISON_AREA } from "@engine/multiplayer/hero/ownLocker";
import { isPrivateItem } from "@engine/multiplayer/private-talks/privateThings";

export type SaveFiles = Map<string, Uint8Array>;

export interface GuestSaveRequest {
  /** Place of the guest's hero in the host's list of heroes. */
  hero: number;
  heroName: string;
  heroPortrait: string;
  hostName: string;
  /** Place of the host's hero among the portraits, or -1 when a companion stands in for them. */
  hostPortrait: number;
  /** Which of the host's slots this came from, so the next one replaces it. */
  origin: string;
  /** Shown in the list of saves. */
  title: string;
}

const PORTRAITS = 3;
const GLOBALS_FILE = 'GLOBALVARS.res';
/** Where someone stands, which stays the host's when the guest was not in that area. */
const PLACE = ['XPosition', 'YPosition', 'ZPosition', 'XOrientation', 'YOrientation', 'ZOrientation'];
/** What only the main character's entry has. */
const MAIN_ONLY = ['Mod_CommntyName', 'Mod_IsPrimaryPlr', 'Mod_FirstName', 'Mod_LastName'];

/** Files keep their structures; two of them must never share one. */
const copyOf = (struct: GFFStruct): GFFStruct => {
  const copy = new GFFObject(GFFObject.FromStruct(struct).getExportBuffer()).RootNode;
  copy.type = struct.type;
  return copy;
};

const moveField = (from: GFFStruct, to: GFFStruct, label: string): void => {
  if(to.hasField(label)) to.removeFieldByLabel(label);
  if(from.hasField(label)) to.addField(from.getFieldByLabel(label));
};

/** The guest's hero in the place the host's hero had. */
function asMain(hero: GFFStruct, host: GFFStruct, keepPlace: boolean): GFFStruct {
  const main = copyOf(hero);
  const before = copyOf(host);
  main.type = host.type;
  const [number, nextNumber] = [numberOf(hero, 'ObjectId'), numberOf(host, 'ObjectId')];
  for(const effect of structsIn(main, 'EffectList')) if(numberOf(effect, 'CreatorId') === number) setField(effect, GFFDataType.DWORD, 'CreatorId', nextNumber);
  // Under the main character's number, by which scripts and timers know them.
  for(const label of ['ObjectId', 'IsPC', 'Min1HP', 'Mod_CommntyName', 'Mod_IsPrimaryPlr', ...(keepPlace ? [] : PLACE)]) moveField(before, main, label);
  if(host.hasField('Mod_FirstName')){
    for(const [label, name] of [['Mod_FirstName', 'FirstName'], ['Mod_LastName', 'LastName']]){
      if(hero.hasField(name)) setField(main, GFFDataType.CEXOLOCSTRING, label, copyOf(hero).getFieldByLabel(name).getCExoLocString());
    }
  }
  return main;
}

/** The host's hero as one more player's. */
function asGuest(host: GFFStruct, hero: GFFStruct): GFFStruct {
  const guest = copyOf(host);
  guest.type = hero.type;
  for(const label of MAIN_ONLY) if(guest.hasField(label)) guest.removeFieldByLabel(label);
  setField(guest, GFFDataType.BYTE, 'IsPC', 0);
  setField(guest, GFFDataType.BYTE, 'Min1HP', numberOf(hero, 'Min1HP'));
  moveField(copyOf(hero), guest, 'ObjectId');
  return guest;
}

async function openArchive(data: Uint8Array): Promise<ERFObject> {
  const archive = new ERFObject(data);
  await archive.load();
  await archive.loadAllResourceData();
  return archive;
}

/** The story gave the host's hero their robe and lightsaber, so they are not due another set as a guest. */
const hasJediGear = (host: GFFStruct, items: GFFStruct[]): boolean =>
  structsIn(host, 'ClassList').some((cls) => JEDI_PATHS.some(({ classId }) => classId === numberOf(cls, 'Class'))) &&
  !items.some((item) => textOf(item, 'Tag').toLowerCase() === CRYSTAL_TAG);

const isStoryItem = (item: GFFStruct): boolean => numberOf(item, 'Plot') !== 0 && !isPrivateItem(textOf(item, 'Tag'));

/** Puts these things into the container in place of the host's own, and returns those and the places the companion's gear is in now. What the party shares stays: story items, and a companion's gear in the given places. */
async function swapLocker(world: ERFObject, areaName: string, tag: string, things: GFFStruct[], places: number[]): Promise<{ items: GFFStruct[]; places: number[] } | undefined> {
  const start = world.keyList.find(({ resRef, resType }) => resType === ResourceTypes.sav && resRef.toLowerCase() === areaName);
  if(!start) return undefined;
  const area = await openArchive(await world.getResourceBufferByResRef(start.resRef, start.resType));
  const layout = area.keyList.find(({ resType }) => resType === ResourceTypes.git);
  if(!layout) return undefined;
  const git = new GFFObject(await area.getResourceBufferByResRef(layout.resRef, layout.resType));
  const locker = structsIn(git.RootNode, 'Placeable List').find((p) => textOf(p, 'Tag').toLowerCase() === tag);
  if(!locker) return undefined;
  const before = structsIn(locker, 'ItemList').map(copyOf);
  const isShared = (item: GFFStruct) => isStoryItem(item) || places.includes(before.indexOf(item));
  const shared = before.filter(isShared);
  replaceList(locker, 'ItemList', [...things.map(copyOf), ...shared]);
  area.addResource(layout.resRef, layout.resType, git.getExportBuffer());
  world.addResource(start.resRef, start.resType, area.getExportBuffer());
  return {
    items: before.filter((item) => !isShared(item)),
    places: shared.flatMap((item, i) => places.includes(before.indexOf(item)) ? [things.length + i] : []),
  };
}

/**
 * Turns the save the host just made into one of the same moment in which the
 * guest's hero is the main character. It is an ordinary save of an ordinary
 * game: the host's hero is only in the extra file, like the guest's is in the host's.
 */
export async function makeGuestSave(host: SaveFiles, request: GuestSaveRequest): Promise<SaveFiles> {
  const need = (name: string): Uint8Array => {
    const data = host.get(name);
    if(!data) throw new Error(`The save has no ${name}`);
    return data;
  };
  const extra = readMultiplayerFile(need(MULTIPLAYER_FILE), need(INFO_FILE));
  const heroes = extra ? structsIn(extra, 'Heroes') : [];
  const own = heroes[request.hero];
  if(!own) throw new Error('The save has no such hero');
  const hero = structsIn(own, 'Character')[0];
  const files: SaveFiles = new Map(host);

  const party = new GFFObject(need('PARTYTABLE.res'));
  const isStandIn = numberOf(party.RootNode, 'PT_CONTROLLED_NPC', -1) >= 0;
  if(!isStandIn) for(const member of structsIn(party.RootNode, 'PT_MEMBERS')) setField(member, GFFDataType.BYTE, 'PT_IS_LEADER', 0);
  if(party.RootNode.hasField('PT_PCNAME')) setText(party.RootNode, 'PT_PCNAME', request.heroName);
  files.set('PARTYTABLE.res', party.getExportBuffer());

  const world = await openArchive(need('SAVEGAME.sav'));
  let hostHero: GFFStruct | undefined;
  // The main character waits in a file of their own while a companion takes their place, and it stays in the save after that.
  if(isStandIn || world.keyList.some(({ resRef, resType }) => resRef.toLowerCase() === 'pc' && resType === ResourceTypes.utc)){
    const main = new GFFObject(await world.getResourceBufferByResRef('pc', ResourceTypes.utc));
    if(isStandIn) hostHero = main.RootNode;
    const file = GFFObject.FromStruct(asMain(hero, main.RootNode, false));
    file.FileType = main.FileType;
    world.addResource('pc', ResourceTypes.utc, file.getExportBuffer());
  }
  const here = textOf(own, 'Module').toLowerCase();
  const last = textOf(new GFFObject(need(INFO_FILE)).RootNode, 'LASTMODULE').toLowerCase();
  // Every area remembers who came through it.
  for(const { resRef, resType } of [...world.keyList]){
    if(resType !== ResourceTypes.sav) continue;
    const area = await openArchive(await world.getResourceBufferByResRef(resRef, resType));
    const info = new GFFObject(await area.getResourceBufferByResRef('module', ResourceTypes.ifo));
    const before = structsIn(info.RootNode, 'Mod_PlayerList')[0];
    if(!before || (isStandIn && textOf(before, 'FirstName') !== textOf(hostHero!, 'FirstName'))) continue;
    const name = resRef.toLowerCase();
    if(!isStandIn && (!hostHero || name === here || name === last)) hostHero = before;
    replaceList(info.RootNode, 'Mod_PlayerList', [asMain(hero, before, name === here)]);
    area.addResource('module', ResourceTypes.ifo, info.getExportBuffer());
    world.addResource(resRef, resType, area.getExportBuffer());
  }
  if(!hostHero) throw new Error('The save has no main character');
  const places = readPlaces(textOf(extra!, COMPANION_GEAR_FIELD));
  const hostLockers: GFFStruct[] = [];
  let hostPlaces: number[] = [];
  let isRobbedHere = false;
  for(const locker of structsIn(own, LOCKERS_FIELD)){
    const { area, tag } = readLocker(locker);
    isRobbedHere ||= area === last;
    const changed = await swapLocker(world, area, tag, structsIn(locker, 'ItemList'), area === PRISON_AREA ? places : []);
    if(!changed) continue;
    hostLockers.push(describeLocker({ area, tag }, changed.items));
    if(area === PRISON_AREA) hostPlaces = changed.places;
  }

  const stock = new GFFObject(await world.getResourceBufferByResRef('inventory', ResourceTypes.res));
  const hostItems = structsIn(stock.RootNode, 'ItemList');
  // All that was the players' is locked away, so what is in the bag is what the companion found, and stays with them.
  const isCompanions = isStandIn && isRobbedHere;
  replaceList(stock.RootNode, 'ItemList', [...structsIn(own, 'ItemList').map(copyOf), ...hostItems.filter((item) => isCompanions || isStoryItem(item))]);
  world.addResource('inventory', ResourceTypes.res, stock.getExportBuffer());
  files.set('SAVEGAME.sav', world.getExportBuffer());

  // The story as this guest has it. The others keep theirs, which they no longer share with the main character.
  const globals = readGlobals(own);
  const swapped = globals.size ? swapGlobals(need(GLOBALS_FILE), globals) : undefined;
  if(swapped) files.set(GLOBALS_FILE, swapped.data);
  const others = heroes.filter((entry) => entry !== own).map(copyOf);
  if(swapped) for(const other of others) replaceList(other, GLOBALS_FIELD, describeGlobals(new Map([...swapped.before, ...readGlobals(other)])));

  const info = new GFFObject(need(INFO_FILE));
  setText(info.RootNode, 'SAVEGAMENAME', request.title);
  if(info.RootNode.hasField('PCNAME')) setText(info.RootNode, 'PCNAME', request.heroName);
  if(!isStandIn && request.hostPortrait >= 0){
    const portraits: string[] = [];
    for(let i = 0; i < PORTRAITS; i++){
      if(i !== request.hostPortrait && info.RootNode.hasField(`PORTRAIT${i}`)) portraits.push(textOf(info.RootNode, `PORTRAIT${i}`));
    }
    [request.heroPortrait, ...portraits].forEach((name, i) => setField(info.RootNode, GFFDataType.RESREF, `PORTRAIT${i}`, name));
  }
  const infoData = info.getExportBuffer();
  files.set(INFO_FILE, infoData);

  const next = newMultiplayerFile(infoData);
  setText(next.RootNode, 'Origin', request.origin);
  if(hostPlaces.length) setText(next.RootNode, COMPANION_GEAR_FIELD, hostPlaces.join());
  const hostEntry = new GFFStruct();
  setText(hostEntry, 'Owner', request.hostName);
  setText(hostEntry, 'Module', textOf(own, 'Module'));
  hostEntry.addField(new GFFField(GFFDataType.STRUCT, 'Character')).addChildStruct(asGuest(hostHero, hero));
  replaceList(hostEntry, 'ItemList', hostItems.filter((item) => !isCompanions && !isStoryItem(item)).map(copyOf));
  if(hasJediGear(hostHero, hostItems)) for(const label of [ROBE_FIELD, LIGHTSABER_FIELD]) setField(hostEntry, GFFDataType.BYTE, label, 1);
  replaceList(hostEntry, LOCKERS_FIELD, hostLockers);
  replaceList(hostEntry, GLOBALS_FIELD, describeGlobals(swapped?.before ?? new Map()));
  replaceList(next.RootNode, 'Heroes', [hostEntry, ...others]);
  files.set(MULTIPLAYER_FILE, next.getExportBuffer());
  return files;
}
