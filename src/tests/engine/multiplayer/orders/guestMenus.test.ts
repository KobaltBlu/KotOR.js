import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { askHostToLeave, askHostToTravel, RemoteScreen, setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { encodeOrder, makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import type { Order } from '@engine/multiplayer/orders/Order';
import { GuestOrders } from '@engine/multiplayer/orders/GuestOrders';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { Planetary } from '@engine/world/Planetary';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/multiplayer/orders/runOrder', () => ({ runOrder: () => {} }));
jest.mock('@engine/multiplayer/orders/raiseLevel', () => ({ raiseLevel: () => {} }));
jest.mock('@engine/multiplayer/orders/upgradeItem', () => ({ upgradeItem: () => {} }));
jest.mock('@engine/multiplayer/orders/craftItem', () => ({ craftItem: () => {}, breakDownItem: () => {}, CraftKind: {} }));
jest.mock('@engine/managers/LevelUpManager', () => ({ LevelUpManager: {} }));
jest.mock('@engine/multiplayer/shared/sharedTopics', () => ({ shareItem: () => {} }));

const anna: any = { id: 1 };
let hero: any;
let asked: number[];
let flights: number[][];
let screens: any[];
let orders: GuestOrders;
let run: (order: Order) => string | undefined;

beforeEach(() => {
  hero = { id: 40, aiState: 0 };
  asked = [];
  flights = [];
  screens = [];
  Object.assign(GameState as any, {
    CutsceneManager: { active: false }, TwoDAManager: { datatables: new Map([['aiscripts', { rows: { 0: { aistate: '0' }, 1: { aistate: '5' } } }]]) },
  });
  orders = new GuestOrders({ of: () => 0 } as any, {
    creatureOf: () => hero, bagOf: (): undefined => undefined, askToLeave: (player: number) => { asked.push(player); }, known: () => new Map(),
    askToTravel: (player: number, planet: number) => { flights.push([player, planet]); },
    share: (_guest: unknown, _kind: SharedEvent, data: Uint8Array) => { screens.push(decodeShared(SharedEvent.Screen, data)); },
  } as any);
  run = (order) => orders.run(anna, order.kind, encodeOrder(order));
});
afterEach(() => setMultiplayerRole('single'));

it('sets how a guest\'s own character fights, to something the game knows', () => {
  expect(run(makeOrder(OrderKind.CombatScript, { target: 40, value: 5 }))).toBeUndefined();
  expect(hero.aiState).toBe(5);
  expect(run(makeOrder(OrderKind.CombatScript, { target: 41, value: 0 }))).toBe('That is not your character');
  expect(run(makeOrder(OrderKind.CombatScript, { target: 40, value: 9 }))).toBe('The host\'s game doesn\'t know that script');
  expect(hero.aiState).toBe(5);
});

it('asks the host to leave from a guest, and does nothing to a player on their own', () => {
  expect(askHostToLeave()).toBe(false);
  setMultiplayerRole('host');
  expect(askHostToLeave()).toBe(false);
  setMultiplayerRole('guest', { order: (order) => { run(order); } });
  expect(askHostToLeave()).toBe(true);
  expect(asked).toEqual([1]);
});

describe('the galaxy map a guest opened', () => {
  const planet = () => ({ enabled: false, selectable: false }) as any;

  it('is the host\'s own, and a pick goes to the host as a wish', () => {
    Planetary.planets = Array.from({ length: 16 }, planet);
    Planetary.SetMask((1 << 2 | 1 << 5 | 1 << 18) >>> 0);
    Planetary.SetSelectedPlanet(2);
    orders.openScreen(anna, { screen: RemoteScreen.GalaxyMap });
    const { planets, planet: picked } = screens[0];
    Planetary.planets = Array.from({ length: 16 }, planet);
    Planetary.SetMask(planets);
    expect([picked, Planetary.GetPlanetAvailable(5), Planetary.GetPlanetSelectable(5), Planetary.GetPlanetSelectable(2)]).toEqual([2, true, false, true]);
    expect(askHostToTravel(2)).toBe(false);
    setMultiplayerRole('guest', { order: (order) => { run(order); } });
    expect(askHostToTravel(2)).toBe(true);
    expect(flights).toEqual([[1, 2]]);
  });

  it('has to be open', () => {
    expect(run(makeOrder(OrderKind.Travel, { value: 2 }))).toBe('You are not at a galaxy map');
    expect(flights).toEqual([]);
  });
});
