/**
 * Reading a loaded script again puts the new version into use everywhere it is attached.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { debugMode: false, Debugger: {}, module: { eventQueue: [] as any[] } },
}));
jest.mock('@engine/nwscript/NWScriptDefK1', () => ({ NWScriptDefK1: { Actions: {} } }));
jest.mock('@engine/nwscript/NWScriptDefK2', () => ({ NWScriptDefK2: { Actions: {} } }));
const files = new Map<string, Uint8Array>();
jest.mock('@engine/loaders', () => ({
  ResourceLoader: { loadCachedResource: (_type: number, name: string) => files.get(name) },
}));

import { NWScript } from '@engine/nwscript/NWScript';

/** A script that answers no for 0 and yes for anything else. */
function returning(n: number){
  const body = [0x04, 0x03, 0, 0, 0, n, 0x20, 0x00];
  return new Uint8Array([...'NCS V1.0'].map((c) => c.charCodeAt(0)).concat(0x42, 0, 0, 0, 13 + body.length, body));
}

function load(name: string, bytes: Uint8Array){
  const script = new NWScript(bytes, { actionsMap: {} });
  script.name = name;
  NWScript.scripts.set(name, script);
  return script;
}

describe('NWScript.Refresh', () => {
  afterEach(() => { NWScript.scripts.clear(); files.clear(); });

  it('gives the new version to what already has the script and to what gets it later', () => {
    const script = load('boss_hb', returning(0));
    const attached = script.newInstance();
    expect(attached.runScript()).toBe(0);

    files.set('boss_hb', returning(1));
    NWScript.Refresh('boss_hb');

    expect(attached.runScript()).toBe(1);
    expect(script.newInstance().runScript()).toBe(1);
  });

  it('lets a script waiting for its delay finish with the old version', () => {
    const script = load('boss_hb', returning(1));
    const waiting = script.newInstance();
    waiting.isStoreState = true;
    const old = waiting.instructions;

    files.set('boss_hb', returning(2));
    NWScript.Refresh('boss_hb');

    expect(waiting.instructions).toBe(old);
  });

  it('leaves everything alone when the script is not loaded or its file is gone', () => {
    const attached = load('boss_hb', returning(1)).newInstance();
    NWScript.Refresh('other');
    NWScript.Refresh('boss_hb');
    expect(attached.runScript()).toBe(1);
    expect(NWScript.scripts.has('other')).toBe(false);
  });
});
