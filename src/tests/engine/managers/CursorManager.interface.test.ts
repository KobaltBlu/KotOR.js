/**
 * The cursor over the interface: a plain arrow over controls, the target's own
 * cursor over its name and health bar, and nothing behind either is picked.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { Node } from '@gpu/scene/Node';
import { IngameControls } from '@engine/controls/IngameControls';
import { Mouse } from '@engine/controls/Mouse';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GUINode } from '@engine/gui/GUINode';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';
import { CursorManager } from '@engine/managers/CursorManager';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const G = GameState as any;
const saved = { ...G };

const door = (): any => {
  const anchor = new Node();
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Door, position: new Vector3(),
    getReticleNode: () => anchor, isUseable: () => true, isOpen: () => false, onClick: jest.fn(), clearAllActions: jest.fn(),
  };
};

/** A control under the mouse; `clickable` is whether anything listens for its click. */
const control = (name: string, clickable = true): any => ({
  name, menu: { isMouseAtRest: () => true }, widget: { parent: {}, visible: true }, eventListeners: { click: [] },
  isVisible: () => true, isClickable: () => clickable, receivesGuiMouseHover: () => true, processEventListener: () => false,
});

/** An overlay whose parts are hit when the mouse is over them. */
let over: string[];
let under: any[];
let overlay: any;
let world: jest.SpiedFunction<typeof CursorManager.onMouseHitInteractive>;
let target: any;

beforeEach(() => {
  over = [];
  under = [];
  overlay = Object.create(InGameOverlay.prototype);
  overlay.tGuiPanel = { getPanelLocalMouse: () => ({ x: 0, y: 0 }) };
  overlay.getControlByName = (name: string) => ({ isVisible: () => true, hitCheckMouse: () => over.includes(name) });
  target = door();
  const player: any = { position: new Vector3(), area: {}, lookAt: () => {}, clearAllActions: () => {}, actionQueue: [] };
  Object.assign(G, {
    Mode: EngineMode.INGAME, maxSelectableDistance: 30, delta: 0, noClickTimer: 0,
    scene_cursor_holder: new GUINode(),
    ResolutionManager: { getViewportWidth: () => 800, getViewportHeight: () => 600 },
    PartyManager: { getCurrentPlayer: () => player, party: [player] },
    ActionMenuManager: { TARGET_MENU_COUNT: 3, targetActionCount: () => 1 },
    MenuManager: { activeModals: [], InGameOverlay: overlay, GetCurrentMenu: () => overlay, MenuContainer: { bVisible: false } },
    controls: { MenuGetActiveUIElements: () => under },
  });
  CursorManager.MenuManager = G.MenuManager;
  CursorManager.cursorTextures = new Map(['default', 'defaultD', 'door', 'doorD', 'select', 'selectD', 'reticleF', 'reticleF2'].map((k) => [k, k]));
  for(const part of ['cursor', 'reticle', 'reticle2', 'arrow'] as const){
    CursorManager[part] = new GUINode();
    CursorManager[part].userData.guiSprite = { texture: null };
  }
  CursorManager.selectedObject = target;
  CursorManager.selected = undefined;
  CursorManager.hoveredObject = target;
  jest.spyOn(CursorManager, 'getHoverReticleStyle').mockReturnValue({ hostile: false, material: 'reticleF' });
  world = jest.spyOn(CursorManager, 'onMouseHitInteractive').mockReturnValue(target);
  Mouse.leftDown = false;
});

afterEach(() => {
  jest.restoreAllMocks();
  Mouse.leftDown = false;
  CursorManager.selectedObject = CursorManager.hoveredObject = CursorManager.selected = CursorManager.hovered = undefined;
  for(const key of Object.keys(G)) if(!(key in saved)) delete G[key];
  Object.assign(G, saved);
});

const look = () => {
  CursorManager.updateCursor();
  return (CursorManager.cursor.userData.guiSprite as any).texture;
};

describe('the cursor with a door targeted and behind the mouse', () => {
  it('shows the door cursor on the door itself', () => {
    expect(look()).toBe('door');
  });

  it.each([['LBL_TARGET0', true], ['BTN_TARGET0', false], ['BTN_TARGETUP1', true], ['BTN_TARGETDOWN2', true]])(
    'stays a plain arrow on %s, and keeps the door marked', (name, clickable) => {
      over = [name];
      under = [control(name, clickable)];
      expect(look()).toBe('default');
      Mouse.leftDown = true;
      expect(look()).toBe('defaultD');
      expect(CursorManager.hoveredObject).toBe(target);
      expect(world).not.toHaveBeenCalled();
    });

  it.each(['LBL_NAME', 'PB_HEALTH'])('shows the door cursor on %s, whatever is behind it', (name) => {
    world.mockReturnValue(door());
    over = [name];
    under = name === 'PB_HEALTH' ? [control(name, false)] : [];
    expect(look()).toBe('door');
    expect(CursorManager.hoveredObject).toBe(target);
    expect(world).not.toHaveBeenCalled();
  });

  it.each([true, false])('is a plain arrow on any other control (clickable: %s), and lets go of the door', (clickable) => {
    under = [control('BTN_CHAR1', clickable)];
    expect(look()).toBe('default');
    expect(CursorManager.hoveredObject).toBeUndefined();
    expect(CursorManager.reticle.visible).toBe(false);
  });

  it('is a plain arrow with a popup open, even beside its buttons', () => {
    G.MenuManager.activeModals = [{}];
    over = ['LBL_NAME'];
    expect(look()).toBe('default');
    expect(CursorManager.hoveredObject).toBeUndefined();
    expect(world).not.toHaveBeenCalled();
  });
});

describe('letting go of the mouse', () => {
  const release = () => {
    const controls = Object.create(IngameControls.prototype);
    controls.MenuGetActiveUIElements = () => under;
    jest.spyOn(Mouse, 'Update').mockImplementation(() => {});
    const select = jest.spyOn(CursorManager, 'setReticleSelectedObject').mockImplementation(() => {});
    G.CursorManager = CursorManager;
    controls.primaryUpAt(0, 0);
    return select;
  };

  it('on the target\'s name clicks the target, not what is behind', () => {
    const behind = door();
    world.mockReturnValue(behind);
    over = ['LBL_NAME'];
    expect(release()).toHaveBeenCalledWith(target);
    expect(target.onClick).toHaveBeenCalledTimes(1);
    expect(behind.onClick).not.toHaveBeenCalled();
  });

  it('on a slot\'s frame, or beside a popup\'s buttons, clicks nothing in the world', () => {
    over = ['BTN_TARGET0'];
    under = [control('BTN_TARGET0', false)];
    expect(release()).not.toHaveBeenCalled();
    over = under = [];
    G.MenuManager.activeModals = [{}];
    expect(release()).not.toHaveBeenCalled();
    expect(target.onClick).not.toHaveBeenCalled();
  });
});
