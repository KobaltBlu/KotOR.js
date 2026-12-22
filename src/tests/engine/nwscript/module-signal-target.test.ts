/**
 * Module event scripts run as the module in the game; here the area stands in
 * as their caller. TSL 104per's a_mod_load signals OBJECT_SELF with
 * EventUserDefined to start the plasma vent cycle in a_mod_user_def; routed to
 * the area, the vents never fired.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';
import { isModuleSignalTarget, moduleLocalTarget } from '@engine/nwscript/module-signal';

const mod = { tag: 'module' };
const area = { tag: 'area' };
const creature = { tag: 'npc' };

describe('isModuleSignalTarget', () => {
  it('is the module when GetModule() is the target', () => {
    expect(isModuleSignalTarget({ moduleSelf: false, caller: creature as any }, mod, mod)).toBe(true);
  });

  it('is the module when a module script signals OBJECT_SELF', () => {
    expect(isModuleSignalTarget({ moduleSelf: true, caller: area as any }, area, mod)).toBe(true);
  });

  it('is the area when an area script signals OBJECT_SELF', () => {
    expect(isModuleSignalTarget({ moduleSelf: false, caller: area as any }, area, mod)).toBe(false);
  });

  it('is not the module when a module script signals another object', () => {
    expect(isModuleSignalTarget({ moduleSelf: true, caller: area as any }, creature, mod)).toBe(false);
  });

  it('is never the module with no module loaded', () => {
    expect(isModuleSignalTarget({ moduleSelf: true, caller: area as any }, area, undefined)).toBe(false);
  });
});

describe('moduleLocalTarget', () => {
  it('is the module when a module script reads its own locals through OBJECT_SELF', () => {
    expect(moduleLocalTarget({ moduleSelf: true, caller: area as any }, area, mod)).toBe(mod);
  });

  it('stays the area for area scripts', () => {
    expect(moduleLocalTarget({ moduleSelf: false, caller: area as any }, area, mod)).toBe(area);
  });

  it('leaves other targets alone', () => {
    expect(moduleLocalTarget({ moduleSelf: true, caller: area as any }, creature, mod)).toBe(creature);
  });

  it('keeps OBJECT_SELF with no module loaded', () => {
    expect(moduleLocalTarget({ moduleSelf: true, caller: area as any }, area, undefined)).toBe(area);
  });

  it('keeps module and area once-flags apart (manm26aa OnModLoad / OnEnter)', () => {
    const store = () => { const b = new Map<number, boolean>(); return { getLocalBoolean: (i: number) => !!b.get(i), setLocalBoolean: (i: number, v: boolean) => { b.set(i, v); } }; };
    const m = store(); const a = store();
    // OnModLoad: once-flag 9 on OBJECT_SELF
    moduleLocalTarget({ moduleSelf: true, caller: a as any }, a, m).setLocalBoolean(9, true);
    // Area OnEnter: its own once-flag 9 is still clear
    expect(moduleLocalTarget({ moduleSelf: false, caller: a as any }, a, m).getLocalBoolean(9)).toBe(false);
    expect(m.getLocalBoolean(9)).toBe(true);
  });
});

describe('module script wiring', () => {
  const read = (...p: string[]) => fs.readFileSync(srcPath(...p), 'utf8');

  it('marks module event scripts', () => {
    const body = read('engine', 'module', 'Module.ts').match(/async initScripts\(\)\{[\s\S]*?\n  \}/)?.[0] ?? '';
    expect(body).toMatch(/script\.moduleSelf = true;/);
  });

  it('keeps the mark on DelayCommand / ActionDoCommand clones', () => {
    // STORE_STATE and STORE_STATEALL both build their deferred copy here.
    const body = read('engine', 'nwscript', 'NWScriptInstructionSet.ts').match(/function storeDeferredState\([\s\S]*?(?=export const |$)/)?.[0] ?? '';
    expect(body).toMatch(/state\.script\.moduleSelf = script\.moduleSelf;/);
  });

  it('SignalEvent routes through isModuleSignalTarget', () => {
    const body = read('engine', 'nwscript', 'NWScriptDefK1.ts').match(/name: "SignalEvent"[\s\S]*?\n  \},/)?.[0] ?? '';
    expect(body).toMatch(/isModuleSignalTarget\(this, target, mod\)/);
  });

  it('local boolean / number functions route through moduleLocalTarget', () => {
    const src = read('engine', 'nwscript', 'NWScriptDefK1.ts');
    for(const name of ['GetLocalBoolean', 'SetLocalBoolean', 'GetLocalNumber', 'SetLocalNumber']){
      const start = src.indexOf('name: "' + name + '"');
      const body = start < 0 ? '' : src.slice(start, src.indexOf('\n  },', start));
      expect(body).toMatch(/moduleLocalTarget\(this, args\[0\], GameState\.module\)/);
    }
  });
});
