/**
 * Scripts that open the store, the galaxy map and the upgrade screen.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameState } from '@engine/runtime/GameState';
import { Planetary } from '@engine/world/Planetary';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state = GameState as any;
const run = (actions: any, id: number, ...args: any[]) => (actions[id].action ?? K1[id].action).call({}, args);
let menus: any;
let talking: boolean;

beforeEach(() => {
  talking = false;
  const store = { open: jest.fn(), setStoreObject(){}, setCustomerObject(){}, setBonusMarkUp: jest.fn(), setBonusMarkDown(){} };
  menus = { MenuStore: store, MenuGalaxyMap: { open: jest.fn() }, MenuUpgradeSelect: { open: jest.fn() }, hasGuiPauseMenu: () => false };
  state.MenuManager = menus;
  state.CutsceneManager = { holdsScreens: () => talking };
});

describe.each([['K1', K1], ['TSL', K2]])('%s', (_name, actions) => {
  it('opens a store, but not over a conversation or another screen; its script runs all the same', () => {
    const script = { run: jest.fn() };
    state.NWScript = { Load: () => script };
    const store = { objectType: GameObjectType.Store, onOpenStore: 'k_open' };
    run(actions, 378, store, undefined, 0, 0);
    expect(menus.MenuStore.open).toHaveBeenCalledTimes(1);
    talking = true;
    run(actions, 378, store, undefined, 10, 0);
    talking = false;
    menus.hasGuiPauseMenu = () => true;
    run(actions, 378, store, undefined, 10, 0);
    expect(menus.MenuStore.open).toHaveBeenCalledTimes(1);
    expect(menus.MenuStore.setBonusMarkUp).toHaveBeenLastCalledWith(10);
    expect(script.run).toHaveBeenCalledTimes(3);
  });

  it('leaves the galaxy map alone during a conversation', () => {
    const picked = jest.spyOn(Planetary, 'SetSelectedPlanet').mockImplementation(() => undefined);
    talking = true;
    run(actions, 739, 3);
    expect([menus.MenuGalaxyMap.open.mock.calls.length, picked.mock.calls.length]).toEqual([0, 0]);
    talking = false;
    run(actions, 739, 3);
    expect([menus.MenuGalaxyMap.open.mock.calls.length, picked.mock.calls.length]).toEqual([1, 1]);
    picked.mockRestore();
  });

  it('opens the upgrade screen for an item or for nothing, not for anything else', () => {
    const open = menus.MenuUpgradeSelect.open;
    run(actions, 354, { objectType: GameObjectType.GameObject | GameObjectType.Placeable }, undefined, 0, 0, '');
    expect(open).not.toHaveBeenCalled();
    run(actions, 354, undefined, undefined, 0, 0, '');
    run(actions, 354, { objectType: GameObjectType.GameObject | GameObjectType.Item }, undefined, 0, 0, '');
    expect(open).toHaveBeenCalledTimes(2);
  });
});
