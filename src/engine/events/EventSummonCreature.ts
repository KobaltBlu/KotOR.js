import { GameEventType } from "@core/enums/events/GameEventType";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameState } from "@engine/runtime/GameState";
import { GameEvent } from "@engine/events/GameEvent";
import type { Creature } from "@engine/module/creature/Creature";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { Vector3 } from "@math";

import { isArea } from "@engine/module/guards/isArea";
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
      const values = (list: string): number[] =>
        (struct.getFieldByLabel(list)?.getChildStructs() ?? []).map((entry) => entry.getFieldByLabel('Parameter')?.getValue());
      const [x, y, z] = values('FloatList');
      // Older saves keep the same under names of their own.
      const older = (label: string): number => struct.getFieldByLabel(label)?.getValue() ?? 0;
      this.summonId = values('ObjectList')[0] ?? older('SummonId');
      this.position.set(x ?? older('PositionX'), y ?? older('PositionY'), z ?? older('PositionZ'));
    }
  }

  execute(){
    const creature = GameState.GameObjectManager.GetObjectById(this.summonId) as Creature;
    if(!isCreature(creature)){
      return;
    }

    creature.position.copy(this.position);
    // Queued on the summoner; older saves queued it on the area.
    const host = this.getObject();
    const area = (isArea(host) ? host : host?.area)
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
    const struct = new GFFStruct(0xDDDD);
    struct.addField( new GFFField(GFFDataType.WORD, 'EventType') ).setValue(0);
    const addList = (label: string, type: GFFDataType, values: number[]) => {
      const list = struct.addField( new GFFField(GFFDataType.LIST, label) );
      for(const value of values){
        const entry = new GFFStruct(0x69);
        entry.addField( new GFFField(type, 'Parameter') ).setValue(value);
        list.addChildStruct(entry);
      }
    };
    addList('FloatList', GFFDataType.FLOAT, this.position.toArray());
    addList('ObjectList', GFFDataType.DWORD, [this.summonId]);
    return struct;
  }

  export(){
    return this.exportWith(this.saveEventData());
  }

}
