/**
 * IAreaDirtProperties — TSL ARE Dirty* layer parameters (one of three slots).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file IAreaDirtProperties.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IAreaDirtLayer {
  /** Packed ARGB as DWORD from ARE DirtyARGB*. */
  argb: number;
  /** Procedural volume edge length (DirtySize*). */
  size: number;
  /**
   * DirtyFormula*, 0 and 1 swapped on load: stored `1` adds the dirt to the
   * diffuse colour, stored `0` subtracts it.
   */
  formula: number;
  /** DirtyFunc*: `1` builds the volume from perlin noise, otherwise random texels. */
  func: number;
}

/**
 * Three TSL area dirt layers (One / Two / Three → dirtytex / dirtytex2 / dirtytex3).
 */
export interface IAreaDirtProperties {
  layers: [IAreaDirtLayer, IAreaDirtLayer, IAreaDirtLayer];
}
