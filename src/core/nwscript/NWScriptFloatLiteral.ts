/**
 * Float literal the way the retail compiler reads it: one digit at a time, `v = v*10 + d` before
 * the point and `p /= 10; v += p*d` after it, with `v` rounded to a float after every digit. A
 * leading `-` negates; any other character is skipped.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file NWScriptFloatLiteral.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function digitByDigitFloat( text: string ): number {
  let v = 0, p = 1, sign = 1, fraction = false;
  for(let i = 0; i < text.length; i++){
    const ch = text[i];
    if(ch === '-' && i === 0){ sign = -1; continue; }
    if(ch === '.'){ fraction = true; continue; }
    const d = ch.charCodeAt(0) - 48;
    if(d < 0 || d > 9) continue;
    if(fraction){
      p = p / 10;
      v = Math.fround(v + d * p);
    }else{
      v = Math.fround(v * 10 + d);
    }
  }
  return Math.fround(v * sign);
}
