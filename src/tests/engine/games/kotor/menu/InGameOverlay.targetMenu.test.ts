/**
 * The floating target menu: it names the action under the mouse, and stays
 * where it is while the mouse is on it and for half a second after.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';

const gs = GameState as any;

const control = (width: number, height: number) => ({
  extent: { left: 0, top: 0, width, height },
  hover: false,
  shown: true,
  widget: { rotation: { z: 0 } },
  text: { text: '' },
  isVisible(){ return this.shown; },
  show(){ this.shown = true; },
  hide(){ this.shown = false; },
  recalculate(){},
  setText(text: string){ this.text.text = text; },
  getIdealHeight(){ return this.extent.height; },
  getFillTextureName: () => 'friend_bar',
  setFillTextureName(){},
  setProgress(){},
  hitCheckMouse(x: number, y: number){
    const e = this.extent;
    return x >= e.left && x < e.left + e.width && y >= e.top && y < e.top + e.height;
  },
});

describe('target menu under the mouse', () => {
  let hud: any;
  let mouse: { x: number; y: number };
  let point: { x: number; y: number };
  let panels: any[];
  let told: string | undefined;
  const target = { getName: () => 'Sith Trooper', getHP: () => 5, getMaxHP: () => 10 };

  beforeEach(() => {
    mouse = { x: -1, y: -1 };
    point = { x: 100, y: 100 };
    panels = [0, 1, 2].map(() => ({ actions: [] as any[], getSelectedAction(){ return this.actions[0]; } }));
    gs.controls = undefined;
    gs.CursorManager = { selectedObject: target, isReticleHostile: () => false };
    gs.FeedbackMessageManager = { getTargetText: () => told };
    told = undefined;
    gs.ActionMenuManager = {
      TARGET_MENU_COUNT: 3,
      ActionPanels: { targetPanels: panels },
      targetActionCount: () => panels.reduce((n, p) => n + p.actions.length, 0),
    };
    hud = new InGameOverlay();
    const controls: Record<string, any> = { LBL_NAME: control(200, 20), LBL_NAMEBG: control(200, 20), PB_HEALTH: control(200, 8), LBL_HEALTHBG: control(200, 8) };
    for(let i = 0; i < 3; i++){
      controls['BTN_TARGET' + i] = { ...control(35, 59), setPulsingAlpha: () => {} };
      controls['LBL_TARGET' + i] = control(30, 30);
      controls['BTN_TARGETUP' + i] = control(35, 14);
      controls['BTN_TARGETDOWN' + i] = control(35, 14);
    }
    Object.assign(hud, controls, {
      mobileHud: undefined,
      tGuiPanel: { getPanelLocalMouse: () => mouse },
      getControlByName: (name: string) => controls[name],
      _canShowTargetUI: () => true,
      getTargetMenuPoint: () => point,
      getReticleScreenPoint: () => point,
      updateArrow: () => {},
      UpdateTargetUIIcon: () => {},
      positionTargetMenu: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }),
      targetMenuLayout: { menuWidth: 200, healthGap: 2, actionGap: 12, healthHeight: 8, actionButtonHeight: 59 },
    });
    hud.UpdateTargetUIPanels(0.1);
  });

  const at = () => [hud.targetScreenPosition.x, hud.targetScreenPosition.y];

  it('follows the target while the mouse is elsewhere', () => {
    point = { x: 300, y: 250 };
    hud.UpdateTargetUIPanels(0.1);
    expect(at()).toEqual([300, 250]);
  });

  it('stays put under the mouse and for half a second after it leaves', () => {
    mouse = { x: 110, y: 110 };
    point = { x: 300, y: 250 };
    hud.UpdateTargetUIPanels(0.1);
    expect(at()).toEqual([100, 100]);

    mouse = { x: -1, y: -1 };
    hud.UpdateTargetUIPanels(0.1);
    hud.UpdateTargetUIPanels(0.4);
    expect(at()).toEqual([100, 100]);
    hud.UpdateTargetUIPanels(0.2);
    expect(at()).toEqual([300, 250]);
  });

  it('keeps its bottom edge when the actions appear while it is held', () => {
    mouse = { x: 110, y: 110 };
    hud.UpdateTargetUIPanels(0.1);
    // 20 + 2 + 8 without actions, 20 + 12 + 59 with them.
    panels[0].actions.push({ name: 'Attack', stackSize: 1 });
    hud.UpdateTargetUIPanels(0.1);
    expect(at()).toEqual([100, 100 + 30 - 91]);
  });

  it('names the selected action of the slot under the mouse, with its count', () => {
    panels[0].actions.push({ name: 'Power Attack', stackSize: 1 });
    panels[2].actions.push({ name: 'Frag Grenade', stackSize: 4 });
    hud.UpdateTargetUIPanels(0.1);
    expect(hud.LBL_NAME.text.text).toBe('Sith Trooper');
    hud.LBL_TARGET0.hover = true;
    hud.UpdateTargetUIPanels(0.1);
    expect(hud.LBL_NAME.text.text).toBe('Power Attack');
    hud.LBL_TARGET0.hover = false;
    hud.BTN_TARGETUP2.shown = true;
    hud.LBL_TARGET2.hover = true;
    hud.UpdateTargetUIPanels(0.1);
    expect(hud.LBL_NAME.text.text).toBe('Frag Grenade (4)');
    told = 'Resisted';
    hud.UpdateTargetUIPanels(0.1);
    expect(hud.LBL_NAME.text.text).toBe('Resisted');
    told = undefined;
    hud.LBL_TARGET2.hover = false;
    hud.UpdateTargetUIPanels(0.1);
    expect(hud.LBL_NAME.text.text).toBe('Sith Trooper');
  });
});
