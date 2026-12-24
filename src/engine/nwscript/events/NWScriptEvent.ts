import { NWScriptEventType } from "@core/enums/nwscript/NWScriptEventType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GameState } from "@engine/runtime/GameState";
import { EventConversation } from "@engine/nwscript/events/EventConversation";
import { EventSpellCastAt } from "@engine/nwscript/events/EventSpellCastAt";
import { EventUserDefined } from "@engine/nwscript/events/EventUserDefined";
import { EventActivateItem } from "@engine/nwscript/events/EventActivateItem";
// import { GameObjectManager } from "@engine/managers";

/**
 * NWScriptEvent class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file NWScriptEvent.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class NWScriptEvent {
  type: NWScriptEventType;
  intList: any[];
  floatList: any[];
  stringList: any[];
  objectList: any[];

  constructor(){
    this.intList = [];
    this.floatList = [];
    this.stringList = [];
    this.objectList = [];
  }

  setIntList(intList: any[] = []){
    if(Array.isArray(intList)){
      this.intList = intList;
    }
  }

  setInt(nOffset = 0, nValue = 0){
    this.intList[nOffset] = nValue;
  }

  getInt(nOffset = 0){
    return this.intList[nOffset];
  }

  setFloatList(floatList: any[] = []){
    if(Array.isArray(floatList)){
      this.floatList = floatList;
    }
  }

  setFloat(nOffset = 0, nValue = 0){
    this.floatList[nOffset] = nValue;
  }

  getFloat(nOffset = 0){
    return this.floatList[nOffset];
  }

  setStringList(stringList: any[] = []){
    if(Array.isArray(stringList)){
      this.stringList = stringList;
    }
  }

  setString(nOffset = 0, nValue = ''){
    this.stringList[nOffset] = nValue;
  }

  getString(nOffset = 0){
    return this.stringList[nOffset];
  }

  setObjectList(objectList: any[] = []){
    if(Array.isArray(objectList)){
      this.objectList = objectList;
    }
  }

  setObject(nOffset = 0, nValue?: any){
    if(typeof nValue === 'object'){
      nValue = nValue.id;
    }else if(!nValue || (typeof nValue == 'undefined')){
      nValue = undefined;
    }

    this.objectList[nOffset] = nValue;
  }

  getObject(nOffset = 0){
    return (typeof this.objectList[nOffset] === 'object') ? this.objectList[nOffset] : GameState.GameObjectManager.GetObjectById(this.objectList[nOffset]);
  }

  save(){

    let eventStruct = new GFFStruct(2);
    eventStruct.addField( new GFFField(GFFDataType.WORD, 'EventType') ).setValue(this.type);

    // Lists are written only when they hold something, as in the original games
    const intList = this.intList.length ? eventStruct.addField( new GFFField(GFFDataType.LIST, 'IntList') ) : undefined;
    for(let i = 0; i < this.intList.length; i++){
      let intStruct = new GFFStruct(0x69);
      intStruct.addField( new GFFField(GFFDataType.INT, "Parameter").setValue(this.getInt(i) || 0));
      intList.addChildStruct(intStruct);
    }

    const floatList = this.floatList.length ? eventStruct.addField( new GFFField(GFFDataType.LIST, 'FloatList') ) : undefined;
    for(let i = 0; i < this.floatList.length; i++){
      let floatStruct = new GFFStruct(0x69);
      floatStruct.addField( new GFFField(GFFDataType.FLOAT, "Parameter").setValue(this.getFloat(i) || 0.0));
      floatList.addChildStruct(floatStruct);
    }

    const stringList = this.stringList.length ? eventStruct.addField( new GFFField(GFFDataType.LIST, 'StringList') ) : undefined;
    for(let i = 0; i < this.stringList.length; i++){
      let stringStruct = new GFFStruct(0x69);
      stringStruct.addField( new GFFField(GFFDataType.CEXOSTRING, "Parameter").setValue(this.getString(i) || ''));
      stringList.addChildStruct(stringStruct);
    }

    const objectList = this.objectList.length ? eventStruct.addField( new GFFField(GFFDataType.LIST, 'ObjectList') ) : undefined;
    for(let i = 0; i < this.objectList.length; i++){
      let objectStruct = new GFFStruct(0x69);
      objectStruct.addField( new GFFField(GFFDataType.DWORD, "Parameter").setValue( this.getObject(i)?.id ?? 2130706432 ));
      objectList.addChildStruct(objectStruct);
    }

    return eventStruct;

  }

}
