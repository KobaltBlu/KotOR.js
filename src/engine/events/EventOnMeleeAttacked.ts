import { GameEvent } from "@engine/events/GameEvent";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { GameEventType } from "@core/enums/events/GameEventType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

/**
 * EventOnMeleeAttacked class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EventOnMeleeAttacked.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EventOnMeleeAttacked extends GameEvent {

  constructor(){
    super();

    //Event Type
    this.type = GameEventType.EventOnMeleeAttacked;

  }

  eventDataFromStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      
    }
  }

  /** A blow saved in mid-air still counts as an attack once it lands. */
  execute(){
    const object = this.getObject();
    const attacker = this.getCaller();
    if(!object || !attacker) return;
    object.combatData.lastAttacker = attacker;
    object.onAttacked(CombatActionType.ATTACK);
  }

  export(){
    let struct = new GFFStruct( 0xABCD );

    struct.addField( new GFFField(GFFDataType.DWORD, 'CallerId') ).setValue( this.exportCallerId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Day') ).setValue(this.day);
    let eventData = struct.addField( new GFFField(GFFDataType.STRUCT, 'EventData') );
    //eventData.addChildStruct(this.script.saveEventSituation);
    struct.addField( new GFFField(GFFDataType.DWORD, 'EventId') ).setValue(this.type);
    struct.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( this.exportObjectId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Time') ).setValue(this.time);

    return struct;
  }

}

