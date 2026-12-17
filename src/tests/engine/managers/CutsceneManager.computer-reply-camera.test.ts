/**
 * Listing the replies of a computer screen keeps the entry's camera. On the
 * TSL 101PER medbay console, "MEDICAL STORAGE UNLOCKED" shows camera 7, but
 * aiming at the first reply's camera ("Access medical bay camera", 6) put the
 * medbay feed up in its place. Spoken conversations still frame the first reply.
 * @jest-environment node
 */
import { describe, expect, test, jest, beforeEach, afterEach } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    TwoDAManager: { datatables: new Map() },
    PartyManager: { party: [] as any[] },
    MenuManager: {},
    VideoEffectManager: { SetVideoEffect: jest.fn() },
    FadeOverlayManager: {
      FadeIn: jest.fn(),
      FadeOut: jest.fn(),
      HOLD_WORLD_FADE_IN_LENGTH: 1.0,
      HOLD_WORLD_FADE_IN_WAIT: 0,
    },
    Mode: 0,
    holdWorldFadeInForDialog: false,
  },
}));

jest.mock('@engine/runtime/EngineModeController', () => ({
  EngineModeController: {
    SetEngineMode: jest.fn(),
    RestoreEnginePlayMode: jest.fn(),
  },
}));

jest.mock('@engine/debug/GameDebuggerBridge', () => ({
  GameDebuggerBridge: {
    sendInspectorSnapshot: jest.fn(),
    attach: jest.fn(),
  },
}));



jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({
  AudioEngine: {
    GetAudioEngine: () => ({
      startDuckingMusicAndAmbientSounds: jest.fn(),
      stopDuckingMusicAndAmbientSounds: jest.fn(),
    }),
    GetSoundMode: () => 0,
    SetSoundMode: jest.fn(),
    ensureGameBusesAudible: jest.fn(),
  },
}));
jest.mock('@core/filesystem/ConfigClient', () => ({ ConfigClient: { get: jest.fn() } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({
  ResolutionManager: { addResolution: () => {} },
}));
jest.mock('@engine/managers/cutscene/dialog-camera', () => ({
  computeDialogCameraShot: jest.fn(),
  dlgAngleToShotType: jest.fn(),
  DIALOG_CAMERA_FOV: 55,
  ANIMATED_CAMERA_NEAR: 0.1,
  ANIMATED_CAMERA_FAR: 10000,
  getCameraAnimationName: jest.fn(() => 'none'),
  isLoopingDialogStuntAnimation: jest.fn((id: number) => (id | 0) > 0x577 && (id | 0) < 0x6c0),
  createDialogPseudoRandomState: jest.fn(),
  resolveEntryCameraAngle: jest.fn((a: number) => a),
  resolveReplyCameraAngle: jest.fn((a: number) => a),
  lookupDialogCloseUpExtra: jest.fn(),
  resolveAspyrAppearanceCameraOverrides: jest.fn(),
  isDialogGameModded: jest.fn(() => false),
  applyAspyrPlaceableCameraHack: jest.fn(),
}));
jest.mock('@engine/managers/cutscene/dialog-alien-vo', () => ({
  createDialogAlienVOPrngState: jest.fn(),
  advanceAlienVOTake: jest.fn(() => 1),
  DIALOG_ALIEN_VO_TAKES: [1, 1, 2, 3, 1, 2, 1, 2, 2, 3, 3, 3, 1, 3, 2, 1, 3, 2, 2],
}));
jest.mock('@engine/render/aurora-camera-orientation', () => ({
  auroraCameraLookOrientation: jest.fn(),
}));
jest.mock('@engine/dialog/DLGObject', () => ({ DLGObject: class {} }));
jest.mock('@engine/dialog/DLGNode', () => {
  class DLGNode {
    delay = 0xFFFFFFFF >>> 0;
    waitFlags = 0;
    text = '';
    sound = '';
    vo_resref = '';
    soundExists = 0x80;
    static DELAY_UNSET = 0xFFFFFFFF >>> 0;
    static WAIT_EXPLICIT_DELAY = 0x10;
    static estimateSpokenTimeSeconds(text: string) {
      const cleaned = (text || '').trim();
      if (!cleaned.length) return 0;
      return cleaned.length * 0.11 + 1.0;
    }
    getVoiceResRef() {
      if (this.sound) return this.sound;
      if (this.vo_resref) return this.vo_resref;
      return '';
    }
    getCompiledString() {
      return this.text || '';
    }
    applyAlienVOTake() {}
  }
  return { DLGNode };
});

import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameState } from '@engine/runtime/GameState';
import { DLGNode } from '@engine/dialog/DLGNode';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { EngineMode } from '@engine/enums/engine/EngineMode';

function reply(cameraID: number){
  return { cameraAngle: 6, cameraID, isContinueDialog: () => false, isEndDialog: () => false, runScripts: jest.fn() } as any;
}

describe('CutsceneManager.showReplies camera', () => {
  const G = GameState as any;
  const panel = () => ({ setReplies: jest.fn(), setDialogMode: jest.fn() });

  beforeEach(() => {
    G.Mode = EngineMode.DIALOG;
    G.MenuManager = { InGameComputer: panel(), InGameDialog: panel() };
  });

  afterEach(() => {
    G.Mode = 0;
    CutsceneManager.dialog = undefined as any;
    jest.restoreAllMocks();
  });

  function show(type: DLGConversationType){
    const replies = [reply(6), reply(7)];
    CutsceneManager.dialog = {
      getConversationType: () => type,
      getAvailableReplies: () => replies,
    } as any;
    const setReplyCamera = jest.spyOn(CutsceneManager, 'setReplyCamera').mockImplementation(() => {});
    const entry = { cameraAngle: 6, cameraID: 7 } as any;
    CutsceneManager.showReplies(entry);
    return { setReplyCamera, entry, replies };
  }

  test('a computer keeps the entry camera while its replies are listed', () => {
    const { setReplyCamera } = show(DLGConversationType.COMPUTER);
    expect(setReplyCamera).not.toHaveBeenCalled();
    expect(G.MenuManager.InGameComputer.setReplies).toHaveBeenCalled();
  });

  test('a conversation frames the first reply', () => {
    const { setReplyCamera, entry, replies } = show(DLGConversationType.CONVERSATION);
    expect(setReplyCamera).toHaveBeenCalledWith(entry, replies[0]);
  });
});

describe('CutsceneManager.showReplies listen pose', () => {
  const G = GameState as any;
  const panel = () => ({ setReplies: jest.fn(), setDialogMode: jest.fn() });

  beforeEach(() => {
    G.Mode = EngineMode.DIALOG;
    G.MenuManager = { InGameComputer: panel(), InGameDialog: panel() };
  });

  afterEach(() => {
    G.Mode = 0;
    CutsceneManager.dialog = undefined as any;
    jest.restoreAllMocks();
  });

  test('an injured owner and listener use the injured listen pose while replies are listed', () => {
    const creature = (injured: boolean) => ({ objectType: 1 << 3, isInjured: () => injured }) as any;
    const owner = creature(true);
    const listener = creature(false);
    CutsceneManager.dialog = {
      getConversationType: () => DLGConversationType.CONVERSATION,
      getAvailableReplies: () => [reply(6)],
    } as any;
    jest.spyOn(CutsceneManager, 'setReplyCamera').mockImplementation(() => {});
    jest.spyOn(CutsceneManager, 'getCurrentOwner').mockReturnValue(owner);
    jest.spyOn(CutsceneManager, 'getCurrentListener').mockReturnValue(listener);
    const play = jest.spyOn(CutsceneManager, 'playDialogCreatureAnimation').mockImplementation(() => {});
    CutsceneManager.showReplies({ cameraAngle: 6, cameraID: 7 } as any);
    expect(play).toHaveBeenCalledWith(owner, ModuleCreatureAnimState.LISTEN_INJURED);
    expect(play).toHaveBeenCalledWith(listener, ModuleCreatureAnimState.LISTEN);
  });
});
