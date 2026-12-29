/**
 * Zones follow the orders they are given, and nothing holds an item whose
 * template is missing.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AreaEffect } from '@engine/module/AreaEffect';
import { Encounter } from '@engine/module/encounter/Encounter';
import { Item } from '@engine/module/Item';
import { Placeable } from '@engine/module/Placeable';
import { Store } from '@engine/module/Store';
import { GameState } from '@engine/runtime/GameState';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const G = GameState as any;
  G.TwoDAManager = { datatables: new Map() };
  G.SWRuleSet = { itemPropsDef: [], costTables: [], weaponSounds: [] };
  G.PartyManager = { Player: {}, party: [] };
  G.Module = { Area: { Item } };
});

describe('orders', () => {
  it('are followed by an area effect until it ends', () => {
    const cloud = new AreaEffect();
    const process = jest.spyOn(cloud.actionQueue, 'process').mockImplementation(() => {});
    cloud.aiUpdate(0.1);
    cloud.aiUpdate(0.1);
    expect(process).toHaveBeenCalledTimes(2);
    cloud.requestDestroy();
    cloud.aiUpdate(0.1);
    expect(process).toHaveBeenCalledTimes(2);
  });

  it('wait while an encounter is switched off', () => {
    const encounter = new Encounter();
    encounter.getCurrentRoom = jest.fn() as any;
    const process = jest.spyOn(encounter.actionQueue, 'process').mockImplementation(() => {});
    encounter.active = 0;
    encounter.aiUpdate(0.1);
    expect(process).not.toHaveBeenCalled();
    encounter.active = 1;
    encounter.aiUpdate(0.1);
    expect(process).toHaveBeenCalledTimes(1);
  });
});

describe('an item whose template is missing', () => {
  it('is left out of a container and a store', () => {
    const load = jest.spyOn(Item.prototype, 'load').mockReturnValue(false);
    const box = new Placeable(new GFFObject());
    expect(box.loadItem(new GFFObject())).toBeUndefined();
    expect(box.inventory).toEqual([]);

    const stock = new GFFObject();
    stock.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList')).addChildStruct(new GFFStruct());
    const store = new Store(stock);
    store.initProperties();
    expect(store.inventory).toEqual([]);
    load.mockReturnValue(true);
    store.initProperties();
    expect(store.inventory).toHaveLength(1);
  });
});
