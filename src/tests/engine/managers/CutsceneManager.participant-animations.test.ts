/**
 * CutsceneManager AnimList playback: StuntList participants and OWNER/PLAYER
 * resolve the same way in normal dialogs and animated cutscenes.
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
  getCameraAnimationName: jest.fn((id: number) => `cut${String(id - 1200 + 1).padStart(3, "0")}`),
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

import { GameObjectType } from '@core/enums/module/GameObjectType';

function makeCreature(tag: string) {
  return {
    objectType: GameObjectType.Creature,
    tag,
    model: {},
    setCutsceneMode: jest.fn(),
    dialogPlayOdysseyAnimation: jest.fn(),
    dialogPlayAnimation: jest.fn(),
    animationConstantToAnimation: jest.fn(() => ({})),
    setAnimationState: jest.fn(),
    dialogWorldSpaceHold: false,
  };
}

function entryWith(participant: string, animation: number): DLGNode {
  const entry = new DLGNode() as any;
  entry.animations = [{ participant, animation }];
  return entry;
}

describe('CutsceneManager.playParticipantAnimations', () => {
  const getUp = { name: 'CUT002' };
  let owner: ReturnType<typeof makeCreature>;
  let player: ReturnType<typeof makeCreature>;

  beforeEach(() => {
    owner = makeCreature('KreiaStuntman');
    player = makeCreature('player');
    (GameState as any).PartyManager.party = [player];
    (GameState as any).GameObjectManager = { GetObjectByTag: jest.fn(() => undefined) };
    (CutsceneManager as any).owner = owner;
    (CutsceneManager as any).dialogAnimParticipants = [];
    (CutsceneManager as any).dialogNonDependantNames = new Set();
    (CutsceneManager as any).dialog = {
      owner,
      stuntActors: new Map([['owner', { participant: 'OWNER', gameObject: owner, animations: [getUp] }]]),
    };
  });

  afterEach(() => {
    (CutsceneManager as any).dialog = undefined;
    (CutsceneManager as any).owner = undefined;
    (CutsceneManager as any).cutsceneMode = undefined;
  });

  test('normal dialog plays the OWNER stunt CUT clip (101kreia get up)', () => {
    (CutsceneManager as any).cutsceneMode = CutsceneMode.DIALOG;
    (CutsceneManager as any).currentEntry = { speaker: undefined, listener: undefined };
    CutsceneManager.setEntryAnimations(entryWith('owner', 1201));
    expect(owner.dialogPlayOdysseyAnimation).toHaveBeenCalledWith(getUp, 1201);
  });

  test('animated cutscene plays the same stunt clip', () => {
    CutsceneManager.setAnimatedEntryAnimations(entryWith('OWNER', 1201));
    expect(owner.dialogPlayOdysseyAnimation).toHaveBeenCalledWith(getUp, 1201);
  });

  test('PLAYER resolves to the party leader rather than a tag lookup', () => {
    (CutsceneManager as any).dialog.stuntActors = new Map();
    CutsceneManager.setAnimatedEntryAnimations(entryWith('PLAYER', 10038));
    expect(player.setAnimationState).toHaveBeenCalledWith(10038);
    expect((GameState as any).GameObjectManager.GetObjectByTag).not.toHaveBeenCalled();
  });
});

/**
 * Taris apartment wake-up: the PC's stunt clip CUT002W keys cutscenedummy at
 * the apartment's world coordinates. Listen doesn't key that node, so playing
 * the default listen on the next line drew the PC far off screen.
 */
describe('CutsceneManager world-space clip hold', () => {
  let owner: ReturnType<typeof makeCreature>;
  let player: ReturnType<typeof makeCreature>;

  beforeEach(() => {
    owner = makeCreature('carth');
    player = makeCreature('player');
    (GameState as any).PartyManager.party = [player];
    (GameState as any).GameObjectManager = { GetObjectByTag: jest.fn(() => undefined) };
    (CutsceneManager as any).owner = owner;
    (CutsceneManager as any).dialogAnimParticipants = [];
    (CutsceneManager as any).dialogNonDependantNames = new Set();
    (CutsceneManager as any).dialog = { owner, stuntActors: new Map() };
    (CutsceneManager as any).cutsceneMode = CutsceneMode.DIALOG;
    (CutsceneManager as any).currentEntry = { speaker: owner, listener: player };
  });

  afterEach(() => {
    (CutsceneManager as any).dialog = undefined;
    (CutsceneManager as any).owner = undefined;
    (CutsceneManager as any).cutsceneMode = undefined;
  });

  test('a listener holding a world-space clip skips the default listen', () => {
    player.dialogWorldSpaceHold = true;
    const entry = new DLGNode() as any;
    entry.animations = [];
    CutsceneManager.setEntryAnimations(entry);
    expect(player.setAnimationState).not.toHaveBeenCalled();
    expect(owner.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.TALK_NORMAL);
    expect(player.dialogWorldSpaceHold).toBe(true);
  });

  test('listing the replies does not play listen on a held creature', () => {
    player.dialogWorldSpaceHold = true;
    CutsceneManager.playDialogCreatureAnimation(player as any, ModuleCreatureAnimState.LISTEN);
    expect(player.setAnimationState).not.toHaveBeenCalled();
    expect(player.dialogWorldSpaceHold).toBe(true);
  });

  test('an AnimList animation for the held creature releases it and plays', () => {
    player.dialogWorldSpaceHold = true;
    CutsceneManager.setEntryAnimations(entryWith('PLAYER', 10038));
    expect(player.dialogWorldSpaceHold).toBe(false);
    expect(player.setAnimationState).toHaveBeenCalledWith(10038);
  });

  test('ending the conversation releases the hold', () => {
    player.dialogWorldSpaceHold = true;
    (player as any).isDead = () => true;
    CutsceneManager.resetDialogIdleAnimations([player as any]);
    expect(player.dialogWorldSpaceHold).toBe(false);
  });
});
