import * as path from 'path';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { addHero, benchAll, benchHero, campaignId, enterHero, enterSavedHeroes, findHero, forgetGuestHeroes, keepHero, loadGuestHeroes, saveGuestHeroes, shareOutCredits } from '@engine/multiplayer/hero/guestHeroes';
import type { GuestHero } from '@engine/multiplayer/hero/guestHeroes';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const INFO = 'savenfo.res';
const infoAt = (time: number): Uint8Array => {
  const info = new GFFObject();
  info.RootNode.addField(new GFFField(GFFDataType.DWORD, 'TIMEPLAYED')).setValue(time);
  return info.getExportBuffer();
};
const templateOf = (name: string): GFFObject => {
  const template = new GFFObject();
  template.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(name);
  return template;
};

jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: () => false }));

class FakeCreature {
  position = { x: 50, y: 60, z: 0 };
  npcId = -1;
  isPM = false;
  destroyed = false;
  constructor(public template: GFFObject){}
  load(){}
  getHP(){ return 10; }
  getFacing(){ return 0; }
  setFacing(){}
  getCurrentRoom(){}
  setPosition(place: any){ this.position = { ...place }; }
  modelLoadGeneration = 0;
  model: any = undefined;
  container = {};
  spawned = 0;
  onSpawn(){ this.spawned++; }
  async loadModel(){
    const attempt = ++this.modelLoadGeneration;
    await Promise.resolve();
    if(attempt === this.modelLoadGeneration) this.model = { userData: {} };
    return this.model;
  }
  save(){ return this.template; }
  destroy(){ this.destroyed = true; }
}

class FakeItem {
  constructor(public file: GFFObject){}
  static FromResRef(tag: string){ return new FakeItem(templateOf(tag)); }
  get tag(){ return this.file.RootNode.getFieldByLabel('Tag').getValue(); }
  load(){}
  initProperties(){}
  setStackSize(count: number){ this.stack = count; }
  stack = 1;
  save(){ return this.file.RootNode; }
}

const files = new Map<string, Uint8Array>();
const leader: any = { id: 1, npcId: -1, position: { x: 1, y: 2, z: 0 }, getFacing: () => 0 };
const party = (): any[] => GameState.PartyManager.party;

beforeEach(() => {
  forgetGuestHeroes();
  files.clear();
  for(const dir of ['save', 'later']) files.set(path.join(dir, INFO), infoAt(40));
  (GameState as any).PartyManager = { Gold: 900, party: [leader], Player: leader, ClaimObjectId: () => {} };
  (GameState as any).InventoryManager = { inventory: [] };
  (GameState as any).group = { party: { add: () => {} } };
  (GameState as any).Module = { Area: { Creature: FakeCreature, Item: FakeItem } };
  (GameState as any).GameObjectManager = { RegisterObject: () => {} };
  (GameState as any).module = { filename: 'end_m01aa', area: { assignArea: () => {} } };
  jest.spyOn(GameFileSystem, 'writeFile').mockImplementation(async (file: any, data: any) => { files.set(file, data); return true as any; });
  jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (file: any) => files.has(file));
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: any) => files.get(file) as any);
});

/** What was added to the save, which had its info already. */
const written = () => [...files.keys()].map((name) => path.basename(name)).filter((name) => name !== INFO);
const nobody = () => false;
/** As the host does it: who they had before, or someone new. */
const heroFor = (owner: string, taken: (hero: GuestHero) => boolean, current?: GuestHero) => findHero(owner, taken, current) ?? addHero(owner, templateOf(owner));
const things = (hero: any) => hero.bag.items.map((item: any) => item.tag);

describe('guests\' heroes', () => {
  it('are given back to the same player', () => {
    const anna = heroFor('Anna', nobody);
    const ben = heroFor('Ben', nobody);
    expect([anna.number, ben.number]).toEqual([FIRST_HERO_NUMBER, FIRST_HERO_NUMBER + 1]);
    expect(heroFor('Anna', nobody)).toBe(anna);
  });

  it('are two for two guests of the same name', () => {
    const first = heroFor('Anna', nobody);
    expect(heroFor('Anna', (hero) => hero === first)).not.toBe(first);
  });

  it('are looked up again once another game was loaded', async () => {
    const before = heroFor('Anna', nobody);
    expect(heroFor('Anna', (hero) => hero === before, before)).toBe(before);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    const after = heroFor('Anna', (hero) => hero === before, before);
    expect(after).not.toBe(before);
    expect(after.number).toBe(before.number);
  });

  it('leave the party when the game goes on without guests', () => {
    enterHero(heroFor('Anna', nobody));
    benchAll();
    expect(party()).toEqual([leader]);
  });

  it('come in next to the leader', () => {
    enterHero(heroFor('Anna', nobody));
    expect(party()[1]).toMatchObject({ npcId: FIRST_HERO_NUMBER, isPM: true, position: { x: 1, y: 2 } });
  });

  it('are ready to act even when a script undresses them on arrival', async () => {
    enterHero(heroFor('Anna', nobody));
    const [, creature] = party();
    void creature.loadModel();
    await new Promise((resolve) => setTimeout(resolve));
    expect(creature.spawned).toBe(1);
  });

  it('are loaded where they stood, however the area\'s name is written', async () => {
    enterHero(heroFor('Anna', nobody));
    await saveGuestHeroes('save');
    party().length = 1;
    (GameState as any).module.filename = 'END_M01AA';
    await loadGuestHeroes('save');
    enterSavedHeroes();
    expect(party()[1]).toMatchObject({ npcId: FIRST_HERO_NUMBER, position: { x: 50, y: 60 } });
    expect(heroFor('Anna', nobody).live).toBe(party()[1]);
  });

  it('stay in the save while their player is away, without joining the party', async () => {
    const hero = heroFor('Anna', nobody);
    enterHero(hero);
    const creature = party()[1];
    benchHero(hero);
    expect([party().length, creature.destroyed]).toEqual([1, true]);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    enterSavedHeroes();
    expect(party()).toEqual([leader]);
    expect(heroFor('Anna', nobody).number).toBe(FIRST_HERO_NUMBER);
  });

  it('are placed anew in the next area', () => {
    const hero = heroFor('Anna', nobody);
    enterHero(hero);
    keepHero(party().pop());
    (GameState as any).module.filename = 'end_m01ab';
    enterHero(hero);
    expect(party()[1].position).toMatchObject({ x: 1, y: 2 });
  });

  it('keep their things out of the host\'s bag and in the one file for multiplayer', async () => {
    const hero = heroFor('Anna', nobody);
    hero.bag.items.push(new FakeItem(templateOf('medpac')) as any);
    enterHero(hero);
    expect((GameState as any).InventoryManager.inventory).toEqual([]);
    await saveGuestHeroes('save');
    expect(written()).toEqual(['MULTIPLAYER.res']);
    await loadGuestHeroes('save');
    const anna = heroFor('Anna', nobody);
    expect(things(anna)).toEqual(['medpac']);
  });

  it('start without credits, and have the same after loading', async () => {
    const hero = heroFor('Anna', nobody);
    shareOutCredits(hero);
    expect([hero.bag.credits, GameState.PartyManager.Gold]).toEqual([0, 900]);
    hero.bag.credits = 35;
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect(heroFor('Anna', nobody).bag.credits).toBe(35);
  });

  it('get the same share once in a game from before they had credits', async () => {
    heroFor('Anna', nobody).bag.credits = undefined;
    heroFor('Ben', nobody).bag.credits = undefined;
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    const [anna, ben] = [heroFor('Anna', nobody), heroFor('Ben', nobody)];
    expect([anna.bag.credits, GameState.PartyManager.Gold]).toEqual([undefined, 900]);
    for(const hero of [anna, ben, anna]) shareOutCredits(hero);
    expect([anna.bag.credits, ben.bag.credits, GameState.PartyManager.Gold]).toEqual([300, 300, 300]);
  });

  it('have seen the same tutorial messages after loading', async () => {
    heroFor('Anna', nobody).tips.add(42).add(3);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect([...heroFor('Anna', nobody).tips]).toEqual([3, 42]);
  });

  it('are known to be in an area until they left it, even after loading', async () => {
    heroFor('Anna', nobody).enteredIn = 'end_m01aa';
    heroFor('Ben', nobody);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect([heroFor('Anna', nobody), heroFor('Ben', nobody)].map((hero) => hero.enteredIn)).toEqual(['end_m01aa', undefined]);
  });

  it('leave the area as they are put away', () => {
    const left = jest.fn();
    (GameState as any).NWScript = { Load: (name: string) => ({ run(this: any){ left(name, this.exitingObject.destroyed); } }) };
    setMultiplayerRole('host');
    const hero = heroFor('Anna', nobody);
    enterHero(hero);
    hero.enteredIn = 'end_m01aa';
    benchHero(hero);
    setMultiplayerRole('single');
    expect(left.mock.calls).toEqual([['mp_leave', false]]);
    expect([hero.enteredIn, hero.live]).toEqual([undefined, undefined]);
  });

  it('are new until a mod has welcomed them, even after loading', async () => {
    expect(heroFor('Anna', nobody).isNew).toBe(true);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    const anna = heroFor('Anna', nobody);
    expect(anna.isNew).toBe(true);
    anna.isNew = false;
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect(heroFor('Anna', nobody).isNew).toBe(false);
  });

  it('are not given a second robe or lightsaber after loading', async () => {
    heroFor('Anna', nobody).hasRobe = true;
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect(heroFor('Anna', nobody)).toMatchObject({ hasRobe: true, hasLightsaber: false });
  });

  it('have the same companion after loading', async () => {
    heroFor('Anna', nobody).companion = 0;
    heroFor('Ben', nobody);
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect([heroFor('Anna', nobody).companion, heroFor('Ben', nobody).companion]).toEqual([0, undefined]);
  });

  it('leave a save made without guests as it always was', async () => {
    await saveGuestHeroes('save');
    expect(written()).toEqual([]);
  });

  it('are ignored when the rest of the save is from another moment', async () => {
    enterHero(heroFor('Anna', nobody));
    await saveGuestHeroes('save');
    files.set(path.join('save', INFO), infoAt(99));
    await loadGuestHeroes('save');
    party().length = 1;
    enterSavedHeroes();
    expect(party()).toEqual([leader]);
  });

  it('belong to one game from save to save', async () => {
    enterHero(heroFor('Anna', nobody));
    const id = campaignId();
    await saveGuestHeroes('save');
    await loadGuestHeroes('save');
    expect(campaignId()).toBe(id);
    forgetGuestHeroes();
    expect(campaignId()).not.toBe(id);
  });
});
