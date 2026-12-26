/**
 * Global numbers hold -128 to 127, as in both games.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GlobalVariableManager } from '@engine/managers/GlobalVariableManager';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';

const run = (id: number, ...args: any[]) => (NWScriptDefK1 as any).Actions[id].action.call({}, args);
const runTSL = (id: number, ...args: any[]) => (NWScriptDefK2 as any).Actions[id].action.call({}, args);

describe('global numbers', () => {
  beforeEach(() => {
    GameState.GlobalVariableManager = GlobalVariableManager as any;
    GlobalVariableManager.Globals.Number.set('test_num', { name: 'TEST_NUM', value: 0 } as any);
  });

  it.each([[127, 127], [128, -128], [200, -56], [256, 0], [-129, 127], [-5, -5]])('stores %i as %i', (given, kept) => {
    run(581, 'TEST_NUM', given);
    expect(run(580, 'TEST_NUM')).toBe(kept);
  });

  it('reads a saved byte above 127 as a negative number', () => {
    GlobalVariableManager.Globals.Number.get('test_num').value = 251;
    expect(run(580, 'TEST_NUM')).toBe(-5);
  });

  it('TSL increments and decrements stop at the ends of the range', () => {
    run(581, 'TEST_NUM', 120);
    runTSL(799, 'TEST_NUM', 20);
    expect(run(580, 'TEST_NUM')).toBe(127);
    runTSL(800, 'TEST_NUM', 7);
    expect(run(580, 'TEST_NUM')).toBe(120);
    run(581, 'TEST_NUM', -120);
    runTSL(800, 'TEST_NUM', 20);
    expect(run(580, 'TEST_NUM')).toBe(-128);
  });

  it('TSL leaves an unknown global alone', () => {
    expect(() => runTSL(799, 'NO_SUCH_GLOBAL', 1)).not.toThrow();
    expect(run(580, 'NO_SUCH_GLOBAL')).toBe(0);
  });
});
