/**
 * What listens to script commands hears each one with its answer, and changes nothing.
 * @jest-environment node
 */
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { nwscriptActions, nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';
import { comparedDistance } from '@engine/combat-sim/comparedDistance';
import { NWScript } from '@engine/nwscript/NWScript';
import { scriptCommands } from '@engine/nwscript/scriptCommands';

const printed: unknown[] = [];

function run(source: string) {
  const parser = nwscriptHeaderParser('k1');
  parser.parseScript(source);
  expect(parser.errors).toEqual([]);
  const ncs = new NWScriptCompiler(parser.program as any, {}).compile() as Uint8Array;
  const actions = nwscriptActions('k1');
  const replaced = (name: string, action: (args: any[]) => unknown) => {
    const [id, own] = Object.entries(actions).find(([, each]) => each.name === name)!;
    return [id, { ...own, action(args: any[]) { return action(args); } }];
  };
  const actionsMap = {
    ...actions,
    ...Object.fromEntries([
      replaced('PrintInteger', ([value]) => { printed.push(value); }),
      replaced('GetDistanceToObject', () => 3),
    ]),
  };
  printed.length = 0;
  new NWScript(ncs, { actionsMap }).newInstance().run(null, 0);
  return [...printed];
}

afterEach(() => { scriptCommands.listener = null; });

describe('scriptCommands.listener', () => {
  const source = 'void main() { int n = StringToInt("4"); PrintInteger(n + 1); }';

  test('hears every command in order, with its arguments and answer', () => {
    const heard: unknown[] = [];
    scriptCommands.listener = (script, instruction, args, value, refused) => {
      heard.push([script.nwscript.actionsMap[instruction.action].name, args, value, refused]);
    };
    run(source);
    expect(heard).toEqual([['StringToInt', ['4'], 4, false], ['PrintInteger', [5], undefined, false]]);
  });

  test('a script does the same with and without one', () => {
    const alone = run(source);
    scriptCommands.listener = jest.fn();
    expect(run(source)).toEqual(alone);
  });
});

describe('comparedDistance', () => {
  /** What the distance in `test` is held against. */
  function limit(test: string, before = '') {
    let found: number | undefined;
    scriptCommands.listener = (script, instruction) => {
      if (script.nwscript.actionsMap[instruction.action].name === 'GetDistanceToObject') found = comparedDistance(instruction, script.stack);
    };
    run(`float REACH = 4.5; void main() { ${before} if (${test}) PrintInteger(1); }`);
    return found;
  }

  test.each([
    ['a number', 'GetDistanceToObject(OBJECT_SELF) <= 6.0', '', 6],
    ['a variable of the whole script', 'GetDistanceToObject(OBJECT_SELF) > REACH', '', 4.5],
    ['a variable of the function', 'GetDistanceToObject(OBJECT_SELF) < f', 'float f = 7.5; int n = 1;', 7.5],
    ['a number before it', '8.0 >= GetDistanceToObject(OBJECT_SELF)', '', 8],
  ])('reads %s', (_, test, before, expected) => {
    expect(limit(test, before)).toBeCloseTo(expected);
  });

  test('says nothing when the script does something else with it', () => {
    expect(limit('GetDistanceToObject(OBJECT_SELF) * 2.0 < 5.0')).toBeUndefined();
  });
});
