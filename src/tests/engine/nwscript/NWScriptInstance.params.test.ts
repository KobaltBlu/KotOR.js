/**
 * Conversations set Param1-5 / ParamStr and then run a script. Both are shared by every script:
 * they stay as last set until a conversation sets them again.
 * @jest-environment node
 */
import { afterEach, describe, expect, test, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';

function makeInstance() {
  const inst = Object.create(NWScriptInstance.prototype) as NWScriptInstance;
  (inst as any).setCaller = jest.fn();
  (inst as any).seekTo = jest.fn();
  (inst as any).runScript = jest.fn(() => ({
    params: [...NWScriptInstance.params], paramString: NWScriptInstance.paramString,
  }));
  return inst;
}

describe('NWScriptInstance.run script parameters', () => {
  afterEach(() => {
    NWScriptInstance.params = [0, 0, 0, 0, 0];
    NWScriptInstance.paramString = '';
  });

  test('parameters set before run are visible while the script runs', () => {
    const inst = makeInstance();
    inst.setScriptParam(1, 1);
    inst.setScriptParam(3, 7);
    inst.setScriptStringParam('kreia');
    const seen = inst.run(null, 0) as any;
    expect(seen.params).toEqual([1, 0, 7, 0, 0]);
    expect(seen.paramString).toBe('kreia');
  });

  test('a later script that gets none of its own still sees them', () => {
    const inst = makeInstance();
    inst.setScriptParam(2, 5);
    inst.setScriptStringParam('atton');
    inst.run(null, 0);
    const seen = makeInstance().run(null, 0) as any;
    expect(seen.params).toEqual([0, 5, 0, 0, 0]);
    expect(seen.paramString).toBe('atton');
  });
});
