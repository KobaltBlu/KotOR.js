/**
 * Items lying in an area: laid out by the module itself, or kept in a save.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { GameEngineType } from '@core/enums/engine';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { ActionAreaWait } from '@engine/actions/ActionAreaWait';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { EffectHaste } from '@engine/effects/EffectHaste';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { ResourceLoader } from '@engine/loaders';
import { Item } from '@engine/module/Item';
import { AreaObjectSceneLoader } from '@engine/module/area/AreaObjectSceneLoader';
import { AreaMapSerializer } from '@engine/module/serialization/AreaMapSerializer';
import { AreaGITSerializer } from '@engine/module/serialization/AreaGITSerializer';
import { ScriptVarTable } from '@engine/world/ScriptVarTable';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const kept = Object.fromEntries(
  ['GameKey', 'TwoDAManager', 'SWRuleSet', 'ActionFactory', 'GameEffectFactory', 'GameObjectManager'].map((k) => [k, state[k]]),
);

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  state.TwoDAManager = { datatables: new Map() };
  Object.assign(state, { ActionFactory, GameEffectFactory, GameObjectManager });
  GameObjectManager.Reset();
  state.SWRuleSet = { itemPropsDef: [], costTables: [], weaponSounds: [] };
  jest.spyOn(Item.prototype, 'loadModel').mockResolvedValue(undefined as any);
});
afterEach(() => { Object.assign(state, kept); jest.restoreAllMocks(); });

/** A crystal's own file. */
function crystalFile(): Uint8Array {
  const uti = new GFFObject();
  uti.RootNode.addField(new GFFField(GFFDataType.RESREF, 'TemplateResRef')).setValue('g_w_sbrcrstl11');
  uti.RootNode.addField(new GFFField(GFFDataType.INT, 'BaseItem')).setValue(11);
  uti.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue('g_w_sbrcrstl11');
  uti.RootNode.addField(new GFFField(GFFDataType.WORD, 'StackSize')).setValue(1);
  uti.RootNode.addField(new GFFField(GFFDataType.BYTE, 'ModelVariation')).setValue(2);
  return uti.getExportBuffer();
}

/** The entry a module's own list holds for it. */
function laidOut(): GFFStruct {
  const struct = new GFFStruct(0);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'XPosition')).setValue(114.125);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'YPosition')).setValue(191.625);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'ZPosition')).setValue(8.5);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'XOrientation')).setValue(0);
  struct.addField(new GFFField(GFFDataType.FLOAT, 'YOrientation')).setValue(1);
  struct.addField(new GFFField(GFFDataType.RESREF, 'TemplateResRef')).setValue('g_w_sbrcrstl11');
  return struct;
}

async function load(struct: GFFStruct): Promise<Item[]> {
  const area: any = {
    items: [new Item(GFFObject.FromStruct(struct), true)],
    detachObject(item: Item){ this.items.splice(this.items.indexOf(item), 1); },
  };
  await AreaObjectSceneLoader.loadItems(area, { getSceneGroups: () => ({ placeables: {} }) } as any);
  return area.items;
}

describe('an item a module lays out', () => {
  it('is the item its template describes, where the module puts it', async () => {
    const read = jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(crystalFile() as any);
    const [item] = await load(laidOut());
    expect(read.mock.calls[0][1]).toBe('g_w_sbrcrstl11');
    expect(item.getTag()).toBe('g_w_sbrcrstl11');
    expect(item.getBaseItemId()).toBe(11);
    expect(item.getStackSize()).toBe(1);
    expect(item.modelVariation).toBe(2);
    expect(item.position.toArray()).toEqual([114.125, 191.625, 8.5]);
  });

  it('is left out when its template is missing', async () => {
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(undefined as any);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await load(laidOut())).toEqual([]);
  });
});

/** The items of an area as its save file lists them. */
function saved(items: Item[], gameKey: 'k1' | 'k2'): GFFStruct[] {
  jest.spyOn(AreaMapSerializer, 'writeField').mockImplementation(() => undefined as any);
  const lists = ['areaOfEffects', 'cameras', 'creatures', 'doors', 'encounters', 'placeables', 'sounds', 'stores', 'triggers', 'waypoints'];
  const area: any = {
    ...Object.fromEntries(lists.map((name): [string, unknown[]] => [name, []])),
    items,
    weather: {},
    scriptVarTable: new ScriptVarTable(),
    getAreaPropertiesStruct: () => new GFFStruct(),
    writeNamedVarTable: () => {},
    getLocalBoolean: () => false,
    getLocalNumber: () => 0,
  };
  const git = new GFFObject(AreaGITSerializer.serialize(area, { gameKey }).getExportBuffer());
  return git.getFieldByLabel('List').getChildStructs();
}

describe.each([[GameEngineType.KOTOR, 'k1', 7], [GameEngineType.TSL, 'k2', 31]] as const)('an item lying in a saved area (%s)', (key, gameKey, lastNumber) => {
  beforeEach(() => {
    state.GameKey = key;
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(crystalFile() as any);
  });

  it('keeps its id and what scripts left on it', async () => {
    const [item] = await load(laidOut());
    item.setLocalNumber(lastNumber, 200);
    item.setLocalBoolean(65, true);
    item.scriptVarTable.setInt('visits', 3);
    item.commandable = false;
    const wait = new ActionAreaWait();
    wait.setParameter(0, ActionParameterType.FLOAT, 2.5);
    item.actionQueue.add(wait);
    const haste = new EffectHaste();
    haste.setSubTypeUnMasked(2);
    item.effects.push(haste);
    const id = item.id;

    const [entry] = saved([item], gameKey);
    GameObjectManager.Reset();
    const [back] = await load(entry);

    expect(back.id).toBe(id);
    expect(GameObjectManager.GetObjectById(id)).toBe(back);
    expect(back.getLocalNumber(lastNumber)).toBe(200);
    expect(back.getLocalBoolean(65)).toBe(true);
    expect(back.scriptVarTable.getInt('visits')).toBe(3);
    expect(back.commandable).toBe(false);
    expect(back.actionQueue.length).toBe(1);
    expect(back.actionQueue[0]).toBeInstanceOf(ActionAreaWait);
    expect(back.actionQueue[0].getParameter(0)).toBe(2.5);
    expect(back.effects.map((effect) => effect.type)).toEqual([haste.type]);
    expect(back.getTag()).toBe('g_w_sbrcrstl11');
    expect(back.position.toArray()).toEqual([114.125, 191.625, 8.5]);
  });

  it('loads from a save that never kept those', async () => {
    const [item] = await load(laidOut());
    const [entry] = saved([item], gameKey);
    for(const label of ['ObjectId', 'EffectList', 'VarTable', 'SWVarTable', 'ActionList', 'Commandable']) entry.removeFieldByLabel(label);
    GameObjectManager.Reset();
    const [back] = await load(entry);
    expect(back.getTag()).toBe('g_w_sbrcrstl11');
    expect(GameObjectManager.GetObjectById(back.id)).toBe(back);
    expect(back.commandable).toBe(true);
  });
});
