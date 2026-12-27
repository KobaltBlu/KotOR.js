import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { CreatureClass } from '@engine/combat/CreatureClass';
import { isAwaitingTraining, isNewJedi, takeJediGear, trainHero } from '@engine/multiplayer/hero/jediTraining';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { setPrivateThings } from '@engine/multiplayer/private-talks/privateThings';
import { Planetary } from '@engine/world/Planetary';
import { GameState } from '@engine/runtime/GameState';

const SOLDIER = 0;
const GUARDIAN = 3;
const CONSULAR = 4;
const SENTINEL = 5;
const LEVELS = [0, 1000, 3000, 6000];

const classOf = (id: number, level: number): CreatureClass => Object.assign(new CreatureClass(id), { level });
const someone = (npcId: number, ...classes: CreatureClass[]): any => ({
  id: 100 + npcId, npcId, classes, experience: 1500, updateAlignmentMastery: jest.fn(), equipItem: jest.fn(),
  canLevelUp(){ return this.experience >= LEVELS[this.classes.reduce((sum: number, c: CreatureClass) => sum + c.level, 0)]; },
});

let player: any;
let hero: any;
let guestHero: any;

beforeEach(() => {
  (GameState as any).TwoDAManager = { datatables: new Map() };
  player = someone(-1, classOf(SOLDIER, 2), classOf(GUARDIAN, 0));
  hero = someone(FIRST_HERO_NUMBER, classOf(SOLDIER, 2));
  guestHero = { owner: 'Mission', live: hero, bag: { items: [], credits: 0 } };
  const state = GameState as any;
  state.GameKey = GameEngineType.KOTOR;
  state.PartyManager = { Gold: 0, Player: player, party: [player, hero] };
  state.SWRuleSet = { expTable: { expList: LEVELS } };
  state.InventoryManager = { inventory: [], acquireItem: (item: any) => { GameState.InventoryManager.inventory.push(item); return item; } };
  state.Module = { Area: { Item: { FromResRef: (name: string) => ({ name, plot: false, load: () => {}, getTag: () => name }) } } };
});

const crystal = { plot: true, getTag: () => 'dan13_plotcrys' };
const names = (items: any[]) => items.map((item) => item.name);

describe('a guest\'s hero', () => {
  it('waits for training from when the player becomes a Jedi', () => {
    expect(isAwaitingTraining(hero)).toBe(true);
    player.classes.pop();
    expect(isAwaitingTraining(hero)).toBe(false);
  });

  it('is the only one trained this way, and only in the first game', () => {
    expect(isAwaitingTraining(player)).toBe(false);
    expect(isAwaitingTraining(someone(3, classOf(SOLDIER, 4)))).toBe(false);
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(isAwaitingTraining(hero)).toBe(false);
  });

  it('goes to the masters when a mod has them teach everyone, for as long as Dantooine is there', () => {
    setPrivateThings(['item dan13_plotcrys']);
    const { classes } = hero;
    expect(isAwaitingTraining(hero)).toBe(false);
    hero.classes = [classOf(SOLDIER, 2), classOf(GUARDIAN, 1)];
    expect(takeJediGear(guestHero)).toEqual([]);
    hero.classes = classes;
    Planetary.planets = [undefined, undefined, undefined, { enabled: true, selectable: false }] as any;
    expect(isAwaitingTraining(hero)).toBe(true);
    hero.classes = [classOf(SOLDIER, 2), classOf(GUARDIAN, 1)];
    // The masters gave them theirs.
    expect(takeJediGear(guestHero)).toEqual([]);
    Planetary.planets = [];
    setPrivateThings([]);
  });

  it('becomes a Jedi with the first level still to take', () => {
    trainHero(hero, SENTINEL);
    expect(hero.classes.map((c: CreatureClass) => [c.id, c.level])).toEqual([[SOLDIER, 2], [SENTINEL, 0]]);
    expect(isNewJedi(hero)).toBe(true);
    expect(hero.experience).toBe(3000);
    expect(isAwaitingTraining(hero)).toBe(false);
  });

  it('keeps levels that were saved up', () => {
    hero.experience = 6500;
    trainHero(hero, GUARDIAN);
    expect(hero.experience).toBe(6500);
  });

  it('can\'t be trained twice, early or as something else', () => {
    expect(() => trainHero(hero, SOLDIER)).toThrow();
    trainHero(hero, GUARDIAN);
    expect(() => trainHero(hero, CONSULAR)).toThrow();
    hero.classes.pop();
    player.classes.pop();
    expect(() => trainHero(hero, GUARDIAN)).toThrow();
  });

  it('gets a robe with the training and a lightsaber once the player has theirs', () => {
    GameState.InventoryManager.inventory.push(crystal as any);
    expect(takeJediGear(guestHero)).toEqual([]);
    trainHero(hero, CONSULAR);
    expect(names(takeJediGear(guestHero))).toEqual(['g_a_jedirobe01']);
    expect(takeJediGear(guestHero)).toEqual([]);
    GameState.InventoryManager.inventory.pop();
    expect(names(takeJediGear(guestHero))).toEqual(['g_w_lghtsbr03']);
    expect(takeJediGear(guestHero)).toEqual([]);
    expect(names(guestHero.bag.items)).toEqual(['g_a_jedirobe01', 'g_w_lghtsbr03']);
    expect(GameState.InventoryManager.inventory).toEqual([]);
    expect(hero.equipItem.mock.calls.map(([slot, item]: any) => [slot, item.name])).toEqual([
      [ModuleCreatureArmorSlot.ARMOR, 'g_a_jedirobe01'], [ModuleCreatureArmorSlot.RIGHTHAND, 'g_w_lghtsbr03'],
    ]);
  });
});
