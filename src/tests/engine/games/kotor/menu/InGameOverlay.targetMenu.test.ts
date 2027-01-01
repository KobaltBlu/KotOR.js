/**
 * The floating target menu: it names the action under the mouse, and stays
 * where it is while the mouse is on it and for half a second after.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';
import { TARGET_MENU_EDGE } from '@engine/games/ingameOverlay';
import { GUINode } from '@engine/gui/GUINode';
import { ResolutionManager } from '@engine/managers/ResolutionManager';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { Node } from '@gpu/scene/Node';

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

describe.each([0.5, 1, 1.5, 2])('target menu at GUI Scale %s', (scale) => {
  const WIDTH = 1920, HEIGHT = 954;
  const MENU_BAR_BOTTOM = 35 * scale, PAUSE_TOP = HEIGHT - 136 * scale;
  const saved = { resolution: gs.ResolutionManager, camera: gs.currentCamera, cursor: gs.CursorManager };
  let hud: any;
  let camera: PerspectiveCamera;

  beforeEach(() => {
    jest.spyOn(ResolutionManager, 'getViewportWidth').mockReturnValue(WIDTH);
    jest.spyOn(ResolutionManager, 'getViewportHeight').mockReturnValue(HEIGHT);
    gs.ResolutionManager = ResolutionManager;
    gs.CursorManager = { reticle2: { visible: true } };
    camera = gs.currentCamera = new PerspectiveCamera(60, WIDTH / HEIGHT, 0.1, 100);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    hud = new InGameOverlay();
    hud.scale = scale;
    hud.width = 800;
    hud.height = 600;
    hud.LBL_ARROW_MARGIN = { extent: { left: 3, top: 130, width: 794, height: 340 } };
    // Docked controls say where they are on screen, from its middle and up.
    hud.LBL_MENUBG = { updateBounds(){}, box: { min: { y: HEIGHT / 2 - MENU_BAR_BOTTOM } } };
    hud.TB_PAUSE = { updateBounds(){}, box: { max: { y: HEIGHT / 2 - PAUSE_TOP } } };
    hud.namePlateArrow = new GUINode();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.assign(gs, { ResolutionManager: saved.resolution, currentCamera: saved.camera, CursorManager: saved.cursor });
  });

  /** A target `x` across and `y` up, 10 m ahead. */
  const targetAt = (x: number, y: number): any => {
    const anchor = new Node();
    anchor.position.set(x, y, -10);
    anchor.updateMatrixWorld(true);
    return { getReticleNode: () => anchor };
  };

  /** Where a target `x` across and `y` up shows on screen. */
  const onScreen = (x: number, y: number) => {
    const perMeter = HEIGHT / 2 / (10 * Math.tan(Math.PI / 6));
    return { x: WIDTH / 2 + x * perMeter, y: HEIGHT / 2 - y * perMeter };
  };

  /** The menu's box in screen pixels, for a menu of 200 by 91. */
  const placed = (target: any) => {
    const at = hud.positionTargetMenu(hud.getTargetMenuPoint(target), 200, 91);
    return { left: at.x * scale, right: (at.x + 200) * scale, top: at.y * scale, bottom: (at.y + 91) * scale };
  };

  it('sits centered just above its target', () => {
    const box = placed(targetAt(3, -0.5)), target = onScreen(3, -0.5);
    expect(Math.abs((box.left + box.right) / 2 - target.x)).toBeLessThanOrEqual(scale);
    expect(Math.abs(box.bottom + TARGET_MENU_EDGE * scale - target.y)).toBeLessThanOrEqual(scale);
  });

  it('stays on screen, clear of the menu buttons and the portraits', () => {
    for(const [x, y] of [[-30, 0], [30, 0], [0, 30], [0, -30]]){
      const box = placed(targetAt(x, y));
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(WIDTH);
      expect(box.top).toBeGreaterThanOrEqual(MENU_BAR_BOTTOM - scale);
      expect(box.bottom).toBeLessThanOrEqual(PAUSE_TOP + scale);
    }
  });

  it('points at a target off to the side from that edge of the screen', () => {
    const target = targetAt(30, 0);
    hud.updateArrow(target, hud.getReticleScreenPoint(target));
    const { position } = hud.namePlateArrow;
    expect(hud.namePlateArrow.visible).toBe(true);
    expect(WIDTH / 2 - (position.x + 16) * scale).toBeCloseTo(3 * scale, -1);
    expect(Math.abs(position.y * scale)).toBeLessThanOrEqual(scale * 2);
  });
});
