import { TwoDAObject } from "@core/resource/TwoDAObject";

/**
 * Head texture for NPCs
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file SWHead.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/** Which dark side face an alignment has: 0 (worst) for 0-10 to 3 for 31-40, 4 for none. */
export function darkSideFace(goodEvil: number): number {
  return Math.min(4, Math.max(0, Math.ceil(goodEvil / 10) - 1));
}

export class SWHead {
  id: number;
  head: string;
  /** TSL: the skin of a head that shares its model with others. */
  alttexture: string;
  headtexvvve: string;
  headtexe: string;
  headtexvve: string;
  headtexve: string;
  headtexg: string;
  headtexvg: string;

  getTextureGoodEvil(nGoodEvil: number){
    const dark = [this.headtexvvve, this.headtexvve, this.headtexve, this.headtexe][darkSideFace(nGoodEvil)];
    return dark || this.alttexture || this.head;
  }

  static From2DA(row:any){
    const head = new SWHead();
    head.id = TwoDAObject.normalizeValue(row.__index, "number", -1);
    head.head = (TwoDAObject.normalizeValue(row.head, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.alttexture = (TwoDAObject.normalizeValue(row.alttexture ?? "", "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexvvve = (TwoDAObject.normalizeValue(row.headtexvvve, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexvve = (TwoDAObject.normalizeValue(row.headtexvve, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexve = (TwoDAObject.normalizeValue(row.headtexve, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexe = (TwoDAObject.normalizeValue(row.headtexe, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexg = (TwoDAObject.normalizeValue(row.headtexg, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    head.headtexvg = (TwoDAObject.normalizeValue(row.headtexvg, "string", "") as string).replace(/\0[\s\S]*$/g,'').toLowerCase();
    return head;
  }

}
