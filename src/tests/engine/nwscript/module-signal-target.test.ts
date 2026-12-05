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
import { isModuleSignalTarget } from '@engine/nwscript/module-signal';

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

describe('module script wiring', () => {
  const read = (...p: string[]) => fs.readFileSync(srcPath(...p), 'utf8');

  it('marks module event scripts', () => {
    const body = read('engine', 'module', 'Module.ts').match(/async initScripts\(\)\{[\s\S]*?\n  \}/)?.[0] ?? '';
    expect(body).toMatch(/script\.moduleSelf = true;/);
  });

  it('keeps the mark on DelayCommand / ActionDoCommand clones', () => {
    const body = read('engine', 'nwscript', 'NWScriptInstructionSet.ts').match(/export const CALL_STORE_STATE = [\s\S]*?(?=export const |$)/)?.[0] ?? '';
    expect(body).toMatch(/state\.script\.moduleSelf = this\.moduleSelf;/);
  });

  it('SignalEvent routes through isModuleSignalTarget', () => {
    const body = read('engine', 'nwscript', 'NWScriptDefK1.ts').match(/name: "SignalEvent"[\s\S]*?\n  \},/)?.[0] ?? '';
    expect(body).toMatch(/isModuleSignalTarget\(this, target, mod\)/);
  });
});
