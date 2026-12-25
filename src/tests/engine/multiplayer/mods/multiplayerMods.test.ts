import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ERFObject } from '@core/resource/ERFObject';
import { hasMultiplayerMods, isMultiplayerMod, multiplayerArchives } from '@engine/multiplayer/mods/multiplayerMods';
import { welcomeHero } from '@engine/multiplayer/mods/newHeroScript';
import { NEW_HERO_HOOK, walkerSeenBy } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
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
