/**
 * The floating target menu (name plate and health bar) stays between the side
 * margins, below the menu-button strip and above the pause button, and when
 * its target is behind the camera it goes to the side the target really is on.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/combat/combat-engagement', () => ({ setClientCombatMode: jest.fn() }));
jest.mock('@engine/gui', () => ({ asExtentInt: (n: number) => Math.trunc(n), truncDiv: (a: number, b: number) => Math.trunc(a / b) }));
jest.mock('@gpu/scene/Camera', () => ({ Camera: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import {
  EDGE_ARROW_DOWN, EDGE_ARROW_LEFT, EDGE_ARROW_RIGHT, EDGE_ARROW_UP,
  getTargetMenuBounds, placeEdgeArrow, positionTargetMenu, TARGET_MENU_EDGE,
} from '@engine/games/ingame-overlay-utils';

const VP_W = 1920, VP_H = 953;
const gutters = { sideInset: 3, menuBarBottom: 35, pauseTop: 817 };
const bounds = getTargetMenuBounds(VP_W, VP_H, gutters);
const W = 200, H = 30;
const place = (x: number, y: number, status: 1 | 2) =>
  positionTargetMenu({ x, y, status }, W, H, VP_W, VP_H, TARGET_MENU_EDGE, bounds);

describe('target menu bounds', () => {
  it('fences the menu with the HUD gutters', () => {
    expect(bounds).toEqual({ left: 3, top: 35, width: 1914, height: 782 });
  });

  it('falls back to the whole viewport without the HUD controls or room', () => {
    expect(getTargetMenuBounds(VP_W, VP_H)).toEqual({ left: 0, top: 0, width: 1920, height: 953 });
    expect(getTargetMenuBounds(VP_W, VP_H, { sideInset: 3, menuBarBottom: 500, pauseTop: 400 })).toEqual({ left: 0, top: 0, width: 1920, height: 953 });
  });
});

describe('target menu placement', () => {
  it('centres the menu above an on-screen target', () => {
    expect(place(960, 400, 1)).toEqual({ x: 860, y: 400 - H - TARGET_MENU_EDGE });
  });

  it('never covers the portraits below the pause button', () => {
    const { y } = place(100, 940, 1);
    expect(y + H).toBeLessThanOrEqual(gutters.pauseTop);
  });

  it('never rises over the menu-button strip', () => {
    expect(place(1800, 5, 1).y).toBe(gutters.menuBarBottom);
  });

  it('keeps the side inset at either edge', () => {
    expect(place(10, 400, 1).x).toBe(3);
    expect(place(1915, 400, 1).x).toBe(VP_W - 3 - W);
  });

  it('puts a target behind the camera on the side opposite its mirrored projection', () => {
    expect(place(1500, 400, 2).x).toBe(3);
    expect(place(300, 400, 2).x).toBe(VP_W - 3 - W);
  });
});

describe('edge arrow', () => {
  const box = { left: 0, top: 0, width: VP_W, height: VP_H };
  const arrow = (x: number, y: number, status: 1 | 2) => placeEdgeArrow({ x, y, status }, box, VP_W, VP_H);

  it('leaves an on-screen target to the reticle', () => {
    expect(arrow(960, 400, 1)).toBeNull();
  });

  it('points at the edge an in-front target lies past', () => {
    expect(arrow(-50, 400, 1)).toMatchObject({ left: 0, top: 384, rotation: EDGE_ARROW_LEFT });
    expect(arrow(2100, 400, 1)).toMatchObject({ left: VP_W - 32, rotation: EDGE_ARROW_RIGHT });
    expect(arrow(960, -40, 1)).toMatchObject({ left: 944, top: 0, rotation: EDGE_ARROW_UP });
    expect(arrow(960, 1200, 1)).toMatchObject({ left: 944, top: VP_H - 32, rotation: EDGE_ARROW_DOWN });
  });

  it('puts a target behind the camera on the side opposite its mirrored projection', () => {
    expect(arrow(352, -123, 2)).toMatchObject({ left: VP_W - 32, rotation: EDGE_ARROW_RIGHT });
    expect(arrow(1500, 400, 2)).toMatchObject({ left: 0, rotation: EDGE_ARROW_LEFT });
  });

  it('mirrors a behind-camera target\'s height about the middle of the screen', () => {
    expect(arrow(352, -123, 2)!.top).toBe(VP_H - 32); // above the top: really below
    expect(arrow(352, 1100, 2)!.top).toBe(0); // below the bottom: really above
    expect(arrow(352, 200, 2)!.top).toBe(VP_H - 216); // upper half flips to the lower
    expect(arrow(352, 700, 2)!.top).toBe(684); // lower half stays
  });

  it('never draws an arrow for a target with no screen point', () => {
    expect(placeEdgeArrow({ x: 0, y: 0, status: 0 }, box, VP_W, VP_H)).toBeNull();
  });
});
