import * as path from 'path';
import { BinaryReader } from "@core/binary/BinaryReader";
import { BIFObject } from "@core/resource/BIFObject";
import { BIFManager } from "@core/managers/BIFManager";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { IBIFResource } from "@core/interface/resource/IBIFResource";
import { IBIFEntry } from "@core/interface/resource/IBIFEntry";
import { IKEYEntry } from "@core/interface/resource/IKEYEntry";

/**
 * KEYObject class.
 * 
 * Class representing a KEY file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file KEYObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class KEYObject {
  bifs: IBIFEntry[] = [];
  keys: IKEYEntry[] = [];

  private _keyByResIdType: Map<string, IKEYEntry> = new Map();
  private _keyByRefType: Map<string, IKEYEntry> = new Map();

  file: string = '';
  reader: BinaryReader;
  fileType: string = 'KEY ';
  FileVersion: string = 'V1  ';
  bifCount: number = 0;
  keyCount: number = 0;
  offsetToFileTable: number = 0;
  offsetToKeyTable: number = 0;
  buildYear: number = 0;
  buildDay: number = 0;
  reserved: Uint8Array;

  constructor(){
    this.keys = [];
  }

  async loadFile(file: string){
    const buffer = await GameFileSystem.readFile(file);

    this.reader = new BinaryReader(buffer);

    this.fileType = this.reader.readChars(4);
    this.FileVersion = this.reader.readChars(4);
    this.bifCount = this.reader.readUInt32();
    this.keyCount = this.reader.readUInt32();
    this.offsetToFileTable = this.reader.readUInt32();
    this.offsetToKeyTable = this.reader.readUInt32();
    this.buildYear = this.reader.readUInt32();
    this.buildDay = this.reader.readUInt32();
    this.reserved = this.reader.readBytes(32);

    this.bifs = [];

    this.reader.seek(this.offsetToFileTable);
    for(let i = 0; i < this.bifCount; i++){
      this.bifs[i] = {
        fileSize:this.reader.readUInt32(),
        filenameOffset: this.reader.readUInt32(),
        filenameSize: this.reader.readUInt16(),
        drives: this.reader.readUInt16()
      } as IBIFEntry;
    }

    for(let i = 0; i < this.bifCount; i++){
      this.reader.seek(this.bifs[i].filenameOffset);
      this.bifs[i].filename = this.reader.readChars(this.bifs[i].filenameSize).replace(/\0[\s\S]*$/g,'').toLocaleString().split('\\').join(path.sep);
    }

    this.reader.seek(this.offsetToKeyTable);
    for(let i = 0; i < this.keyCount; i++){
      this.keys[i] = {
        resRef: this.reader.readChars(16).replace(/\0[\s\S]*$/g,''),
        resType: this.reader.readUInt16(),
        resId: this.reader.readUInt32(),
      } as IKEYEntry;
    }

    this._keyByResIdType = new Map();
    this._keyByRefType = new Map();
    for(let i = 0; i < this.keys.length; i++){
      const key = this.keys[i];
      this._keyByResIdType.set(`${key.resId}:${key.resType}`, key);
      // Of two entries alike, the first is the one that counts.
      const ref = `${key.resRef.toLowerCase()}:${key.resType}`;
      if(!this._keyByRefType.has(ref)) this._keyByRefType.set(ref, key);
    }
  }

  /** Keys of one resource type, straight from the key table (no BIF reads). */
  getKeysByResType(resType: number): IKEYEntry[] {
    return this.keys.filter((key) => key.resType == resType);
  }

  getFileLabel(index = 0){
    for(let i = 0; i < this.keys.length; i++){
      if(index == this.keys[i].resId)
        return this.keys[i].resRef;
    }
    /*try{
      return this.keys[index].ResRef;
    }catch(e) { return null; }*/
    return null;
  }

  getFileKey(ResRef: string, ResType: number): IKEYEntry | null {
    return this._keyByRefType.get(`${ResRef?.toLowerCase()}:${ResType}`) ?? null;
  }

  getFileKeyByRes(Res: IBIFResource): IKEYEntry {
    return this._keyByResIdType.get(`${Res.Id}:${Res.resType}`);
  }

  getFilesByResType(ResType: number){
    const bifResults: IBIFResource[][] = [];
    this.bifs.forEach( (bifRes: IBIFEntry, index: number) => {
      if(BIFManager.bifs.has(index)){
        const bif = BIFManager.bifs.get(index);
        if(bif){
          bifResults[index] = bif.resources.filter( (res: IBIFResource) => {
            return res.resType == ResType;
          });
        }
      }
    });
    return bifResults.flat();
  }

  async getFileBuffer(key: IKEYEntry): Promise<Uint8Array>{
    if(!key){ return new Uint8Array(0); }

    const bif: BIFObject = await BIFManager.getBIF(KEYObject.getBIFIndex(key.resId));
    if(!bif){ return new Uint8Array(0); }

    const buffer = await bif.getResourceBuffer(bif.getResourceById(key.resId));
    return buffer;
  }

  static getBIFIndex( ResID: number = 0 ): number{
    return (ResID >> 20);
  }

  static getBIFResourceIndex( ResID: number = 0 ): number{
    return (ResID & 0x3FFF);
  }

}
