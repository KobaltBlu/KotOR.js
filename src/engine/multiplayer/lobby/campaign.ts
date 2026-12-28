import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ERFObject } from "@core/resource/ERFObject";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { INFO_FILE, MULTIPLAYER_FILE, numberOf, PICTURE_FILE, readMultiplayerFile, structsIn, textOf } from "@engine/multiplayer/guest-saves/multiplayerFile";
import { lookOfHero } from "@engine/multiplayer/lobby/heroLook";
import { CampaignKind, NO_CAMPAIGN, NO_HERO } from "@engine/multiplayer/session/campaignInfo";
import type { CampaignInfo, HeroLook } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";
import { SaveGame } from "@engine/save/SaveGame";

/** Larger ones are left out; the lobby then shows the game's own picture of the area. */
const MOST_PICTURE_BYTES = 4 * 1024 * 1024;

/** What the host is about to start, as the lobby shows it. */
export interface Campaign {
  info: Omit<CampaignInfo, 'picture'>;
  picture?: Uint8Array;
  host: HeroLook;
  /** Who other players were in it, by the players' names. */
  guests: ReadonlyMap<string, HeroLook>;
}

/** The game played last; undefined, for a new one, when there is none. */
export async function chooseFirstCampaign(): Promise<SaveGame | undefined> {
  await SaveGame.loadAllNFO();
  return SaveGame.GetMostRecentSave();
}

async function readGuests(dir: string): Promise<Map<string, HeroLook>> {
  const guests = new Map<string, HeroLook>();
  const name = path.join(dir, MULTIPLAYER_FILE);
  if(!await GameFileSystem.exists(name)) return guests;
  const file = readMultiplayerFile(await GameFileSystem.readFile(name), await GameFileSystem.readFile(path.join(dir, INFO_FILE)));
  for(const entry of file ? structsIn(file, 'Heroes') : []){
    const owner = textOf(entry, 'Owner');
    // As when the game is loaded, a player gets the first one of theirs.
    if(!guests.has(owner)) guests.set(owner, lookOfHero(structsIn(entry, 'Character')[0], true));
  }
  return guests;
}

/** The main character: in the area the save was made in, or in a file of their own while a companion stands in for them. */
async function readHost(save: SaveGame): Promise<HeroLook> {
  const world = await new ERFObject(path.join(save.directory, 'SAVEGAME.sav')).load();
  const party = new GFFObject(await GameFileSystem.readFile(path.join(save.directory, 'PARTYTABLE.res')));
  if(numberOf(party.RootNode, 'PT_CONTROLLED_NPC', -1) >= 0 && world.getResource('pc', ResourceTypes.utc)){
    return lookOfHero(new GFFObject(await world.getResourceBufferByResRef('pc', ResourceTypes.utc)).RootNode, true);
  }
  const place = save.getLastModule().toLowerCase();
  const saved = world.keyList.find(({ resRef, resType }) => resType === ResourceTypes.sav && resRef.toLowerCase() === place);
  if(!saved) return NO_HERO;
  const area = await new ERFObject(await world.getResourceBufferByResRef(saved.resRef, saved.resType)).load();
  const info = new GFFObject(await area.getResourceBufferByResRef('module', ResourceTypes.ifo));
  const [player] = structsIn(info.RootNode, 'Mod_PlayerList');
  return player ? lookOfHero(player, true) : NO_HERO;
}

async function readPicture(save: SaveGame): Promise<Uint8Array | undefined> {
  const name = path.join(save.directory, PICTURE_FILE);
  if(!await GameFileSystem.exists(name)) return undefined;
  const picture = await GameFileSystem.readFile(name);
  return picture.length && picture.length <= MOST_PICTURE_BYTES ? picture : undefined;
}

/** A part that can't be read is left out: the save itself may load all the same. */
async function orElse<T>(work: Promise<T>, otherwise: T): Promise<T> {
  try{
    return await work;
  }catch(e){
    console.warn('Could not read all of a save for the lobby', e);
    return otherwise;
  }
}

export async function readCampaign(save?: SaveGame): Promise<Campaign> {
  if(!save){
    // The Sith Lords begins with a black load screen, so it gets the one for Peragus.
    const art = GameState.GameKey === GameEngineType.TSL ? 'load_101per' : 'load_end_m01aa';
    return { info: { ...NO_CAMPAIGN, kind: CampaignKind.NewGame, art }, host: NO_HERO, guests: new Map() };
  }
  await save.ensureNFO();
  const [picture, host, guests] = await Promise.all([
    orElse(readPicture(save), undefined), orElse(readHost(save), NO_HERO), orElse(readGuests(save.directory), new Map<string, HeroLook>()),
  ]);
  return {
    info: {
      kind: CampaignKind.Save, place: save.getAreaName(), title: save.getSaveName(), secondsPlayed: save.TIMEPLAYED >>> 0,
      savedAt: Math.max(0, Math.floor(save.TIMESTAMP.getTime() / 1000)) >>> 0, art: (save.SCREENSHOT || `load_${save.getLastModule()}`).toLowerCase(),
    },
    picture, host, guests,
  };
}
