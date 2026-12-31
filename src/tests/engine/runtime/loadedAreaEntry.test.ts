/**
 * Scripts ask whether an area was entered by loading a save so they don't
 * replay an arrival. Only the area's enter script is told so, and a pause does
 * not outlast the module it was made in.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Area } from '@engine/module/area/Area';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { ModulePlayEntrySequence } from '@engine/runtime/ModulePlayEntrySequence';
import { AutoPauseManager } from '@engine/managers/AutoPauseManager';
import { EngineState } from '@engine/enums/engine';
import { ScriptHook } from '@core/enums/module/ScriptHook';

const loadedFromSave = () => (NWScriptDefK1.Actions as any)[251].action.call({}, []);

describe('entering an area', () => {
  let seen: number[];
  let area: any;

  beforeEach(() => {
    seen = [];
    area = Object.assign(Object.create(Area.prototype), {
      enteredFromSave: false,
      scripts: { [ScriptHook.AreaOnEnter]: { run: () => { seen.push(loadedFromSave()); } } },
      initAreaObjects: async () => { area.runOnEnterScripts(); },
      primePostLoadReveal: () => {},
    });
    Object.assign(GameState as any, { PartyManager: { party: [{}] }, module: { area }, isLoadingSave: false });
  });
  afterEach(() => { (GameState as any).module = undefined; });

  const enter = () => ModulePlayEntrySequence.run({ movies: false, gpuWarm: false, fade: false });

  it('tells the enter script when the area comes from a save, and nothing after it', async () => {
    GameState.isLoadingSave = true;
    await enter();
    expect(seen).toEqual([1]);
    expect(loadedFromSave()).toBe(0);
    area.runOnEnterScripts();
    expect(seen).toEqual([1, 0]);
  });

  it('says no when the party walks in', async () => {
    await enter();
    expect(seen).toEqual([0]);
  });

  it('lets the host change who is there once they have spawned, before anything runs', async () => {
    const order: string[] = [];
    area.initAreaObjects = async () => { order.push('spawned'); };
    const module: any = { area };
    Object.defineProperty(module, 'readyToProcessEvents', { set: () => { order.push('running'); } });
    (GameState as any).module = module;
    await ModulePlayEntrySequence.run({ movies: false, gpuWarm: false, fade: false, populated: () => { order.push('populated'); } });
    expect(order).toEqual(['spawned', 'populated', 'running']);
  });

  it('names the party leader as the one who entered', () => {
    const leader = {}, player = {};
    (GameState as any).PartyManager = { party: [leader], getFirstPC: () => player };
    area.runOnEnterScripts();
    expect(area.scripts[ScriptHook.AreaOnEnter].enteringObject).toBe(leader);
  });

  it('names the player in a minigame area, where no party stands', () => {
    const player = {};
    (GameState as any).PartyManager = { party: [], getFirstPC: () => player };
    area.runOnEnterScripts();
    expect(area.scripts[ScriptHook.AreaOnEnter].enteringObject).toBe(player);
  });

  it('ends even when the enter script fails', () => {
    area.enteredFromSave = true;
    area.scripts[ScriptHook.AreaOnEnter].run = () => { throw new Error('bad script'); };
    expect(() => area.runOnEnterScripts()).toThrow('bad script');
    expect(loadedFromSave()).toBe(0);
  });
});

describe('leaving a module while paused', () => {
  const names = [
    'GameOverManager', 'MenuManager', 'GameObjectManager', 'FadeOverlayManager',
    'windManager', 'grassManager', 'CursorManager', 'CutsceneManager',
  ] as const;

  it('the next module starts running', () => {
    const stub = () => new Proxy({}, { get: () => () => {}, set: () => true });
    for(const name of names) (GameState as any)[name] = stub();
    (GameState as any).scene = { visible: true };
    (GameState as any).AutoPauseManager = AutoPauseManager;
    jest.spyOn(AutoPauseManager, 'Unpause');
    GameState.State = EngineState.PAUSED;
    AutoPauseManager.AutoPaused = true;
    // The rest of the unload needs the audio hardware.
    try{ ModuleLoadCoordinator.UnloadModule(); }catch(e){ /* no audio here */ }
    expect(GameState.State).toBe(EngineState.RUNNING);
    expect(AutoPauseManager.AutoPaused).toBe(false);
  });
});
