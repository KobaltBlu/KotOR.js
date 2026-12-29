import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { addToRunningModule, hasMultiplayerMods, isMultiplayerMod, multiplayerArchives, readHostMods, useMods } from '@engine/multiplayer/mods/multiplayerMods';
import { heroEntered, heroLeaves, welcomeHero } from '@engine/multiplayer/mods/heroScripts';
import { HERO_HOOK, walkerSeenBy } from '@engine/multiplayer/hero/storyParty';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { isPrivateGlobal } from '@engine/multiplayer/private-talks/privateThings';
import { NWScript } from '@engine/nwscript/NWScript';
import { GameState } from '@engine/runtime/GameState';

const data = (name: string) => new TextEncoder().encode(name);
const nameOf = (archive: ERFObject) => new TextDecoder().decode(archive.buffer);
const fileNames = (archives: ERFObject[]) => archives.map(nameOf);
const using = (...names: string[]) => useMods(new Map(names.map((name) => [name, data(name)])));

beforeEach(() => {
  using('end_m01aa_mp.mod', 'global_mp.mod');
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
    jest.spyOn(ERFObject.prototype, 'getResource').mockImplementation(function(this: ERFObject){ return (nameOf(this) === 'end_m01aa_mp.mod' ? {} : undefined) as any; });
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
    expect(hasMultiplayerMods()).toBe(true);
    using();
    expect(hasMultiplayerMods()).toBe(false);
  });

  it('come with the program, unless the modules folder has one of the same name', async () => {
    const files: Record<string, unknown> = { 'index.json': ['global_mp.mod', 'danm13_mp.mod'], 'global_mp.mod': 'ours', 'danm13_mp.mod': 'ours' };
    const real = globalThis.fetch;
    (globalThis as any).document = { baseURI: 'https://play.example.com/game/index.html' };
    globalThis.fetch = (async (url: URL) => {
      const file = files[path.basename(url.pathname)];
      return { ok: true, json: async () => file, arrayBuffer: async () => data(String(file)).buffer };
    }) as any;
    jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue(['modules\\Global_MP.mod', 'modules/danm13.mod', 'modules/new_mp.mod']);
    jest.spyOn(GameFileSystem, 'readFile').mockResolvedValue(data('theirs'));
    const found = await readHostMods();
    expect([...found].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)])).toEqual([['global_mp.mod', 'theirs'], ['danm13_mp.mod', 'ours'], ['new_mp.mod', 'theirs']]);
    globalThis.fetch = (async () => ({ ok: false })) as any;
    expect([...(await readHostMods()).keys()]).toEqual(['global_mp.mod', 'new_mp.mod']);
    globalThis.fetch = real;
    delete (globalThis as any).document;
  });
});

/** What the script command answers a running script. */
function asked(command: string, script: object, caller: unknown){
  const { action } = Object.values(NWScriptDefK1.Actions).find(({ name }) => name === command)!;
  return action.call(Object.assign(script, { caller }) as any, []);
}

describe('the script for a new hero', () => {
  // The area remembers the host, who came in first.
  const host = { id: 1, npcId: -1 };
  const area = { lastEnteringObject: host, lastExitingObject: host };
  const live: any = { id: 7, npcId: 1000 };
  let ran: any[];

  beforeEach(() => {
    ran = [];
    (GameState as any).module = { area };
    (GameState as any).PartyManager = { party: [{ id: 1, npcId: -1 }, live] };
    (GameState as any).NWScript = { Load: (name: string) => ({
      run(this: any, caller: unknown){ ran.push([name, caller, asked('GetEnteringObject', this, caller)]); },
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

  describe('and the ones for coming and going', () => {
    const scripts = () => ran.map(([name, , walker]) => [name, walker]);
    beforeEach(() => {
      (GameState as any).module = { area, filename: 'END_M01AA' };
      (GameState as any).NWScript = { Load: (name: string) => ({
        run(this: any, caller: unknown){ ran.push([name, caller, asked(this.enteringObject ? 'GetEnteringObject' : 'GetExitingObject', this, caller)]); },
      }) };
      setMultiplayerRole('host');
    });

    it('run each time the hero comes in, and once when they leave', async () => {
      const hero: any = { live };
      await heroEntered(hero, async () => undefined);
      expect(hero.enteredIn).toBe('end_m01aa');
      await heroEntered(hero, async () => undefined);
      heroLeaves(hero);
      heroLeaves(hero);
      expect(scripts()).toEqual([['mp_enter', live], ['mp_enter', live], ['mp_leave', live]]);
      expect(hero.enteredIn).toBeUndefined();
    });

    it('catch up with a hero who was away when the party left', async () => {
      const read = jest.fn(async (..._args: unknown[]) => ({
        run(this: any, caller: unknown){ ran.push(['old mp_leave', undefined, asked('GetExitingObject', this, caller)]); },
      }) as any);
      const hero: any = { live, enteredIn: 'tar_m02aa' };
      await heroEntered(hero, read);
      expect(read).toHaveBeenCalledWith('tar_m02aa', 'mp_leave');
      expect(scripts()).toEqual([['old mp_leave', live], ['mp_enter', live]]);
      expect(hero.enteredIn).toBe('end_m01aa');
    });

    it('still have it to do when the player is gone again before that', async () => {
      const hero: any = { live, enteredIn: 'tar_m02aa' };
      await heroEntered(hero, async () => { heroLeaves(hero); hero.live = undefined; return undefined; });
      expect([ran, hero.enteredIn]).toEqual([[], 'tar_m02aa']);
    });

    it.each(['single', 'guest'] as const)('never run on a machine that is %s', async (role) => {
      setMultiplayerRole(role);
      const hero: any = { live, enteredIn: 'end_m01aa' };
      await heroEntered(hero, async () => undefined);
      heroLeaves(hero);
      expect(ran).toEqual([]);
    });
  });

  it('is the only one that is told apart from the host\'s character', () => {
    expect(walkerSeenBy({ scriptKey: 'OnEnter' }, live)).toMatchObject({ id: 1 });
    expect(walkerSeenBy({ scriptKey: HERO_HOOK }, undefined, live)).toBe(live);
  });
});
