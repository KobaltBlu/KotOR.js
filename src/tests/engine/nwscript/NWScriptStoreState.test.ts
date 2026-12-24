/**
 * STORE_STATE saves only the globals and locals its operands name.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/effects/GameEffectFactory', () => ({ GameEffectFactory: {} }));
jest.mock('@engine/nwscript/events/NWScriptEventFactory', () => ({ NWScriptEventFactory: {} }));
jest.mock('@engine/runtime/EngineLocation', () => ({ __esModule: true, default: class {} }));
jest.mock('@core/resource/GFFField', () => ({ GFFField: class {} }));
jest.mock('@core/resource/GFFStruct', () => ({ GFFStruct: class {} }));
jest.mock('@engine/nwscript/NWScriptSubroutine', () => ({ NWScriptSubroutine: class {} }));

import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { CALL_STORE_STATE } from '@engine/nwscript/nwscriptInstructionSet';

function makeScript(globals: number[], locals: number[]){
  const stack = new NWScriptStack();
  for(const g of globals) stack.push(g, NWScriptDataType.INTEGER);
  stack.saveBP();
  for(const l of locals) stack.push(l, NWScriptDataType.INTEGER);
  const nwscript = {
    newInstance: () => ({ stack: new NWScriptStack(), copyOwnerFrom(){} } as any),
  };
  return { stack, state: [] as any[], nwscript, name: 'loop' } as any;
}

function storeState(script: any, bpOffset: number, spOffset: number){
  const instruction = { bpOffset, spOffset, nextInstr: { nextInstr: { address: 100 } } } as any;
  CALL_STORE_STATE.call(script, instruction);
  return script.state[script.state.length - 1].script;
}

describe('CALL_STORE_STATE', () => {
  it('keeps the named globals and top locals, rebased under the saved BP', () => {
    const script = makeScript([1, 2, 3], [10, 11, 12, 13, 14]);
    const deferred = storeState(script, 12, 8);

    expect(deferred.stack.stack.map((v: any) => v.value)).toEqual([1, 2, 3, 13, 14]);
    expect(deferred.stack.basePointer).toBe(12);
    expect(deferred.stack.pointer).toBe(20);
    // BP- and SP-relative reads still land on the same values.
    expect(deferred.stack.getAtBasePointer(-4).value).toBe(3);
    expect(deferred.stack.getAtPointer(-4).value).toBe(14);
    expect(deferred.state).toEqual([]);
  });

  it('a self-requeueing deferred block stays the same size every iteration', () => {
    let script = makeScript([1, 2, 3], [10, 11]);
    const sizes: number[] = [];
    for(let i = 0; i < 50; i++){
      // The deferred block pushes its own locals, then stores the next loop step.
      script.stack.push(i, NWScriptDataType.INTEGER);
      script.stack.push(i, NWScriptDataType.INTEGER);
      const next = storeState(script, 12, 8);
      next.state = [];
      next.nwscript = script.nwscript;
      sizes.push(next.stack.stack.length);
      script = next;
    }
    expect(new Set(sizes)).toEqual(new Set([5]));
  });

  it('gives the deferred block its own cells, so a loop counter keeps its value', () => {
    const script = makeScript([7], [0]);
    const deferred = [0, 1, 2].map(() => {
      const next = storeState(script, 4, 4);
      // nCount++ in the running script
      script.stack.getAtPointer(-4).value++;
      return next;
    });

    expect(deferred.map((d) => d.stack.getAtPointer(-4).value)).toEqual([0, 1, 2]);
    expect(script.stack.getAtPointer(-4).value).toBe(3);
  });
});
