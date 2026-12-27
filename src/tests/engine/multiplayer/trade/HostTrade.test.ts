import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { mainBag, setBagOwners, withBag } from '@engine/multiplayer/bags/guestBags';
import { makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import { packWork } from '@engine/multiplayer/orders/workOrders';
import { HostTrade } from '@engine/multiplayer/trade/HostTrade';
import { TRADE_OFFER, TradeMove, TradeStage } from '@engine/multiplayer/trade/tradeTypes';
import { GameState } from '@engine/runtime/GameState';

const HOST = 0;
const ANNA = 1;
const BEN = 2;
const NAMES = ['Luke', 'Anna', 'Ben'];

let ids: number;
const thing = (tag: string, stackSize = 1, plot = 0): any => ({
  id: ++ids, tag, plot, stackSize, getTag: () => tag, getStackSize(){ return this.stackSize; }, setStackSize(n: number){ this.stackSize = n; },
  clone(){ return thing(tag, 1, plot); },
});
const list = (items: any[]) => items.map((i) => `${i.tag} ${i.stackSize}`);

let anna: any;
let ben: any;
let people: any[];
let news: string[];
let time: number;
let pazaak: boolean;
let breaksOn: string;
let trade: HostTrade;

beforeEach(() => {
  ids = 0;
  const manager: any = {
    inventory: [thing('medpac', 14), thing('saber'), thing('datapad', 1, 1)],
    acquireItem(item: any){
      if(item.tag === breaksOn) throw new Error('broken');
      const same = manager.inventory.find((i: any) => i.tag === item.tag);
      if(same) same.stackSize += item.stackSize;
      else manager.inventory.push(item);
    },
  };
  const party: any = { Gold: 200, AddGold: (n: number) => { party.Gold += n; } };
  anna = { items: [thing('medpac', 1), thing('blaster')], credits: 50 };
  ben = { items: [], credits: 0 };
  people = NAMES.map(() => ({ isDead: () => false, combatData: { combatState: false } }));
  news = [];
  time = 0;
  pazaak = false;
  breaksOn = '';
  Object.assign(GameState as any, {
    InventoryManager: manager, PartyManager: party, Mode: EngineMode.INGAME, CutsceneManager: { active: false }, loadingModule: false, module: {},
  });
  setBagOwners(new Map([[1, anna], [2, ben]]));
  trade = new HostTrade({
    nameOf: (player) => NAMES[player], bagOf: (player) => [undefined, anna, ben][player], charactersOf: (player) => people[player] ? [people[player]] : [],
    isPlayingPazaak: () => pazaak, tell: (player, { words, received }) => { news.push(`${NAMES[player]}: ${words}${received ? ' +' : ''}`); },
  }, () => time);
});

const does = (player: number, value: TradeMove, fields = {}) => {
  // As it is for a guest, whose orders run with their own bag in use.
  withBag([undefined, anna, ben][player], () => trade.take(player, makeOrder(OrderKind.Trade, { value, item: trade.lookFor(player).serial, ...fields })));
};
let edits = 0;
const offers = (player: number, items: [any, number][], credits = 0) =>
  does(player, TradeMove.Offer, { data: packWork(TRADE_OFFER, { edit: ++edits, items: items.map(([{ id }, count]) => ({ id, count })), credits }) });
const accepts = (player: number, revision = trade.lookFor(player).revision) => does(player, TradeMove.Accept, { extra: revision });
const stages = () => [HOST, ANNA].map((player) => trade.lookFor(player).stage);
const belongings = () => ({ host: list(mainBag()), gold: GameState.PartyManager.Gold, anna: list(anna.items), credits: anna.credits });
const begin = () => { trade.ask(HOST, ANNA); does(ANNA, TradeMove.Yes); news = []; };

describe('asking', () => {
  it('opens the trade for both once the other says yes', () => {
    trade.ask(ANNA, HOST);
    expect(stages()).toEqual([TradeStage.Asked, TradeStage.Asking]);
    // Only the one who was asked can answer.
    does(ANNA, TradeMove.Yes);
    expect(stages()).toEqual([TradeStage.Asked, TradeStage.Asking]);
    does(HOST, TradeMove.Yes);
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
    expect(news).toEqual(['Anna: You asked Luke to trade.']);
  });

  it('tells the one who asked about a no, and about no answer', () => {
    trade.ask(HOST, ANNA);
    does(ANNA, TradeMove.No);
    trade.ask(HOST, ANNA);
    time = 60;
    trade.update();
    expect(stages()).toEqual([TradeStage.None, TradeStage.None]);
    expect(news.filter((n) => !n.includes('You asked'))).toEqual(['Luke: Anna doesn\'t want to trade now.', 'Luke: Anna didn\'t answer.']);
  });

  it('takes asking back as a yes, and nobody else can join in', () => {
    trade.ask(HOST, ANNA);
    expect(trade.obstacle(HOST, ANNA)).toBe('Waiting for Anna to answer');
    expect(trade.obstacle(BEN, ANNA)).toBe('Anna is trading with someone else');
    expect(() => trade.ask(BEN, ANNA)).toThrow('Anna is trading with someone else');
    trade.ask(ANNA, HOST);
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
  });

  it('is not possible while something else goes on', () => {
    const why = (change: () => void, back: () => void) => { change(); const text = trade.obstacle(HOST, ANNA); back(); return text; };
    const state = GameState as any;
    expect(why(() => { people[1].combatData.combatState = true; }, () => { people[1].combatData.combatState = false; })).toBe('You can\'t trade during a fight');
    expect(why(() => { state.CutsceneManager.active = true; }, () => { state.CutsceneManager.active = false; })).toBe('Wait until the conversation is over');
    expect(why(() => { state.Mode = EngineMode.MOVIE; }, () => { state.Mode = EngineMode.INGAME; })).toBe('You can\'t trade right now');
    expect(why(() => { pazaak = true; }, () => { pazaak = false; })).toBe('Wait until the game of Pazaak is over');
    expect(why(() => { people[1] = undefined; }, () => { people[1] = people[2]; })).toBe('That player isn\'t here');
    expect(trade.obstacle(HOST, ANNA)).toBe('');
  });

  it('is not possible while an enemy goes for one of them', () => {
    const enemy: any = { isDead: () => false, combatData: { combatState: true, lastAttemptedAttackTarget: people[1] } };
    (GameState as any).module = { area: { creatures: [enemy] } };
    expect(trade.obstacle(HOST, ANNA)).toBe('You can\'t trade during a fight');
    // Someone else's fight is no reason.
    enemy.combatData.lastAttemptedAttackTarget = {};
    expect(trade.obstacle(HOST, ANNA)).toBe('');
    Object.assign(enemy, { isDead: () => true });
    enemy.combatData.lastAttemptedAttackTarget = people[1];
    expect(trade.obstacle(HOST, ANNA)).toBe('');
  });

  it('waits for the end of a conversation when a script asks', () => {
    (GameState as any).CutsceneManager.active = true;
    trade.askLater(HOST, ANNA);
    trade.update();
    expect(stages()).toEqual([TradeStage.None, TradeStage.None]);
    (GameState as any).CutsceneManager.active = false;
    trade.update();
    expect(stages()).toEqual([TradeStage.Asking, TradeStage.Asked]);
  });
});

describe('the offers', () => {
  it('shows the other only what is put up', () => {
    begin();
    offers(HOST, [[mainBag()[0], 5]], 30);
    const look = trade.lookFor(ANNA);
    expect([list(look.theirs), look.theirCredits]).toEqual([['medpac 5'], 30]);
    expect(belongings()).toEqual({ host: ['medpac 14', 'saber 1', 'datapad 1'], gold: 200, anna: ['medpac 1', 'blaster 1'], credits: 50 });
  });

  it('never holds more than the player has, nor story items or things of someone else', () => {
    begin();
    offers(HOST, [[mainBag()[0], 99], [mainBag()[0], 9], [mainBag()[2], 1], [anna.items[1], 1]], 5000);
    expect(trade.lookFor(HOST)).toMatchObject({ items: [{ id: mainBag()[0].id, count: 14 }], credits: 200 });
  });

  it('takes back both accepts when either offer changes', () => {
    begin();
    offers(HOST, [[mainBag()[1], 1]]);
    accepts(ANNA);
    expect([trade.lookFor(HOST).theyAccepted, trade.lookFor(ANNA).accepted]).toEqual([true, true]);
    offers(HOST, []);
    expect([trade.lookFor(HOST).theyAccepted, trade.lookFor(ANNA).accepted]).toEqual([false, false]);
    accepts(HOST);
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
  });

  it('does not count an accept of an older revision', () => {
    begin();
    offers(HOST, [[mainBag()[1], 1]]);
    const { revision } = trade.lookFor(ANNA);
    offers(HOST, []);
    accepts(ANNA, revision);
    accepts(HOST);
    expect(trade.lookFor(ANNA).accepted).toBe(false);
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
  });

  it('follows what is used up meanwhile, which takes back the accepts', () => {
    begin();
    offers(HOST, [[mainBag()[0], 5], [mainBag()[1], 1]], 150);
    accepts(ANNA);
    mainBag()[0].stackSize = 2;
    mainBag().splice(1, 1);
    GameState.PartyManager.Gold = 20;
    trade.update();
    expect(trade.lookFor(ANNA)).toMatchObject({ theirCredits: 20, accepted: false });
    expect(list(trade.lookFor(ANNA).theirs)).toEqual(['medpac 2']);
  });
});

describe('the swap', () => {
  it('moves everything at once when both agree to the same revision', () => {
    begin();
    const [, blaster] = anna.items;
    offers(HOST, [[mainBag()[0], 5]], 30);
    offers(ANNA, [[blaster, 1]], 10);
    accepts(HOST);
    expect(belongings().credits).toBe(50);
    accepts(ANNA);
    expect(belongings()).toEqual({ host: ['medpac 9', 'saber 1', 'datapad 1', 'blaster 1'], gold: 180, anna: ['medpac 6'], credits: 70 });
    // The very same item, with whatever is fitted to it.
    expect(mainBag()[3]).toBe(blaster);
    expect(stages()).toEqual([TradeStage.None, TradeStage.None]);
    expect(news).toEqual(['Luke: You traded with Anna. +', 'Anna: You traded with Luke. +']);
  });

  it('does not happen when something offered is gone in the same moment', () => {
    begin();
    offers(HOST, [[mainBag()[1], 1]]);
    offers(ANNA, [], 50);
    accepts(HOST);
    mainBag().splice(1, 1);
    accepts(ANNA);
    expect(belongings()).toEqual({ host: ['medpac 14', 'datapad 1'], gold: 200, anna: ['medpac 1', 'blaster 1'], credits: 50 });
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
  });

  it('puts everything back when it fails halfway', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = belongings();
    begin();
    offers(HOST, [[mainBag()[0], 5], [mainBag()[1], 1]], 30);
    offers(ANNA, [[anna.items[1], 1]], 10);
    breaksOn = 'blaster';
    accepts(HOST);
    accepts(ANNA);
    expect(belongings()).toEqual(before);
    expect(news).toEqual(['Luke: The trade didn\'t work. You both still have your things.', 'Anna: The trade didn\'t work. You both still have your things.']);
  });

  it('works between two guests, and leaves the host\'s things alone', () => {
    trade.ask(ANNA, BEN);
    does(BEN, TradeMove.Yes);
    offers(ANNA, [[anna.items[1], 1]], 20);
    accepts(ANNA);
    accepts(BEN);
    expect([list(ben.items), ben.credits, belongings().anna, anna.credits]).toEqual([['blaster 1'], 20, ['medpac 1'], 30]);
    expect([belongings().host, belongings().gold]).toEqual([['medpac 14', 'saber 1', 'datapad 1'], 200]);
  });
});

describe('calling it off', () => {
  const both = (words: string) => ['Luke', 'Anna'].map((name) => `${name}: ${words}`);
  const calledOff = (happens: () => void) => { begin(); offers(HOST, [[mainBag()[1], 1]]); accepts(HOST); happens(); trade.update(); expect(stages()).toEqual([TradeStage.None, TradeStage.None]); };

  it('ends with a fight, a conversation or another area', () => {
    calledOff(() => { people[0].combatData.combatState = true; });
    expect(news).toEqual(both('The trade is off. You can\'t trade during a fight.'));
    people[0].combatData.combatState = false;
    calledOff(() => { (GameState as any).CutsceneManager.active = true; });
    expect(news).toEqual(both('The trade is off. Wait until the conversation is over.'));
    (GameState as any).CutsceneManager.active = false;
    calledOff(() => { (GameState as any).module = {}; });
    expect(news).toEqual(both('The trade is off. You are leaving the area.'));
    calledOff(() => { (GameState as any).loadingModule = true; });
    expect(news).toEqual(both('The trade is off. You are leaving the area.'));
    (GameState as any).loadingModule = false;
    expect(belongings().host).toEqual(['medpac 14', 'saber 1', 'datapad 1']);
  });

  it('ends when either leaves it or the game', () => {
    calledOff(() => does(ANNA, TradeMove.Leave));
    expect(news).toEqual(['Luke: Anna has left the trade.']);
    calledOff(() => trade.left(ANNA));
    expect(news).toEqual(['Luke: Anna has left the trade.']);
  });

  it('ignores what was meant for a trade that is over', () => {
    begin();
    const { serial, revision } = trade.lookFor(ANNA);
    does(HOST, TradeMove.Leave);
    begin();
    accepts(HOST);
    does(ANNA, TradeMove.Accept, { item: serial, extra: revision });
    expect(stages()).toEqual([TradeStage.Trading, TradeStage.Trading]);
  });
});
