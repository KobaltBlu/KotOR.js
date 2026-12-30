import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HostRespec, RESPEC_EVENT } from '@engine/multiplayer/respec/HostRespec';
import { GameState } from '@engine/runtime/GameState';

const rebuilt = jest.fn();
let obstacle = '';
jest.mock('@engine/multiplayer/respec/startOver', () => ({ rebuildHero: (...args: unknown[]) => rebuilt(...args), respecObstacle: () => obstacle }));
jest.mock('@engine/multiplayer/respec/companionStart', () => ({ rebuildCompanion: (...args: unknown[]) => rebuilt(...args), restartableCompanions: () => ['a companion'] }));
jest.mock('@engine/multiplayer/hero/describeHero', () => ({ describeHero: () => 'file' }));
jest.mock('@engine/multiplayer/bags/guestBags', () => ({ withBagOf: (_hero: unknown, work: () => unknown) => work() }));
jest.mock('@engine/multiplayer/shared/sharedTopics', () => ({ GEAR_SLOTS: ['RIGHTHAND', 'BELT'], gearIn: (hero: any, slot: string) => hero.gear[slot] }));
jest.mock('@engine/menu/actionMenuUsable', () => ({ canCreatureEquipItem: (_hero: unknown, item: { fits: boolean }) => item.fits }));

const HOST = 1;
const GUEST = 2;
const choices = { classId: 1, path: -1, abilities: [], skills: [], feats: [], levels: [] } as never;
let hero: any;
let credits: number;
const desk = {
  ownerOf: (creature: number) => ({ 10: HOST, 20: GUEST } as Record<number, number>)[creature],
  heroOf: () => hero, isHost: (player: number) => player === HOST, offer: jest.fn<(player: number, offer: any) => void>(), tell: jest.fn(),
};
let respec: HostRespec;

beforeEach(() => {
  jest.clearAllMocks();
  obstacle = '';
  credits = 1500;
  hero = { gear: { RIGHTHAND: { fits: false }, BELT: { fits: true } }, unequipSlot: jest.fn() };
  const G = GameState as any;
  G.module = {};
  G.PartyManager = { SwitchedPlayerNPC: -1, get Gold(){ return credits; }, AddGold: (n: number) => { credits += n; } };
  respec = new HostRespec(desk);
});

describe('an offer', () => {
  it('comes from a player\'s character to itself, with the price in its number', () => {
    expect(respec.signalled(20, 20, RESPEC_EVENT + 1000)).toBe(true);
    expect(desk.offer).toHaveBeenCalledWith(GUEST, expect.objectContaining({ fee: 1000, file: 'file' }));
  });

  it.each([[10, 20, RESPEC_EVENT], [30, 30, RESPEC_EVENT], [20, 20, 21001], [20, 20, RESPEC_EVENT + 1000000]])('is no other event (%i, %i, %i)', (from, to, event) => {
    expect(respec.signalled(from, to, event)).toBe(false);
    expect(desk.offer).not.toHaveBeenCalled();
  });

  it('says why someone can\'t', () => {
    obstacle = 'Too soon';
    expect(respec.signalled(10, 10, RESPEC_EVENT)).toBe(true);
    expect(desk.tell).toHaveBeenCalledWith(HOST, 'Too soon');
    expect(desk.offer).not.toHaveBeenCalled();
  });

  it('includes companions for the host only', () => {
    respec.signalled(10, 10, RESPEC_EVENT);
    respec.signalled(20, 20, RESPEC_EVENT);
    expect(desk.offer.mock.calls.map(([, offer]) => offer.companions())).toEqual([['a companion'], []]);
  });
});

describe('what a player chose', () => {
  it('is paid once, and gear that no longer fits comes off', () => {
    respec.signalled(20, 20, RESPEC_EVENT + 1000);
    respec.take(GUEST, choices);
    expect(credits).toBe(500);
    expect(hero.unequipSlot).toHaveBeenCalledTimes(1);
    expect(() => respec.take(GUEST, choices)).toThrow('over here');
    expect(credits).toBe(500);
  });

  it('counts for nothing without an offer, in another area or without the credits', () => {
    expect(() => respec.take(GUEST, choices)).toThrow();
    respec.signalled(20, 20, RESPEC_EVENT + 2000);
    expect(() => respec.take(GUEST, choices)).toThrow('2000 credits');
    (GameState as any).module = {};
    expect(() => respec.take(GUEST, choices)).toThrow('over here');
    expect(rebuilt).not.toHaveBeenCalled();
  });

  it('costs nothing when the choices are refused', () => {
    rebuilt.mockImplementationOnce(() => { throw new Error('no'); });
    respec.signalled(20, 20, RESPEC_EVENT + 1000);
    expect(() => respec.take(GUEST, choices)).toThrow('no');
    expect(credits).toBe(1500);
  });

  it('is about companions only from the host', () => {
    respec.signalled(10, 10, RESPEC_EVENT);
    respec.signalled(20, 20, RESPEC_EVENT);
    expect(() => respec.take(GUEST, choices, 3)).toThrow('Only the host');
    respec.take(HOST, choices, 3);
    expect(rebuilt).toHaveBeenCalledWith(3, []);
  });
});
