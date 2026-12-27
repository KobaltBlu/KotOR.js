import { isTrigger } from "@engine/module/guards/isTrigger";
import { isCreature } from "@engine/module/guards/isCreature";
import { isProtectedFromDestroy } from "@engine/module/creature/destroyProtection";
import { GameEvent } from "@engine/events/GameEvent";
import { findItemHolder, notifyModuleItemLost } from "@engine/actions/itemTransfer";
import { isItem } from "@engine/module/guards/isItem";
import { GameEventType } from "@core/enums/events/GameEventType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

/**
 * EventDestroyObject class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EventDestroyObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EventDestroyObject extends GameEvent {

  constructor(){
    super();

    //Event Type
    this.type = GameEventType.EventDestroyObject;

  }

  eventDataFromStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      
    }
  }

  execute(){
    const object = this.getObject();
    if(!object || object.destroyed){ return; }
    if(isCreature(object)){
      if(object.willDestroy || isProtectedFromDestroy(object)){ return; }
      object.setDelayUntilFade(0);
      object.setDelayUntilDestroy(0);
      object.setWillDestroy(true);
      return;
    }
    if(isTrigger(object) && object.isDestroyable === false){ return; }
    const holder = isItem(object) ? findItemHolder(object) : undefined;
    object.destroy();
    if(isItem(object) && holder) notifyModuleItemLost(object, holder);
  }

  export(){
    let struct = new GFFStruct( 0xABCD );

    struct.addField( new GFFField(GFFDataType.DWORD, 'CallerId') ).setValue( this.exportCallerId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Day') ).setValue(this.day);
    struct.addField( new GFFField(GFFDataType.DWORD, 'EventId') ).setValue(this.type);
    struct.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( this.exportObjectId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Time') ).setValue(this.time);

    return struct;
  }

}

