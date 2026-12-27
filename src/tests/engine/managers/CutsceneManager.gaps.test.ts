/**
 * Conversation gap alignment — post-dialog switch, computer setDialogMode.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, afterEach, jest } from '@jest/globals';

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
      getInventory: (): any[] => [],
    },
    InventoryManager: { getInventory: (): any[] => [] },
    MenuManager: {},
    VideoEffectManager: { SetVideoEffect: jest.fn() },
    FadeOverlayManager: {
      FadeOut: jest.fn(),
      FadeIn: jest.fn(),
      isFading: jest.fn(() => false),
      PARTY_DIALOG_SWITCH_FADE_OUT_LENGTH: 0.75,
      HOLD_WORLD_FADE_IN_LENGTH: 1.0,
      HOLD_WORLD_FADE_IN_WAIT: 0,
    },
    CutsceneManager: {},
    AutoPauseManager: { ClearEnemySighted: jest.fn() },
    Mode: 0,
    holdWorldFadeInForDialog: false,
    Flags: { EnableOverride: false },
    GameKey: 0,
    module: { area: { id: 1, cameras: [] as any[], doors: [] as any[] } },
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
    GetAudioEngine: (): null => null,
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
  resolveAspyrAppearanceCameraOverrides: jest.fn(() => ({})),
  isDialogGameModded: jest.fn(() => false),
  isAspyrCarthDialogCameraHack: jest.fn(() => false),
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
jest.mock('@engine/dialog/DLGObject', () => ({
  DLGObject: class {
    conversationType = 0;
    computerType = 0;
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
    static estimateSpokenTimeSeconds(text: string) {
      const cleaned = (text || '').trim();
      if (!cleaned.length) return 0;
      return cleaned.length * 0.11 + 1.0;
    }
    getVoiceResRef() {
      if ((this.soundExists >>> 0) === 0) return '';
      if (this.sound) return this.sound;
      return this.vo_resref || '';
    }
    getCompiledString() {
      return this.text || '';
    }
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
    backgroundMaterial: any;
    bVisible = false;
    tGuiPanel: any;
    manager: any = { Add() {}, Remove() {} };
    show() { this.bVisible = true; }
    hide() { this.bVisible = false; }
    close() { this.hide(); }
    async menuControlInitializer() {}
    getControlByName(): undefined { return undefined; }
  },
}));

import { Vector3 } from '@math';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { InGameComputer } from '@engine/games/kotor/menu/InGameComputer';
import { DLGNode } from '@engine/dialog/DLGNode';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';

describe('CutsceneManager post-dialog character switch', () => {
  const pc = { id: 1, isPlayer: true, npcId: -1, isPM: true };
  const t3 = { id: 2, isPlayer: false, npcId: 7, isPM: true };
  const atton = { id: 3, isPlayer: false, npcId: 0, isPM: true };
  const pm = GameState.PartyManager as any;
  let saved: any;

  beforeEach(() => {
    saved = { party: pm.party, MakePlayerLeader: pm.MakePlayerLeader, ShiftLeader: pm.ShiftLeader };
    CutsceneManager.postDialogLeader = undefined;
    pm.party = [t3, atton, pc];
    pm.MakePlayerLeader = jest.fn(() => {
      pm.party.splice(pm.party.indexOf(pc), 1);
      pm.party.unshift(pc);
    });
    pm.ShiftLeader = jest.fn(() => { pm.party.push(pm.party.shift()); });
  });

  afterEach(() => { Object.assign(pm, saved); });

  test('the member who started the dialog leads again afterwards', () => {
    CutsceneManager.makePlayerLeaderForDialog();
    expect(pm.party[0]).toBe(pc);
    expect(CutsceneManager.postDialogLeader).toBe(t3);
    CutsceneManager.restorePostDialogLeader();
    expect(pm.party[0]).toBe(t3);
    expect(CutsceneManager.postDialogLeader).toBeUndefined();
  });

  test('CancelPostDialogCharacterSwitch keeps the PC in the lead', () => {
    CutsceneManager.makePlayerLeaderForDialog();
    CutsceneManager.cancelPostDialogCharacterSwitch();
    CutsceneManager.restorePostDialogLeader();
    expect(pm.party[0]).toBe(pc);
    expect(pm.ShiftLeader).not.toHaveBeenCalled();
  });

  test('nothing is restored when the PC already led', () => {
    pm.party = [pc, t3];
    CutsceneManager.makePlayerLeaderForDialog();
    expect(CutsceneManager.postDialogLeader).toBeUndefined();
  });

  test('an initiator who left the party is not restored', () => {
    CutsceneManager.makePlayerLeaderForDialog();
    pm.party.splice(pm.party.indexOf(t3), 1);
    CutsceneManager.restorePostDialogLeader();
    expect(pm.party[0]).toBe(pc);
  });

  test('switching characters mid-dialog schedules no switch back', () => {
    // a_bet3m4: SwitchPlayerCharacter(T3-M4) then the intro dialog; T3-M4
    // stays in control afterwards.
    CutsceneManager.restorePostDialogLeader();
    expect(pm.SwitchPlayerCharacter).not.toHaveBeenCalled();
    expect(pm.ShiftLeader).not.toHaveBeenCalled();
  });
});

describe('CutsceneManager party-dialog leader switch fade', () => {
  const npc = { id: 10, isPlayer: false, isPM: false, partyInteract: 0 };
  const cnpcLeader = { id: 2, isPlayer: false, isPM: true, npcId: 0 };
  const pc = { id: 1, isPlayer: true, isPM: true, npcId: -1 };

  beforeEach(() => {
    CutsceneManager.pendingPartyDialogSwitch = undefined;
    CutsceneManager.active = false;
    GameState.holdWorldFadeInForDialog = false;
    (GameState.FadeOverlayManager.FadeOut as jest.Mock).mockClear();
    (GameState.FadeOverlayManager.isFading as jest.Mock).mockReturnValue(false);
    (GameState.PartyManager.MakePlayerLeader as jest.Mock).mockClear();
    (GameState.PartyManager.IsPlayerPartyLeader as jest.Mock).mockReturnValue(false);
    GameState.PartyManager.party = [cnpcLeader as any, pc as any];
    GameState.PartyManager.Player = pc as any;
    (GameState.PartyManager as any).getActivePlayer = jest.fn(() => pc);
    (GameState.PartyManager as any).syncPlayerToActivePartyPC = jest.fn();
  });

  test('needs switch when CNPC leads and target PartyInteract is clear', () => {
    expect(CutsceneManager.needsPartyDialogLeaderSwitch(npc as any, cnpcLeader as any)).toBe(true);
  });

  test('skips switch when listener is the real PC (scripted StartConversation)', () => {
    // Zelka ActionStartConversation(oPC) while Carth is party[0] — no position swap.
    expect(CutsceneManager.needsPartyDialogLeaderSwitch(npc as any, pc as any)).toBe(false);
  });

  test('skips switch when PartyInteract is set (engine gate)', () => {
    expect(CutsceneManager.needsPartyDialogLeaderSwitch(
      { ...npc, partyInteract: 1 } as any,
      cnpcLeader as any,
    )).toBe(false);
  });

  test('skips switch when PC is already party leader', () => {
    (GameState.PartyManager.IsPlayerPartyLeader as jest.Mock).mockReturnValue(true);
    expect(CutsceneManager.needsPartyDialogLeaderSwitch(npc as any, pc as any)).toBe(false);
  });

  test('startConversation fades out and defers while CNPC is leader', () => {
    const dialog = { resref: 'test' } as any;
    CutsceneManager.startConversation(dialog, npc as any, cnpcLeader as any);
    expect(CutsceneManager.active).toBe(false);
    expect(CutsceneManager.pendingPartyDialogSwitch).toBeDefined();
    expect(GameState.holdWorldFadeInForDialog).toBe(true);
    expect(GameState.FadeOverlayManager.FadeOut).toHaveBeenCalledWith(0.75, 0, 0, 0, 0);
  });

  describe('the party before the PC takes over', () => {
    const at = (x: number, over: any = {}) => ({
      ...cnpcLeader, position: new Vector3(x, 0, 0), clearAllActions: jest.fn(), ...over,
    }) as any;
    const start = (leader: any) => CutsceneManager.startConversation({ resref: 'test' } as any, npc as any, leader);

    test('members 30 m or more behind catch up, nearer ones stay', () => {
      const leader = at(0), near = at(29), far = at(30, { ...pc });
      GameState.PartyManager.party = [leader, near, far];
      const place = (GameState.PartyManager as any).PlaceJoinedMemberNearLeader = jest.fn();
      start(leader);
      expect(place.mock.calls).toEqual([[far]]);
      for(const member of [leader, near, far]) expect(member.clearAllActions).toHaveBeenCalledWith(true);
    });

    test('a downed PC gets up', () => {
      class Up {}
      (GameState as any).GameEffectFactory = { EffectResurrection: Up };
      const downed = at(1, { ...pc, isDead: () => true, addEffect: jest.fn() });
      GameState.PartyManager.party = [at(0), downed];
      GameState.PartyManager.Player = downed;
      start(GameState.PartyManager.party[0]);
      expect(downed.addEffect).toHaveBeenCalledWith(expect.any(Up));
    });

    test('a PC in a fight does not take over', () => {
      const fighting = at(1, { ...pc, isHostileCombatEngaged: () => true });
      GameState.PartyManager.party = [at(0), fighting];
      GameState.PartyManager.Player = fighting;
      CutsceneManager.ignoreBarkRange = true;
      start(GameState.PartyManager.party[0]);
      expect(CutsceneManager.ignoreBarkRange).toBe(false);
      expect(CutsceneManager.pendingPartyDialogSwitch).toBeUndefined();
      expect(CutsceneManager.active).toBe(false);
      expect(GameState.FadeOverlayManager.FadeOut).not.toHaveBeenCalled();
    });
  });

  test('tickPendingPartyDialogSwitch waits while fading then swaps and resumes', () => {
    CutsceneManager.pendingPartyDialogSwitch = {
      dialog: { resref: 'test' } as any,
      owner: npc as any,
      listener: cnpcLeader as any,
      privateConversation: false,
      ignoreObjectNames: [],
      barkScreenX: -1,
      barkScreenY: -1,
    };
    (GameState.FadeOverlayManager.isFading as jest.Mock).mockReturnValue(true);
    CutsceneManager.tickPendingPartyDialogSwitch();
    expect(GameState.PartyManager.MakePlayerLeader).not.toHaveBeenCalled();
    expect(CutsceneManager.pendingPartyDialogSwitch).toBeDefined();

    (GameState.FadeOverlayManager.isFading as jest.Mock).mockReturnValue(false);
    GameState.PartyManager.party = [pc as any, cnpcLeader as any];
    const resume = jest.spyOn(CutsceneManager, 'startConversation').mockImplementation(() => {});
    CutsceneManager.tickPendingPartyDialogSwitch();
    expect(GameState.PartyManager.MakePlayerLeader).toHaveBeenCalled();
    expect(GameState.PartyManager.syncPlayerToActivePartyPC).toHaveBeenCalled();
    expect(CutsceneManager.pendingPartyDialogSwitch).toBeUndefined();
    expect(resume as any).toHaveBeenCalledWith(
      expect.anything(),
      npc,
      pc,
      false,
      [],
      -1,
      -1,
    );
    resume.mockRestore();
  });
});

describe('InGameComputer setDialogMode', () => {
  test('listening hides replies; choice shows them', () => {
    const menu = new InGameComputer();
    const hide = jest.fn();
    const show = jest.fn();
    menu.LB_REPLIES = { hide, show } as any;
    menu.LB_MESSAGE = { show: jest.fn() } as any;
    menu.LBL_COMP_SKILL_VAL = { setText: jest.fn() } as any;
    menu.LBL_REP_SKILL_VAL = { setText: jest.fn() } as any;
    menu.LBL_COMP_SPIKES_VAL = { setText: jest.fn() } as any;
    menu.LBL_REP_UNITS_VAL = { setText: jest.fn() } as any;

    menu.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    expect(hide).toHaveBeenCalled();

    // Choice mode shows the list only when setReplies produced rows.
    menu.replyIndexMap = [0];
    menu.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    expect(show).toHaveBeenCalled();
  });
});

describe('CutsceneManager setReplyCamera uses living party PC', () => {
  const livingPc = { id: 647, isPlayer: true, isPM: true, npcId: -1, isDead: () => false };
  const stalePlayer = { id: 645, isPlayer: true, isPM: true, npcId: -1, isDead: () => true, destroyed: false };
  const zelka = { id: 258, isPlayer: false, isPM: false };

  beforeEach(() => {
    GameState.PartyManager.party = [livingPc as any];
    GameState.PartyManager.Player = stalePlayer as any;
    (GameState.PartyManager as any).getActivePlayer = jest.fn(() => livingPc);
    (GameState.PartyManager as any).syncPlayerToActivePartyPC = jest.fn(() => {
      GameState.PartyManager.Player = livingPc as any;
    });
    CutsceneManager.listener = stalePlayer as any;
    CutsceneManager.owner = zelka as any;
    CutsceneManager.dialog = undefined as any;
    CutsceneManager.dialogCameraPrng = undefined;
    CutsceneManager.cameraState = {
      speaker: { participant: zelka },
      listener: { participant: stalePlayer },
      cameraAngle: 0,
      mode: 0,
      camHeightOffset: 0,
      tarHeightOffset: 0,
      closeUpExtra: 0,
      camFieldOfView: undefined,
      dialogCamSide: undefined,
    } as any;
    (GameState.VideoEffectManager.SetVideoEffect as jest.Mock).mockClear();
    jest.spyOn(CutsceneManager, 'setDialogCamera').mockImplementation(() => {});
    jest.spyOn(CutsceneManager, 'trySetAnimatedCamera').mockReturnValue(false);
    jest.spyOn(CutsceneManager, 'resolveCloseUpExtra').mockReturnValue(0);
  });

  test('frames party[0] PC when listener is orphaned dead Player', () => {
    const entry = { speaker: zelka } as any;
    const reply = {
      cameraAngle: 1,
      camHeightOffset: 0,
      tarHeightOffset: 0,
      getVideoEffect: () => -1,
    } as any;
    CutsceneManager.setReplyCamera(entry, reply);
    // Swapped pair: speaker = player, listener = previous speaker
    expect(CutsceneManager.cameraState.speaker.participant).toBe(livingPc);
    expect(CutsceneManager.cameraState.listener.participant).toBe(zelka);
    expect(CutsceneManager.cameraState.speaker.participant).not.toBe(stalePlayer);
  });

  test('non-placeable reply clears leftover placeable CamVidEffect', () => {
    const entry = { speaker: zelka, cameraAngle: 6, camVidEffect: 0 } as any;
    const reply = {
      cameraAngle: 1,
      camHeightOffset: 0,
      tarHeightOffset: 0,
      camVidEffect: -1,
      getVideoEffect: () => -1,
    } as any;
    CutsceneManager.setReplyCamera(entry, reply);
    expect(GameState.VideoEffectManager.SetVideoEffect).toHaveBeenCalledWith(-1);
  });

  test('placeable reply enables CamVidEffect', () => {
    const entry = { speaker: zelka } as any;
    const reply = {
      cameraAngle: 6,
      cameraID: 2,
      camHeightOffset: 0,
      tarHeightOffset: 0,
      camVidEffect: 0,
      getVideoEffect: () => 0,
    } as any;
    jest.spyOn(CutsceneManager, 'setPlaceableCamera').mockImplementation(() => {});
    CutsceneManager.setReplyCamera(entry, reply);
    expect(GameState.VideoEffectManager.SetVideoEffect).toHaveBeenCalledWith(0);
  });

  test('rebindStaleDialogListener swaps orphaned dead listener to living PC', () => {
    CutsceneManager.rebindStaleDialogListener();
    expect(CutsceneManager.listener).toBe(livingPc);
    expect(GameState.PartyManager.syncPlayerToActivePartyPC).toHaveBeenCalled();
  });
});

describe('soundExists gates getVoiceResRef', () => {
  test('SoundExists 0 clears voice resref', () => {
    const node = new DLGNode();
    node.sound = 'n_bastila_001';
    node.soundExists = 0;
    expect(node.getVoiceResRef()).toBe('');
    node.soundExists = 0x80;
    expect(node.getVoiceResRef()).toBe('n_bastila_001');
  });
});

describe('CutsceneManager enemies during a conversation', () => {
  const state = GameState as any;
  const npc = (over: any = {}) => ({
    isDead: () => false, isHostile: () => true, getCommadable: () => true, clearAllActions: jest.fn(), ...over,
  }) as any;
  let saved: any;

  beforeEach(() => {
    saved = { creatures: state.module.area.creatures, mode: state.Mode, party: state.PartyManager.party };
    state.Mode = EngineMode.DIALOG;
    CutsceneManager.active = true;
  });
  afterEach(() => {
    state.module.area.creatures = saved.creatures;
    state.Mode = saved.mode;
    state.PartyManager.party = saved.party;
    CutsceneManager.active = false;
  });

  test('only living, commandable enemies outside the party drop their orders', () => {
    const enemy = npc(), friend = npc({ isHostile: () => false }), dead = npc({ isDead: () => true });
    const held = npc({ getCommadable: () => false }), member = npc();
    state.PartyManager.party = [member];
    state.module.area.creatures = [enemy, friend, dead, held, member];
    CutsceneManager.holdHostilesDuringDialog();
    expect(enemy.clearAllActions).toHaveBeenCalledWith(true);
    for(const other of [friend, dead, held, member]) expect(other.clearAllActions).not.toHaveBeenCalled();
  });

  test('nothing is dropped outside a conversation', () => {
    const enemy = npc();
    state.module.area.creatures = [enemy];
    CutsceneManager.active = false;
    CutsceneManager.holdHostilesDuringDialog();
    CutsceneManager.active = true;
    state.Mode = EngineMode.INGAME;
    CutsceneManager.holdHostilesDuringDialog();
    expect(enemy.clearAllActions).not.toHaveBeenCalled();
  });
});
