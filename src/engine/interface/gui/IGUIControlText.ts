import type { GuiTextLayout } from "@engine/gui/GuiDrawState";
import type { GuiMaterial } from "@engine/gui/GuiMaterial";
import type { GuiMesh, GuiTextGeometry } from "@engine/gui/GuiNode";
import type { Color } from "@math";
import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";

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
  layout?: GuiTextLayout,

  geometry: GuiTextGeometry,
  material: GuiMaterial,
  mesh: GuiMesh<GuiMaterial>,
  texture: OdysseyTexture,
}