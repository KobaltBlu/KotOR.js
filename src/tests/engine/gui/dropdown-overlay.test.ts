/**
 * A drop-down list opens as a menu overlay: drawn above the menu, hit first,
 * and closed by a click anywhere else, by hiding the menu or by a resize.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/controls', () => ({ KeyMapper: { ACTIONS_ALL: [] as unknown[] } }));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { scene_gui: { remove: () => {} }, MenuManager: {} },
}));
jest.mock('@engine/managers/ResolutionManager', () => ({
  ResolutionManager: {
    getViewportWidth: () => 1280,
    getViewportHeight: () => 720,
    getWindowWidth: () => 1280,
    getWindowHeight: () => 720,
  },
}));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {}, TextureLoader: {} }));
jest.mock('@engine/gui/GUIControl', () => ({
  GUIControl: class {
    name = '';
    widget: any = (() => {
      const w: any = { parent: null, visible: true, children: [] as any[] };
      w.add = (c: any) => { c.parent = w; w.children.push(c); };
      w.remove = (c: any) => { c.parent = null; w.children.splice(w.children.indexOf(c), 1); };
      return w;
    })();
    listeners: Record<string, Function[]> = {};
    addEventListener(type: string, fn: Function){ (this.listeners[type] ??= []).push(fn); }
    click(){ for(const fn of this.listeners.click ?? []) fn({ stopPropagation(){} }); }
  },
}));
jest.mock('@engine/gui/GUIControlFactory', () => ({ GUIControlFactory: {} }));
jest.mock('@engine/gui/listrow/listRowHover', () => ({ shouldSuppressGameMenuHoverForListRow: () => false }));
jest.mock('@engine/gui/GUICoord', () => ({ GUIPanelCoordFlags: {} }));
jest.mock('@engine/gui/guiVoid', () => ({
  getGodRayPixels: (): Uint8Array => new Uint8Array(0),
  GUI_FOG_VOLUME: { periodSeconds: 64 },
}));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@engine/render/odyssey/OdysseyTexture', () => ({ OdysseyTexture: class {} }));
jest.mock('@core/resource/ResourceTypes', () => ({ ResourceTypes: {} }));
jest.mock('@core/utility/BitWise', () => ({ BitWise: { MaskMatch: () => false } }));
jest.mock('@engine/gui/guiMatrix', () => ({
  freezeGuiTree: () => {},
  commitGuiTransform: () => {},
  flushGuiMatrices: () => {},
  freezeGuiObject: () => {},
}));
jest.mock('@engine/runtime/EngineModeController', () => ({
  EngineModeController: { setMode: () => {}, getMode: () => 0 },
}));
jest.mock('@engine/audio', () => ({}));
jest.mock('@engine/pathfinding/static-walk-blockers', () => ({}));
jest.mock('@engine/pathfinding/static-walk-blockers-mesh', () => ({}));

import { GameMenu } from '@engine/gui/GameMenu';

/** The render order gap between stacked menus. */
const GUI_LAYER_STRIDE = 10000;

type Box = { x: number; y: number; w: number; h: number };

function fakeWidget(){
  const w: any = { parent: null, visible: true, children: [] as any[] };
  w.add = (c: any) => { c.parent = w; w.children.push(c); };
  w.remove = (c: any) => { c.parent = null; w.children.splice(w.children.indexOf(c), 1); };
  return w;
}

function fakeControl(name: string, box: Box, inner: any[] = []){
  const c: any = {
    name,
    widget: fakeWidget(),
    renderLayer: 0,
    refreshRenderOrder: jest.fn(),
    clearHoverTree: jest.fn(),
    onHoverOut: jest.fn(),
    hitCheckMouse: (x: number, y: number) => x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h,
    receivesGuiMouseHover: () => true,
    getActiveControls: () => inner,
  };
  return c;
}

function fakeOwner(menu: GameMenu){
  const owner: any = fakeControl('DD', { x: 0, y: 0, w: 200, h: 28 });
  owner.cancelOverlay = jest.fn(() => menu.closeOverlay());
  owner.overlayNavigate = jest.fn();
  owner.overlayAccept = jest.fn();
  owner.overlayPage = jest.fn();
  return owner;
}

describe('GameMenu overlay', () => {
  let menu: GameMenu;
  let mouse: { x: number; y: number };
  let panelChild: any;

  beforeEach(() => {
    mouse = { x: 0, y: 0 };
    panelChild = fakeControl('BTN_BEHIND', { x: 0, y: 0, w: 640, h: 480 });
    menu = Object.create(GameMenu.prototype);
    (menu as any).activeControls = [];
    (menu as any).manager = { activeGUIElement: undefined };
    (menu as any).tGuiPanel = {
      widget: fakeWidget(),
      getPanelLocalMouse: () => mouse,
      getActiveControls: () => [panelChild],
      refreshRenderOrder: () => {},
    };
  });

  it('draws the overlay in its own band above the menu and below the next menu', () => {
    const list = fakeControl('LIST', { x: 0, y: 28, w: 200, h: 100 });
    menu.openOverlay(fakeOwner(menu), [list]);
    expect(list.renderLayer).toBe(GameMenu.GUI_OVERLAY_RENDER_ORDER);
    expect(list.refreshRenderOrder).toHaveBeenCalled();
    expect(GameMenu.GUI_OVERLAY_RENDER_ORDER).toBeGreaterThan(0);
    expect(GameMenu.GUI_OVERLAY_RENDER_ORDER).toBeLessThan(GUI_LAYER_STRIDE);
    expect(list.widget.parent).toBe((menu as any).tGuiPanel.widget);
  });

  it('hits only the overlay while it is open', () => {
    const row = fakeControl('ROW', { x: 0, y: 28, w: 200, h: 28 });
    const list = fakeControl('LIST', { x: 0, y: 28, w: 200, h: 100 }, [row]);
    menu.openOverlay(fakeOwner(menu), [list]);
    mouse = { x: 10, y: 40 };
    expect(menu.getActiveControls()).toEqual([list, row]);
  });

  it('gives the scrim, and nothing behind, to a point outside the list', () => {
    const list = fakeControl('LIST', { x: 0, y: 28, w: 200, h: 100 });
    menu.openOverlay(fakeOwner(menu), [list]);
    mouse = { x: 400, y: 300 };
    const hits = menu.getActiveControls();
    expect(hits).toHaveLength(1);
    expect(hits[0]).not.toBe(panelChild);
    expect((hits[0] as any).name).toBe('OVERLAY_SCRIM');
    // The cursor reads every hit's parent widget.
    expect((hits[0] as any).widget.parent).toBe((menu as any).tGuiPanel.widget);
  });

  it('cancels when the scrim is clicked, and goes back to the panel', () => {
    const owner = fakeOwner(menu);
    const list = fakeControl('LIST', { x: 0, y: 28, w: 200, h: 100 });
    menu.openOverlay(owner, [list]);
    mouse = { x: 400, y: 300 };
    (menu.getActiveControls()[0] as any).click();
    expect(owner.cancelOverlay).toHaveBeenCalledTimes(1);
    expect(menu.overlay).toBeUndefined();
    expect(list.widget.parent).toBeNull();
    expect((menu as any).overlayScrim.widget.parent).toBeNull();
    expect(menu.getActiveControls()).toEqual([panelChild]);
  });

  it('cancels when the menu hides', () => {
    const owner = fakeOwner(menu);
    menu.openOverlay(owner, [fakeControl('LIST', { x: 0, y: 28, w: 200, h: 100 })]);
    menu.hide();
    expect(owner.cancelOverlay).toHaveBeenCalled();
    expect(menu.overlay).toBeUndefined();
  });

  it('cancels the first owner when a second opens', () => {
    const first = fakeOwner(menu);
    const second = fakeOwner(menu);
    menu.openOverlay(first, [fakeControl('A', { x: 0, y: 0, w: 1, h: 1 })]);
    menu.openOverlay(second, [fakeControl('B', { x: 0, y: 0, w: 1, h: 1 })]);
    expect(first.cancelOverlay).toHaveBeenCalled();
    expect(menu.overlay?.owner).toBe(second);
  });

  it('makes the owner the active element, so keys reach it', () => {
    const owner = fakeOwner(menu);
    menu.openOverlay(owner, [fakeControl('LIST', { x: 0, y: 0, w: 1, h: 1 })]);
    expect((menu as any).manager.activeGUIElement).toBe(owner);
  });
});
