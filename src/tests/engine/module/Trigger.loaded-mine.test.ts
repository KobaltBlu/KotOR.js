/**
 * A mine from an area file or a save takes its difficulties, and its script
 * when it names none, from its traps.2da row.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSetter: any = { id: 77, objectType: 0, factionId: 3, faction: { id: 3 } };
const load = jest.fn((name: string) => ({ name, bindOwner: jest.fn() }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: { Load: (name: string) => load(name) } }));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: { RegisterObject: jest.fn(), GetObjectById: (id: number) => (id === 77 ? mockSetter : undefined) },
    FactionManager: {
      factions: new Map(),
      moveToFaction: (object: any, id: number) => { object.factionId = id; object.faction = { id }; },
    },
    SWRuleSet: { portraits: [] as unknown[], traps: [] as unknown[] },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
  },
}));

import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';
import { getDefaultRuntimeContext } from '@engine/runtime/context';

function loadMine(script?: string, trapType = 4): Trigger {
  const gff = new GFFObject();
  const add = (type: number, label: string, value: unknown) => gff.RootNode.addField(new GFFField(type, label)).setValue(value as any);
  add(GFFDataType.INT, 'Type', 2);
  add(GFFDataType.BYTE, 'TrapType', trapType);
  add(GFFDataType.BYTE, 'TrapDetectDC', 20);
  if(script !== undefined) add(GFFDataType.RESREF, ScriptHook.TriggerOnTrapTriggered, script);
  const trigger = new Trigger(gff);
  trigger.initProperties();
  trigger.loadScripts();
  return trigger;
}

beforeEach(() => {
  jest.spyOn(getDefaultRuntimeContext(), 'getTrapRow').mockImplementation((id: number) => (
    id === 4 ? { name: 1, model: '', explosionsound: '', resref: '', trapscript: 'k_trp_generic', detectdcmod: 30, disarmdcmod: 25 } : undefined
  ));
});

describe('a mine from an area file or a save', () => {
  it.each([[undefined], [''], ['default']])('runs the table script when its own is %p', (script) => {
    expect(loadMine(script).scripts[ScriptHook.TriggerOnTrapTriggered]?.name).toBe('k_trp_generic');
  });

  it('keeps a script of its own', () => {
    expect(loadMine('a_mine_setoff').scripts[ScriptHook.TriggerOnTrapTriggered]?.name).toBe('a_mine_setoff');
  });

  it('takes its difficulties from the table, not the template', () => {
    const mine = loadMine();
    expect([mine.trapDetectDC, mine.trapDisarmDC]).toEqual([30, 25]);
  });

  it('gets them back after a save', () => {
    const again = new Trigger(loadMine().save());
    again.initProperties();
    expect([again.trapDetectDC, again.trapDisarmDC]).toEqual([30, 25]);
  });

  it('remembers who set it, and follows their side while they exist', () => {
    mockSetter.objectType = GameObjectType.GameObject | GameObjectType.Creature;
    const mine = loadMine();
    expect(mine.save().RootNode.getFieldByLabel('CreatorId').getValue()).toBe(0x7f000000);
    mine.trapCreator = mockSetter;
    const again = new Trigger(mine.save());
    again.initProperties();
    again.resolveTrapCreator();
    expect(again.trapCreator).toBe(mockSetter);

    again.room = {} as any;
    again.update(0);
    expect(again.factionId).toBe(3);
    mockSetter.faction = { id: 5 };
    again.update(0);
    expect(again.factionId).toBe(5);
    mockSetter.destroyed = true;
    mockSetter.faction = { id: 1 };
    again.update(0);
    expect(again.factionId).toBe(5);
  });

  it('saves the setter\'s skill in TSL', () => {
    const mine = loadMine();
    mine.ownerDemolitions = 19;
    (GameState as any).GameKey = GameEngineType.TSL;
    const again = new Trigger(mine.save());
    again.initProperties();
    expect(again.ownerDemolitions).toBe(19);
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(mine.save().RootNode.hasField('OwnerDemolitionsSkill')).toBe(false);
  });
});
