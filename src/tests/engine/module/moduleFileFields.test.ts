/**
 * What a module file leaves out, and what a stored module brings back.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Creature } from '@engine/module/creature/Creature';
import { Module } from '@engine/module/Module';
import { GameState } from '@engine/runtime/GameState';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GFFDataType } from '@core/enums/resource/GFFDataType';

function moduleFile(numbers: Record<string, number> = {}, tokens: Record<number, string> = {}){
  const ifo = new GFFObject();
  const area = new GFFStruct(6);
  area.addField(new GFFField(GFFDataType.RESREF, 'Area_Name')).setValue('m02aa');
  ifo.RootNode.addField(new GFFField(GFFDataType.LIST, 'Mod_Area_list')).addChildStruct(area);
  for(const [label, value] of Object.entries(numbers)){
    ifo.RootNode.addField(new GFFField(GFFDataType.DWORD, label)).setValue(value);
  }
  const list = ifo.RootNode.addField(new GFFField(GFFDataType.LIST, 'Mod_Tokens'));
  for(const [number, text] of Object.entries(tokens)){
    const token = new GFFStruct(7);
    token.addField(new GFFField(GFFDataType.DWORD, 'Mod_TokensNumber')).setValue(Number(number));
    token.addField(new GFFField(GFFDataType.CEXOSTRING, 'Mod_TokensValue')).setValue(text);
    list.addChildStruct(token);
  }
  return ifo;
}

const load = (ifo: GFFObject) => {
  const module = new Module();
  module.setFromIFO(ifo, false);
  return module;
};

describe('a module file', () => {
  const kept = GameState.GameObjectManager;
  beforeEach(() => {
    GameState.GameObjectManager = GameObjectManager;
    GameObjectManager.Reset();
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { GameObjectManager.Reset(); GameState.GameObjectManager = kept; jest.restoreAllMocks(); });

  it('may leave out nearly everything', () => {
    const module = load(moduleFile());
    expect([module.areaName, module.entryArea, module.tag, module.startMovie]).toEqual(['m02aa', '', '', '']);
    expect([module.entryX, module.entryY, module.entryZ]).toEqual([0, 0, 0]);
    expect([module.entryDirectionX, module.entryDirectionY]).toEqual([1, 0]);
    expect([module.creatorId, module.version, module.xpScale]).toEqual([0, 0, 10]);
    expect(module.scriptResRefs.get('Mod_OnModLoad' as any)).toBe('');
  });

  it('brings custom tokens back only when the module was stored', () => {
    expect(load(moduleFile({}, { 42: 'Vandar' })).customTokens.size).toBe(0);
    expect(load(moduleFile({ Mod_IsSaveGame: 1 }, { 42: 'Vandar' })).customTokens.get(42)).toBe('Vandar');
  });

  it('goes on counting object ids where a stored module left off', () => {
    const first = GameObjectManager.COUNT;
    load(moduleFile({ Mod_NextObjId0: 5000 }));
    expect(GameObjectManager.COUNT).toBe(first);
    load(moduleFile({ Mod_NextObjId0: 5000, Mod_IsSaveGame: 1 }));
    expect(GameObjectManager.GetNextObjectId()).toBe(5000);
    load(moduleFile({ Mod_NextObjId0: 300, Mod_IsSaveGame: 1 }));
    expect(GameObjectManager.GetNextObjectId()).toBe(5001);
  });

  it('brings back creatures that were in no area, on returning as well as on loading a save', () => {
    const creatureLoad = jest.spyOn(Creature.prototype, 'load').mockImplementation(() => {});
    const ifo = moduleFile({ Mod_IsSaveGame: 1 });
    ifo.RootNode.addField(new GFFField(GFFDataType.LIST, 'Creature List')).addChildStruct(new GFFStruct(4));
    const returning = load(ifo);
    expect(returning.limboCreatures).toHaveLength(1);
    expect(creatureLoad).toHaveBeenCalledTimes(1);
    const loading = new Module();
    loading.setFromIFO(ifo, true);
    expect(loading.limboCreatures).toHaveLength(1);
  });

  it('is stored with the counters of before the unload', () => {
    const module = load(moduleFile());
    GameObjectManager.COUNT = 7000;
    GameObjectManager.PLAYER_ID = 0x7ffffffd as number;
    module.noteIdCounters();
    GameObjectManager.Reset();
    module.noteIdCounters();
    expect([module.nextObjId0, module.nextCharId0, module.nextObjId1, module.nextCharId1])
      .toEqual([7000, 0x7ffffffd, 0, 0x7fffffff]);
  });
});

describe('module scripts', () => {
  it('for putting an item on and levelling up run on the area', () => {
    const module = new Module();
    const area: any = {};
    module.area = area;
    const equip = { run: jest.fn() }, level = { run: jest.fn() };
    module.scripts = { Mod_OnEquipItem: equip, Mod_OnPlrLvlUp: level } as any;
    const item: any = {};
    module.notifyItemEquipped(item);
    module.notifyPlayerLevelUp();
    expect(module.lastItemEquipped).toBe(item);
    expect(equip.run).toHaveBeenCalledWith(area, 0);
    expect(level.run).toHaveBeenCalledWith(area, 0);
  });
});
