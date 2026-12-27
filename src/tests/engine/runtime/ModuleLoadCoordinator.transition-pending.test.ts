/**
 * @jest-environment node
 *
 * A door or trigger area transition sets TransPending, fades for 0.5s, then
 * clears TransPending before the module changes. Keeping it set through the
 * load left the transition panel over the load screen and made the stall save
 * store TransPending=1, so a revisited area never showed its transition panel.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const order: string[] = [];
const area: any = {
  transPending: 0,
  setTransitionPending(on: boolean){
    this.transPending = on ? 1 : 0;
    order.push('pending=' + this.transPending);
  },
};

const mockGameState: any = {
  loadingModule: false,
  areaTransitionPending: false,
  module: { area },
  FadeOverlayManager: { AREA_TRANSITION_FADE_LENGTH: 0.5, FadeOut: jest.fn() },
};

jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/audio", () => ({ AudioEngine: {}, AudioEmitter: class {} }));
jest.mock("@engine/managers", () => ({ EventManager: { FireEvent: jest.fn() } }));
jest.mock("@engine/loaders", () => ({ ResourceLoader: {}, TextureLoader: {} }));
jest.mock("@engine/save/SaveGame", () => ({ SaveGame: {} }));
jest.mock("@engine/movement/areaTransitionBmp", () => ({ consumeAreaTransitionLoadBackground: jest.fn() }));
jest.mock("@engine/save/ModuleSaveTable", () => ({ ModuleSaveTable: {} }));
jest.mock("@engine/runtime/postLoadRevealFade", () => ({ planPostLoadRevealFade: jest.fn() }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: {} }));
jest.mock("@engine/runtime/ModulePlayEntrySequence", () => ({ ModulePlayEntrySequence: {} }));
jest.mock("@engine/render/MotionBlurController", () => ({ MotionBlurController: {} }));
jest.mock("@engine/render/gpu/GpuAreaView", () => ({ GpuAreaView: {} }));
jest.mock("@engine/render/worldMatrix", () => ({ flushWorldMatrices: jest.fn() }));
jest.mock("@engine/runtime/GameLoop", () => ({ GameLoop: {} }));

import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";

describe("LoadModuleWithAreaTransitionFade TransPending", () => {
  let loadSpy: any;

  beforeEach(() => {
    jest.useFakeTimers();
    order.length = 0;
    area.transPending = 0;
    mockGameState.loadingModule = false;
    mockGameState.areaTransitionPending = false;
    loadSpy = jest.spyOn(ModuleLoadCoordinator, 'LoadModule').mockImplementation(async () => {
      order.push('load(pending=' + area.transPending + ')');
    });
  });

  afterEach(() => {
    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it("is set during the fade", () => {
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade('tar_m02ab', 'wp');
    expect(area.transPending).toBe(1);
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it("stays when whoever is leaving goes down during the fade", () => {
    const FadeIn = mockGameState.FadeOverlayManager.FadeIn = jest.fn();
    const leaver: any = { objectType: GameObjectType.Creature, isDead: () => false, down: false, getDeadTemp(){ return this.down; } };
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade('tar_m02ab', 'wp', leaver);
    leaver.down = true;
    jest.advanceTimersByTime(500);
    expect(loadSpy).not.toHaveBeenCalled();
    expect(area.transPending).toBe(0);
    expect(FadeIn).toHaveBeenCalledWith(0);
    leaver.down = false;
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade('tar_m02ab', 'wp', leaver);
    jest.advanceTimersByTime(500);
    expect(loadSpy).toHaveBeenCalledWith('tar_m02ab', 'wp');
  });

  it("is cleared before the module load starts", () => {
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade('tar_m02ab', 'wp');
    jest.advanceTimersByTime(500);
    expect(loadSpy).toHaveBeenCalledWith('tar_m02ab', 'wp');
    expect(order).toEqual(['pending=1', 'pending=0', 'load(pending=0)']);
  });
});
