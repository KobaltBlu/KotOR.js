/**
 * SignalEvent on an object that is gone drops the event, as the game does.
 * K1 k_pend_door20 signals the bridge Sith and Republic soldiers 8-12s after
 * the bridge door opens; if one has died the event fell back to the area,
 * whose user-defined 20 restarts the end_room5 cutscene and softlocks.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { NWScriptEvent } from '@engine/nwscript/events/NWScriptEvent';
import { GameObject } from '@engine/module/game-object/GameObject';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const live = () => { const o = Object.create(GameObject.prototype); o.objectType = GameObjectType.GameObject; o.destroyed = false; return o; };

const signal = (NWScriptDefK1 as any).Actions[131];

describe('SignalEvent', () => {
  const prevModule = (GameState as any).module;
  afterEach(() => { (GameState as any).module = prevModule; jest.restoreAllMocks(); });

  const setup = () => {
    const addEvent = jest.fn();
    const area = Object.create(GameObject.prototype);
    (GameState as any).module = { area, addEvent, timeManager: { pauseDay: 0, pauseTime: 0 } };
    const event = Object.create(NWScriptEvent.prototype);
    return { addEvent, area, event };
  };

  it('is SignalEvent', () => {
    expect(signal.name).toBe('SignalEvent');
    expect((NWScriptDefK2 as any).Actions[131].action).toBe(signal.action);
  });

  it.each([undefined, null, 0x7f000000])('drops the event for %p instead of signalling the area', (target) => {
    const { addEvent, event } = setup();
    signal.action.call({ caller: undefined }, [target, event]);
    expect(addEvent).not.toHaveBeenCalled();
  });

  it('drops the event for a destroyed object', () => {
    const { addEvent, event } = setup();
    const gone = live();
    gone.destroyed = true;
    signal.action.call({ caller: undefined }, [gone, event]);
    expect(addEvent).not.toHaveBeenCalled();
  });

  it('still signals a live object', () => {
    const { addEvent, event } = setup();
    const obj = live();
    const prevFactory = (GameState as any).GameEventFactory;
    class Queued { object: any; setCaller() {} setObject(o: any) { this.object = o; } setEvent() {} setDay() {} setTime() {} }
    (GameState as any).GameEventFactory = { EventSignalEvent: Queued };
    try {
      signal.action.call({ caller: undefined }, [obj, event]);
    } finally {
      (GameState as any).GameEventFactory = prevFactory;
    }
    expect(addEvent).toHaveBeenCalledTimes(1);
    expect((addEvent.mock.calls[0][0] as any).object).toBe(obj);
  });
});
