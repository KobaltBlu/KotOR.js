/**
 * TSL draws all interface text larger on wide screens: 1.5 times from 2046
 * pixels across, twice from 3070. K1 has one size.
 *
 * @file screenTextScale.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { textureSize } from "@engine/loaders/textureSize";
import { GameState } from "@engine/runtime/GameState";

export function textScaleForWidth(screenWidth: number): number {
  return 1 + 0.5 * Math.trunc(Math.max(0, screenWidth - 1022) / 1024);
}

export function screenTextScale(): number {
  if(GameState.GameKey !== GameEngineType.TSL) return 1;
  return textScaleForWidth(ResolutionManager.getViewportWidth());
}

/** The finer picture of a font for a text scale, or null when it has none. */
export function finerFontPicture(font: string, scale: number): string | null {
  if(!(scale > 1)) return null;
  const size = scale > 2 ? 'd3x' : 'd2x';
  const name = font.toLowerCase();
  if(name.startsWith('dialogfont16x16') || name.startsWith('dialogfont10x10b')) return `${size}font16x16b`;
  if(name.startsWith('fnt_d16x16b')) return `${size}fnt_d16x16b`;
  return null;
}

/** Finer pictures looked for so far; false until one is known to exist. */
const found = new Map<string, boolean>();

/** The picture to draw a font's characters from: same layout, more pixels. */
export function fontPicture(font: string): string {
  const finer = finerFontPicture(font, screenTextScale());
  if(!finer) return font;
  if(!found.has(finer)){
    found.set(finer, false);
    void textureSize(finer).then((size) => { if(size) found.set(finer, true); }).catch((): void => undefined);
  }
  return found.get(finer) ? finer : font;
}
