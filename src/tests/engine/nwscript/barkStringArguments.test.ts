/**
 * TSL's BarkString is compiled with two arguments (object, string) or four
 * (plus the bark's left and top). It takes only what the call passed, so the
 * script's own variables stay where they were.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined } } }));

import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { CALL_ACTION } from '@engine/nwscript/nwscriptInstructionSet';
import { NWScriptStack } from '@engine/nwscript/NWScriptStack';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';

const { OBJECT, INTEGER, VOID } = NWScriptDataType;

function call(passed: number[], argCount: number){
  const action = jest.fn();
  const stack = new NWScriptStack();
  stack.push(77, INTEGER); // a local variable of the script
  // Arguments go on the stack last-first.
  for(let i = passed.length - 1; i >= 0; i--){
    stack.push(passed[i], i === 0 ? OBJECT : INTEGER);
  }
  const actionDefinition = { name: 'BarkString', type: VOID, args: [OBJECT, INTEGER, INTEGER, INTEGER], defaults: [null, null, -1, -1], action };
  CALL_ACTION.call({ stack, running: true } as any, { actionDefinition, argCount } as any);
  return { args: action.mock.calls[0][0] as any[], left: stack.stack.map((cell: any) => cell.value) };
}

describe('a command with optional arguments', () => {
  it('takes two when the call passed two', () => {
    const { args, left } = call([1, 127828], 2);
    expect(args.slice(1)).toEqual([127828, -1, -1]);
    expect(left).toEqual([77]);
  });

  it('takes all four when the call passed four', () => {
    const { args, left } = call([1, 113783, 300, 40], 4);
    expect(args.slice(1)).toEqual([113783, 300, 40]);
    expect(left).toEqual([77]);
  });
});

describe('TSL BarkString', () => {
  it('has four arguments, the last two optional', () => {
    const source = fs.readFileSync(srcPath('engine/nwscript/NWScriptDefK2.ts'), 'utf8');
    const entry = source.slice(source.indexOf("name: 'BarkString'")).slice(0, 420);
    expect(entry).toMatch(/args: \[ NWScriptDataType\.OBJECT(, NWScriptDataType\.INTEGER){3} \]/);
    expect(entry).toContain('defaults: [null, null, -1, -1]');
  });
});
