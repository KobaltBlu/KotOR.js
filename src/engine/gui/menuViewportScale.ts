/**
 * Viewport scale for menus whose panel is the whole screen's art.
 *
 * TSL menus are an 800x600 panel with nothing drawn around them, so instead of
 * sitting at native size in the middle of a large viewport they grow until the
 * panel fills the viewport height (or its width, on a viewport narrower than
 * 4:3). Modals use the same factor so they stay in proportion with the menu
 * underneath.
 *
 * @file menuViewportScale.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const MENU_DESIGN_WIDTH = 800;
export const MENU_DESIGN_HEIGHT = 600;

/** Scale that fits an 800x600 panel to the viewport, height first. */
export function getMenuViewportScale(viewportWidth: number, viewportHeight: number): number {
  if(!(viewportWidth > 0) || !(viewportHeight > 0)) return 1;
  return Math.min(viewportHeight / MENU_DESIGN_HEIGHT, viewportWidth / MENU_DESIGN_WIDTH);
}
