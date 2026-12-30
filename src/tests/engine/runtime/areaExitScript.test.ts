/**
 * Leaving for another module runs the area's OnExit script while the area is
 * still there; loading a save does not.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { Area } from '@engine/module/area/Area';
import { ScriptHook } from '@core/enums/module/ScriptHook';

describe('area OnExit', () => {
  const kept = { ...GameState } as any;
  afterEach(() => {
    jest.restoreAllMocks();
    for(const key of ['module', 'VideoManager', 'PartyManager', 'MenuManager', 'FadeOverlayManager', 'isLoadingSave', 'loadingModule']){
      (GameState as any)[key] = kept[key];
    }
  });

  async function leave(isLoadingSave: boolean){
    const order: string[] = [];
    const player = { id: 7 };
    const area: any = Object.create(Area.prototype);
    const script: any = { run: jest.fn((owner: unknown) => {
      expect(owner).toBe(area);
      expect(script.exitingObject).toBe(player);
      order.push('exit');
    }) };
    area.scripts = { [ScriptHook.AreaOnExit]: script };
    Object.assign(GameState as any, {
      module: { area },
      PartyManager: { party: [player], Player: player },
      MenuManager: { LoadScreen: { setLoadBackground: async () => {} }, ClearMenus: () => {} },
      FadeOverlayManager: { FadeOut: () => {} },
      VideoManager: { whenIdle: async () => {}, dropHeld: () => {} },
      isLoadingSave,
      loadingModule: false,
    });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(EngineModeController, 'SetEngineMode').mockImplementation((() => {}) as any);
    jest.spyOn(ModuleLoadCoordinator, 'UnloadModule').mockImplementation(() => {
      order.push('unload');
      throw new Error('far enough');
    });
    await expect(ModuleLoadCoordinator.LoadModule('danm14aa')).rejects.toThrow('far enough');
    return order;
  }

  it('runs on the area, with the player leaving, before anything is unloaded', async () => {
    expect(await leave(false)).toEqual(['exit', 'unload']);
  });

  it('does not run when a save is loaded', async () => {
    expect(await leave(true)).toEqual(['unload']);
  });
});
