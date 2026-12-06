/**
 * Dialog node scripts and conditionals run on the conversation owner, not the
 * line's speaker.
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    NWScript: { Load: jest.fn() },
    GameObjectManager: { GetObjectByTag: jest.fn() },
    PartyManager: { party: [] as any[] },
  },
}));
jest.mock('@engine/audio', () => ({ AudioEmitter: class {} }));
jest.mock('@core/resource/LIPObject', () => ({ LIPObject: class {} }));
jest.mock('@engine/world/DialogMessageEntry', () => ({ DialogMessageEntry: class {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));

import { DLGNode } from '@engine/dialog/DLGNode';

function fakeScript(result = 1){
  return {
    setScriptParam: jest.fn(),
    setScriptStringParam: jest.fn(),
    run: jest.fn((_caller: any, _n: number) => result),
  };
}

describe('DLGNode script caller', () => {
  const owner = { tag: 'dan14ab_mand01' };
  const victim = { tag: 'dan14_victim' };

  function node(){
    const n = new DLGNode({ owner } as any);
    n.speaker = victim as any;
    return n;
  }

  test('entry scripts run on the owner when another object speaks', () => {
    const n = node();
    const s1 = fakeScript(), s2 = fakeScript();
    n.script = s1 as any;
    n.script2 = s2 as any;
    n.runScripts();
    expect(s1.run.mock.calls[0][0]).toBe(owner);
    expect(s2.run.mock.calls[0][0]).toBe(owner);
  });

  test('conditionals run on the owner', () => {
    const n = node();
    const a1 = fakeScript(), a2 = fakeScript();
    n.isActive = a1 as any;
    n.isActive2 = a2 as any;
    n.runActiveScript1();
    n.runActiveScript2();
    expect(a1.run.mock.calls[0][0]).toBe(owner);
    expect(a2.run.mock.calls[0][0]).toBe(owner);
  });

  test('falls back to the speaker when the dialog has no owner', () => {
    const n = new DLGNode({ owner: undefined } as any);
    n.speaker = victim as any;
    expect(n.scriptCaller()).toBe(victim);
  });
});
