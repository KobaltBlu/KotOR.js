import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { benchAll, benchHero, enterHero, enterSavedHeroes, forgetGuestHeroes, heroFor, keepHero, loadGuestHeroes, saveGuestHeroes } from '@engine/multiplayer/hero/guestHeroes';
import { GameState } from '@engine/runtime/GameState';

const templateOf = (name: string): GFFObject => {
  const template = new GFFObject();
  template.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(name);
  return template;
};

jest.mock('@engine/multiplayer/hero/starterHero', () => ({ makeStarterHero: (name: string) => templateOf(name) }));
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
  loadModel(){ return Promise.resolve(undefined); }
  save(){ return this.template; }
  destroy(){ this.destroyed = true; }
}

const files = new Map<string, Uint8Array>();
const leader: any = { id: 1, npcId: -1, position: { x: 1, y: 2, z: 0 }, getFacing: () => 0 };
const party = (): any[] => GameState.PartyManager.party;

beforeEach(() => {
  forgetGuestHeroes();
  files.clear();
  (GameState as any).PartyManager = { party: [leader], Player: leader, ClaimObjectId: () => {} };
  (GameState as any).InventoryManager = { inventory: [] };
  (GameState as any).Module = { Area: { Creature: FakeCreature, Item: { FromResRef: (): undefined => undefined } } };
  (GameState as any).module = { filename: 'end_m01aa', area: { assignArea: () => {} } };
  jest.spyOn(GameFileSystem, 'writeFile').mockImplementation(async (file: any, data: any) => { files.set(file, data); return true as any; });
  jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (file: any) => files.has(file));
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: any) => files.get(file) as any);
});

const nobody = () => false;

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
});
