/**
 * Vector arithmetic in the script VM. A vector is three floats on the stack,
 * x first and z on top; the result replaces both operands.
 *
 * The TSL swoop race crash script takes obstacle - swoop to tell a head-on
 * crash from a scrape along the side. A scrambled subtraction made every
 * scrape a head-on crash, so the swoop stuck to walls.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CALL_ADD, CALL_SUB, CALL_MUL, CALL_DIV } from '@engine/nwscript/nwscriptInstructionSet';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { NWScriptTypes } from '@core/enums/nwscript/NWScriptTypes';

function run(op: (this: any, i: any) => void, type: number, ...values: Array<number | [number, number, number]>){
  const stack = new NWScriptStack();
  stack.push(7, NWScriptDataType.INTEGER); // something below the operands
  for(const v of values){
    if(Array.isArray(v)){
      stack.push({ x: v[0], y: v[1], z: v[2] }, NWScriptDataType.VECTOR);
    }else{
      stack.push(v, NWScriptDataType.FLOAT);
    }
  }
  const script: any = { stack };
  op.call(script, { type });
  const out = stack.stack.map((e: any) => +(+e.value).toFixed(4));
  expect(stack.pointer).toBe(stack.stack.length * 4);
  return out;
}

describe('vector arithmetic', () => {
  it('subtracts the right vector from the left', () => {
    expect(run(CALL_SUB, NWScriptTypes.VV, [-15.08, 69.93, 108.94], [-11.89, 67.14, 113.34]))
      .toEqual([7, -3.19, 2.79, -4.4]);
  });

  it('adds two vectors', () => {
    expect(run(CALL_ADD, NWScriptTypes.VV, [1, 2, 3], [10, 20, 30])).toEqual([7, 11, 22, 33]);
  });

  it('scales a vector by a float on either side', () => {
    expect(run(CALL_MUL, NWScriptTypes.VF, [1, -2, 3], 0.5)).toEqual([7, 0.5, -1, 1.5]);
    expect(run(CALL_MUL, NWScriptTypes.FV, 0.5, [1, -2, 3])).toEqual([7, 0.5, -1, 1.5]);
  });

  it('divides a vector by a float', () => {
    expect(run(CALL_DIV, NWScriptTypes.VF, [2, -4, 6], 2)).toEqual([7, 1, -2, 3]);
  });
});
