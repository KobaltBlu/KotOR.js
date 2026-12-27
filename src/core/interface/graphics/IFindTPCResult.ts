/**
 * IFindTPCResult interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file IFindTPCResult.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IFindTPCResult {
  pack: number;
  buffer: Uint8Array;
  /** The picture was a .dds or .4pc, so it has no settings text of its own. */
  converted?: boolean;
};