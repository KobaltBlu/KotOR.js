import { BIFObject } from "@core/resource/BIFObject";
import { KEYObject } from "@core/resource/KEYObject";
import * as path from 'path';
import { BIFManager } from "@core/managers/BIFManager";
import { IBIFEntry } from "@core/interface/resource/IBIFEntry";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";

/**
 * KEYManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file KEYManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class KEYManager {

  static Key: KEYObject = new KEYObject();

  /**
   * @param options.lazyBIFs - register the BIFs but read each one's resource table only
   * when a resource in it is first requested (the game). Tools that browse BIF contents
   * synchronously load them all up front (the default).
   */
  static async Load( filepath: string, options: { lazyBIFs?: boolean } = {}): Promise<boolean>{
    KEYManager.Key = new KEYObject();
    BIFManager.Clear();
    try{
      const exists = await GameFileSystem.exists(filepath);
      if(!exists){
        console.warn('KEYManager.Load: archive index not found', filepath);
        return false;
      }
      await KEYManager.Key.loadFile(filepath);
      await KEYManager.LoadBIFs(!options.lazyBIFs);
      return true;
    }catch(e){
      console.error('KEYManager.Load: failed', e);
      KEYManager.Key = new KEYObject();
      BIFManager.Clear();
      return false;
    }
  }

  static async LoadBIFs(readTables: boolean = true){
    for(let i = 0; i < KEYManager.Key.bifs.length; i++){
      const bifRes: IBIFEntry = KEYManager.Key.bifs[i];
      const bifPath: string = bifRes.filename;
      const bif = new BIFObject(bifPath);
      BIFManager.bifIndexes.set( path.parse(bifRes.filename).name, i);
      BIFManager.bifs.set(i, bif);
    }
    if(readTables){
      await Promise.all([...BIFManager.bifs.values()].map((bif) => bif.load()));
    }
  }

}