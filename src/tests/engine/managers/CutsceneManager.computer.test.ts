/**
 * Computer dialog parity — ComputerType, setType, updateSkills, CamVidEffect.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';

const comptypesRows: Record<number, any> = {
  0: { __rowlabel: 0, ComputerBackground: '1600x1200comp0' },
  1: { __rowlabel: 1, ComputerBackground: '1600x1200comp1' },
};

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: {
      datatables: new Map([
        ['comptypes', {
          RowCount: 2,
          getByID: (id: number) => comptypesRows[id],
          rows: comptypesRows,
        }],
      ]),
    },
    PartyManager: {
      getCurrentPlayer: jest.fn(() => null),
      party: [] as any[],
    },
    InventoryManager: { getInventory: (): any[] => [] },
    MenuManager: {},
    VideoEffectManager: { SetVideoEffect: jest.fn() },
    FadeOverlayManager: {},
    CutsceneManager: {},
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
      return '';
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

import { InGameComputer } from '@engine/games/kotor/menu/InGameComputer';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { DLGCameraAngle } from '@core/enums/dialog/DLGCameraAngle';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { GameState } from '@engine/runtime/GameState';

describe('InGameComputer.setType (K1 SetType)', () => {
  let menu: InGameComputer;

  beforeEach(() => {
    menu = new InGameComputer();
    menu.LBL_COMP_SKILL_VAL = { setText: jest.fn() } as any;
    menu.LBL_REP_SKILL_VAL = { setText: jest.fn() } as any;
    menu.LBL_COMP_SPIKES_VAL = { setText: jest.fn() } as any;
    menu.LBL_REP_UNITS_VAL = { setText: jest.fn() } as any;
  });

  test('picks ComputerBackground from comptypes row', () => {
    menu.setType(1);
    expect(menu.background).toBe('1600x1200comp1');
    expect(menu.computerType).toBe(1);
  });

  test('out-of-range ComputerType clamps to row 0', () => {
    menu.setType(99);
    expect(menu.background).toBe('1600x1200comp0');
  });
});

describe('InGameComputer.updateSkills (UpdateSkills)', () => {
  test('writes skill ranks and spike/part stack totals', () => {
    const menu = new InGameComputer();
    const setComp = jest.fn();
    const setRep = jest.fn();
    const setSpikes = jest.fn();
    const setParts = jest.fn();
    menu.LBL_COMP_SKILL_VAL = { setText: setComp } as any;
    menu.LBL_REP_SKILL_VAL = { setText: setRep } as any;
    menu.LBL_COMP_SPIKES_VAL = { setText: setSpikes } as any;
    menu.LBL_REP_UNITS_VAL = { setText: setParts } as any;

    (GameState as any).PartyManager.party = [{
      getSkillRank: (skill: number) => (skill === 0 ? 12 : skill === 5 ? 7 : 0),
    }];
    (GameState as any).InventoryManager.getInventory = () => [
      { getTag: () => 'k_computer_spike', getStackSize: () => 3 },
      { getTag: () => 'k_repair_part', getStackSize: () => 5 },
      { getTag: () => 'k_computer_spike', getStackSize: () => 2 },
    ];

    menu.updateSkills();
    expect(setComp).toHaveBeenCalledWith('12');
    expect(setRep).toHaveBeenCalledWith('7');
    expect(setSpikes).toHaveBeenCalledWith('5');
    expect(setParts).toHaveBeenCalledWith('5');
  });
});

describe('InGameComputer.setReplies (SetReplies)', () => {
  const reply = (text: string) => ({ getCompiledString: () => text }) as any;
  let menu: InGameComputer;
  let listbox: { setItems: jest.Mock; show: jest.Mock; hide: jest.Mock };

  beforeEach(() => {
    menu = new InGameComputer();
    listbox = { setItems: jest.fn(), show: jest.fn(), hide: jest.fn() };
    menu.LB_REPLIES = listbox as any;
    menu.LB_MESSAGE = { show: jest.fn() } as any;
    menu.updateSkills = jest.fn();
  });

  test('lone empty end reply shows no rows and hides the list', () => {
    menu.setReplies([reply('')]);
    expect(listbox.setItems).toHaveBeenCalledWith([]);
    expect(listbox.hide).toHaveBeenCalled();
    expect(listbox.show).not.toHaveBeenCalled();
    expect(menu.replyIndexMap).toEqual([]);
  });

  test('empty replies are skipped but rows keep original numbers and indices', () => {
    menu.setReplies([reply('Option A'), reply(''), reply('Option C')]);
    expect(listbox.setItems).toHaveBeenCalledWith(['1. Option A', '3. Option C']);
    expect(listbox.show).toHaveBeenCalled();
    expect(menu.replyIndexMap).toEqual([0, 2]);
  });

  test('waiting-for-choice mode keeps an empty list hidden', () => {
    menu.setReplies([reply('')]);
    listbox.show.mockClear();
    menu.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    expect(listbox.show).not.toHaveBeenCalled();
    expect(listbox.hide).toHaveBeenCalled();
  });
});

describe('CutsceneManager computer CamVidEffect helpers', () => {
  test('resolveComputerCamVidEffect maps -1→0 and -2→disable', () => {
    const placeable = {
      cameraAngle: DLGCameraAngle.ANGLE_PLACEABLE_CAMERA,
      camVidEffect: -1,
    } as any;
    expect(CutsceneManager.resolveComputerCamVidEffect(placeable)).toBe(0);

    placeable.camVidEffect = -2;
    expect(CutsceneManager.resolveComputerCamVidEffect(placeable)).toBe(-1);

    placeable.camVidEffect = 3;
    expect(CutsceneManager.resolveComputerCamVidEffect(placeable)).toBe(3);
  });

  test('isComputerLiveFeedVisible hides for -2 and 10', () => {
    expect(CutsceneManager.isComputerLiveFeedVisible(-1)).toBe(true);
    expect(CutsceneManager.isComputerLiveFeedVisible(0)).toBe(true);
    expect(CutsceneManager.isComputerLiveFeedVisible(-2)).toBe(false);
    expect(CutsceneManager.isComputerLiveFeedVisible(10)).toBe(false);
  });
});

describe('DLGObject ComputerType field', () => {
  test('defaults to 0', async () => {
    const { DLGObject } = await import('@engine/dialog/DLGObject');
    const dlg = new DLGObject();
    expect(dlg.computerType).toBe(0);
  });
});

describe('computer live feed', () => {
  const MM = GameState.MenuManager as any;
  let cam: any;
  let computer: any;

  beforeEach(() => {
    MM.activeMenus = [];
    computer = { visible: false, isVisible() { return this.visible; }, show: jest.fn(function(this: any){ this.visible = true; }) };
    // Opening the live feed hides the menu under it; closing shows it again.
    cam = {
      visible: false,
      isVisible() { return this.visible; },
      open: jest.fn(function(this: any){ computer.visible = false; this.visible = true; MM.activeMenus.push(this); }),
      close: jest.fn(function(this: any){ this.visible = false; MM.activeMenus.splice(MM.activeMenus.indexOf(this), 1); computer.visible = true; }),
      hide: jest.fn(function(this: any){ this.visible = false; }),
    };
    MM.InGameComputer = computer;
    MM.InGameComputerCam = cam;
    CutsceneManager.computerCameraPanel = false;
  });

  test('an angle-6 node opens the live feed as an input menu in place of the computer panel', () => {
    CutsceneManager.computerCameraPanel = true;
    CutsceneManager.syncComputerPanels(true);
    CutsceneManager.syncComputerPanels(true);
    expect(cam.open).toHaveBeenCalledTimes(1);
    expect(MM.activeMenus).toContain(cam);
    expect(computer.visible).toBe(false);
  });

  test('the next other entry takes the live feed down and shows the computer panel', () => {
    CutsceneManager.computerCameraPanel = true;
    CutsceneManager.syncComputerPanels(true);
    CutsceneManager.computerCameraPanel = false;
    CutsceneManager.syncComputerPanels(true);
    expect(cam.close).toHaveBeenCalledTimes(1);
    expect(MM.activeMenus).not.toContain(cam);
    expect(computer.visible).toBe(true);
  });

  test('Enter skips a line being spoken, and on the computer panel picks the highlighted reply', () => {
    const skip = jest.spyOn(CutsceneManager, 'playerSkipEntry').mockImplementation(() => undefined);
    const accept = jest.fn();
    MM.InGameComputer = { acceptHighlightedReply: accept };
    CutsceneManager.active = true;
    CutsceneManager.dialog = { getConversationType: () => 1 } as any;

    CutsceneManager.isListening = true;
    CutsceneManager.playerAccept();
    expect(skip).toHaveBeenCalledTimes(1);
    expect(accept).not.toHaveBeenCalled();

    CutsceneManager.isListening = false;
    CutsceneManager.state = ConversationState.WAITING_FOR_PC_CHOICE;
    CutsceneManager.playerAccept();
    expect(accept).toHaveBeenCalledTimes(1);
    skip.mockRestore();
  });

  test('Enter on the live feed while the PC chooses returns to the interface without picking a reply', () => {
    const accept = jest.fn();
    MM.InGameComputer = Object.assign(computer, { acceptHighlightedReply: accept });
    CutsceneManager.active = true;
    CutsceneManager.dialog = { getConversationType: () => 1 } as any;
    CutsceneManager.isListening = false;
    CutsceneManager.state = ConversationState.WAITING_FOR_PC_CHOICE;
    CutsceneManager.computerCameraPanel = true;
    CutsceneManager.syncComputerPanels(true);

    CutsceneManager.playerAccept();
    expect(CutsceneManager.computerCameraPanel).toBe(false);
    expect(MM.activeMenus).not.toContain(cam);
    expect(computer.visible).toBe(true);
    expect(accept).not.toHaveBeenCalled();
  });
});

describe('InGameComputer.acceptHighlightedReply', () => {
  test('picks the highlighted row, else the first, by its original reply index', () => {
    const select = jest.fn();
    (GameState as any).CutsceneManager = { selectReplyAtIndex: select };
    const menu = new InGameComputer();
    const rows = [{}, {}];
    menu.LB_REPLIES = { children: rows, selectedItem: undefined } as any;
    menu.replyIndexMap = [0, 2];

    menu.acceptHighlightedReply();
    expect(select).toHaveBeenLastCalledWith(0);

    (menu.LB_REPLIES as any).selectedItem = rows[1];
    menu.acceptHighlightedReply();
    expect(select).toHaveBeenLastCalledWith(2);
  });
});
