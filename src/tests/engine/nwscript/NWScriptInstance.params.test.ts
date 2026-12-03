/**
 * Dialog nodes set Param1-5 / ParamStr and then run the script: run() must
 * keep them through its per-run reset (GetScriptParameter reads them).
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';

function makeInstance() {
  const inst = Object.create(NWScriptInstance.prototype) as NWScriptInstance;
  (inst as any).params = [0, 0, 0, 0, 0];
  (inst as any).paramString = '';
  (inst as any).setCaller = jest.fn();
  (inst as any).seekTo = jest.fn();
  (inst as any).runScript = jest.fn(function (this: any) {
    return { params: [...this.params], paramString: this.paramString };
  });
  return inst;
}

describe('NWScriptInstance.run script parameters', () => {
  test('parameters set before run are visible while the script runs', () => {
    const inst = makeInstance();
    inst.setScriptParam(1, 1);
    inst.setScriptParam(3, 7);
    inst.setScriptStringParam('kreia');
    const seen = inst.run(null, 0) as any;
    expect(seen.params).toEqual([1, 0, 7, 0, 0]);
    expect(seen.paramString).toBe('kreia');
  });

  test('a run with no parameters set sees zeros', () => {
    const seen = makeInstance().run(null, 0) as any;
    expect(seen.params).toEqual([0, 0, 0, 0, 0]);
    expect(seen.paramString).toBe('');
  });
});
