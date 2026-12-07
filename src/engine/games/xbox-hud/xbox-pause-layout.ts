/**
 * Where the console pause banner sits on screen.
 *
 * The console games lay the banner out on a 640x480 screen and never move it.
 * The Xbox HUD shows that screen scaled to the viewport's height (or width,
 * on a narrow one), with its centre on the viewport's centre, so the banner
 * keeps its place against the HUD: TSL's sits at the top, right of centre,
 * between the target box and the minimap.
 *
 * @file xbox-pause-layout.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const XBOX_SCREEN_WIDTH = 640;
export const XBOX_SCREEN_HEIGHT = 480;

export interface XboxPauseRect { left: number; top: number; width: number; height: number }

export interface XboxPausePlacement {
  /** Scale from the 640x480 layout to viewport pixels. */
  scale: number;
  /** Banner centre from the viewport centre, in viewport pixels, y up. */
  x: number;
  y: number;
}

/**
 * TSL's console banner rect (`pause_x`). KotOR has no console banner of its
 * own, so with the pad in use its PC banner takes this spot.
 */
export const TSL_PAUSE_X_RECT: XboxPauseRect = { left: 277, top: 38, width: 231, height: 66 };

/** Scale and centre for a banner laid out at `rect` on the 640x480 screen. */
export function xboxPausePlacement(rect: XboxPauseRect, viewportWidth: number, viewportHeight: number): XboxPausePlacement {
  const scale = viewportWidth > 0 && viewportHeight > 0
    ? Math.min(viewportHeight / XBOX_SCREEN_HEIGHT, viewportWidth / XBOX_SCREEN_WIDTH)
    : 1;
  const cx = rect.left + rect.width / 2 - XBOX_SCREEN_WIDTH / 2;
  const cy = XBOX_SCREEN_HEIGHT / 2 - (rect.top + rect.height / 2);
  return { scale, x: cx * scale, y: cy * scale };
}

/**
 * The console banner spot in viewport pixels: its centre across, from the
 * viewport centre, and its top edge, down from the top of the viewport.
 */
export function xboxPauseAnchor(viewportWidth: number, viewportHeight: number): { centerX: number; top: number } {
  const at = xboxPausePlacement(TSL_PAUSE_X_RECT, viewportWidth, viewportHeight);
  return { centerX: at.x, top: TSL_PAUSE_X_RECT.top * at.scale };
}
