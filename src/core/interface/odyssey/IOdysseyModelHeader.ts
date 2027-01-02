import type { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import type { IOdysseyArrayDefinition } from "@core/interface/odyssey/IOdysseyArrayDefinition";

/**
 * IOdysseyModelHeader interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file IOdysseyModelHeader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IOdysseyModelHeader {
  classification: OdysseyModelClass;
  subClassification: number;
  smoothing: boolean;
  fogged: boolean
  childModelCount: number;

  animationArrayDefinition: IOdysseyArrayDefinition;

  parentModelPointer: number;

  boundingMinX: number;
  boundingMinY: number;
  boundingMinZ: number;
  boundingMaxX: number;
  boundingMaxY: number;
  boundingMaxZ: number;
  radius: number;
  scale: number;

  /** When true, per-face smoothing group uint32s follow the face array in the MDL (matches MDLedit `nUnknown == 1`). */
  smoothingGroupsInFile: boolean;

  superModelName: string;
  /** The names above as the file spelled them, by field. */
  written?: Record<string, string>;

  animRootOffset: number;
  headerPaddingAC: number;
  mdxSize: number;
  mdxOffset: number;
}