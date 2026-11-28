import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";

/**
 * OdysseyCompressedTexture class.
 *
 * A TPC texture: its mip levels are the pixel data (DXT blocks or RGBA).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file OdysseyCompressedTexture.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyCompressedTexture extends OdysseyTexture {
  isCompressedTexture: boolean = true;

  constructor(mipmaps: any[] = [], width: number = 0, height: number = 0){
    super({ width: width, height: height });
    this.mipmaps = mipmaps;
    // Compressed levels are stored top-down and carry their own mips.
    this.flipY = false;
    this.generateMipmaps = false;
  }
}
