import type { GUITextLayout } from "@engine/gui/GUIDrawState";
import type { GUIMaterial } from "@engine/gui/GUIMaterial";
import type { GUIMesh, GUITextGeometry } from "@engine/gui/GUINode";
import type { Color } from "@math";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";

/**
 * IGUIControlText interface.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file IGUIControlText.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IGUIControlText {
  color: Color,
  font: string, //fnt_d16x16b
  strref: number,
  text: string,
  alignment: number, //9 //18 //17
  pulsing: number
  /** Glyph quads of the current text (renderer-neutral). */
  layout?: GUITextLayout,
  /** The glyphs drawn when the text is too tall for its box; all of them otherwise. */
  lines?: { first: number; end: number },
  /** Black outline around the letters. */
  outline?: boolean,
  /** World text: how far above its point it shows, in font pixels. */
  rise?: number,
  /** World text that keeps the place on screen it first came up at. */
  fixed?: boolean,

  geometry: GUITextGeometry,
  material: GUIMaterial,
  mesh: GUIMesh<GUIMaterial>,
  texture: OdysseyTexture,
}