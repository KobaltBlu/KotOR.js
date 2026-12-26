/**
 * Events waiting in the queue come back from a save as they were.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { debugMode: false, module: undefined as unknown, GameObjectManager: { GetObjectById: (): any => undefined } },
}));
jest.mock('@engine/nwscript/NWScriptDefK1', () => ({ NWScriptDefK1: { Actions: {} } }));
jest.mock('@engine/nwscript/NWScriptDefK2', () => ({ NWScriptDefK2: { Actions: {} } }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));

import { GameEventType } from '@core/enums/events/GameEventType';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { NWScriptEventType } from '@core/enums/nwscript/NWScriptEventType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { EventFeedbackMessage } from '@engine/events/EventFeedbackMessage';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { NWScriptEventFactory } from '@engine/nwscript/events/NWScriptEventFactory';
import { NWScript } from '@engine/nwscript/NWScript';
import EngineLocation from '@engine/runtime/EngineLocation';
import { GameState } from '@engine/runtime/GameState';

(GameState as any).NWScript = NWScript;

const RETN = new Uint8Array([...'NCS V1.0'].map((c) => c.charCodeAt(0)).concat(0x42, 0, 0, 0, 15, 0x20, 0));

function userDefined(n: number){
  return NWScriptEventFactory.EventFromStruct((() => {
    const s = new GFFStruct(0);
    s.addField(new GFFField(GFFDataType.WORD, 'EventType')).setValue(NWScriptEventType.EventUserDefined);
    const item = new GFFStruct(0x69);
    item.addField(new GFFField(GFFDataType.INT, 'Parameter')).setValue(n);
    s.addField(new GFFField(GFFDataType.LIST, 'IntList')).addChildStruct(item);
    return s;
  })());
}

function delayedCommand(){
  const script = new NWScript(RETN, { actionsMap: {} } as any).newInstance();
  script.name = 'k_test';
  script.address = 13;
  script.stack.push(new EngineLocation(1, 2, 3, 0.5, 0.25, 0), NWScriptDataType.LOCATION);
  script.stack.push(userDefined(10), NWScriptDataType.EVENT);
  script.stack.push(42, NWScriptDataType.INTEGER);
  const event = new GameEventFactory.EventTimedEvent();
  event.setNWScript(script);
  event.setInstructionPtr(13);
  event.setDay(2);
  event.setTime(5000);
  return event;
}

const load = (struct: GFFStruct) => GameEventFactory.EventFromStruct(struct) as any;
const dataOf = (struct: GFFStruct) => struct.getFieldByLabel('EventData')!.getChildStructs()[0];

describe('saved events', () => {
  it('writes the event type and the script data id', () => {
    const struct = delayedCommand().export();
    expect(struct.getFieldByLabel('EventId')!.getValue()).toBe(GameEventType.EventTimedEvent);
    expect(dataOf(struct).getType()).toBe(0x7777);
  });

  it('brings a delayed command back with its location, event and number', () => {
    const event = load(delayedCommand().export());
    const [location, scriptEvent, number] = event.script.stack.stack;

    expect([event.type, event.day, event.time, event.offset]).toEqual([GameEventType.EventTimedEvent, 2, 5000, 13]);
    expect(location.type).toBe(NWScriptDataType.LOCATION);
    expect([location.value.position.x, location.value.position.y, location.value.position.z]).toEqual([1, 2, 3]);
    expect(scriptEvent.value.type).toBe(NWScriptEventType.EventUserDefined);
    expect(scriptEvent.value.getInt(0)).toBe(10);
    expect(number.value).toBe(42);
  });

  it('can save a loaded command again while it is still waiting', () => {
    const again = load(load(delayedCommand().export()).export());
    expect(again.offset).toBe(13);
    expect(again.script.stack.stack).toHaveLength(3);
  });

  it('loads a delayed command from a save that has no event type or missing values', () => {
    const struct = delayedCommand().export();
    struct.getFieldByLabel('EventId')!.setValue(0);
    const cells = dataOf(struct).getFieldByLabel('Stack')!.getChildStructs()[0].getFieldByLabel('Stack')!.getChildStructs();
    cells[0].removeFieldByLabel('GameDefinedStrct');

    const event = load(struct);
    expect(event.type).toBe(GameEventType.EventTimedEvent);
    // The slot is empty but still there, so the values after it stay in place.
    expect(event.script.stack.stack.map((c: any) => c.type)).toEqual([
      NWScriptDataType.LOCATION, NWScriptDataType.EVENT, NWScriptDataType.INTEGER,
    ]);
    expect(event.script.stack.stack[2].value).toBe(42);
  });

  it('brings a signalled script event back', () => {
    const event = new GameEventFactory.EventSignalEvent();
    event.setEvent(userDefined(1000)!);
    event.setObjectId(77);
    const back = load(event.export());

    expect(back.type).toBe(GameEventType.EventSignalEvent);
    expect(back.objectId).toBe(77);
    expect(back.event.getInt(0)).toBe(1000);
    expect(back.signalModule).toBe(false);
  });

  it('saves an event sent to the module as object 0 and sends it to the module again', () => {
    const area = { id: 1 };
    (GameState as any).module = { area };
    const event = new GameEventFactory.EventSignalEvent();
    event.setEvent(userDefined(50)!);
    event.setObjectId(1);
    event.signalModule = true;
    const struct = event.export();
    expect(struct.getFieldByLabel('ObjectId')!.getValue()).toBe(0);
    const back = load(struct);
    (GameState as any).module = undefined;
    expect(back.signalModule).toBe(true);
    expect(back.object).toBe(area);
  });

  it('writes no data for an event that has none', () => {
    const struct = new GameEventFactory.EventDestroyObject().export();
    expect(struct.getFieldByLabel('EventId')!.getValue()).toBe(GameEventType.EventDestroyObject);
    expect(struct.hasField('EventData')).toBe(false);
  });

  it('writes the values of the simple events, and nothing when there is none', () => {
    const save = (event: any, value: number) => { event.value = value; return event.export() as GFFStruct; };
    const rows = [
      [GameEventFactory.EventRemoveFromArea, 0x9999], [GameEventFactory.EventPlayAnimation, 0x3333],
      [GameEventFactory.EventBroadcastAOO, 0x3333],
    ] as const;
    for(const [Event, id] of rows){
      const struct = save(new Event(), 7);
      expect(dataOf(struct).getType()).toBe(id);
      expect(load(struct).value).toBe(7);
      expect(save(new Event(), 0).hasField('EventData')).toBe(false);
    }
    // The rumble is written even when it is pattern 0.
    const rumble = save(new GameEventFactory.EventControllerRumble(), 0);
    expect(dataOf(rumble).getType()).toBe(0xFFFF);
    expect(load(save(new GameEventFactory.EventControllerRumble(), 3)).value).toBe(3);
  });

  it('brings a feedback message back with its values', () => {
    const event = new GameEventFactory.EventFeedbackMessage();
    Object.assign(event, { messageType: 5, intList: [1, 2], floatList: [0.5], objectList: [99], stringList: ['a'] });
    const struct = event.export();
    expect(dataOf(struct).getType()).toBe(0xCCCC);
    expect(load(struct)).toMatchObject({ messageType: 5, intList: [1, 2], floatList: [0.5], objectList: [99], stringList: ['a'] });
  });

  it('writes a summoned creature as a script event, and reads the older layout', () => {
    const event = new GameEventFactory.EventSummonCreature();
    event.summonId = 1234;
    event.position.set(4, 5, 6);
    const data = dataOf(event.export());
    const values = (list: string) => data.getFieldByLabel(list)!.getChildStructs().map((s) => s.getFieldByLabel('Parameter')!.getValue());
    expect(data.getType()).toBe(0xDDDD);
    expect([data.getFieldByLabel('EventType')!.getValue(), values('FloatList'), values('ObjectList')]).toEqual([0, [4, 5, 6], [1234]]);
    const back = load(event.export());
    expect([back.summonId, back.position.toArray()]).toEqual([1234, [4, 5, 6]]);

    const old = new GFFStruct(0x5555);
    old.addField(new GFFField(GFFDataType.DWORD, 'SummonId')).setValue(77);
    for(const [label, value] of [['PositionX', 1], ['PositionY', 2], ['PositionZ', 3]] as const){
      old.addField(new GFFField(GFFDataType.FLOAT, label)).setValue(value);
    }
    const older = new GameEventFactory.EventSummonCreature();
    older.eventDataFromStruct(old);
    expect([older.summonId, older.position.toArray()]).toEqual([77, [1, 2, 3]]);
  });

  it('drops a forced action on loading', () => {
    const event = new GameEventFactory.EventForcedAction();
    expect(load(event.export())).toBeUndefined();
  });

  it('writes a spell impact under the names the original games use, and reads the older ones', () => {
    const event = new GameEventFactory.EventSpellImpact() as any;
    event.impactScript = 'k_sp1_generic';
    event.impactPosition.set(4, 5, 6);
    const struct = event.export();
    expect(dataOf(struct).getType()).toBe(0x6666);
    expect(load(struct).impactScript).toBe('k_sp1_generic');
    expect(load(struct).impactPosition.toArray()).toEqual([4, 5, 6]);

    const old = new GFFStruct(0);
    old.addField(new GFFField(GFFDataType.CEXOSTRING, 'ImpactScript')).setValue('k_old');
    old.addField(new GFFField(GFFDataType.FLOAT, 'PosX')).setValue(7);
    const back = new GameEventFactory.EventSpellImpact() as any;
    back.eventDataFromStruct(old);
    expect([back.impactScript, back.impactPosition.x]).toEqual(['k_old', 7]);
  });
});

it('a waiting feedback message keeps its type and values', () => {
  const event = new EventFeedbackMessage();
  event.messageType = 3;
  event.intList = [42, 7];
  event.objectList = [5];
  event.stringList = ['Bastila'];
  event.exportCallerId = () => 1;
  event.exportObjectId = () => 1;
  const data = event.export().getFieldByLabel('EventData').getChildStructs()[0];
  expect(data.getFieldByLabel('ObjectIDList').getChildStructs()).toHaveLength(1);
  const loaded = new EventFeedbackMessage();
  loaded.eventDataFromStruct(data);
  expect([loaded.messageType, loaded.intList, loaded.objectList, loaded.stringList]).toEqual([3, [42, 7], [5], ['Bastila']]);
});
