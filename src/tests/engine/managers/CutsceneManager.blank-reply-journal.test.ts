/**
 * A blank reply is chosen for the player. It can still carry a quest step or
 * plot XP (on Korriban, Thalia May's group turning on you), and that counts
 * just as it does for a reply the player picks, before the reply's scripts run.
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
jest.mock('@engine/managers/cutscene/dialogCamera', () => ({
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
jest.mock('@engine/managers/cutscene/dialogAlienVo', () => ({
  createDialogAlienVOPrngState: jest.fn(),
  advanceAlienVOTake: jest.fn(() => 1),
  DIALOG_ALIEN_VO_TAKES: [1, 1, 2, 3, 1, 2, 1, 2, 2, 3, 3, 3, 1, 3, 2, 1, 3, 2, 2],
}));
jest.mock('@engine/render/auroraCameraOrientation', () => ({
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
import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { EngineMode } from '@engine/enums/engine/EngineMode';

describe('CutsceneManager.showReplies blank replies', () => {
  const G = GameState as any;
  let calls: string[];

  function reply(name: string, kind: 'continue' | 'end' | 'spoken'){
    return {
      cameraAngle: 6, cameraID: 1, entries: [] as any[],
      isContinueDialog: () => kind == 'continue',
      isEndDialog: () => kind == 'end',
      updateJournal: () => calls.push(`journal ${name}`),
      runScripts: () => calls.push(`scripts ${name}`),
    };
  }

  function show(replies: any[], next?: any){
    CutsceneManager.dialog = {
      getConversationType: () => DLGConversationType.CONVERSATION,
      getAvailableReplies: () => replies,
    } as any;
    jest.spyOn(CutsceneManager, 'setReplyCamera').mockImplementation(() => {});
    jest.spyOn(CutsceneManager, 'getNextEntry').mockReturnValue(next);
    jest.spyOn(CutsceneManager, 'showEntry').mockImplementation(() => { calls.push('next entry'); });
    jest.spyOn(CutsceneManager, 'endConversation').mockImplementation(() => { calls.push('end'); });
    CutsceneManager.showReplies({ cameraAngle: 6, cameraID: 7 } as any);
  }

  beforeEach(() => {
    calls = [];
    G.Mode = EngineMode.DIALOG;
    const panel = () => ({ setReplies: jest.fn(), setDialogMode: jest.fn() });
    G.MenuManager = { InGameComputer: panel(), InGameDialog: panel() };
  });

  afterEach(() => {
    G.Mode = 0;
    CutsceneManager.dialog = undefined as any;
    jest.restoreAllMocks();
  });

  test('one that ends the conversation records its quest step first', () => {
    show([reply('a', 'end')]);
    expect(calls).toEqual(['journal a', 'scripts a', 'end']);
  });

  test('one that carries the conversation on records its quest step first', () => {
    show([reply('a', 'continue')], {});
    expect(calls).toEqual(['journal a', 'scripts a', 'next entry']);
  });

  test('only the reply taken is recorded when several are blank', () => {
    show([reply('a', 'continue'), reply('b', 'continue')], {});
    expect(calls).toEqual(['journal a', 'scripts a', 'next entry']);
  });

  test('replies the player still has to pick record nothing yet', () => {
    show([reply('a', 'spoken'), reply('b', 'spoken')]);
    expect(calls).toEqual([]);
  });
});
