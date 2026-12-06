import type { ChromeWorldQuad } from "@engine/gui/chromeGeometry";
import type { GuiChromeState } from "@engine/gui/GuiDrawState";
import type { GuiMaterial } from "@engine/gui/GuiMaterial";
import type { GuiMesh } from "@engine/gui/GuiNode";
/**
 * IGUIControlChrome interface.
 *
 * Shared single-mesh chrome drawable for a GUI control (border frame + fill).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file IGUIControlChrome.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export type GUIChromeMapSlot =
  | 'edgeMap'
  | 'cornerMap'
  | 'fillMap'
  | 'highlightEdgeMap'
  | 'highlightCornerMap'
  | 'highlightFillMap';

export interface IGUIControlChrome {
  /** The nine frame / fill pieces in widget space (renderer-neutral; absent for custom fills). */
  quads?: ChromeWorldQuad[];
  /** Renderer-neutral chrome state (the material's uniform record). */
  state?: GuiChromeState;
  /** Per-corner uv override for a single piece (TL, TR, BL, BR u/v pairs). */
  uvs?: ArrayLike<number>;
  /**
   * Fade the fill's outer edges over the menu void with drifting noise: the
   * band, as a fraction of the fill, 0 or absent for none.
   */
  edgeFade?: number;
  /** Seconds driving the edge noise. */
  time?: number;
  material: GuiMaterial;
  mesh: GuiMesh<GuiMaterial>;
}
