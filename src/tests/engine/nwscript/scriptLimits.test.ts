/**
 * What the script machine does with faulty scripts, deep nesting, 32-bit numbers and comparisons.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { NWScript } from '@engine/nwscript/NWScript';
import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import EngineLocation from '@engine/runtime/EngineLocation';

const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
function ncs(...instructions: number[][]){
  const body = instructions.flat();
  const header = [...'NCS V1.0'].map((c) => c.charCodeAt(0));
  return new Uint8Array([...header, 0x42, ...be32(13 + body.length), ...body]);
}
const constI = (n: number) => [0x04, 0x03, ...be32(n)];
const RETN = [0x20, 0x00];
const jsr = (offset: number) => [0x1e, 0x00, ...be32(offset)];
const action = (id: number, argCount = 0) => [0x05, 0x00, id >> 8, id & 0xff, argCount];
const reserve = (type: number) => [0x02, type];
const equal = (type: number) => [0x0b, type];
const notEqual = (type: number) => [0x0c, type];

function instanceOf(bytes: Uint8Array, actionsMap: any = {}){
  const script = new NWScript(bytes, { actionsMap });
  script.name = 'test';
  return script.newInstance();
}
const warnings = () => (console.warn as jest.Mock).mock.calls.map((c: any[]) => c[1]?.error).filter(Boolean);

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  NWScriptInstance.runDepth = 0;
  jest.restoreAllMocks();
});

describe('a faulty script', () => {
  it('ends at a command the game does not have', () => {
    expect(instanceOf(ncs(action(9999), constI(1), RETN)).runScript()).toBe(0);
  });

  it('ends when a command breaks, without breaking whatever ran it', () => {
    const actions = { 1: { name: 'Break', type: NWScriptDataType.VOID, args: [] as any[], action: () => { throw new Error('broken'); } } };
    expect(instanceOf(ncs(action(1), constI(1), RETN), actions).runScript()).toBe(0);
    expect(NWScriptInstance.runDepth).toBe(0);
  });
});

describe('scripts inside scripts', () => {
  /** A script that runs itself again until it isn't started any more; counts how often it ran. */
  function nested(){
    let runs = 0;
    const actions: any = { 1: { name: 'Again', type: NWScriptDataType.VOID, args: [], action: () => {
      runs++;
      if(runs < 20) instanceOf(ncs(action(1), RETN), actions).runScript();
    } } };
    instanceOf(ncs(action(1), RETN), actions).runScript();
    return runs;
  }

  it('go eight deep and no further', () => {
    expect(nested()).toBe(8);
    expect(warnings()).toEqual(['TOO_MANY_SCRIPTS']);
    expect(nested()).toBe(8);
  });

  it('end when 127 function calls are open', () => {
    let calls = 0;
    const actions: any = { 1: { name: 'Count', type: NWScriptDataType.VOID, args: [], action: () => { calls++; } } };
    // Counts, then calls its own first instruction.
    instanceOf(ncs(action(1), jsr(-5), RETN), actions).runScript();
    expect(calls).toBe(127);
    expect(warnings()).toEqual([expect.stringContaining('STACK_PUSH_ERROR')]);
  });
});

describe('values on the stack', () => {
  it('floats are 32-bit', () => {
    const { stack } = instanceOf(ncs(RETN));
    stack.push(0.1, NWScriptDataType.FLOAT);
    stack.push({ x: 0.1, y: 0.2, z: 0.3 }, NWScriptDataType.VECTOR);
    expect(stack.stack.map((cell) => cell.value).sort()).toEqual([0.1, 0.1, 0.2, 0.3].map(Math.fround).sort());
  });

  it('locations never set are equal, and differ from one that is set', () => {
    const LOCATION = 18, LOCLOC = 0x32;
    expect(instanceOf(ncs(reserve(LOCATION), reserve(LOCATION), equal(LOCLOC), RETN)).runScript()).toBe(1);
    const actions = { 1: { name: 'Here', type: NWScriptDataType.LOCATION, args: [] as any[], action: () => new EngineLocation(1, 2, 3) } };
    expect(instanceOf(ncs(action(1), reserve(LOCATION), equal(LOCLOC), RETN), actions).runScript()).toBe(0);
    expect(instanceOf(ncs(action(1), action(1), equal(LOCLOC), RETN), actions).runScript()).toBe(1);
  });

  it('effects compare by id and talents by what they hold', () => {
    let effectId = 0;
    const talents = [{ objectType: 0, id: 5 }, { objectType: 0, id: 5 }, { objectType: 1, id: 5 }];
    let next = 0;
    const actions = {
      1: { name: 'NewEffect', type: NWScriptDataType.EFFECT, args: [] as any[], action: () => ({ id: ++effectId }) },
      2: { name: 'SameEffect', type: NWScriptDataType.EFFECT, args: [] as any[], action: () => ({ id: 99 }) },
      3: { name: 'NextTalent', type: NWScriptDataType.TALENT, args: [] as any[], action: () => talents[next++] },
    };
    const EFFEFF = 0x30, TALTAL = 0x33;
    expect(instanceOf(ncs(action(1), action(1), equal(EFFEFF), RETN), actions).runScript()).toBe(0);
    expect(instanceOf(ncs(action(2), action(2), equal(EFFEFF), RETN), actions).runScript()).toBe(1);
    expect(instanceOf(ncs(action(3), action(3), equal(TALTAL), RETN), actions).runScript()).toBe(1);
    next = 1;
    expect(instanceOf(ncs(action(3), action(3), notEqual(TALTAL), RETN), actions).runScript()).toBe(1);
  });

  it('the lowest number shifted right by one turns positive', () => {
    const SHRIGHTII = [0x12, 0x20];
    const instance = instanceOf(ncs(constI(-0x80000000), constI(1), SHRIGHTII, constI(0x40000000), equal(0x20), RETN));
    expect(instance.runScript()).toBe(1);
  });
});

describe('text commands', () => {
  const call = (id: number, ...args: any[]) => (NWScriptDefK1.Actions as any)[id].action.call({}, args);

  it('change the case of A to Z only', () => {
    expect(call(60, 'caf\u00e9')).toBe('CAF\u00e9');
    expect(call(61, '\u00c9TAT')).toBe('\u00c9tat');
  });

  it('do not find empty text', () => {
    expect(call(66, 'kreia', '')).toBe(-1);
    expect(call(66, 'kreia', 'ei')).toBe(2);
    expect(call(66, '', 'ei')).toBe(-1);
  });
});

describe('TSL script parameters', () => {
  it('are 0 outside 1 to 5', () => {
    NWScriptInstance.params = [1, 2, 3, 4, 5];
    const param = (index: number) => (NWScriptDefK2.Actions as any)[768].action.call({}, [index]);
    expect([0, 1, 5, 6].map(param)).toEqual([0, 1, 5, 0]);
    NWScriptInstance.params = [0, 0, 0, 0, 0];
  });
});
