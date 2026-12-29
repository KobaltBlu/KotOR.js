import { BinaryReader } from "@core/binary/BinaryReader";

const LTR_HEADER_LENGTH = 9;

/**
 * LTRObject class
 * 
 * Class representing a LTR file in memory.
 * uses Markov Chains to generate random names for character generation ingame
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file LTRObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @see https://nwn.wiki/display/NWN1/LTR
 * @see http://web.archive.org/web/20160801205623/https://forum.bioware.com/topic/134653-ltr-file-format/#entry3901817
 */
export class LTRObject {

  static CharacterArrays: any = {
    26: 'abcdefghijklmnopqrstuvwxyz',
    28: 'abcdefghijklmnopqrstuvwxyz\'-'
  };

  buffer: Uint8Array;
  file: string;
  fileType: string;
  fileVersion: string;
  charCount: number;
  singleArray: number[][] = [];
  doubleArray: number[][][] = [];
  tripleArray: number[][][][] = [];

  constructor( data: string|Uint8Array){

    if(typeof data === 'string'){
      this.file = data;
      this.openFile(this.file);
    }else if(data instanceof Uint8Array){
      this.buffer = data;
      this.readBuffer(this.buffer);
    }

  }

  openFile(file: string){

  }

  readBuffer(data: Uint8Array){
    if(data instanceof Uint8Array){
      const br = new BinaryReader(data);

      this.fileType = br.readChars(4);
      this.fileVersion = br.readChars(4);
      this.charCount = br.readByte();

      // Three single, double and triple tables of one number per letter.
      const n = this.charCount;
      const size = LTR_HEADER_LENGTH + 3 * 4 * (n + n * n + n * n * n);
      if(this.fileType !== 'LTR ' || this.fileVersion !== 'V1.0' || data.length < size){
        this.charCount = 0;
        this.buffer = new Uint8Array(0);
        br.dispose();
        return;
      }

      br.seek(LTR_HEADER_LENGTH);

      //Single Markov Chains
      this.singleArray[0] = [];
      for(let i = 0; i < this.charCount; i++){
        this.singleArray[0][i] = br.readSingle();
      }

      this.singleArray[1] = [];
      for(let i = 0; i < this.charCount; i++){
        this.singleArray[1][i] = br.readSingle();
      }

      this.singleArray[2] = [];
      for(let i = 0; i < this.charCount; i++){
        this.singleArray[2][i] = br.readSingle();
      }

      //Double Markov Chains
      for(let i = 0; i < this.charCount; i++){
        this.doubleArray[i] = [
          [], [], []
        ];

        for(let j = 0; j < this.charCount; j++){
          this.doubleArray[i][0][j] = br.readSingle();
        }
  
        for(let j = 0; j < this.charCount; j++){
          this.doubleArray[i][1][j] = br.readSingle();
        }
  
        for(let j = 0; j < this.charCount; j++){
          this.doubleArray[i][2][j] = br.readSingle();
        }

      }

      //Tripple Markov Chains
      for(let i = 0; i < this.charCount; i++){
        this.tripleArray[i] = [];
        for(let j = 0; j < this.charCount; j++){
          this.tripleArray[i][j] = [
            [], [], []
          ];

          for(let k = 0; k < this.charCount; k++){
            this.tripleArray[i][j][0][k] = br.readSingle();
          }
    
          for(let k = 0; k < this.charCount; k++){
            this.tripleArray[i][j][1][k] = br.readSingle();
          }
    
          for(let k = 0; k < this.charCount; k++){
            this.tripleArray[i][j][2][k] = br.readSingle();
          }
        }
      }

      this.buffer = new Uint8Array(0);
      br.dispose();
    }
  }

  /**
   * Generates a single name from the Markov chains of this LTRObject. It is
   * empty when the file could not be used, or after five false starts.
   * @param maxLength - the most letters the name may have, 0 for no limit
   * @param isBlocked - names it says yes to are thrown away and made again,
   *   without a limit on the length, as in both games
   */
  public getName(maxLength = 0, isBlocked?: (name: string) => boolean): string {
    const name = this.generate(maxLength);
    return name && isBlocked?.(name) ? this.getName(0, isBlocked) : name;
  }

  private generate(maxLength: number): string {
    const letters = LTRObject.CharacterArrays[this.charCount];
    if(!letters){
      return '';
    }

    const pick = (chances: number[], roll: number) => chances.findIndex((chance) => roll < chance);
    const MAX_FALSE_STARTS = 5;

    for(let start = 0; start < MAX_FALSE_STARTS; start++){
      const chars = this.firstThree(pick);

      while(true){
        const table = this.tripleArray[chars[chars.length - 2]][chars[chars.length - 1]];
        const roll = Math.random();

        // The longer the name, the likelier it ends here. Without a last letter for it, start over.
        if(Math.floor(Math.random() * 12) <= chars.length || (maxLength && chars.length === maxLength - 1)){
          const last = pick(table[2], roll);
          if(last < 0) break;
          const name = [...chars, last].map((value) => letters[value]).join('');
          return name.charAt(0).toUpperCase() + name.slice(1);
        }

        const middle = pick(table[1], roll);
        if(middle >= 0){
          chars.push(middle);
        }else if(chars.length > 3){
          chars.pop();
        }else{
          break;
        }
      }
    }
    return '';
  }

  /** The three letters a name begins with, all three rolled again until they fit. */
  private firstThree(pick: (chances: number[], roll: number) => number): number[] {
    while(true){
      const a = pick(this.singleArray[0], Math.random());
      if(a < 0) continue;
      const b = pick(this.doubleArray[a][0], Math.random());
      if(b < 0) continue;
      const c = pick(this.tripleArray[a][b][0], Math.random());
      if(c >= 0) return [a, b, c];
    }
  }

}
