/**
 * An engine structure argument (effect, event, location, talent) has to come
 * off a stack slot of that same type. When it does not, the command fails and
 * the script ends there, instead of handing the command the wrong value.
 *
 * The floating mines' death script on Peragus (k_fm_die_custom) breaks out of
 * its object loop without popping a loop-scoped local, so its
 * ApplyEffectAtLocation gets the object in the location slot.
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined } } }));

import { CALL_ACTION } from '@engine/nwscript/NWScriptInstructionSet';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import EngineLocation from '@engine/runtime/EngineLocation';

const applyEffectAtLocation = (action: (...a: any[]) => void) => ({
  name: 'ApplyEffectAtLocation',
  type: NWScriptDataType.VOID,
  args: [NWScriptDataType.INTEGER, NWScriptDataType.EFFECT, NWScriptDataType.LOCATION, NWScriptDataType.FLOAT],
  action,
});

function makeScript(){
  const stack = new NWScriptStack();
  return { name: 'k_fm_die_custom', stack, running: true } as any;
}

// Arguments go on the stack last-first: duration, location, effect, type.
function pushArgs(stack: NWScriptStack, location: { value: any, type: number }){
  stack.push(0.0, NWScriptDataType.FLOAT);
  stack.push(location.value, location.type);
  stack.push({ effect: true }, NWScriptDataType.EFFECT);
  stack.push(0, NWScriptDataType.INTEGER);
}

describe('ACTION engine structure argument types', () => {
  test('a location slot holding an object fails the command and ends the script', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const action = jest.fn();
    const script = makeScript();
    pushArgs(script.stack, { value: 42, type: NWScriptDataType.OBJECT });

    CALL_ACTION.call(script, { actionDefinition: applyEffectAtLocation(action) } as any);

    expect(action).not.toHaveBeenCalled();
    expect(script.running).toBe(false);
    warn.mockRestore();
  });

  test('a real location runs the command and the script carries on', () => {
    const action = jest.fn();
    const script = makeScript();
    const location = new EngineLocation(1, 2, 3);
    pushArgs(script.stack, { value: location, type: NWScriptDataType.LOCATION });

    CALL_ACTION.call(script, { actionDefinition: applyEffectAtLocation(action) } as any);

    expect(action).toHaveBeenCalledTimes(1);
    const args = (action.mock.calls[0] as any[])[0] as any[];
    expect(args[0]).toBe(0);
    expect(args[1]).toEqual({ effect: true });
    expect(args[2]).toBe(location);
    expect(args[3]).toBe(0.0);
    expect(script.running).toBe(true);
    expect(script.stack.stack.length).toBe(0);
  });

  test('an effect slot holding an integer fails the command too', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const action = jest.fn();
    const script = makeScript();
    script.stack.push(0.0, NWScriptDataType.FLOAT);
    script.stack.push(new EngineLocation(), NWScriptDataType.LOCATION);
    script.stack.push(7, NWScriptDataType.INTEGER);
    script.stack.push(0, NWScriptDataType.INTEGER);

    CALL_ACTION.call(script, { actionDefinition: applyEffectAtLocation(action) } as any);

    expect(action).not.toHaveBeenCalled();
    expect(script.running).toBe(false);
    warn.mockRestore();
  });
});
