import { TXI } from "@core/resource/TXI";

/** A mip level or cube face image: pixel bytes and their size. */
export interface OdysseyTextureImage {
  width: number;
  height: number;
  data?: ArrayBufferView;
  [key: string]: any;
}

/**
 * OdysseyTexture class.
 *
 * A decoded game texture: its image (a canvas for TGA, mip levels for TPC),
 * TXI, TPC header and cycle frames. Renderers upload it themselves and pick
 * their own sampling; nothing here is renderer-specific.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file OdysseyTexture.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyTexture {
  readonly isOdysseyTexture = true;
  name: string = '';
  /** A canvas or image (TGA), an image-like `{ width, height }` (TPC), or six faces for a cubemap. */
  image: any;
  /** TPC mip levels (or a cubemap's first face levels). */
  mipmaps: any[] = [];
  /** Compressed pixel format tag from the TPC (PixelFormat), 0 for plain RGBA. */
  format: number = 0;
  isCompressedTexture: boolean = false;
  isCubeTexture: boolean = false;
  /** Whether rows should be flipped on upload (canvases are top-down). */
  flipY: boolean = true;
  generateMipmaps: boolean = false;
  /** Bumped when the pixels change. */
  needsUpdate: boolean = false;
  userData: Record<string, any> = {};

  txi: TXI = new TXI('');
  header: any;
  pack: number = 0;
  bumpMapType: string;
  /**
   * TGA descriptor origin (bits 4–5): 0=BL, 1=BR, 2=UL, 3=UR.
   * Used so cycle contact-sheet splits match ImageGetSubImage on raw buffers.
   */
  tgaOrigin: number = 0;
  /**
   * One texture per cycle frame. Index 0 is this texture itself when
   * proceduretype is cycle.
   */
  cycleFrames: OdysseyTexture[] = [];

  constructor(image?: any){
    this.image = image ?? { width: 0, height: 0 };
    this.txi = new TXI();
  }

  /** A shallow copy sharing the pixel data. */
  clone(): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)), this);
  }

  dispose(): void {}
}

/** Whether a value is a decoded game texture. */
export function isOdysseyTexture(value: unknown): value is OdysseyTexture {
  return !!value && (value as OdysseyTexture).isOdysseyTexture === true;
}
