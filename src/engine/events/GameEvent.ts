
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";

import { isGameObject } from "@engine/module/guards/isGameObject";

/**
 * GameEvent class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GameEvent.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GameEvent {

  id: number = 0;
  initialized: boolean = false;
  type = 0;
  caller: GameObject;
  object: GameObject;
  day: number;
  time: number;
  callerId: number;
  objectId: number;
  script: NWScriptInstance;

  setDay(nDay: number){
    this.day = nDay;
  }

  setTime(nTime: number){
    this.time = nTime;
  }

  setCallerId(nCallerId: number){
    this.callerId = nCallerId;
  }

  setCaller(caller: GameObject){
    this.caller = caller;
    this.callerId = isGameObject(this.caller) ? this.caller.id : 0;
    return this.caller;
  }

  getCaller(){
    return isGameObject(this.caller) ? this.caller : this.setCaller(GameState.GameObjectManager.GetObjectById(this.callerId));
  }

  setObjectId(nObjectId: number){
    this.objectId = nObjectId;
  }

  setObject(obj: GameObject){
    this.object = obj;
    this.objectId = isGameObject(this.object) ? this.object.id : 0;
    return this.object;
  }

  getObject(){
    return isGameObject(this.object) ? this.object : this.setObject(GameState.GameObjectManager.GetObjectById(this.objectId));
  }

  /** OBJECT_INVALID / sentinel used in event-queue GFF. */
  static readonly INVALID_OBJECT_ID = 2130706432;

  /**
   * The object this event was queued on has been removed from the game, so
   * the event must be thrown away instead of run (for example a creature's
   * DelayCommand that comes due after the creature was destroyed). Events
   * with no object, such as the module's own, are never treated as removed.
   */
  isObjectRemoved(): boolean {
    const id = this.objectId | 0;
    if(!id || id === GameEvent.INVALID_OBJECT_ID) return false;
    return !GameState.GameObjectManager.GetObjectById(id);
  }

  /** Persist CallerId for event-queue save (script caller, else event caller). */
  exportCallerId(): number {
    if(isGameObject(this.script?.caller)){
      return this.script.caller.id;
    }
    if(isGameObject(this.caller)){
      return this.caller.id;
    }
    if((this.callerId | 0) !== 0){
      return this.callerId | 0;
    }
    return GameEvent.INVALID_OBJECT_ID;
  }

  /** Persist ObjectId for event-queue save (script object, else event object). */
  exportObjectId(): number {
    if(isGameObject(this.script?.object)){
      return this.script.object.id;
    }
    if(isGameObject(this.object)){
      return this.object.id;
    }
    if((this.objectId | 0) !== 0){
      return this.objectId | 0;
    }
    return GameEvent.INVALID_OBJECT_ID;
  }

  eventDataFromStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      return;
    }
  }

  execute(){

  }

  export(): any {
    return undefined;
  }

  /** The saved event; one without data of its own has no EventData. */
  protected exportWith(data?: GFFStruct): GFFStruct {
    const struct = new GFFStruct(0xABCD);
    struct.addField( new GFFField(GFFDataType.DWORD, 'CallerId') ).setValue( this.exportCallerId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Day') ).setValue(this.day);
    if(data){
      struct.addField( new GFFField(GFFDataType.STRUCT, 'EventData') ).addChildStruct(data);
    }
    struct.addField( new GFFField(GFFDataType.DWORD, 'EventId') ).setValue(this.type);
    struct.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( this.exportObjectId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Time') ).setValue(this.time);
    return struct;
  }

}
