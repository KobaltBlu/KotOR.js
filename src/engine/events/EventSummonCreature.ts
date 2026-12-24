import { GameEventType } from "@core/enums/events/GameEventType";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameState } from "@engine/runtime/GameState";
import { GameEvent } from "@engine/events/GameEvent";
import type { Creature } from "@engine/module/creature/Creature";
import type { Area } from "@engine/module/area/Area";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { Vector3 } from "@math";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * EventSummonCreature — event type 0x18 from effect apply.
 * Places a pre-created summon into the area at the stored position.
 *
 * @file EventSummonCreature.ts
 */
export class EventSummonCreature extends GameEvent {

  summonId = 0;
  position = new Vector3();

  constructor(){
    super();
    this.type = GameEventType.EventSummonCreature;
  }

  eventDataFromStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      this.summonId = struct.getFieldByLabel('SummonId')?.getValue() ?? 0;
      this.position.x = struct.getFieldByLabel('PositionX')?.getValue() ?? 0;
      this.position.y = struct.getFieldByLabel('PositionY')?.getValue() ?? 0;
      this.position.z = struct.getFieldByLabel('PositionZ')?.getValue() ?? 0;
    }
  }

  execute(){
    const creature = GameState.GameObjectManager.GetObjectById(this.summonId) as Creature;
    if(!isCreature(creature)){
      return;
    }

    creature.position.copy(this.position);
    const area = (this.getObject() as Area)
      || creature.area
      || GameState.module?.area;
    if(!area) return;

    area.attachObject(creature);
    void creature.loadModel?.().then((model: GpuOdysseyModel) => {
      if(!model) return;
      model.userData.gameObject = creature;
      model.hasCollision = true;
      model.name = creature.getTag?.() || model.name;
      GameState.group?.creatures?.add(creature.container);
      creature.getCurrentRoom?.();
      creature.onSpawn?.();
    });
  }

  saveEventData(){
    const struct = new GFFStruct(0x5555);
    struct.addField( new GFFField(GFFDataType.DWORD, 'SummonId') ).setValue(this.summonId);
    struct.addField( new GFFField(GFFDataType.FLOAT, 'PositionX') ).setValue(this.position.x);
    struct.addField( new GFFField(GFFDataType.FLOAT, 'PositionY') ).setValue(this.position.y);
    struct.addField( new GFFField(GFFDataType.FLOAT, 'PositionZ') ).setValue(this.position.z);
    return struct;
  }

  export(){
    const struct = new GFFStruct( 0xABCD );

    struct.addField( new GFFField(GFFDataType.DWORD, 'CallerId') ).setValue( this.exportCallerId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Day') ).setValue(this.day);
    const eventData = struct.addField( new GFFField(GFFDataType.STRUCT, 'EventData') );
    eventData.addChildStruct( this.saveEventData() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'EventId') ).setValue(this.type);
    struct.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( this.exportObjectId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Time') ).setValue(this.time);

    return struct;
  }

}
