import { sameGFFLabel } from "@core/resource/gffLabel";
import { BinaryReader } from "@core/binary/BinaryReader";
import { BinaryWriter } from "@core/binary/BinaryWriter";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { CExoLocString } from "@core/resource/CExoLocString";
import { CExoLocSubString } from "@core/resource/CExoLocSubString";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import * as path from "path";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import type { IGFFRootJSON } from "@core/interface/resource/IGFFStructJSON";

export type GFFObjectOnCompleteCallback = (gff: GFFObject) => void;

/**
 * GFFObject class.
 * 
 * Class representing a "Generic File Format" file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GFFObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GFFObject {
  /** Odyssey GFF file header is 14 × uint32 (FileType through ListIndicesCount). */
  static readonly HEADER_SIZE = 56;

  BWStructs: BinaryWriter;
  BWFields: BinaryWriter;
  BWFieldData: BinaryWriter;
  BWLabels: BinaryWriter;
  BWFieldIndicies: BinaryWriter;
  BWListIndicies: BinaryWriter;
  FileType: string;
  FileVersion: string;
  StructCount: number;
  FieldCount: number;
  LabelCount: number;
  exportedLabels: string[];
  path: string;
  resourceID: string;
  ext: string;
  json: any = {};
  RootNode: GFFStruct;
  file: string;
  reader: BinaryReader;
  StructOffset: any;
  FieldOffset: any;
  LabelOffset: any;
  FieldDataOffset: any;
  FieldDataCount: any;
  FieldIndicesOffset: any;
  FieldIndicesCount: any;
  ListIndicesOffset: any;
  ListIndicesCount: any;
  tmpStructArray: any[];
  tmpLabelArray: string[];
  tmpFieldsArray: any[];
  exportedStructs: GFFStruct[];
  exportedFields: GFFField[];
  /**
   * Why the file could not be read, when it is damaged. The object is then
   * empty; an editor must not save it over the file it came from.
   */
  error?: Error;
  /** Structs built so far, to stop a damaged file whose structs hold each other. */
  private builtStructs: number = 0;

  constructor(file?: string|Uint8Array, onComplete?: GFFObjectOnCompleteCallback, onError?: Function){

    //START EXPORT VARS

    this.BWStructs;
    this.BWFields;
    this.BWFieldData;
    this.BWLabels;
    this.BWFieldIndicies;
    this.BWListIndicies;

    this.FileType = '';
    this.FileVersion = 'V3.2';

    this.StructCount = 0;
    this.FieldCount = 0;
    this.LabelCount = 0;

    this.exportedLabels = [];

    this.json = {};
    this.RootNode = new GFFStruct(-1);

    //END EXPORT VARS

    if(file != null){
      if(typeof file == 'string'){
        try{
          this.file = file;

          let fileInfo = path.parse(this.file);
          this.path = fileInfo.dir;
          this.file = fileInfo.name;
          this.ext = fileInfo.ext.substr(1);

          GameFileSystem.readFile(file).then( (binary) => {
            this.resourceID = file;
            this.parse(binary, onComplete);
          }).catch( () => {
            if(typeof onError === 'function')
              onError();
          });
        }catch(e){
          if(typeof onError === 'function')
            onError(e);
        }
      }else{
        try{
          //if file is not a string then its a binary array
          this.parse(file, onComplete);

          let templateResRef = this.RootNode.getFieldByLabel('TemplateResRef');
          if(templateResRef instanceof GFFField){
            this.file = templateResRef.value;
          }
        }catch(e){
          if(typeof onError === 'function')
            onError(e);
        }
      }
    }

  }

  addDWord64(node: GFFStruct, label: string, value: bigint): GFFField {
    const field = new GFFField(GFFDataType.DWORD64, label);
    node.addField(field);
    field.setValue(value);
    return field;
  }

  addInt64(node: GFFStruct, label: string, value: bigint): GFFField {
    const field = new GFFField(GFFDataType.INT64, label);
    node.addField(field);
    field.setValue(value);
    return field;
  }

  addDouble(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.DOUBLE, label);
    node.addField(field);
    field.setValue(value);
    return field;
  }

  addFloat(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.FLOAT, label);
    node.addField(field);
    field.setValue(value);
    return field;
  }

  addDWord(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.DWORD, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addInt(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.INT, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addWord(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.WORD, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addShort(node: GFFStruct, label: string, value: number): GFFField  {
    const field = new GFFField(GFFDataType.SHORT, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addByte(node: GFFStruct, label: string, value: number): GFFField {
    const field = new GFFField(GFFDataType.BYTE, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addOrientation(node: GFFStruct, label: string, value: {x: number, y: number, z: number, w: number}): GFFField {
    const field = new GFFField(GFFDataType.ORIENTATION, label);
    field.setOrientation(value);
    node.addField(field);
    return field;
  }

  addVector(node: GFFStruct, label: string, value: {x: number, y: number, z: number}): GFFField {
    const field = new GFFField(GFFDataType.VECTOR, label);
    field.setVector(value);
    node.addField(field);
    return field;
  }

  addCExoString(node: GFFStruct, label: string, value: string): GFFField {
    const field = new GFFField(GFFDataType.CEXOSTRING, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addRESREF(node: GFFStruct, label: string, value: string): GFFField {
    const field = new GFFField(GFFDataType.RESREF, label);
    field.setValue(value);
    node.addField(field);
    return field;
  }

  addCExoLocString(node: GFFStruct, label: string, value: CExoLocString): GFFField {
    const field = new GFFField(GFFDataType.CEXOLOCSTRING, label);
    field.setCExoLocString(value);
    node.addField(field);
    return field;
  }

  addVoid(node: GFFStruct, label: string, value: Uint8Array): GFFField {
    const field = new GFFField(GFFDataType.VOID, label);
    field.setData(value);
    node.addField(field);
    return field;
  }

  addStruct(node: GFFStruct, label: string, value: GFFStruct): GFFField {
    const field = new GFFField(GFFDataType.STRUCT, label);
    field.addChildStruct(value);
    node.addField(field);
    return field;
  }

  addList(node: GFFStruct, label: string, value: GFFStruct[]): GFFField {
    const field = new GFFField(GFFDataType.LIST, label);
    field.setChildStructs(value);
    node.addField(field);
    return field;
  }

  addField(field: GFFField){
    if(this.RootNode instanceof GFFStruct){
      return this.RootNode.addField(field);
    }
    return undefined;
  }

  removeFieldByLabel(label: string = ''): boolean {
    if(this.RootNode instanceof GFFStruct){
      return this.RootNode.removeFieldByLabel(label);
    }
    return false;
  }

  static FromStruct(strt?: GFFStruct, type: number = -1): GFFObject {
    let gff = new GFFObject();
    if(strt instanceof GFFStruct){
      gff.RootNode.type = type;
      gff.RootNode.fields = strt.fields;
      gff.json = gff.toJSON();
    }
    return gff;
  }

  //We use the ResourceID to tell where the file came from
  setResourceID(resID: string = ''): void {
    this.resourceID = resID;
  }

  parse(binary: Uint8Array, onComplete?: Function): void {
    // Untitled / blank-buffer constructors must keep the empty RootNode.
    // A zero-length buffer is truthy, so callers used to reach buildStruct
    // with StructCount 0 and tmpStructArray[0] undefined.
    if(!(binary instanceof Uint8Array) || binary.length < GFFObject.HEADER_SIZE){
      if(binary instanceof Uint8Array && binary.length){
        this.error = new Error('The file is too short to be a GFF file.');
      }
      if(typeof onComplete === 'function'){
        onComplete(this, this.RootNode);
      }
      return;
    }

    this.reader = new BinaryReader(binary);

    this.FileType = this.reader.readChars(4);
    this.FileVersion = this.reader.readChars(4);
    this.StructOffset = this.reader.readUInt32();
    this.StructCount = this.reader.readUInt32();
    this.FieldOffset = this.reader.readUInt32();
    this.FieldCount = this.reader.readUInt32();
    this.LabelOffset = this.reader.readUInt32();
    this.LabelCount = this.reader.readUInt32();
    this.FieldDataOffset = this.reader.readUInt32();
    this.FieldDataCount = this.reader.readUInt32();
    this.FieldIndicesOffset = this.reader.readUInt32();
    this.FieldIndicesCount = this.reader.readUInt32();
    this.ListIndicesOffset = this.reader.readUInt32();
    this.ListIndicesCount = this.reader.readUInt32();

    this.tmpStructArray = [];
    this.tmpLabelArray = [];
    this.tmpFieldsArray = [];

    this.builtStructs = 0;
    this.error = undefined;
    try{
      this.requireInside('structs', this.StructOffset, this.StructCount, 12);
      this.requireInside('fields', this.FieldOffset, this.FieldCount, 12);
      this.requireInside('labels', this.LabelOffset, this.LabelCount, 16);
    }catch(e: any){
      // The counts size the tables below, so a wrong one could use up all memory.
      this.error = e;
      this.StructCount = this.FieldCount = this.LabelCount = 0;
      console.error('GFFObject.parse', e);
    }

    //Start Structs
    this.reader.seek(this.StructOffset);
    for (let i = 0; i < this.StructCount; i++) {
      this.tmpStructArray[i] = {
        Type: this.reader.readInt32(), 
        DataOrDataOffset: this.reader.readInt32(), 
        FieldCount: this.reader.readInt32()
      };
    }
    //End Structs

    //Start Labels
    this.reader.seek(this.LabelOffset);
    for (let i = 0; i < this.LabelCount; i++) {
      this.tmpLabelArray[i] = this.reader.readChars(16).replace(/\0[\s\S]*$/g,'');
    }
    //End Labels

    //Start Fields
    this.reader.seek(this.FieldOffset);
    for (let i = 0; i < this.FieldCount; i++) {
      this.tmpFieldsArray[i] = {
        Type: this.reader.readInt32(), 
        Label: this.reader.readInt32(), 
        Data: this.reader.readBytes(4), 
        Val: "", Index: i
      };
    }
    //End Fields

    try{
      if(this.StructCount >= 1 && this.tmpStructArray[0]){
        this.RootNode = this.buildStruct(this.tmpStructArray[0]);
      }
    }catch(e: any){
      this.error = e;
      console.error(e);
    }

    this.reader = null;
    this.tmpStructArray = [];
    this.tmpLabelArray = [];
    this.tmpFieldsArray = [];

    this.json = this.toJSON();

    if(typeof onComplete === 'function'){
      onComplete(this, this.RootNode);
    }

  }

  toJSON(): IGFFRootJSON {
    const root = this.RootNode ? this.RootNode.toJSON() : {};
    return {
      __data_type: (this.FileType || '').replace(/\0/g, '').trim(),
      ...root,
    };
  }

  /** Pretty-printed OpenKotOR GFF JSON suitable for file export. */
  toJSONString(space: number | string = 2): string {
    return JSON.stringify(this.toJSON(), null, space);
  }

  /** Throws when a table of `count` entries at `offset` runs past the end of the file. */
  private requireInside(what: string, offset: number, count: number, size: number): void {
    if(count > 0 && (count * size > this.reader.length() || offset + count * size > this.reader.length())){
      throw new Error(`The file is damaged: its ${what} run past the end of the file.`);
    }
  }

  buildStruct(struct: any): GFFStruct {
    if(!struct || ++this.builtStructs > this.StructCount){
      throw new Error('The file is damaged: a struct is missing or used more than once.');
    }
    let strt = new GFFStruct();

    strt.setType(struct.Type);
    if (struct.FieldCount == 1){
      let index = struct.DataOrDataOffset;
      this.addBuiltField(strt, this.tmpFieldsArray[index]);
    }
    else if(struct.FieldCount != 0){
      let originalPos = this.reader.tell();
      this.reader.seek(this.FieldIndicesOffset + struct.DataOrDataOffset);
      // A list that runs past its block gives no fields from there on.
      const listed = Math.min(struct.FieldCount, Math.floor((this.FieldIndicesCount - struct.DataOrDataOffset) / 4));
      for (let i = 0; i < listed; i++){
        let index = this.reader.readInt32();
        this.addBuiltField(strt, this.tmpFieldsArray[index]);
      }
      this.reader.seek(originalPos);
    }

    return strt;
  }

  /** Whether what a field keeps in the field data block fits in it. */
  private hasFieldData(type: number, offset: number): boolean {
    const room = this.FieldDataCount - offset;
    const at = this.FieldDataOffset + offset;
    const sizeAt = (pos: number) => { this.reader.seek(pos); return this.reader.readUInt32(); };
    switch(type){
      case GFFDataType.DWORD64:
      case GFFDataType.INT64:
      case GFFDataType.DOUBLE:
        return room >= 8;
      case GFFDataType.VECTOR:
        return room >= 12;
      case GFFDataType.ORIENTATION:
        return room >= 16;
      case GFFDataType.RESREF:
        if(room < 1) return false;
        this.reader.seek(at);
        return room >= 1 + this.reader.readByte();
      case GFFDataType.CEXOSTRING:
      case GFFDataType.VOID:
        return room >= 4 && room >= 4 + sizeAt(at);
      case GFFDataType.CEXOLOCSTRING: {
        if(room < 12) return false;
        const size = sizeAt(at);
        if(room < 4 + size) return false;
        const parts = sizeAt(at + 8);
        // The parts have to add up to the size given.
        let used = 8;
        for(let i = 0; i < parts; i++){
          if(used + 8 > size) return false;
          used += 8 + sizeAt(at + 4 + used + 4);
        }
        return used === size;
      }
    }
    return true;
  }

  /** A damaged field counts as missing; the rest of the file stays readable. */
  private addBuiltField(strt: GFFStruct, f: any): void {
    const field = this.buildField(f);
    if(field) strt.addField(field);
    else this.error ??= new Error('The file is damaged: a field is missing.');
  }

  buildField(f: any): GFFField | undefined {
    if(!f || this.tmpLabelArray[f.Label] === undefined) return undefined;
    let field = new GFFField(f.Type, this.tmpLabelArray[f.Label]);

    let data = f.Data;
    let dataView = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = dataView.getUint32(0, true);

    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    if(!this.hasFieldData(field.getType(), offset)){
      this.reader.seek(OriginalPos);
      return undefined;
    }
    switch (field.getType()){
      case GFFDataType.BYTE: //Byte
        field.setValue(dataView.getUint8(0));
        break;
      case GFFDataType.CHAR: //Char
        field.setValue(dataView.getUint8(0));
        break;
      case GFFDataType.WORD: //UInt16
        field.setValue(dataView.getUint16(0, true));
        break;
      case GFFDataType.SHORT: //Int16
        field.setValue(dataView.getInt16(0, true));
        break;
      case GFFDataType.DWORD: //UInt32
        field.setValue(dataView.getUint32(0, true));
        break;
      case GFFDataType.INT: //Int32
        field.setValue(dataView.getInt32(0, true));
        break;
      case GFFDataType.FLOAT: //Float
        field.setValue(dataView.getFloat32(0, true));
        break;
      case GFFDataType.DWORD64: //Dword64
        field.setData(this.getDword64(offset));
        break;
      case GFFDataType.INT64: //Int64
        field.setData(this.getInt64(offset));
        break;
      case GFFDataType.DOUBLE: //Double
        field.setValue(this.getDouble(offset));
        break;
      case GFFDataType.CEXOSTRING:
        field.setValue(this.getCExoString(offset));
        break;
      case GFFDataType.RESREF:
        field.setValue(this.getRESREF(offset));
        break;
      case GFFDataType.CEXOLOCSTRING:
        field.setCExoLocString(this.getCExoLocString(offset));
        break;
      case GFFDataType.VOID:
        field.setData(this.getVoid(offset));
        break;
      case GFFDataType.STRUCT:
        if(!this.tmpStructArray[offset]) return undefined;
        field.addChildStruct(this.buildStruct(this.tmpStructArray[offset]));
        break;
      case GFFDataType.LIST:
        if (offset != 0xFFFFFFFF){
          this.reader.seek(this.ListIndicesOffset + offset);
          // The first 4 bytes are the size of the list; entries past the block or without a struct are left out.
          const room = Math.floor((this.ListIndicesCount - offset) / 4) - 1;
          const listed = room < 0 ? 0 : this.reader.readUInt32();
          if(room < 0 || listed > room) this.error ??= new Error('The file is damaged: a list runs past its end.');
          const ListSize = Math.min(listed, Math.max(room, 0));
          let arr: GFFStruct[] = [];
          for (let i = 0; i < ListSize; i++){
            const struct = this.tmpStructArray[this.reader.readInt32()];
            if(struct) arr.push(this.buildStruct(struct));
            else this.error ??= new Error('The file is damaged: a list entry is missing.');
          }

          field.setChildStructs(arr);
        }
        break;
      case GFFDataType.ORIENTATION:
        field.setOrientation(this.getOrientation(offset));
        break;
      case GFFDataType.VECTOR:
        field.setVector(this.getVector(offset));
        break;
    }
    this.reader.seek(OriginalPos);//Return the reader position to the original

    return field;
  }

  static TypeValueToString(val: any): string | null {
    for (let key in GFFDataType) {
      if (GFFDataType.hasOwnProperty(key)) {
        if(val == GFFDataType[key])
          return String(key);
      }
    }
    return null;
  }

  getFieldByLabel(Label: string, Fields?:GFFField[]): GFFField | undefined {
    if (Fields == null)
      Fields = this.RootNode.getFields();

    let listFields:GFFField[] = [];

    for(let i = 0; i < Fields.length; i++){
      let field = Fields[i];
      if (sameGFFLabel(field.label, Label)){
        return field;
      }

      if (field.getType() == GFFDataType.LIST || field.getType() == GFFDataType.STRUCT){
        listFields.push(field);
      }
    }

    for(let i = 0, len = listFields.length; i < len; i++){
      let field = listFields[i];
      for(let j = 0; j!=field.getChildStructs().length; j++){
        let str = field.getChildStructs()[j];
        let child = this.getFieldByLabel(Label, str.getFields());
        if (child != null){
          return child;
        }
      }
    }

    return undefined;
  }

  /*
  COMPLEXDATATYPE GETTERS
  */
  //Gets data from the FieldDataHeader
  getRESREF(offset: number): string {
    let RESREF = "";
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);

    let length = this.reader.readByte();// Get the length of the string
    if (length != 0)
      RESREF = this.reader.readChars(length);

    this.reader.seek(OriginalPos);//Return the reader position to the original
    return RESREF;
  }

  //Gets data from the FieldDataHeader
  getCExoLocString(offset: number): CExoLocString {
    //console.log('getCExoLocString', offset);
    let data = new CExoLocString(-1);

    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);

    let length = this.reader.readInt32();// Get the length of the string
    data.setRESREF(this.reader.readInt32());
    let stringCount = this.reader.readInt32()
    this.requireInside('strings', this.reader.tell(), stringCount, 8);

    for (let i = 0; i < stringCount; i++) {
      let stringID = this.reader.readInt32();
      let stringLength = this.reader.readInt32();
      let subString = new CExoLocSubString(stringID, this.reader.readChars(stringLength));
      data.addSubString(subString);
    }

    //if (length != 0)
      //RESREF = new string(Reader.readChars(length));

    this.reader.seek(OriginalPos);//Return the reader position to the original
    return data;
  }

  //Gets data from the FieldDataHeader
  getCExoString(offset: number): string {
    let str = "";
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    //console.log('getCExoString', this.FieldDataOffset + offset, this.FieldDataOffset, offset)
    let length = this.reader.readInt32();// Get the length of the string
    if (length != 0)
      str = this.reader.readChars(length);

    this.reader.seek(OriginalPos);//Return the reader position to the original
    return str;
  }

  //Gets data from the FieldDataHeader
  getDword64(offset: number): Uint8Array {
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    // let Dword64 = this.reader.readUInt64;
    let Dword64 = this.reader.readBytes(8);
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return Dword64;
  }

  //Gets data from the FieldDataHeader
  getInt64(offset: number): Uint8Array {
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    // let value = this.reader.readInt64;
    let value = this.reader.readBytes(8);
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return value;
  }

  //Gets data from the FieldDataHeader
  getDouble(offset: number): number {
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    let Double = this.reader.readDouble();
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return Double;
  }

  //Gets data from the FieldDataHeader
  // ReadFieldQuaternion stores Orientation as W,X,Y,Z.
  getOrientation(offset: number): {x: number, y: number, z: number, w: number}{
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    const w = this.reader.readSingle();
    const x = this.reader.readSingle();
    const y = this.reader.readSingle();
    const z = this.reader.readSingle();
    let o = {x, y, z, w};
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return o;
  }

  //Gets data from the FieldDataHeader
  getVector(offset: number): {x: number, y: number, z: number}{
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    let v = {x: this.reader.readSingle(), y: this.reader.readSingle(), z: this.reader.readSingle()};
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return v;
  }

  getVoid(offset: number): Uint8Array {
    let OriginalPos = this.reader.tell();//Store the original position of the reader object
    this.reader.seek(this.FieldDataOffset + offset);
    let size =  this.reader.readUInt32();
    let bytes = this.reader.readBytes(size);
    this.reader.seek(OriginalPos);//Return the reader position to the original
    return bytes;
  }

  deleteField(field: GFFField, strt?: GFFStruct): void {
    if(strt == null){
      strt = this.RootNode;
    }
    const fields = strt.getFields();
    let fieldLength = fields.length;
    let cField: GFFField;
    for(let i = 0, len = fields.length; i < len ; i++){
      cField = fields[i];
      if(cField === field){
        strt.getFields().splice(i, 1);
        return;
      }
      let childStructs = cField.getChildStructs();
      for(let j = 0, len2 = childStructs.length; j < len2; j++){
        this.deleteField(field, childStructs[i]);
      }
    }
  }

  deleteStruct(s: GFFStruct, rootStruct?: GFFStruct): void {
    if(!rootStruct){
      rootStruct = this.RootNode;
    }

    let fields = rootStruct.getFields();
    let field: GFFField;
    for(let i = 0, len = fields.length; i < len; i++){
      field = fields[i];
      let structs = field.getChildStructs();
      let struct: GFFStruct;
      for(let j = 0, len2 = structs.length; j < len2; j++){
        struct = structs[j];
        if(struct === s){
          field.getChildStructs().splice(j, 1);
          return;
        }

        this.deleteStruct(s, struct);
      }
    }
  }

  merge(gff: GFFObject): void {
    if(gff instanceof GFFObject){
      this.RootNode.mergeStruct(gff.RootNode);
    }
  }

  save(file: string, onExport?: Function, onError?: Function): void {
    this.export(file, onExport, onError);
  }

  export(file: string, onExport?: Function, onError?: Function): Promise<GFFObject> {
    return new Promise( (resolve, reject) => {
      let savePath: string = file ? file : this.file;

      if(!savePath){
        console.error('Export GFF: Missing Export Path');
        return;
      }

      console.log('Export GFF', savePath, this);
      let fileInfo = path.parse(savePath);

      //Update the TemplateResRef field if it exists
      let templateResRef = this.RootNode.getFieldByLabel('TemplateResRef');
      if(templateResRef instanceof GFFField){
        fileInfo.name = templateResRef.value = fileInfo.name.substr(0, 16);
        //fileInfo.base = fileInfo.name + '.'+this.FileType.substr(0, 3).toLowerCase;
        fileInfo.base = fileInfo.name + fileInfo.ext;
      }

      let buffer = this.getExportBuffer();

      console.log('Export GFF', fileInfo, this);

      GameFileSystem.writeFile( path.join(fileInfo.dir, fileInfo.base), buffer ).then( () => {
        if(typeof onExport === 'function')
          onExport();
        resolve(this);
      }).catch( (err) => {
        if(typeof onError === 'function')
          onError(err);
        reject(err);

      });
      
    });
  }

  getExportBuffer(): Uint8Array {

    //console.log('GetExportBuffer', this);

    this.exportedLabels = [];
    this.exportedStructs = [];
    this.exportedFields = [];

    this.StructCount = 0;
    this.FieldCount = 0;
    this.LabelCount = 0;

    let bw = new BinaryWriter();

    const labelMap = new Map<string, number>();
    this.walkStruct(this.RootNode, labelMap);

    // Calculate exact byte sizes for each section so BinaryWriters can be
    // pre-allocated once, avoiding repeated buffer copies during export.
    let structsSize = this.exportedStructs.length * 12;
    let fieldsSize  = this.exportedFields.length * 12;
    let labelsSize  = this.exportedLabels.length * 16;

    let fieldIndicesSize = 0;
    let listIndicesSize  = 0;
    let fieldDataSize    = 0;

    for(let i = 0; i < this.exportedStructs.length; i++){
      const s = this.exportedStructs[i];
      if(s.getFields().length > 1)
        fieldIndicesSize += s.getFields().length * 4;
    }

    for(let i = 0; i < this.exportedFields.length; i++){
      const field = this.exportedFields[i];
      switch(field.getType()){
        case GFFDataType.LIST:
          if(field.getChildStructs().length > 0)
            listIndicesSize += 4 + field.getChildStructs().length * 4;
          break;
        case GFFDataType.CEXOLOCSTRING:{
          fieldDataSize += 12;
          const strs = field.getCExoLocString().getStrings();
          for(let j = 0; j < strs.length; j++)
            fieldDataSize += 8 + strs[j].getString().length;
          break;
        }
        case GFFDataType.CEXOSTRING:
          fieldDataSize += 4 + (field.value as string).length;
          break;
        case GFFDataType.RESREF:
          fieldDataSize += 1 + (field.value as string).length;
          break;
        case GFFDataType.DOUBLE:
        case GFFDataType.DWORD64:
        case GFFDataType.INT64:
          fieldDataSize += 8;
          break;
        case GFFDataType.ORIENTATION:
          fieldDataSize += 16;
          break;
        case GFFDataType.VECTOR:
          fieldDataSize += 12;
          break;
        case GFFDataType.VOID:
          fieldDataSize += 4 + field.getVoid().length;
          break;
      }
    }

    this.BWStructs       = new BinaryWriter(new Uint8Array(structsSize));
    this.BWFields        = new BinaryWriter(new Uint8Array(fieldsSize));
    this.BWLabels        = new BinaryWriter(new Uint8Array(labelsSize));
    this.BWFieldIndicies = new BinaryWriter(new Uint8Array(fieldIndicesSize));
    this.BWListIndicies  = new BinaryWriter(new Uint8Array(listIndicesSize));
    this.BWFieldData     = new BinaryWriter(new Uint8Array(fieldDataSize));

    for(let i = 0; i < this.exportedStructs.length; i++){
      this.exportStruct(this.exportedStructs[i]);
    }
    this.StructCount = this.exportedStructs.length;

    for(let i = 0; i < this.exportedFields.length; i++){
      this.exportField(this.exportedFields[i]);
    }
    this.FieldCount = this.exportedFields.length;

    for(let i = 0; i < this.exportedLabels.length; i++){
      this.exportLabel(this.exportedLabels[i]);
    }
    this.LabelCount = this.exportedLabels.length;

    //this.exportStruct(this.RootNode);

    let StructsLength = this.BWStructs.length;
    let FieldsLength = this.BWFields.length;
    let LabelsLength = this.BWLabels.length;
    let FieldDataLength = this.BWFieldData.length;
    let FieldIndiciesLength = this.BWFieldIndicies.length;
    let ListIndiciesLength = this.BWListIndicies.length;

    let _header = {
      FileType : this.FileType,
      FileVersion : this.FileVersion,
      StructOffset: 0, //(uint32)
      StructCount : this.StructCount, //(uint32)
      FieldOffset: 0, //(uint32)
      FieldCount : this.FieldCount, //(uint32)
      LabelOffset: 0, //(uint32)
      LabelCount : this.LabelCount, //(uint32)
      FieldDataOffset: 0, //(uint32)
      FieldDataCount : FieldDataLength, //(uint32)
      FieldIndicesOffset: 0, //(uint32)
      FieldIndicesCount : FieldIndiciesLength, //(uint32)
      ListIndicesOffset: 0, //(uint32)
      ListIndicesCount : ListIndiciesLength, //(uint32)
    };

    //Write the Structs data
    _header.StructOffset = GFFObject.HEADER_SIZE;
    bw.position = _header.StructOffset;
    bw.write(this.BWStructs.buffer);

    //Write the Fields data
    _header.FieldOffset = (_header.StructOffset + StructsLength); //(uint)
    bw.position = _header.FieldOffset;
    bw.write(this.BWFields.buffer);

    //Write the Labels data
    _header.LabelOffset = (_header.FieldOffset + FieldsLength); //(uint)
    bw.position = _header.LabelOffset;
    bw.write(this.BWLabels.buffer);

    //Write the FieldData data
    _header.FieldDataOffset = (_header.LabelOffset + LabelsLength); //(uint)
    bw.position = _header.FieldDataOffset;
    bw.write(this.BWFieldData.buffer);

    //Write the FieldIndicies data
    _header.FieldIndicesOffset = (_header.FieldDataOffset + FieldDataLength); //(uint)
    bw.position = _header.FieldIndicesOffset;
    bw.write(this.BWFieldIndicies.buffer);

    //Write the ListIndicies data
    _header.ListIndicesOffset = (_header.FieldIndicesOffset + FieldIndiciesLength); //(uint)
    bw.position = _header.ListIndicesOffset;
    bw.write(this.BWListIndicies.buffer);

    bw.position = 0;

    bw.writeChars(this.padRight(_header.FileType, '\0', 4).substr(0, 4));
    bw.writeChars(this.padRight(_header.FileVersion, '\0', 4).substr(0, 4));
    bw.writeUInt32(_header.StructOffset);
    bw.writeUInt32(_header.StructCount);
    bw.writeUInt32(_header.FieldOffset);
    bw.writeUInt32(_header.FieldCount);
    bw.writeUInt32(_header.LabelOffset);
    bw.writeUInt32(_header.LabelCount);
    bw.writeUInt32(_header.FieldDataOffset);
    bw.writeUInt32(_header.FieldDataCount);
    bw.writeUInt32(_header.FieldIndicesOffset);
    bw.writeUInt32(_header.FieldIndicesCount);
    bw.writeUInt32(_header.ListIndicesOffset);
    bw.writeUInt32(_header.ListIndicesCount);

    bw.close();

    this.BWStructs.dispose();
    this.BWFields.dispose();
    this.BWFieldData.dispose();
    this.BWLabels.dispose();
    this.BWFieldIndicies.dispose();
    this.BWListIndicies.dispose();

    return bw.buffer;
  }

  walkStruct(struct: GFFStruct, labelMap: Map<string, number>){
    if(struct instanceof GFFStruct){
      struct.index = this.StructCount;
      this.exportedStructs[struct.index] = struct;
      this.StructCount++;

      struct.fieldCount = struct.getFields().length;
      for(let i = 0; i < struct.fieldCount; i++){
        let field = struct.fields[i];
        field.index = this.FieldCount;
        this.exportedFields[field.index] = field;
        this.FieldCount++;

        let labelSearchIndex = labelMap.get(field.getLabel());
        if(labelSearchIndex === undefined){
          labelSearchIndex = this.exportedLabels.push(field.getLabel()) - 1;
          labelMap.set(field.getLabel(), labelSearchIndex);
        }
        field.labelIndex = labelSearchIndex;

        let childStructs = field.getChildStructs() || [];
        let childStructCount = childStructs.length;
        for(let j = 0; j < childStructCount; j++){
          this.walkStruct(childStructs[j], labelMap);
        }
      }
    }

  }

  exportStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      //console.log('Export Struct', struct);
      this.BWStructs.writeUInt32(struct.getType() == -1 ? 0xFFFFFFFF : struct.getType() );
      if(struct.getFields().length == 1){
        this.BWStructs.writeUInt32( struct.getFields()[0].index );
      }else if(struct.getFields().length){
        this.BWStructs.writeUInt32( this.BWFieldIndicies.position );
        for(let i = 0; i < struct.getFields().length; i++){
          this.BWFieldIndicies.writeUInt32( struct.getFields()[i].index );
        }
      }else{
        this.BWStructs.writeUInt32( 0 );
      }

      this.BWStructs.writeUInt32(struct.getFields().length);
    }
  }

  //The method returns the exported fields index in the FieldsArray
  exportField(field: GFFField){
    if(field instanceof GFFField){
      this.BWFields.writeUInt32(field.getType());
      this.BWFields.writeUInt32(field.labelIndex);
      try{
        switch (field.getType()) {
          case GFFDataType.BYTE:
            this.BWFields.writeUInt32(field.value);
            break;
          case GFFDataType.CEXOLOCSTRING:
            this.BWFields.writeUInt32(this.BWFieldData.position);
            //Calculate the total length of the CExoLocString structure
            let CExoLocStringTotalSize = 8;//the size of two DWORDS
            for(let i = 0; i < field.getCExoLocString().getStrings().length; i++){
              //the size of two DWORDS plus the string length
              CExoLocStringTotalSize += (8 + field.getCExoLocString().getStrings()[i].getString().length);
            }

            this.BWFieldData.writeUInt32(CExoLocStringTotalSize);
            this.BWFieldData.writeUInt32(field.getCExoLocString().getRESREF() == -1 ? 0xFFFFFFFF : field.getCExoLocString().getRESREF() );
            this.BWFieldData.writeUInt32(field.getCExoLocString().getStrings().length);

            for(let i = 0; i < field.getCExoLocString().getStrings().length; i++){
              let sub = field.getCExoLocString().getStrings()[i];
              this.BWFieldData.writeUInt32(sub.GetStringID());
              this.BWFieldData.writeUInt32(sub.getString().length);
              this.BWFieldData.writeChars(sub.getString());
            }

            break;
          case GFFDataType.CEXOSTRING:
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeUInt32(field.value.length);
            this.BWFieldData.writeChars(field.value);
            break;
          case GFFDataType.CHAR:
            this.BWFields.writeUInt32((Number(field.value) << 24) >> 24);
            break;
          case GFFDataType.DOUBLE:
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeDouble(field.value);
            break;
          case GFFDataType.DWORD:
            this.BWFields.writeUInt32(field.value);
            break;
          case GFFDataType.DWORD64:
            //console.log('DWORD64', field);
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeBytes(field.data);
            break;
          case GFFDataType.FLOAT:
            this.BWFields.writeSingle(field.value);
            break;
          case GFFDataType.INT:
            this.BWFields.writeInt32(field.value);
            break;
          case GFFDataType.INT64:
            //console.log('INT64', field);
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeBytes(field.data);
            break;
          case GFFDataType.LIST:
            if (field.getChildStructs().length == 0){
              this.BWFields.writeUInt32(0xFFFFFFFF);
            }
            else {
              this.BWFields.writeUInt32(this.BWListIndicies.position);
              this.BWListIndicies.writeUInt32(field.getChildStructs().length);
              for(let i = 0; i < field.getChildStructs().length; i++){
                this.BWListIndicies.writeUInt32(field.getChildStructs()[i].index);
              }
            }
            break;
          case GFFDataType.ORIENTATION:
            //Export the Orientation data to the FieldData block and record the offset with the field
            // WriteFieldQuaternion writes W,X,Y,Z.
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeSingle(field.getOrientation().w);
            this.BWFieldData.writeSingle(field.getOrientation().x);
            this.BWFieldData.writeSingle(field.getOrientation().y);
            this.BWFieldData.writeSingle(field.getOrientation().z);
            break;
          case GFFDataType.RESREF:
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeByte(field.value.length);
            this.BWFieldData.writeChars(field.value);
            break;
          case GFFDataType.SHORT:
            this.BWFields.writeInt32(field.value);
            break;
          case GFFDataType.STRUCT:
            this.BWFields.writeUInt32( field.getChildStructs()[0].index );//Write the struct index value
            break;
          case GFFDataType.VECTOR:
            //Export the vector data to the FieldData block and record the offset with the field
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeSingle(field.getVector().x);
            this.BWFieldData.writeSingle(field.getVector().y);
            this.BWFieldData.writeSingle(field.getVector().z);
            break;
          case GFFDataType.VOID:
            this.BWFields.writeUInt32(this.BWFieldData.position);
            this.BWFieldData.writeUInt32(field.getVoid().length);
            this.BWFieldData.writeBytes(field.getVoid());
            break;
          case GFFDataType.WORD:
            this.BWFields.writeUInt32(field.value);
            break;
          default:
            throw('Unknown');
        }
      }catch(e){
        console.error('GFFObject Write Field Error', e);
        throw e;
      }
    }
  }

  exportLabel(label = ""){
    //PadRight is not implemented in JavaScript
    let newLabel = this.padRight(label, '\0', 16);
    this.BWLabels.writeChars(newLabel.substr(0, 16));
  }

  padRight(str = "", pad = '\0', count = 16){
    let newLabel = str;
    while(newLabel.length < count){
      newLabel+=pad;
    }
    return newLabel;
  }

}
