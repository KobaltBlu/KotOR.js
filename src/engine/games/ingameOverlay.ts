import { Camera } from "@gpu/scene/Camera";
import { Vector3 } from "@math";
import { asExtentInt, truncDiv } from "@engine/gui";
import type { GUIButton } from "@engine/gui";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Creature } from "@engine/module/creature/Creature";
import { CreatureStance } from "@engine/enums/engine/CreatureStance";

export { clearAllCombatActions } from "@engine/combat/combatOrders";

/** PositionMenu / UpdateIndicator edge inset (0x20). */
export const TARGET_MENU_EDGE = 0x20;

/** Screen-space menu anchor from GetMenuPoint / object vtable. */
export type TargetMenuPoint = {
  x: number;
  y: number;
  /** 1 = in front of camera, 2 = behind / off-axis (edge treatment). */
  status: 0 | 1 | 2;
};

/** Full-viewport clamp for floating target menu (KotOR.js dock+scale). */
export type TargetMenuBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** Optional scratch / out vectors so callers can reuse buffers. */
export type MenuPointScratch = {
  world: Vector3;
  ndc: Vector3;
  camForward: Vector3;
  reticlePosition?: Vector3;
  reticleScreenPosition?: Vector3;
};

const defaultScratch = (): MenuPointScratch => ({
  world: new Vector3(),
  ndc: new Vector3(),
  camForward: new Vector3(),
});

/** Where the HUD controls that fence the target menu sit on screen (top-left pixels). */
export type TargetMenuGutters = {
  /** LBL_ARROW_MARGIN's inset from the left edge; the same inset is kept on the right. */
  sideInset: number;
  /** Bottom edge of LBL_MENUBG (the menu-button strip). */
  menuBarBottom: number;
  /** Top edge of TB_PAUSE (sits above the party portraits). */
  pauseTop: number;
};

/**
 * The area the floating target menu is kept inside: between the side margins,
 * below the menu-button strip and above the pause button, so the bar never
 * covers the menu buttons or the party portraits. Without the HUD controls
 * (or if they leave no room) the whole viewport is used.
 */
export function getTargetMenuBounds(vpW: number, vpH: number, gutters?: TargetMenuGutters | null): TargetMenuBounds {
  const width = asExtentInt(vpW), height = asExtentInt(vpH);
  if (gutters) {
    const left = asExtentInt(gutters.sideInset);
    const top = asExtentInt(gutters.menuBarBottom);
    const bounds = { left, top, width: width - left * 2, height: asExtentInt(gutters.pauseTop) - top };
    if (bounds.width > 0 && bounds.height > 0) return bounds;
  }
  return { left: 0, top: 0, width, height };
}

/**
 * Project a world point to screen-space menu coordinates.
 * Does not call camera.getWorldDirection — that desyncs matrixWorld mid-frame.
 */
export function projectWorldToMenuPoint(
  world: Vector3,
  camera: Camera,
  vpW: number,
  vpH: number,
  scratch: MenuPointScratch = defaultScratch(),
): TargetMenuPoint {
  scratch.reticlePosition?.copy(world);

  scratch.camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const toPointX = world.x - camera.position.x;
  const toPointY = world.y - camera.position.y;
  const toPointZ = world.z - camera.position.z;
  const inFront =
    toPointX * scratch.camForward.x +
      toPointY * scratch.camForward.y +
      toPointZ * scratch.camForward.z >
    0;
  const status: 1 | 2 = inFront ? 1 : 2;

  scratch.ndc.copy(world).project(camera);
  const x = (scratch.ndc.x * 0.5 + 0.5) * vpW;
  const y = (-scratch.ndc.y * 0.5 + 0.5) * vpH;
  scratch.reticleScreenPosition?.set(x, y, 0);
  return { x, y, status };
}

/** Resolve GetMenuPoint world position for a selected object into scratch.world. */
export function resolveTargetMenuWorld(
  selectedObject: GameObject,
  scratch: MenuPointScratch,
): void {
  if (isCreature(selectedObject)) {
    scratch.world.copy(selectedObject.position);
    const tag = (selectedObject.tag || "").toLowerCase();
    scratch.world.z += tag === "zaalbar" || tag === "hk47" ? 2.0 : 1.75;
  } else {
    const node = selectedObject.getReticleNode?.();
    if (node) {
      node.getWorldPosition(scratch.world);
    } else {
      scratch.world.copy(selectedObject.position);
    }
  }
}

/** Resolve GetReticlePoint world position into scratch.world. */
export function resolveReticleWorld(
  selectedObject: GameObject,
  scratch: MenuPointScratch,
): void {
  const node = selectedObject.getReticleNode?.();
  if (node) {
    node.getWorldPosition(scratch.world);
  } else {
    scratch.world.copy(selectedObject.position);
    scratch.world.z += 1;
  }
}

/**
 * GetMenuPoint / object vtable.
 * Returns top-left screen pixels and visibility status (1 front, 2 behind).
 */
export function getTargetMenuPoint(
  selectedObject: GameObject | undefined,
  camera: Camera | undefined,
  vpW: number,
  vpH: number,
  scratch: MenuPointScratch = defaultScratch(),
): TargetMenuPoint {
  if (!camera || !selectedObject) {
    return { x: truncDiv(vpW, 2), y: truncDiv(vpH, 2), status: 0 };
  }
  resolveTargetMenuWorld(selectedObject, scratch);
  return projectWorldToMenuPoint(scratch.world, camera, vpW, vpH, scratch);
}

/**
 * GetReticlePoint screen projection for UpdateIndicator edge arrow.
 */
export function getReticleScreenPoint(
  selectedObject: GameObject | undefined,
  camera: Camera | undefined,
  vpW: number,
  vpH: number,
  scratch: MenuPointScratch = defaultScratch(),
): TargetMenuPoint {
  if (!camera || !selectedObject) {
    return { x: truncDiv(vpW, 2), y: truncDiv(vpH, 2), status: 0 };
  }
  resolveReticleWorld(selectedObject, scratch);
  return projectWorldToMenuPoint(scratch.world, camera, vpW, vpH, scratch);
}

/**
 * PositionMenu.
 * Positions the floating target menu viewport origin (top-left screen pixels).
 */
export function positionTargetMenu(
  point: TargetMenuPoint,
  menuWidth: number,
  menuHeight: number,
  vpW: number,
  vpH: number,
  edge: number = TARGET_MENU_EDGE,
  bounds: TargetMenuBounds = getTargetMenuBounds(vpW, vpH),
): { x: number; y: number } {
  const halfW = truncDiv(menuWidth, 2);
  let menuX = 0;
  let menuY = 0;
  const screenX = point.x;
  const screenY = point.y;
  const sx = asExtentInt(screenX);
  const sy = asExtentInt(screenY);
  const vpWi = asExtentInt(vpW);
  const vpHi = asExtentInt(vpH);

  if (point.status === 2) {
    // Behind the camera the projection is mirrored: a point that lands on the
    // right half is really off to the left, so the menu goes to the left side.
    menuX =
      screenX >= truncDiv(vpWi, 2) ? bounds.left : bounds.left + bounds.width - menuWidth;

    if (screenY < bounds.top + edge) {
      menuY = bounds.top + bounds.height - menuHeight - edge;
    } else if (screenY > bounds.top + bounds.height - edge) {
      menuY = bounds.top;
    } else if (screenY < vpHi / 2) {
      menuY = vpHi - asExtentInt(menuHeight + screenY + edge);
    } else {
      menuY = sy - menuHeight - edge;
    }
  } else {
    if (screenX - halfW < bounds.left) {
      menuX = bounds.left;
      if (screenY < bounds.top + edge) {
        menuY = bounds.top;
      } else if (screenY > bounds.top + bounds.height - edge) {
        menuY = bounds.top + bounds.height - menuHeight - edge;
      } else {
        menuY = sy - menuHeight - edge;
      }
    } else if (screenX + halfW > bounds.left + bounds.width) {
      menuX = bounds.left + bounds.width - menuWidth;
      if (screenY < bounds.top + edge) {
        menuY = bounds.top;
      } else if (screenY > bounds.top + bounds.height - edge) {
        menuY = bounds.top + bounds.height - menuHeight - edge;
      } else {
        menuY = sy - menuHeight - edge;
      }
    } else {
      menuX = sx - halfW;
      if (screenY < bounds.top + edge) {
        menuY = bounds.top;
      } else if (screenY > bounds.top + bounds.height - edge) {
        menuY = bounds.top + bounds.height - menuHeight - edge;
      } else {
        menuY = sy - menuHeight - edge;
      }
    }
  }

  const maxX = bounds.left + bounds.width - menuWidth;
  const maxY = bounds.top + bounds.height - menuHeight;
  menuX = Math.min(Math.max(menuX, bounds.left), maxX);
  menuY = Math.min(Math.max(menuY, bounds.top), maxY);
  return { x: menuX, y: menuY };
}

/** Edge-arrow rotations (radians): the arrow texture points left at 0. */
export const EDGE_ARROW_LEFT = 0;
export const EDGE_ARROW_DOWN = Math.PI / 2;
export const EDGE_ARROW_RIGHT = Math.PI;
export const EDGE_ARROW_UP = -Math.PI / 2;
/** Edge-arrow size in pixels. */
export const EDGE_ARROW_SIZE = 32;

/** Where the off-screen target arrow goes (top-left pixels), or null when the reticle is drawn instead. */
export type EdgeArrowPlacement = { left: number; top: number; size: number; rotation: number };

/**
 * Place the edge arrow that points at a target outside the arrow box.
 * In front of the camera it sits on the box edge the target lies past.
 * Behind the camera the projection is mirrored, so it always sits on the
 * left or right side opposite the mirrored point, at a height mirrored
 * about the middle of the screen, pointing sideways.
 */
export function placeEdgeArrow(
  point: TargetMenuPoint,
  box: TargetMenuBounds,
  vpW: number,
  vpH: number,
  edge: number = TARGET_MENU_EDGE,
): EdgeArrowPlacement | null {
  if (point.status === 0) return null;
  const size = EDGE_ARROW_SIZE;
  const sx = point.x, sy = point.y;
  const boxRight = box.left + box.width, boxBottom = box.top + box.height;
  const nearTop = sy < box.top + edge;
  const nearBottom = sy > boxBottom - edge;
  let left: number, top: number, rotation: number;

  if (point.status === 2) {
    if (sx >= truncDiv(asExtentInt(vpW), 2)) {
      left = box.left;
      rotation = EDGE_ARROW_LEFT;
    } else {
      left = boxRight - size;
      rotation = EDGE_ARROW_RIGHT;
    }
    if (nearTop) top = boxBottom - size;
    else if (nearBottom) top = box.top;
    else if (sy >= truncDiv(asExtentInt(vpH), 2)) top = asExtentInt(sy - size / 2);
    else top = asExtentInt(vpH) - asExtentInt(sy + size / 2);
  } else {
    const edgeTop = nearTop ? box.top : nearBottom ? boxBottom - size : asExtentInt(sy - size / 2);
    if (sx < box.left + edge) {
      left = box.left; top = edgeTop; rotation = EDGE_ARROW_LEFT;
    } else if (sx > boxRight - edge) {
      left = boxRight - size; top = edgeTop; rotation = EDGE_ARROW_RIGHT;
    } else if (nearTop) {
      left = asExtentInt(sx - size / 2); top = box.top; rotation = EDGE_ARROW_UP;
    } else if (nearBottom) {
      left = asExtentInt(sx - size / 2); top = boxBottom - size; rotation = EDGE_ARROW_DOWN;
    } else {
      return null; // inside the box: the world reticle shows instead
    }
  }

  left = Math.min(Math.max(left, box.left), boxRight - size);
  top = Math.min(Math.max(top, box.top), boxBottom - size);
  return { left, top, size, rotation };
}

/**
 * ClearOneAction path: remove last scheduled action, else ClearAllActions(1).
 */
export function clearOneCombatAction(oPC: Creature | undefined): void {
  if (!oPC?.combatRound) return;
  if (!oPC.combatRound.removeLastAction()) {
    oPC.clearAllActions(true);
  }
}

export function clearActionIcon(guiControl: GUIButton | undefined): void {
  guiControl?.clearFillTexture();
}

/** The portrait (1 to 3) of party member `index`: a lone companion takes the third. */
export function partyPortraitFor(index: number, partySize: number): number {
  return index === 1 && partySize < 3 ? 3 : index + 1;
}

/** The first queued order until its round has begun. */
const WAITING_ORDER_OPACITY = 0.25;

/** Whether the first icon of the action queue is what the creature is doing now. */
export function hasCurrentOrder(pc: Creature): boolean {
  return !!pc.combatRound.action || pc.stance === CreatureStance.TOTAL_DEFENSE;
}

/** The orders the action queue shows: the current one, if any, then those waiting. */
export function getQueuedOrders(pc: Creature): { icon: string; opacity: number }[] {
  const { action, scheduledActionList, roundStarted } = pc.combatRound;
  const icons = scheduledActionList.map((order) => order.iconResRef);
  if (hasCurrentOrder(pc)) icons.unshift(action ? action.iconResRef : 'i_stancedef');
  const underway = roundStarted && hasCurrentOrder(pc);
  return icons.slice(0, 4).map((icon, i) => ({ icon, opacity: i === 0 && !underway ? WAITING_ORDER_OPACITY : 1 }));
}

export function applyActionIconEnabled(
  guiControl: GUIButton | undefined,
  enabled: boolean,
): void {
  if (!guiControl) return;
  const alpha = enabled ? 1.0 : 0.25;
  try {
    guiControl.setChromeOpacity(alpha);
  } catch (_e) {
    /* chrome may be unavailable during teardown */
  }
  // A greyed slot can still be clicked; it answers with the error sound.
  guiControl.disableSelection = false;
}
