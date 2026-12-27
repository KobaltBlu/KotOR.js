/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { PazaakManager } from '@engine/managers/PazaakManager';
import { MSG_LOSE_SET, MSG_WIN_SET } from '@engine/minigames/pazaakRules';
import { makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import { packWork } from '@engine/multiplayer/orders/workOrders';
import { setMultiplayerRole, sharedPazaak } from '@engine/multiplayer/multiplayerRole';
import { HostPazaak } from '@engine/multiplayer/pazaak/HostPazaak';
import { PAZAAK_CHOICES, PazaakRole, PazaakStage } from '@engine/multiplayer/pazaak/pazaakBoard';
import { PazaakMove } from '@engine/multiplayer/pazaak/PazaakHooks';
import { privateSpeaker } from '@engine/multiplayer/private-talks/privateTalk';
import { decodeShared, encodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { GameState } from '@engine/runtime/GameState';

const HOST = 0;
const GUEST = 1;
const luke: any = { id: 10, getName: () => 'Luke', getGold: () => gold, addGold: (n: number) => { gold += n; } };
const anna: any = { id: 11, getName: () => 'Anna', getGold: () => annaGold, addGold: (n: number) => { annaGold += n; } };
const annaBag: any = { items: [], get credits(){ return annaGold; }, set credits(n: number){ annaGold = n; } };
const niklos: any = { id: 50, getName: () => 'Niklos' };
const DECK = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];

let gold: number;
let annaGold: number;
let ended: { won: boolean; first: unknown }[];
let reports: string[];
let news: { player: number; sound: string; message: number; words: string }[];
let rolls: number[];
let table: HostPazaak;
let confirm: any;
const menu = () => { const m = { isOpen: false, open: () => { m.isOpen = true; }, close: () => { m.isOpen = false; }, isVisible: () => m.isOpen }; return m; };

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  gold = 100;
  annaGold = 60;
  ended = [];
  news = [];
  rolls = [80, 20];
  confirm = { fromStringRef: jest.fn(), fromString: jest.fn(), showConfirmString: jest.fn(), isVisible: () => false };
  reports = [];
  const party: any = { Player: luke, get Gold(){ return gold; }, set Gold(n: number){ gold = n; }, AddGold: (n: number) => { gold += n; } };
  Object.assign(GameState as any, {
    GameKey: GameEngineType.KOTOR, PazaakManager, module: { area: {} }, Mode: 1,
    PartyManager: party, InventoryManager: { inventory: [] }, CutsceneManager: { active: false }, StatusSummaryManager: undefined,
    guiAudioEmitter: { playSoundFireAndForget: jest.fn() },
    MenuManager: { InGameConfirm: confirm, MenuPazaakSetup: menu(), MenuPazaakGame: menu(), MenuPazaakWager: menu() },
  });
  PazaakManager.ResetCollection();
  PazaakManager.OpponentSideDeck = new Map(DECK.map((id, slot) => [slot, id]));
  PazaakManager.EndScriptInstance = { run: () => ended.push({ won: PazaakManager.Won, first: privateSpeaker() }) } as any;
  table = new HostPazaak({
    self: HOST, playerOf: (c) => c === luke ? HOST : c === anna ? GUEST : undefined, creatureOf: () => anna,
    tell: (player, kind, data) => { if(kind === SharedEvent.PazaakNews) news.push({ player, ...decodeShared(SharedEvent.PazaakNews, data) }); },
    bagOf: (player) => player === GUEST ? annaBag : undefined, creditsOf: (player) => player === GUEST ? annaGold : gold,
    report: (player, words) => { reports.push(`${player === HOST ? 'Luke' : 'Anna'}: ${words}`); },
  }, () => rolls.shift()!);
  setMultiplayerRole('host', { pazaak: table });
});

afterEach(() => { setMultiplayerRole('single'); jest.restoreAllMocks(); });

function start(player: unknown, opponent: unknown, maxWager = 40, tutorial = false): void {
  Object.assign(PazaakManager, { MaxWager: maxWager, ShowTutorial: tutorial, Opponent: opponent });
  PazaakManager.StartGame(player as any);
  table.update(0);
}
const send = (move: PazaakMove, fields = {}) => table.take(GUEST, makeOrder(OrderKind.Pazaak, { ...fields, value: move }));
const pick = (deck = DECK, wager = 25) => send(PazaakMove.Ready, { data: packWork(PAZAAK_CHOICES, { wager, deck }) });
/** Runs until someone has to do something. */
const settle = () => { for(let i = 0; i < 200 && PazaakManager.Actions.length; i++) table.update(0.5); };
const seen = () => decodeShared(SharedEvent.Pazaak, encodeShared(SharedEvent.Pazaak, table.boardFor(GUEST)));

describe('a guest playing one of the game\'s characters', () => {
  it('picks cards on their own screen while the host waits', () => {
    start(anna, niklos);
    expect(GameState.MenuManager.MenuPazaakSetup.isVisible()).toBe(false);
    expect(seen()).toMatchObject({ stage: PazaakStage.PickingCards, role: PazaakRole.Player, maxWager: 40, names: ['Anna', 'Niklos'] });
    expect(table.notice()).toContain('Anna');
  });

  it('waits for the conversation to end', () => {
    (GameState as any).CutsceneManager.active = true;
    start(anna, niklos);
    expect(seen().stage).toBe(PazaakStage.None);
    expect(table.notice()).toBe('');
    (GameState as any).CutsceneManager.active = false;
    table.update(0);
    expect(seen().stage).toBe(PazaakStage.PickingCards);
  });

  it('sees their own hand and only the backs of the other', () => {
    start(anna, niklos);
    pick([4, 4, 3, 3, 2, 2, 1, 1, 0, 0]);
    PazaakManager.Tables[1].handCards.set(0, 4);
    settle();
    const { tables, role } = seen();
    expect(role).toBe(PazaakRole.Player);
    expect(tables[0].hand).toEqual([...PazaakManager.Tables[0].handCards.values()]);
    expect(tables[0].cards).toHaveLength(1);
    expect(new Set(tables[1].hand)).toEqual(new Set([0]));
  });

  it('leaves the host\'s side deck alone and may use the cards in it', () => {
    DECK.forEach((id, slot) => { PazaakManager.MoveCardToSideDeck(id, slot); });
    start(anna, niklos);
    expect(seen().collection.slice(0, 6)).toEqual([2, 2, 2, 2, 2, 0]);
    pick([4, 4, 3, 3, 2, 2, 1, 1, 0, 0]);
    expect([...PazaakManager.PlayerSideDeck.values()]).toEqual(DECK);
    expect([...PazaakManager.Tables[0].sideDeck.values()]).toEqual([4, 4, 3, 3, 2, 2, 1, 1, 0, 0]);
  });

  it('cannot use cards the party does not have, or act out of turn', () => {
    start(anna, niklos);
    expect(() => pick([5, 0, 1, 1, 2, 2, 3, 3, 4, 4])).toThrow('cards');
    expect(() => pick([0, 0, 0, 1, 2, 2, 3, 3, 4, 4])).toThrow('cards');
    pick();
    expect(() => send(PazaakMove.Stand)).toThrow('turn');
    settle();
    expect(() => send(PazaakMove.PlayCard, { extra: 9 })).toThrow('card');
    send(PazaakMove.Stand);
    expect(() => send(PazaakMove.EndTurn)).toThrow('turn');
  });

  it('holds the match until they have read how a set went', () => {
    start(anna, niklos);
    pick();
    settle();
    Object.assign(PazaakManager.Tables[0], { points: 20 });
    Object.assign(PazaakManager.Tables[1], { points: 5, stand: true });
    send(PazaakMove.Stand);
    settle();
    expect(news.map((n) => n.message)).toContain(MSG_WIN_SET);
    expect(confirm.fromStringRef).not.toHaveBeenCalled();
    expect(PazaakManager.Tables[0].points).toBe(20);
    send(PazaakMove.GoOn);
    settle();
    expect(PazaakManager.Tables[0].winCount).toBe(1);
    expect(PazaakManager.Tables[0].points).not.toBe(20);
  });

  it('pays the wager and gives the script the guest as its first player', () => {
    start(anna, niklos);
    pick(DECK, 25);
    settle();
    send(PazaakMove.Quit);
    settle();
    expect([annaGold, gold]).toEqual([35, 100]);
    expect(ended).toEqual([{ won: false, first: anna }]);
    expect(seen().stage).toBe(PazaakStage.None);
    expect(table.notice()).toBe('');
  });

  it('costs nothing when they quit before it or lose the connection', () => {
    start(anna, niklos);
    send(PazaakMove.Quit);
    start(anna, niklos);
    pick();
    settle();
    table.left(GUEST);
    expect([annaGold, gold]).toEqual([60, 100]);
    expect(ended).toEqual([{ won: false, first: anna }, { won: false, first: undefined }]);
  });

  it('can be watched by the host, who cannot touch anything', () => {
    start(anna, niklos);
    pick();
    expect(table.clicked(anna)).toBe(true);
    confirm.showConfirmString.mock.calls[0][1]();
    expect(GameState.MenuManager.MenuPazaakGame.isVisible()).toBe(true);
    expect([table.isWatching(), table.isBusy()]).toEqual([true, true]);
    expect(table.leave()).toBe(true);
    expect(GameState.MenuManager.MenuPazaakGame.isVisible()).toBe(false);
    expect(table.isShown()).toBe(true);
    expect(table.clicked(niklos)).toBe(false);
  });

  it('is offered for watching over its player, only while it can be', () => {
    expect([table.isOn(), table.canWatch(HOST, GUEST)]).toEqual([false, false]);
    start(anna, niklos);
    pick();
    expect([table.isOn(), table.canWatch(HOST, GUEST), table.canWatch(GUEST, HOST)]).toEqual([true, true, false]);
    table.watch(HOST);
    expect([GameState.MenuManager.MenuPazaakGame.isVisible(), table.canWatch(HOST, GUEST)]).toEqual([true, false]);
  });
});

describe('the host\'s own game', () => {
  it('opens as it always did, also for lessons a guest asked for', () => {
    start(undefined, niklos);
    expect(GameState.MenuManager.MenuPazaakSetup.isVisible()).toBe(true);
    expect(table.isShown()).toBe(false);
    GameState.MenuManager.MenuPazaakSetup.close();
    start(anna, niklos, 0, true);
    expect(GameState.MenuManager.MenuPazaakSetup.isVisible()).toBe(true);
  });

  it('shows itself to a guest once they ask to watch', () => {
    start(undefined, niklos);
    GameState.MenuManager.MenuPazaakSetup.close();
    PazaakManager.BeginGame(new Map(DECK.map((id, slot) => [slot, id])));
    GameState.MenuManager.MenuPazaakGame.open();
    table.update(0);
    expect(seen()).toMatchObject({ role: PazaakRole.None, players: [luke.id], tables: [] });
    send(PazaakMove.Watch);
    expect(seen()).toMatchObject({ role: PazaakRole.Watcher, stage: PazaakStage.Playing, names: ['Luke', 'Niklos'] });
    expect(seen().tables).toHaveLength(2);
    GameState.MenuManager.MenuPazaakGame.close();
    table.update(0);
    expect(seen()).toMatchObject({ role: PazaakRole.None, stage: PazaakStage.None });
  });
});

describe('player versus player', () => {
  const begin = (challenger: unknown, rival: unknown, wager = 0) => {
    start(challenger, rival, wager);
    ready();
  };
  const ready = () => {
    DECK.forEach((id, slot) => { PazaakManager.PlayerSideDeck.set(slot, id); });
    pick();
    // The guest was first, and is told why nothing happens yet.
    expect(reports.pop()).toBe('Anna: Luke is picking cards for Pazaak.');
    table.ready();
    expect(confirm.fromString).not.toHaveBeenCalled();
    table.update(0);
  };
  const read = () => { send(PazaakMove.GoOn); confirm.onOk(); };
  const challenge = (from: number, to: number, wager: number) => { table.challenge(from, to, wager); table.update(0); };
  const forfeit = (side: number) => { read(); settle(); PazaakManager.AddForfeitAction(side); settle(); };

  it('rolls where both see it, again on a tie, and the highest goes first', () => {
    rolls = [50, 50, 12, 90];
    begin(luke, anna);
    expect(news[0].words).toBe(confirm.fromString.mock.calls[0][0]);
    expect(news[0].words).toContain('Luke rolls 12. Anna rolls 90.');
    expect(news[0].words).toContain('Anna goes first');
    settle();
    expect(PazaakManager.Tables[1].points).toBe(0);
    read();
    settle();
    expect(PazaakManager.TurnMode).toBe(1);
    expect(seen()).toMatchObject({ turn: 0, busy: false, names: ['Anna', 'Luke'], maxWager: 0 });
  });

  it('lets them begin the sets by turns, and tells each their own result', () => {
    begin(luke, anna);
    read();
    settle();
    expect(PazaakManager.TurnMode).toBe(0);
    Object.assign(PazaakManager.Tables[0], { points: 19 });
    Object.assign(PazaakManager.Tables[1], { points: 5, stand: true });
    PazaakManager.AddStandAction(0);
    settle();
    expect(confirm.fromStringRef).toHaveBeenCalledWith(MSG_WIN_SET);
    expect(news.filter((n) => n.message).map((n) => n.message)).toEqual([MSG_LOSE_SET]);
    expect(news.map((n) => n.sound)).toContain('mgs_loseset');
    read();
    settle();
    expect(PazaakManager.TurnMode).toBe(1);
  });

  it('reports the result for whoever the script started it for', () => {
    begin(anna, luke);
    read();
    settle();
    PazaakManager.AddForfeitAction();
    settle();
    expect(ended).toEqual([{ won: true, first: anna }]);
    expect([annaGold, gold]).toEqual([60, 100]);
    expect(news.at(-1)?.words).toBe('Luke has left the match.');
    // Closing that box is no move in a match.
    expect(() => send(PazaakMove.GoOn)).not.toThrow();
    expect(PazaakManager.IsVersus).toBe(false);
  });

  it('pays the winner of a challenge from the loser\'s purse, whoever that is, and runs no script', () => {
    challenge(HOST, GUEST, 30);
    expect(seen()).toMatchObject({ stage: PazaakStage.PickingCards, maxWager: 0, notice: '' });
    ready();
    expect(news[0].words).toContain('The wager is 30 credits.');
    expect(table.quitQuestion()).toContain('30 credits');
    expect(seen().wager).toBe(30);
    forfeit(0);
    expect([gold, annaGold]).toEqual([70, 90]);
    expect(reports).toEqual(['Anna: You won 30 credits from Luke.', 'Luke: You lost 30 credits to Anna.']);
    rolls = [80, 20];
    confirm.fromString.mockClear();
    challenge(GUEST, HOST, 60);
    ready();
    forfeit(1);
    expect([gold, annaGold]).toEqual([130, 30]);
    expect(ended).toEqual([]);
  });

  it('never takes more than the loser has by then, and nothing in a friendly game', () => {
    challenge(HOST, GUEST, 50);
    ready();
    annaGold = 20;
    forfeit(1);
    expect([gold, annaGold]).toEqual([120, 0]);
    rolls = [80, 20];
    reports = [];
    confirm.fromString.mockClear();
    challenge(HOST, GUEST, 0);
    ready();
    expect(news.at(-1)?.words).not.toContain('wager');
    expect(table.quitQuestion()).toBe('');
    forfeit(0);
    expect([gold, annaGold, reports]).toEqual([120, 0, []]);
  });

  it('costs nothing before the match, on a lost connection or when the area changes', () => {
    challenge(HOST, GUEST, 50);
    send(PazaakMove.Quit);
    confirm.fromString.mockClear();
    challenge(HOST, GUEST, 50);
    ready();
    read();
    settle();
    table.left(GUEST);
    rolls = [80, 20];
    confirm.fromString.mockClear();
    challenge(HOST, GUEST, 50);
    ready();
    (GameState as any).module = { area: {} };
    table.update(0);
    expect([gold, annaGold, reports, table.isShown()]).toEqual([100, 60, [], false]);
  });

  it('plays for the wager a script sets, as far as both can pay it, and tells both first', () => {
    start(anna, luke, 500);
    expect(seen().notice).toBe('Luke and Anna play Pazaak for 60 credits.');
    expect(confirm.fromString).toHaveBeenCalledWith('Luke and Anna play Pazaak for 60 credits.');
    confirm.fromString.mockClear();
    ready();
    forfeit(0);
    expect([gold, annaGold]).toEqual([40, 120]);
    expect(ended).toEqual([{ won: true, first: anna }]);
  });
});

it('tells the host when the other player gives up', () => {
  start(luke, anna);
  send(PazaakMove.Quit);
  expect(confirm.fromString).toHaveBeenCalledWith('Anna has left the match.');
  expect([ended.length, table.isShown()]).toEqual([1, false]);
});

it('has no part in a single-player game', () => {
  setMultiplayerRole('single');
  expect(sharedPazaak()).toBeUndefined();
  start(undefined, niklos);
  expect(GameState.MenuManager.MenuPazaakSetup.isVisible()).toBe(true);
  expect(PazaakManager.IsVersus).toBe(false);
});
