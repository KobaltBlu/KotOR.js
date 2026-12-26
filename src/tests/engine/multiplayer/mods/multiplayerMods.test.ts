import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { addToRunningModule, hasMultiplayerMods, isMultiplayerMod, multiplayerArchives } from '@engine/multiplayer/mods/multiplayerMods';
import { welcomeHero } from '@engine/multiplayer/mods/newHeroScript';
import { NEW_HERO_HOOK, walkerSeenBy } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { isPrivateGlobal } from '@engine/multiplayer/private-talks/privateThings';
import { NWScript } from '@engine/nwscript/NWScript';
import { GameState } from '@engine/runtime/GameState';

let installed: string[];
const fileNames = (archives: ERFObject[]) => archives.map((archive) => path.basename(archive.resource_path));

beforeEach(() => {
  installed = ['end_m01aa_mp.mod', 'global_mp.mod', 'end_m01aa.mod'];
  jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (file: any) => installed.includes(path.basename(file)));
  jest.spyOn(GameFileSystem, 'readdir').mockImplementation(async () => installed.map((name) => path.join('modules', name)));
  jest.spyOn(ERFObject.prototype, 'load').mockImplementation(async function(this: ERFObject){ return this; });
});
afterEach(() => { setMultiplayerRole('single'); jest.restoreAllMocks(); });

describe('multiplayer mods', () => {
  it('are left alone in a game for one', async () => {
    expect(await multiplayerArchives('end_m01aa')).toEqual([]);
  });

  it.each(['host', 'guest'] as const)('are read by a %s, the module\'s own before the one for all', async (role) => {
    setMultiplayerRole(role);
    expect(fileNames(await multiplayerArchives('END_M01AA'))).toEqual(['end_m01aa_mp.mod', 'global_mp.mod']);
    expect(fileNames(await multiplayerArchives('tar_m02aa'))).toEqual(['global_mp.mod']);
  });

  it('say what each player has for themselves, whichever module they are for', async () => {
    const list = new TextEncoder().encode('global DAN_PATH_STATE');
    jest.spyOn(ERFObject.prototype, 'getResource').mockImplementation(function(this: ERFObject){ return (path.basename(this.resource_path) === 'end_m01aa_mp.mod' ? {} : undefined) as any; });
    jest.spyOn(ERFObject.prototype, 'getResourceBufferByResRef').mockResolvedValue(list);
    setMultiplayerRole('guest');
    await multiplayerArchives('tar_m02aa');
    expect(isPrivateGlobal('dan_path_state')).toBe(true);
    setMultiplayerRole('single');
    await multiplayerArchives('tar_m02aa');
    expect(isPrivateGlobal('dan_path_state')).toBe(false);
  });

  it('take over from scripts that were loaded before the game was opened', async () => {
    const script = (...actions: number[]) => {
      const code = actions.flatMap((action) => [5, 0, action >> 8, action & 255, 0]);
      return new Uint8Array([...Buffer.from('NCS V1.0'), 0x42, 0, 0, 0, code.length + 13, ...code]);
    };
    const load = jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(script(0));
    jest.spyOn(ResourceLoader, 'AddModuleArchives').mockImplementation(async () => { load.mockReturnValue(script(0, 1)); });
    (GameState as any).module = { filename: 'end_m01aa' };
    jest.spyOn(ERFObject.prototype, 'load').mockImplementation(async function(this: ERFObject){
      this.keyList = [{ resRef: 'K_Changed', resType: ResourceTypes.ncs }] as any;
      return this;
    });
    const [idle, waiting, other] = [NWScript.Load('k_changed'), NWScript.Load('k_changed'), NWScript.Load('k_other')];
    waiting.isStoreState = true;
    setMultiplayerRole('host');
    await addToRunningModule();
    expect([idle, waiting, other, NWScript.Load('k_changed')].map((one) => one.instructions.size)).toEqual([2, 1, 1, 2]);
    NWScript.scripts.clear();
  });

  it('are told from other files', async () => {
    expect(['modules/x_mp.mod', 'modules/x.mod', 'override/x_mp.mod'].map(isMultiplayerMod)).toEqual([true, false, false]);
    expect(await hasMultiplayerMods()).toBe(true);
    installed = ['end_m01aa.mod'];
    expect(await hasMultiplayerMods()).toBe(false);
  });
});

describe('the script for a new hero', () => {
  const area = {};
  const live: any = { id: 7, npcId: 1000 };
  let ran: any[];

  beforeEach(() => {
    ran = [];
    (GameState as any).module = { area };
    (GameState as any).PartyManager = { party: [{ id: 1, npcId: -1 }, live] };
    (GameState as any).NWScript = { Load: (name: string) => ({
      run(this: any, caller: unknown){ ran.push([name, caller, walkerSeenBy(this, this.enteringObject)]); },
    }) };
  });

  it('runs once, and sees the hero itself come in', () => {
    const hero: any = { live, isNew: true };
    welcomeHero(hero);
    welcomeHero(hero);
    expect(ran).toEqual([['mp_newhero', area, live]]);
  });

  it('waits until the hero is in the game', () => {
    const hero: any = { isNew: true };
    welcomeHero(hero);
    expect([ran, hero.isNew]).toEqual([[], true]);
  });

  it('is the only one that is told apart from the host\'s character', () => {
    expect(walkerSeenBy({ scriptKey: 'OnEnter' }, live)).toMatchObject({ id: 1 });
    expect(walkerSeenBy({ scriptKey: NEW_HERO_HOOK }, live)).toBe(live);
  });
});
