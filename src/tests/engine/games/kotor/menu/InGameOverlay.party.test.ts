/**
 * The party portraits and the pause, solo and stealth buttons of the HUD.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { EngineState } from '@engine/enums/engine/EngineState';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';
import { InGameOverlay as TSL_InGameOverlay } from '@engine/games/tsl/menu/InGameOverlay';

const gs = GameState as any;

const control = (left = 0, top = 0, width = 16, height = 16) => ({
  extent: { left, top, width, height },
  widget: { position: { x: left + width / 2, y: -(top + height / 2) } },
  shown: false,
  value: 0,
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  setPulsingAlpha: jest.fn(),
  getFillTextureName: () => 'uparrow',
  setValue(value: boolean){ this.value = value ? 1 : 0; },
});

const member = (over: any = {}) => ({
  effectIconList: [], isDead: () => false, canLevelUp: () => false, isDebilitated: () => false, ...over,
});

describe('party HUD', () => {
  let hud: any;
  let controls: Record<string, any>;
  let drawn: any[];

  beforeEach(() => {
    gs.module = { area: { miniGame: undefined } };
    gs.SOLOMODE = false;
    gs.State = EngineState.RUNNING;
    drawn = [];
    controls = {
      LBL_CHAR1: control(6, 536, 57, 57), LBL_CMBTEFCTINC1: control(8, 559), LBL_CMBTEFCTRED1: control(46, 559),
      LBL_CHAR3: control(80, 562, 31, 31), LBL_CMBTEFCTINC3: control(81, 575, 8, 8), LBL_CMBTEFCTRED3: control(103, 575, 8, 8),
      TB_PAUSE: control(), TB_SOLO: control(), TB_STEALTH: control(),
    };
    for(const n of [1, 2, 3]){
      for(const name of ['LBL_LEVELUP', 'LBL_LVLUPBG', 'LBL_DEBILATATED']) controls[name + n] = control();
    }
    hud = new InGameOverlay();
    Object.assign(hud, controls, {
      mobileHud: { originalRect: (name: string) => controls[name]?.extent },
      tGuiPanel: { widget: { add: (node: any) => drawn.push(node) } },
      getControlByName: (name: string) => controls[name],
    });
  });

  const arrows = () => drawn.filter((node) => node.visible).map((node) => [node.position.x, node.position.y]);

  it('marks the portrait of the member who can level up, over any debilitating effect', () => {
    hud.markPartyMember(2, member({ canLevelUp: () => true, isDebilitated: () => true }));
    expect([controls.LBL_LEVELUP3.shown, controls.LBL_LVLUPBG3.shown, controls.LBL_DEBILATATED3.shown]).toEqual([true, true, false]);
    expect(controls.LBL_LEVELUP2.shown).toBe(false);

    hud.markPartyMember(2, member({ isDebilitated: () => true }));
    expect([controls.LBL_LEVELUP3.shown, controls.LBL_LVLUPBG3.shown, controls.LBL_DEBILATATED3.shown]).toEqual([false, false, true]);
  });

  it('draws an arrow for each good and bad effect, and none for an icon that is neither', () => {
    hud.markPartyMember(0, member({ effectIconList: [{ good: true }, { good: true }, { good: false }, { good: undefined }] }));
    // Good at 18 and 28 down from the portrait's top, bad at 23.
    expect(arrows()).toEqual([[16, -562], [16, -572], [54, -567]]);

    hud.markPartyMember(0, member({ effectIconList: [{ good: true }] }));
    expect(arrows()).toEqual([[16, -567]]);
  });

  it('draws no arrows on a marked portrait', () => {
    const effectIconList = [{ good: true }, { good: false }];
    hud.markPartyMember(0, member({ effectIconList }));
    expect(arrows()).toHaveLength(2);
    for(const mark of ['isDead', 'canLevelUp', 'isDebilitated']){
      hud.markPartyMember(0, member({ effectIconList, [mark]: () => true }));
      expect(arrows()).toHaveLength(0);
    }
  });

  it('keeps the buttons in step with the game', () => {
    const pc = { stealthMode: false, isStealthCapable: () => false };
    gs.PartyManager = { party: [pc], getCurrentPlayer: () => pc };
    hud.syncToggleButtons();
    expect([controls.TB_PAUSE.shown, controls.TB_SOLO.shown, controls.TB_STEALTH.shown]).toEqual([true, false, false]);

    pc.isStealthCapable = () => true;
    pc.stealthMode = true;
    gs.PartyManager.party = [pc, {}];
    gs.SOLOMODE = true;
    gs.State = EngineState.PAUSED;
    hud.syncToggleButtons();
    expect([controls.TB_SOLO.shown, controls.TB_STEALTH.shown]).toEqual([true, true]);
    expect([controls.TB_PAUSE.value, controls.TB_SOLO.value, controls.TB_STEALTH.value]).toEqual([1, 1, 1]);

    pc.stealthMode = false;
    gs.State = EngineState.RUNNING;
    hud.syncToggleButtons();
    expect([controls.TB_PAUSE.value, controls.TB_SOLO.value, controls.TB_STEALTH.value]).toEqual([0, 1, 0]);
  });

  it('opens the character sheet from the TSL leader portrait when a level is waiting, else the equipment', () => {
    const opened: string[] = [];
    const tsl = new TSL_InGameOverlay() as any;
    tsl.manager = { MenuCharacter: { open: () => opened.push('character') }, MenuEquipment: { open: () => opened.push('equipment') } };
    gs.PartyManager = { party: [member()] };
    tsl.onLeaderPortrait();
    gs.PartyManager = { party: [member({ canLevelUp: () => true })] };
    tsl.onLeaderPortrait();
    expect(opened).toEqual(['equipment', 'character']);
  });

  it('asks about solo mode before stealth with companions, and enters both once accepted', () => {
    const pc = { stealthMode: false, isStealthCapable: () => true, toggleStealthMode(){ this.stealthMode = !this.stealthMode; } };
    gs.PartyManager = { party: [pc, {}], getCurrentPlayer: () => pc, setSoloMode: (on: boolean) => { gs.SOLOMODE = on; } };
    const showConfirmDialog = jest.fn();
    hud.manager = { InGameConfirm: { showConfirmDialog } };
    hud.onStealthToggle();
    expect(showConfirmDialog.mock.calls[0][0]).toBe(37890);
    expect(pc.stealthMode).toBe(false);
    (showConfirmDialog.mock.calls[0][1] as () => void)();
    expect([gs.SOLOMODE, pc.stealthMode]).toEqual([true, true]);
  });
});
