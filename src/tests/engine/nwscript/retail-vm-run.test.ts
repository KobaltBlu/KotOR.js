/**
 * A script that hits a VM error stops where it is and returns no value, and every run counts
 * its instructions against the retail limit.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { debugMode: false, Debugger: {}, module: { eventQueue: [] as any[] } },
}));
jest.mock('@engine/nwscript/NWScriptDefK1', () => ({ NWScriptDefK1: { Actions: {} } }));
jest.mock('@engine/nwscript/NWScriptDefK2', () => ({ NWScriptDefK2: { Actions: {} } }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));

import { NWScript } from '@engine/nwscript/NWScript';
import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';

/** NCS bytes: the 13-byte header, then the given instructions. */
function ncs(...instructions: number[][]){
  const body = instructions.flat();
  const size = 13 + body.length;
  const header = [...'NCS V1.0'].map((c) => c.charCodeAt(0));
  return new Uint8Array([...header, 0x42, size >>> 24, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff, ...body]);
}
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const constI = (n: number) => [0x04, 0x03, ...be32(n)];
const DIVII = [0x17, 0x20];
const RETN = [0x20, 0x00];
const jmp = (offset: number) => [0x1d, 0x00, ...be32(offset)];

function instanceOf(bytes: Uint8Array){
  const script = new NWScript(bytes, { actionsMap: {} });
  script.name = 'test';
  return script.newInstance();
}

const warnings = () => (console.warn as jest.Mock).mock.calls.map((c: any[]) => c[1]?.error).filter(Boolean);

describe('running a script', () => {
  const max = NWScriptInstance.maxInstructionsPerRun;
  afterEach(() => {
    NWScriptInstance.runDepth = 0;
    jest.restoreAllMocks();
  });

  it('stops at an int division by zero and returns no value', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    // 5 / 0, then push 1 as the result; the 1 is never reached.
    const instance = instanceOf(ncs(constI(5), constI(0), DIVII, constI(1), RETN));
    expect(instance.runScript()).toBe(0);
    expect(warnings()).toEqual(['ZERO_DIVISION_ERROR']);
  });

  it('runs to the end when nothing goes wrong', () => {
    const instance = instanceOf(ncs(constI(6), constI(3), DIVII, RETN));
    expect(instance.runScript()).toBe(1);
  });

  it('stops an endless loop on its 131072nd instruction', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(max).toBe(0x1ffff);
    const instance = instanceOf(ncs(jmp(0)));
    expect(instance.runScript()).toBe(0);
    expect(warnings()).toEqual(['TOO_MANY_INSTRUCTIONS']);
    expect(NWScriptInstance.instructionsRan).toBe(max + 1);

    // The next outermost script starts its own count.
    expect(instanceOf(ncs(constI(6), constI(3), DIVII, RETN)).runScript()).toBe(1);
    expect(NWScriptInstance.instructionsRan).toBe(4);
  });

  it('a script run inside another shares its count', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    // As if called through ExecuteScript with all but two instructions of the budget spent.
    NWScriptInstance.runDepth = 1;
    NWScriptInstance.instructionsRan = max - 2;
    expect(instanceOf(ncs(constI(6), constI(3), DIVII, RETN)).runScript()).toBe(0);
    expect(warnings()).toEqual(['TOO_MANY_INSTRUCTIONS']);
  });
});
