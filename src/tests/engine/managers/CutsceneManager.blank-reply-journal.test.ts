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
    static WAIT_CAMERA = 0x1;
    static WAIT_VOICE = 0x2;
    static WAIT_ANIM = 0x4;
    static WAIT_FADE = 0x8;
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
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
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

  describe('fade and wait', () => {
    let fadeDone: boolean;

    const blank = (over: any) => ({
      ...reply('a', 'continue'),
      waitFlags: 0, delay: 0xFFFFFFFF, fade: { type: 0 },
      processFadeOverlay: () => calls.push('fade'),
      ...over,
    });

    beforeEach(() => {
      fadeDone = false;
      G.FadeOverlayManager.isFadeDone = () => fadeDone;
    });

    afterEach(() => {
      CutsceneManager.cutsceneMode = CutsceneMode.DIALOG;
      CutsceneManager.clearPendingDialog();
    });

    test('a fade alone starts and does not hold the next line', () => {
      show([blank({ fade: { type: 4 } })], {});
      expect(calls).toEqual(['fade', 'journal a', 'scripts a', 'next entry']);
    });

    test('waiting for the fade holds only the next line', () => {
      show([blank({ fade: { type: 4 }, waitFlags: 8 })], {});
      expect(calls).toEqual(['fade', 'journal a', 'scripts a']);
      CutsceneManager.tickReplyWait(1);
      expect(calls).not.toContain('next entry');
      fadeDone = true;
      CutsceneManager.tickReplyWait(0.1);
      CutsceneManager.tickReplyWait(0.1);
      expect(calls.filter((c) => c == 'next entry')).toHaveLength(1);
    });

    test('the delay counts only when the reply waits for sound', () => {
      show([blank({ delay: 2 })], {});
      expect(calls).toContain('next entry');
      calls = [];
      show([blank({ delay: 2, waitFlags: 2 })], {});
      CutsceneManager.tickReplyWait(1.5);
      expect(calls).not.toContain('next entry');
      CutsceneManager.tickReplyWait(0.6);
      expect(calls).toContain('next entry');
    });

    test('an animated cutscene does not wait for the fade', () => {
      CutsceneManager.cutsceneMode = CutsceneMode.ANIMATED;
      show([blank({ fade: { type: 4 }, waitFlags: 8 })], {});
      expect(calls).toContain('next entry');
    });
  });
});

describe('a reply the player picks', () => {
  const G = GameState as any;
  const row = (fireforget: string) => ({ fireforget, dialog: '1' });
  let actor: any;

  function pick(animation: number, next?: any){
    const reply = {
      animations: [{ participant: 'PLAYER', animation }], entries: [], fade: { type: 4 },
      processFadeOverlay: jest.fn(), getCompiledString: () => 'I must insist.',
      updateJournal: () => {}, runScripts: () => {},
    } as any;
    jest.spyOn(CutsceneManager, 'getNextEntry').mockReturnValue(next);
    CutsceneManager.onReplySelect(reply);
    return reply;
  }

  beforeEach(() => {
    actor = { animationConstantToAnimation: (id: number) => ({ id }), dialogPlayAnimation: jest.fn() };
    G.MenuManager = { InGameDialog: { setDialogMode: jest.fn() } };
    G.TwoDAManager.datatables.set('dialoganimations', { getByID: (id: number) => id == 126 ? row('1') : row('0') });
    CutsceneManager.active = true;
    CutsceneManager.dialog = { getConversationType: () => DLGConversationType.CONVERSATION } as any;
    jest.spyOn(CutsceneManager, 'resolveDialogParticipantObject').mockReturnValue(actor);
    jest.spyOn(CutsceneManager, 'showEntry').mockImplementation(() => {});
  });

  afterEach(() => {
    G.TwoDAManager.datatables.clear();
    CutsceneManager.active = false;
    CutsceneManager.dialog = undefined as any;
    jest.restoreAllMocks();
  });

  test('plays a gesture that runs once over the next line, without the fade', () => {
    const reply = pick(10126, { animations: [] });
    expect(actor.dialogPlayAnimation).toHaveBeenCalledWith({ id: 10126 });
    expect(reply.processFadeOverlay).not.toHaveBeenCalled();
  });

  test('shows no looping gesture, and none the next line replaces', () => {
    pick(10040, { animations: [] });
    pick(10126, { animations: [{ participant: 'PLAYER', animation: 10040 }] });
    expect(actor.dialogPlayAnimation).not.toHaveBeenCalled();
  });
});
