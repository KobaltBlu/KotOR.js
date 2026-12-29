/**
 * The 3D character view of both games, and how many of an item the party has.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { MenuCharacter } from '@engine/games/kotor/menu/MenuCharacter';
import { MenuCharacter as TSLMenuCharacter } from '@engine/games/tsl/menu/MenuCharacter';
import { MenuStore } from '@engine/games/kotor/menu/MenuStore';

const gs = GameState as any;
const tagged = (tag: string): any => ({ getTag: () => tag });

describe('character view', () => {
  it('lights the room for the exact alignment, or roughly when the clip is missing', () => {
    const clips = new Set(['evil', 'good', 'neutral', 'align1', 'align19', 'align20']);
    const played = (alignment: number) => {
      const menu = new MenuCharacter() as any;
      let shown = '';
      menu._3dViewModel = { playAnimation: (name: string) => clips.has(name) && (shown = name), update(){} };
      menu.playCharRecAlignmentAnim(alignment);
      return shown;
    };
    expect([0, 1, 50, 92, 99, 100].map(played)).toEqual(['evil', 'align1', 'neutral', 'align19', 'align20', 'good']);
  });

  it('droids stand still, and odd builds have their own camera', () => {
    const [k1, tsl] = [new MenuCharacter() as any, new TSLMenuCharacter() as any];
    expect(['HK47', '3cfd', 'bastila'].map((tag) => k1.getPortraitIdleAnim(80, tagged(tag)))).toEqual(['pause1', 'good', 'good']);
    expect(tsl.getPortraitIdleAnim(80, tagged('3CFD'))).toBe('pause1');
    const hookFor = (menu: any, tag: string) => {
      let hook: any;
      menu._3dView = { attachCameraToHook: (used: any) => { hook = used; } };
      menu._3dViewModel = { camerahook: 'plain', nodes: new Map([['camerahookz', 'low'], ['camerahookt', 'tiny']]) };
      menu.attachPortraitCamera(tagged(tag));
      return hook;
    };
    expect(['zaalbar', 't3m4', 'hk47', 'carth', '3cfd'].map((tag) => hookFor(k1, tag))).toEqual(['low', 'tiny', 'plain', 'plain', 'plain']);
    expect(hookFor(tsl, '3cfd')).toBe('tiny');
  });
});

describe('buying', () => {
  it('marks what was bought as new', () => {
    const item: any = { isInfinite: () => false, getGoldPieceValue: () => 5 };
    const acquireItem = jest.fn();
    gs.InventoryManager = { acquireItem };
    gs.PartyManager = { Gold: 10, AddGold: jest.fn() };
    const menu = new MenuStore() as any;
    Object.assign(menu, { storeObject: { markUp: 100, removeItem: () => item }, show: jest.fn() });
    menu.buyItem(item);
    expect(acquireItem).toHaveBeenCalledWith(item);
  });
});

describe('items the party already has', () => {
  it('leaves out one with another upgrade, and claws', () => {
    const blade = (over: any = {}): any => ({
      upgrades: 0, charges: 0, properties: [], getTag: () => 'g_w_vbroswrd01', getBaseItemId: () => 3, getStackSize: () => 2, ...over,
    });
    gs.InventoryManager = { getInventory: () => [blade(), blade({ upgrades: 1 })] };
    gs.PartyManager = { party: [{ equipment: { RIGHTHAND: blade(), LEFTHAND: blade({ upgrades: 1 }), CLAW1: blade() } }] };
    expect((new MenuStore() as any).countPartyOnHand(blade())).toBe(3);
  });
});
