/**
 * The script VM follows the retail interpreter's rules for arithmetic, shifts, comparisons,
 * INC/DEC, STORE_STATEALL and NOP, and stops a script on the errors retail stops it on.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: { debugMode: false, Debugger: {} } }));

import {
  CALL_ADD, CALL_SUB, CALL_MUL, CALL_DIV, CALL_MOD, CALL_NEG,
  CALL_SHLEFTII, CALL_SHRIGHTII, CALL_USHRIGHTII, CALL_EQUAL, CALL_NEQUAL,
  CALL_INCISP, CALL_DECIBP, CALL_STORE_STATEALL, CALL_NOP,
} from '@engine/nwscript/nwscriptInstructionSet';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { NWScriptVMError } from '@engine/nwscript/NWScriptVMError';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { NWScriptTypes } from '@core/enums/nwscript/NWScriptTypes';

type Cell = number | string | [number, number, number] | { float: number };
const I = NWScriptDataType.INTEGER, F = NWScriptDataType.FLOAT, S = NWScriptDataType.STRING;
const BELOW = 7; // a cell under the operands, which must survive untouched

function scriptWith(...cells: Cell[]){
  const stack = new NWScriptStack();
  stack.push(BELOW, I);
  for(const c of cells){
    if(Array.isArray(c)) stack.push({ x: c[0], y: c[1], z: c[2] }, NWScriptDataType.VECTOR);
    else if(typeof c === 'object') stack.push(c.float, F);
    else if(typeof c === 'string') stack.push(c, S);
    else stack.push(c, I);
  }
  return { stack, state: [] as any[] } as any;
}

/** Runs one handler; returns what is left above the BELOW cell, as values. */
function run(handler: (this: any, i: any) => void, instruction: any, ...cells: Cell[]){
  const script = scriptWith(...cells);
  handler.call(script, instruction);
  const values = script.stack.stack.map((e: any) => e.value);
  expect(values[0]).toBe(BELOW);
  expect(script.stack.pointer).toBe(script.stack.stack.length * 4);
  return values.slice(1);
}
const t = (type: number) => ({ type });
const f = (x: number) => ({ float: x });
const errorOf = (fn: () => unknown) => {
  try{ fn(); }catch(e){ return e instanceof NWScriptVMError ? e.code : e; }
  return undefined;
};

describe('comparing events', () => {
  const event = (over: any = {}): any => ({ type: 11, intList: [5], floatList: [], objectList: [3], stringList: ['a'], ...over });
  const same = (a: any, b: any) => [CALL_EQUAL, CALL_NEQUAL].map((op) => {
    const script = { stack: new NWScriptStack() } as any;
    script.stack.push(a, NWScriptDataType.EVENT);
    script.stack.push(b, NWScriptDataType.EVENT);
    op.call(script, t(NWScriptTypes.EVEV) as any);
    return script.stack.stack.map((cell: any) => cell.value);
  });

  it('looks at the values they carry, not their type', () => {
    expect(same(event(), event())).toEqual([[1], [0]]);
    expect(same(event(), event({ type: 7 }))).toEqual([[1], [0]]);
    for(const other of [{ intList: [6] }, { intList: [5, 0] }, { floatList: [1] }, { objectList: [4] }, { stringList: ['A'] }]){
      expect(same(event(), event(other))).toEqual([[0], [1]]);
    }
  });
});

describe('int arithmetic', () => {
  it('wraps at 32 bits', () => {
    expect(run(CALL_ADD, t(NWScriptTypes.II), 2147483647, 1)).toEqual([-2147483648]);
    expect(run(CALL_SUB, t(NWScriptTypes.II), -2147483648, 1)).toEqual([2147483647]);
    expect(run(CALL_MUL, t(NWScriptTypes.II), 2147483647, 2)).toEqual([-2]);
    expect(run(CALL_MUL, t(NWScriptTypes.II), 65536, 65536)).toEqual([0]);
    expect(run(CALL_NEG, t(NWScriptTypes.I), -2147483648)).toEqual([-2147483648]);
  });

  it('divides toward zero, and % takes the sign of the left side', () => {
    expect(run(CALL_DIV, t(NWScriptTypes.II), -7, 2)).toEqual([-3]);
    expect(run(CALL_DIV, t(NWScriptTypes.II), 7, -2)).toEqual([-3]);
    expect(run(CALL_MOD, t(NWScriptTypes.II), -7, 3)).toEqual([-1]);
    expect(run(CALL_MOD, t(NWScriptTypes.II), 7, -3)).toEqual([1]);
  });

  it('stops the script on division by zero and on INT_MIN / -1', () => {
    expect(errorOf(() => run(CALL_DIV, t(NWScriptTypes.II), 5, 0))).toBe('ZERO_DIVISION_ERROR');
    expect(errorOf(() => run(CALL_MOD, t(NWScriptTypes.II), 5, 0))).toBe('ZERO_DIVISION_ERROR');
    expect(errorOf(() => run(CALL_DIV, t(NWScriptTypes.II), -2147483648, -1))).toBe('INTEGER_DIVIDE_FAULT');
  });

  it('% only takes two ints', () => {
    expect(errorOf(() => run(CALL_MOD, t(NWScriptTypes.FF), f(5), f(2)))).toBe('INVALID_INSTRUCTION_TYPE');
    expect(errorOf(() => run(CALL_MOD, t(NWScriptTypes.VF), [1, 2, 3], f(2)))).toBe('INVALID_INSTRUCTION_TYPE');
  });
});

describe('shifts', () => {
  it('<< uses the low five bits of the count', () => {
    expect(run(CALL_SHLEFTII, t(NWScriptTypes.II), 1, 4)).toEqual([16]);
    expect(run(CALL_SHLEFTII, t(NWScriptTypes.II), 1, 33)).toEqual([2]);
  });

  it('>> rounds negative numbers toward zero', () => {
    expect(run(CALL_SHRIGHTII, t(NWScriptTypes.II), 5, 1)).toEqual([2]);
    expect(run(CALL_SHRIGHTII, t(NWScriptTypes.II), -5, 1)).toEqual([-2]);
    expect(run(CALL_SHRIGHTII, t(NWScriptTypes.II), -1, 1)).toEqual([0]);
    expect(run(CALL_SHRIGHTII, t(NWScriptTypes.II), -8, 2)).toEqual([-2]);
  });

  it('>>> keeps the sign', () => {
    expect(run(CALL_USHRIGHTII, t(NWScriptTypes.II), -8, 1)).toEqual([-4]);
    expect(run(CALL_USHRIGHTII, t(NWScriptTypes.II), -1, 31)).toEqual([-1]);
    expect(run(CALL_USHRIGHTII, t(NWScriptTypes.II), -7, 1)).toEqual([-4]);
  });
});

describe('float arithmetic', () => {
  it('gives 32-bit results, with ints on either side', () => {
    expect(run(CALL_DIV, t(NWScriptTypes.FF), f(1), f(3))).toEqual([Math.fround(1 / 3)]);
    expect(run(CALL_ADD, t(NWScriptTypes.IF), 3, f(0.5))).toEqual([3.5]);
    expect(run(CALL_SUB, t(NWScriptTypes.FI), f(0.5), 3)).toEqual([-2.5]);
    expect(run(CALL_NEG, t(NWScriptTypes.F), f(0.1))).toEqual([Math.fround(-0.1)]);
  });

  it('stops the script on division by 0.0 or -0.0', () => {
    expect(errorOf(() => run(CALL_DIV, t(NWScriptTypes.FF), f(1), f(0)))).toBe('ZERO_DIVISION_ERROR');
    expect(errorOf(() => run(CALL_DIV, t(NWScriptTypes.FF), f(1), f(-0)))).toBe('ZERO_DIVISION_ERROR');
    expect(errorOf(() => run(CALL_DIV, t(NWScriptTypes.VF), [1, 2, 3], f(0)))).toBe('ZERO_DIVISION_ERROR');
  });
});

describe('strings and vectors', () => {
  it('strings only join; - * / pop both and push nothing', () => {
    expect(run(CALL_ADD, t(NWScriptTypes.SS), 'ab', 'cd')).toEqual(['abcd']);
    for(const op of [CALL_SUB, CALL_MUL, CALL_DIV]) expect(run(op, t(NWScriptTypes.SS), 'ab', 'cd')).toEqual([]);
  });

  it('two vectors only add and subtract; * and / pop both and push nothing', () => {
    expect(run(CALL_ADD, t(NWScriptTypes.VV), [1, 2, 3], [10, 20, 30])).toEqual([11, 22, 33]);
    for(const op of [CALL_MUL, CALL_DIV]) expect(run(op, t(NWScriptTypes.VV), [1, 2, 3], [4, 5, 6])).toEqual([]);
  });

  it('a vector and a float only multiply and divide, the vector, on either side', () => {
    expect(run(CALL_DIV, t(NWScriptTypes.VF), [2, 4, 6], f(2))).toEqual([1, 2, 3]);
    expect(run(CALL_DIV, t(NWScriptTypes.FV), f(2), [2, 4, 6])).toEqual([1, 2, 3]);
    expect(run(CALL_MUL, t(NWScriptTypes.FV), f(0.5), [2, 4, 6])).toEqual([1, 2, 3]);
    for(const type of [NWScriptTypes.VF, NWScriptTypes.FV]){
      for(const op of [CALL_ADD, CALL_SUB]){
        const cells: Cell[] = type === NWScriptTypes.VF ? [[1, 2, 3], f(2)] : [f(2), [1, 2, 3]];
        expect(run(op, t(type), ...cells)).toEqual([]);
      }
    }
  });
});

describe('equality', () => {
  it('compares floats by bit pattern, so 0.0 and -0.0 differ', () => {
    expect(run(CALL_EQUAL, t(NWScriptTypes.FF), f(0), f(-0))).toEqual([0]);
    expect(run(CALL_NEQUAL, t(NWScriptTypes.FF), f(0), f(-0))).toEqual([1]);
    expect(run(CALL_EQUAL, t(NWScriptTypes.FF), f(1.5), f(1.5))).toEqual([1]);
  });

  it('ignores case in strings', () => {
    expect(run(CALL_EQUAL, t(NWScriptTypes.SS), 'ABC', 'abc')).toEqual([1]);
  });

  it('compares struct cells each by its own type', () => {
    const struct = { type: NWScriptDataType.STRUCTURE, sizeOfStructure: 8 };
    expect(run(CALL_EQUAL, struct, 3, 'Bob', 3, 'BOB')).toEqual([1]);
    expect(run(CALL_EQUAL, struct, 3, f(0), 3, f(-0))).toEqual([0]);
    expect(run(CALL_NEQUAL, struct, 3, f(0), 3, f(-0))).toEqual([1]);
  });
});

describe('INC and DEC', () => {
  it('change an int cell, wrapping at 32 bits', () => {
    const script = scriptWith(2147483647);
    CALL_INCISP.call(script, { type: NWScriptTypes.I, offset: -4 } as any);
    expect(script.stack.stack[1].value).toBe(-2147483648);
  });

  it('leave a float cell, or any type byte but 3, alone', () => {
    const script = scriptWith(f(1.5), 5);
    CALL_INCISP.call(script, { type: NWScriptTypes.I, offset: -8 } as any);
    CALL_INCISP.call(script, { type: 4, offset: -4 } as any);
    expect(script.stack.stack.slice(1).map((e: any) => e.value)).toEqual([1.5, 5]);
  });

  it('DECIBP works relative to BP', () => {
    const script = scriptWith(10);
    script.stack.saveBP();
    CALL_DECIBP.call(script, { type: NWScriptTypes.I, offset: -4 } as any);
    expect(script.stack.stack[1].value).toBe(9);
  });
});

describe('STORE_STATEALL and NOP', () => {
  it('STORE_STATEALL saves a deferred command with no globals or locals, resuming type bytes on', () => {
    const script = scriptWith(1, 2, 3);
    script.nwscript = { newInstance: () => ({ stack: new NWScriptStack(), copyOwnerFrom(){} }) };
    CALL_STORE_STATEALL.call(script, { address: 40, type: 8 } as any);
    expect(script.state).toHaveLength(1);
    expect(script.state[0].offset).toBe(48);
    expect(script.state[0].script.stack.stack).toEqual([]);
  });

  it('NOP is an unknown instruction', () => {
    expect(errorOf(() => CALL_NOP.call(scriptWith(), { type: 0 } as any))).toBe('UNKNOWN_INSTRUCTION');
  });
});
