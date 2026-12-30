import { beforeEach, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { RespecScreen } from '@engine/multiplayer/respec/RespecScreen';
import { GameState } from '@engine/runtime/GameState';

let levelsLeft = 0;
const copies: any[] = [];
jest.mock('@engine/combat/CreatureClass', () => ({ CreatureClass: class { constructor(public id: number){} getName(){ return `class ${this.id}`; } getDescription(){ return ''; } } }));
jest.mock('@engine/multiplayer/hero/makeHero', () => ({ choicesOf: () => ({ abilities: [1], skills: [2], feats: [3] }) }));
jest.mock('@engine/multiplayer/respec/startOver', () => ({
  readCopy: () => { const copy = { classes: [{ id: 0 }], gender: 0, getName: () => 'Ada', getMaxHP: () => 1, setHP: () => {}, loadModel: async () => {}, destroy: jest.fn() }; copies.push(copy); return copy; },
  abilityPointsOf: () => 34, clearLevels: () => {}, planLevels: (): unknown[] => [], isJediPath: () => false, startingClasses: () => [0, 1], levelsOf: () => 2,
  readyForLevel: () => levelsLeft > 0,
}));

const send = jest.fn();
const none: number[] = [];
const level = { ability: -1, skills: none, feats: none, powers: none };
const settle = async () => { for(let i = 0; i < 20; i++) await Promise.resolve(); };
let screen: RespecScreen;
let box: any;
let pages: { title: string; rows: any[] }[];
let menus: any;
const G = GameState as any;
const offer = (fee = 100) => screen.offer({ fee, file: {} as never, companions: () => [] });
const answer = (yes: boolean) => { box.isOpen = false; if(yes) box.yes(); else box.no(); };

beforeEach(() => {
  send.mockClear();
  copies.length = 0;
  levelsLeft = 1;
  pages = [];
  box = { isOpen: false, isVisible: () => box.isOpen, fromString: jest.fn(), showYesNo: jest.fn((_text: string, yes: () => void, no: () => void) => { Object.assign(box, { isOpen: true, yes, no }); }) };
  menus = {
    InGameConfirm: box, activeModals: [], EnsureLevelUpMenus: async () => {}, ensureCustomPanel: async () => {},
    MenuMultiplayer: { openPage: (title: string, rows: any[]) => { pages.push({ title, rows }); }, close: () => {} },
    CharGenMain: { open: jest.fn(), close: jest.fn() }, CharGenCustomPanel: {}, CharGenAbilities: { setCreature: () => {}, reset: () => {} },
  };
  Object.assign(G, {
    Mode: EngineMode.INGAME, module: {}, PartyManager: { Gold: 200 }, MenuManager: menus,
    CharGenManager: { resetChargenProgress: () => {}, seedInitialLevelStat: () => {} },
    LevelUpManager: { clear: () => {}, showLevelUpGUIAsync: jest.fn(async () => true) },
  });
  screen = new RespecScreen(send as never);
});

const reachLastQuestion = async () => {
  offer();
  screen.update();
  answer(true);
  pages[0].rows[1].act();
  await settle();
  G.CharGenManager.rebuild.done();
  await settle();
  levelsLeft = 0;
  G.LevelUpManager.rebuild.taken(level);
  await settle();
};

it('sends the choices only after the last yes, and forgets the copy', async () => {
  await reachLastQuestion();
  expect(send).not.toHaveBeenCalled();
  answer(true);
  expect(send).toHaveBeenCalledWith({ classId: 1, path: -1, abilities: [1], skills: [2], feats: [3], levels: [level] }, undefined);
  expect(copies[0].destroy).toHaveBeenCalled();
  expect([G.CharGenManager.rebuild, G.LevelUpManager.rebuild]).toEqual([undefined, undefined]);
});

it('gives the points the character was made with', async () => {
  offer();
  screen.update();
  answer(true);
  pages[0].rows[0].act();
  await settle();
  expect(G.CharGenManager.rebuild.points).toBe(34);
});

it('says so when there are too few credits', () => {
  offer(201);
  screen.update();
  expect(box.fromString).toHaveBeenCalledWith(expect.stringContaining('201 credits'));
  expect(box.showYesNo).not.toHaveBeenCalled();
});

it('passes over another offer while the player is busy with one', async () => {
  await reachLastQuestion();
  offer();
  box.isOpen = false;
  screen.update();
  expect(box.showYesNo).toHaveBeenCalledTimes(2);
});

it('goes back to the level when the player doesn\'t want to stop', async () => {
  offer();
  screen.update();
  answer(true);
  pages[0].rows[0].act();
  await settle();
  G.CharGenManager.rebuild.done();
  G.LevelUpManager.rebuild.left();
  await settle();
  answer(false);
  expect(G.LevelUpManager.showLevelUpGUIAsync).toHaveBeenCalledTimes(2);
});

it('drops everything when the area changes', async () => {
  offer();
  screen.update();
  answer(true);
  G.module = {};
  screen.update();
  pages[0].rows[0].act();
  await settle();
  expect(menus.CharGenMain.open).not.toHaveBeenCalled();
  expect(copies[0].destroy).toHaveBeenCalled();
});
