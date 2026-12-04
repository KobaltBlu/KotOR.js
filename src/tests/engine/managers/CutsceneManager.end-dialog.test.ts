/**
 * CutsceneManager fires creature ScriptEndDialogu on conversation end.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    PartyManager: {
      getCurrentPlayer: jest.fn(() => null),
      party: [{ id: 1, isPlayer: true, npcId: -1, isPM: true }],
      Player: { id: 1, isPlayer: true, npcId: -1, isPM: true },
      ControlledNPC: -1,
      SwitchPlayerCharacter: jest.fn(),
      MakePlayerLeader: jest.fn(),
      IsPlayerPartyLeader: jest.fn(() => true),
      getInventory: () => [],
    },
    InventoryManager: { getInventory: () => [] },
    MenuManager: {
      InGameDialog: { close: jest.fn() },
      InGameComputer: { close: jest.fn() },
      InGameComputerCam: { hide: jest.fn() },
    },
    VideoEffectManager: { SetVideoEffect: jest.fn() },
    FadeOverlayManager: {
      FadeOut: jest.fn(),
      FadeIn: jest.fn(),
      FadeInFromCutscene: jest.fn(),
      isFading: jest.fn(() => false),
      PARTY_DIALOG_SWITCH_FADE_OUT_LENGTH: 0.75,
      HOLD_WORLD_FADE_IN_LENGTH: 1.0,
      HOLD_WORLD_FADE_IN_WAIT: 0,
    },
    CutsceneManager: {},

    Mode: 0,
    holdWorldFadeInForDialog: false,
    Flags: { EnableOverride: false },
    GameKey: 0,
    module: { area: { id: 1, cameras: [], doors: [] } },
    camera: {},
    currentCamera: {},
    camera_dialog: {
      position: { copy() {} },
      quaternion: { copy() {} },
      up: { set() {} },
      rotation: { setFromQuaternion() {} },
      updateProjectionMatrix() {},
      fov: 55,
    },
    raycaster: { set() {}, far: 0 },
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
      bgmTimer: 0,
      stopDuckingMusicAndAmbientSounds: jest.fn(),
    }),
    GetSoundMode: () => 0,
    SetSoundMode: jest.fn(),
    ensureGameBusesAudible: jest.fn(),
  },
}));
jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class {
    isLooping = false;
    setVolume() { return this; }
    setMaxDistance() {}
    load() { return Promise.resolve(); }
    playSound() { return Promise.resolve(); }
    stop() {}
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
  isLoopingDialogStuntAnimation: jest.fn(() => false),
  createDialogPseudoRandomState: jest.fn(),
  resolveEntryCameraAngle: jest.fn((a: number) => a),
  resolveReplyCameraAngle: jest.fn((a: number) => a),
  lookupDialogCloseUpExtra: jest.fn(),
  resolveAspyrAppearanceCameraOverrides: jest.fn(() => ({})),
  isDialogGameModded: jest.fn(() => false),
  isAspyrCarthDialogCameraHack: jest.fn(() => false),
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
jest.mock('@engine/dialog/DLGObject', () => ({
  DLGObject: class {
    conversationType = 0;
    computerType = 0;
    scripts: any = {};
    stuntActors = new Map();
    releaseStuntActors() {}
    getConversationType() { return 0; }
  },
}));
jest.mock('@engine/dialog/DLGNode', () => {
  class DLGNode {
    delay = 0xFFFFFFFF >>> 0;
    waitFlags = 0;
    text = '';
    sound = '';
    vo_resref = '';
    soundExists = 0x80;
    cameraAngle = 0;
    camVidEffect = -1;
    static DELAY_UNSET = 0xFFFFFFFF >>> 0;
    static WAIT_EXPLICIT_DELAY = 0x10;
    static estimateSpokenTimeSeconds() { return 0; }
    getVoiceResRef() { return ''; }
    getCompiledString() { return ''; }
    applyAlienVOTake() {}
  }
  return { DLGNode };
});
jest.mock('@engine/loaders', () => ({
  TextureLoader: { tpcLoader: { fetch: jest.fn(() => Promise.resolve(null)) } },
}));
jest.mock('@engine/gui', () => ({
  GameMenu: class {
    background = '';
    bVisible = false;
    manager: any = { Add() {}, Remove() {} };
    show() { this.bVisible = true; }
    hide() { this.bVisible = false; }
    close() { this.hide(); }
    async menuControlInitializer() {}
    getControlByName() { return undefined; }
  },
}));

import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';

describe('CutsceneManager ScriptEndDialogu', () => {
  beforeEach(() => {
    CutsceneManager.active = true;
    CutsceneManager.paused = false;
    CutsceneManager.ended = false;
    CutsceneManager.cutsceneMode = CutsceneMode.DIALOG;
    CutsceneManager.dialogAnimParticipants = [];
    CutsceneManager.postDialogLeader = undefined;
    CutsceneManager.pendingPartyDialogSwitch = undefined;
    CutsceneManager.state = ConversationState.ENTRY_LIST;
    (CutsceneManager as any).audioEmitter = { stop: jest.fn() };
    CutsceneManager.clearPendingDialog = jest.fn();
    CutsceneManager.clearParticipantRetry = jest.fn();
    CutsceneManager.showEquippedItemsAfterDialog = jest.fn();
  });

  test('endConversation runs onEndDialog on owner and listener', () => {
    const ownerEnd = jest.fn();
    const listenerEnd = jest.fn();
    const owner = { id: 10, onEndDialog: ownerEnd };
    const listener = { id: 1, onEndDialog: listenerEnd };
    CutsceneManager.owner = owner as any;
    CutsceneManager.listener = listener as any;
    CutsceneManager.dialog = {
      conversationType: 0,
      scripts: {},
      stuntActors: new Map(),
      releaseStuntActors: jest.fn(),
      getConversationType: () => 0,
      animatedCamera: undefined,
    } as any;

    CutsceneManager.endConversation(false);

    expect(ownerEnd).toHaveBeenCalled();
    expect(listenerEnd).toHaveBeenCalled();
    expect(CutsceneManager.ended).toBe(true);
    expect(CutsceneManager.active).toBe(false);
  });

  test('endConversation runs onEndDialog for dialogAnimParticipants', () => {
    const participantEnd = jest.fn();
    const owner = { id: 10, onEndDialog: jest.fn() };
    const participant = { id: 20, onEndDialog: participantEnd };
    CutsceneManager.owner = owner as any;
    CutsceneManager.listener = owner as any;
    CutsceneManager.dialogAnimParticipants = [participant as any];
    CutsceneManager.dialog = {
      conversationType: 0,
      scripts: {},
      stuntActors: new Map(),
      releaseStuntActors: jest.fn(),
      getConversationType: () => 0,
    } as any;

    CutsceneManager.endConversation(false);

    expect(participantEnd).toHaveBeenCalled();
  });
});

describe('CutsceneManager dialog end idle', () => {
  beforeEach(() => {
    CutsceneManager.active = true;
    CutsceneManager.ended = false;
    CutsceneManager.cutsceneMode = CutsceneMode.DIALOG;
    CutsceneManager.dialogAnimParticipants = [];
    CutsceneManager.postDialogLeader = undefined;
    CutsceneManager.pendingPartyDialogSwitch = undefined;
    (CutsceneManager as any).audioEmitter = { stop: jest.fn() };
    CutsceneManager.clearPendingDialog = jest.fn();
    CutsceneManager.clearParticipantRetry = jest.fn();
    CutsceneManager.showEquippedItemsAfterDialog = jest.fn();
    CutsceneManager.dialog = {
      scripts: {},
      stuntActors: new Map(),
      releaseStuntActors: jest.fn(),
      getConversationType: () => 0,
    } as any;
  });

  function makeCreature(id: number, anim: number, opts: { dead?: boolean } = {}): any {
    const creature: any = {
      id,
      objectType: GameObjectType.GameObject | GameObjectType.Creature,
      animationState: { index: anim },
      dialogAnimation: { name: 'cut' },
      isDead: () => !!opts.dead,
      isDebilitated: () => false,
      onEndDialog: jest.fn(),
    };
    creature.setAnimationState = jest.fn((s: number) => { creature.animationState.index = s; });
    return creature;
  }

  test('speaker, listener and animated participants return to the default idle', () => {
    const speaker = makeCreature(10, ModuleCreatureAnimState.TALK_NORMAL);
    const listener = makeCreature(1, ModuleCreatureAnimState.LISTEN);
    const extra = makeCreature(20, ModuleCreatureAnimState.TALK_NORMAL);
    CutsceneManager.owner = speaker;
    CutsceneManager.listener = listener;
    CutsceneManager.dialogAnimParticipants = [extra];

    CutsceneManager.endConversation(false);

    for(const c of [speaker, listener, extra]){
      expect(c.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.PAUSE);
      expect(c.dialogAnimation).toBeNull();
    }
  });

  test('a creature already idle is left alone', () => {
    const idle = makeCreature(10, ModuleCreatureAnimState.PAUSE);
    CutsceneManager.owner = idle;
    CutsceneManager.listener = idle;

    CutsceneManager.endConversation(false);

    expect(idle.setAnimationState).not.toHaveBeenCalled();
  });

  test('a dead participant keeps its pose', () => {
    const owner = makeCreature(10, ModuleCreatureAnimState.TALK_NORMAL);
    const corpse = makeCreature(20, ModuleCreatureAnimState.DEAD, { dead: true });
    CutsceneManager.owner = owner;
    CutsceneManager.listener = owner;
    CutsceneManager.dialogAnimParticipants = [corpse];

    CutsceneManager.endConversation(false);

    expect(corpse.setAnimationState).not.toHaveBeenCalled();
  });

  test('a bark leaves animations alone', () => {
    const owner = makeCreature(10, ModuleCreatureAnimState.TALK_NORMAL);
    CutsceneManager.owner = owner;
    CutsceneManager.listener = owner;
    CutsceneManager.cutsceneMode = CutsceneMode.BARK;

    CutsceneManager.endConversation(false);

    expect(owner.setAnimationState).not.toHaveBeenCalled();
  });
});
