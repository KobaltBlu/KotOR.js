import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { HostRequests } from '@engine/multiplayer/player-actions/HostRequests';
import type { Proposal } from '@engine/multiplayer/player-actions/HostRequests';
import { GameState } from '@engine/runtime/GameState';

const HOST = 0;
const ANNA = 1;
const BEN = 2;
const NAMES = ['Luke', 'Anna', 'Ben'];

let people: any[];
let news: string[];
let time: number;
let pazaak: boolean;
let trading: number[];
let agreed: jest.Mock<() => void>;
let requests: HostRequests;

beforeEach(() => {
  people = NAMES.map(() => ({ isDead: () => false, combatData: { combatState: false } }));
  news = [];
  time = 0;
  pazaak = false;
  trading = [];
  agreed = jest.fn();
  Object.assign(GameState as any, { Mode: EngineMode.INGAME, CutsceneManager: { active: false }, loadingModule: false, module: {} });
  requests = new HostRequests({
    nameOf: (player) => NAMES[player], charactersOf: (player) => people[player] ? [people[player]] : [],
    isPlayingPazaak: () => pazaak, isTrading: (player) => trading.includes(player),
    tell: (player, { words }) => { news.push(`${NAMES[player]}: ${words}`); },
  }, () => time);
});

const ask = (from: number, to: number, more: Partial<Proposal> = {}) =>
  requests.ask(from, to, { what: 'dance', asked: 'You asked.', question: 'Dance?', refused: 'No.', agreed, ...more });
const serial = (player: number) => requests.lookFor(player).serial;

describe('asking', () => {
  it('goes ahead once the one who was asked says yes', () => {
    ask(ANNA, HOST);
    expect(requests.lookFor(HOST)).toEqual({ serial: 1, question: 'Dance?' });
    expect(serial(ANNA)).toBe(0);
    requests.answer(ANNA, 1, true);
    requests.answer(HOST, 9, true);
    expect(agreed).not.toHaveBeenCalled();
    requests.answer(HOST, 1, true);
    requests.answer(HOST, 1, true);
    expect(agreed).toHaveBeenCalledTimes(1);
    expect(news).toEqual(['Anna: You asked.']);
  });

  it('tells the one who asked about a no, no answer, and the other leaving', () => {
    ask(HOST, ANNA);
    requests.answer(ANNA, 1, false);
    ask(HOST, ANNA);
    time = 60;
    requests.update();
    ask(HOST, ANNA);
    requests.left(ANNA);
    expect(news.filter((n) => n !== 'Luke: You asked.')).toEqual(['Luke: No.', 'Luke: Anna didn\'t answer.', 'Luke: Anna has left.']);
    expect([serial(ANNA), agreed.mock.calls.length]).toEqual([0, 0]);
  });

  it('is for one request at a time', () => {
    ask(HOST, ANNA);
    expect(requests.obstacle(HOST, BEN, 'sing')).toBe('Waiting for Anna to answer');
    expect(requests.obstacle(ANNA, HOST, 'sing')).toBe('Luke waits for your answer');
    expect(requests.obstacle(BEN, ANNA, 'sing')).toBe('Anna is busy with someone else');
    expect(() => ask(BEN, ANNA)).toThrow('Anna is busy with someone else');
    trading = [HOST];
    expect(requests.obstacle(HOST, BEN, 'sing')).toBe('You are already trading');
    expect(requests.obstacle(BEN, HOST, 'sing')).toBe('Luke is trading with someone else');
  });

  it('takes the same asked back as a yes, but nothing else', () => {
    ask(HOST, ANNA);
    requests.agree(ANNA, HOST, 'sing');
    requests.agree(HOST, ANNA, 'dance');
    expect(agreed).not.toHaveBeenCalled();
    requests.agree(ANNA, HOST, 'dance');
    expect(agreed).toHaveBeenCalledTimes(1);
  });
});

describe('what is in the way', () => {
  it('is said, and is checked again on a yes', () => {
    const state = GameState as any;
    const why = (change: () => void, back: () => void) => { change(); const text = requests.obstacle(HOST, ANNA, 'dance'); back(); return text; };
    expect(why(() => { people[1].combatData.combatState = true; }, () => { people[1].combatData.combatState = false; })).toBe('You can\'t dance during a fight');
    expect(why(() => { state.CutsceneManager.active = true; }, () => { state.CutsceneManager.active = false; })).toBe('Wait until the conversation is over');
    expect(why(() => { state.Mode = EngineMode.MOVIE; }, () => { state.Mode = EngineMode.INGAME; })).toBe('You can\'t dance right now');
    expect(why(() => { pazaak = true; }, () => { pazaak = false; })).toBe('Wait until the game of Pazaak is over');
    expect(why(() => { people[1].isDead = () => true; }, () => { people[1].isDead = () => false; })).toBe('You can\'t dance while someone is down');
    expect(why(() => { people[1] = undefined; }, () => { people[1] = people[2]; })).toBe('That player isn\'t here');
    ask(HOST, ANNA);
    news = [];
    people[0].combatData.combatState = true;
    requests.answer(ANNA, 1, true);
    expect(agreed).not.toHaveBeenCalled();
    expect(news).toEqual(['Luke: You can\'t dance during a fight.', 'Anna: You can\'t dance during a fight.']);
  });

  it('is less for what can be done anytime, but a reason of its own always counts', () => {
    people[1].combatData.combatState = true;
    people[0].isDead = () => true;
    expect(() => ask(ANNA, HOST, { obstacle: () => 'The music stopped', isAnytime: true })).toThrow('The music stopped');
    ask(ANNA, HOST, { isAnytime: true, asked: undefined });
    requests.update();
    requests.answer(HOST, serial(HOST), true);
    expect(agreed).toHaveBeenCalledTimes(1);
    expect(news).toEqual([]);
    (GameState as any).Mode = EngineMode.DIALOG;
    expect(() => ask(ANNA, HOST, { isAnytime: true })).toThrow('Wait until the conversation is over');
  });

  it('includes an enemy that goes for one of them', () => {
    const enemy: any = { isDead: () => false, combatData: { combatState: true, lastAttemptedAttackTarget: people[1] } };
    (GameState as any).module = { area: { creatures: [enemy] } };
    expect(requests.obstacle(HOST, ANNA, 'dance')).toBe('You can\'t dance during a fight');
    // Someone else's fight is no reason.
    enemy.combatData.lastAttemptedAttackTarget = {};
    expect(requests.obstacle(HOST, ANNA, 'dance')).toBe('');
    enemy.isDead = () => true;
    enemy.combatData.lastAttemptedAttackTarget = people[1];
    expect(requests.obstacle(HOST, ANNA, 'dance')).toBe('');
  });

  it('takes the question back: a reason of its own, or another area', () => {
    let obstacle = '';
    ask(HOST, ANNA, { obstacle: () => obstacle });
    requests.update();
    expect(serial(ANNA)).toBe(1);
    obstacle = 'The music stopped';
    requests.update();
    ask(HOST, ANNA);
    (GameState as any).module = {};
    requests.update();
    expect(serial(ANNA)).toBe(0);
    expect(news.filter((n) => n.startsWith('Anna'))).toEqual(['Anna: The music stopped.', 'Anna: You are leaving the area.']);
  });

  it('holds what a script asks until a conversation is over', () => {
    const begin = jest.fn();
    (GameState as any).CutsceneManager.active = true;
    requests.later(HOST, ANNA, 'dance', begin);
    requests.later(HOST, ANNA, 'dance', begin);
    requests.update();
    expect(begin).not.toHaveBeenCalled();
    (GameState as any).CutsceneManager.active = false;
    requests.update();
    requests.update();
    expect(begin).toHaveBeenCalledTimes(1);
    pazaak = true;
    requests.later(HOST, ANNA, 'dance', begin);
    requests.update();
    expect(begin).toHaveBeenCalledTimes(1);
    expect(news).toEqual(['Luke: Wait until the game of Pazaak is over.']);
  });
});
