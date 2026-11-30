import type { TextureType } from "@core/enums/loaders/TextureType";
import type { IUniformMaterial } from "@engine/gui/GuiMaterial";

/**
 * ITextureLoaderQueuedRef interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ITextureLoaderQueuedRef.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface ITextureLoaderQueuedRef {
  name: string,
  type: TextureType,
  material?: IUniformMaterial,
  /** When set, assign the loaded texture to this uniform slot instead of `map`. */
  uniformName?: string,
  fallback?: string,
  onLoad?: Function,
}