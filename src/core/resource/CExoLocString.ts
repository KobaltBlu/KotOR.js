import { TLKManager } from "@core/managers/TLKManager";
import { CExoLocSubString } from "@core/resource/CExoLocSubString";

/**
 * CExoLocString class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file CExoLocString.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CExoLocString {

  RESREF: number;
  strings: CExoLocSubString[] = [];

  constructor(RESREF: number = -1) {
    this.RESREF = RESREF;
    this.strings = [];
  }

  addSubString(subString: CExoLocSubString|string, index = -1) {
    if(index == -1)
      index = this.strings.length;

    if( !(subString instanceof CExoLocSubString) ){
      subString = new CExoLocSubString(0, subString.toString());
    }

    this.strings[index] = subString;
    return this;
  }

  setRESREF(RESREF: number = -1) {
    this.RESREF = RESREF;
    return this;
  }

  getStrings(): CExoLocSubString[] {
    return this.strings;
  }

  getString(index = 0): CExoLocSubString {
    return this.strings[index];
  }

  getTLKValue(): string {
    return TLKManager.GetStringById(this.RESREF).getDisplayText();
  }

  getRESREF() {
    return this.RESREF;
  }

  stringCount() {
    return this.strings.length;
  }

  /**
   * Text stored in the string itself wins over the talk table: the game's own
   * language first, then English, then whichever comes first.
   * @param gender - of the character addressed (1 is female); only translated games word lines by it.
   */
  getValue(gender: number = 0){
    const stored = this.strings.filter((string) => !!string);
    if(stored.length){
      const language = TLKManager.TLKObject?.LanguageID || 0;
      const id = language ? language * 2 + gender : 0;
      const own = stored.find((string) => string.StringID === id) ?? stored.find((string) => string.StringID === 0);
      return (own ?? stored[0]).str;
    }else{
      if(this.RESREF > -1)
        return TLKManager.GetStringById(this.RESREF, gender)?.getDisplayText() ?? '';
      else
        return '';
    }
  }
}