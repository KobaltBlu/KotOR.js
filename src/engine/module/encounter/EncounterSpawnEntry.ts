import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * EncounterSpawnEntry class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EncounterSpawnEntry.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EncounterSpawnEntry {

  spawnResref = '';
  spawnCR = 0;
  /** The creature, made but still waiting for a free spot. */
  creature: Creature | undefined;

  save(){
    let struct = new GFFStruct();

    struct.addField( new GFFField(GFFDataType.RESREF, 'SpawnResRef') ).setValue(this.spawnResref);
    struct.addField( new GFFField(GFFDataType.FLOAT, 'SpawnCR') ).setValue(this.spawnCR);

    return struct;
  }

  static FromStruct( struct: GFFStruct ){
    if(struct instanceof GFFStruct){
      let entry = new EncounterSpawnEntry();

      if(struct.hasField('SpawnResRef'))
        entry.spawnResref = struct.getFieldByLabel('SpawnResRef').getValue();

      if(struct.hasField('SpawnCR'))
        entry.spawnCR = struct.getFieldByLabel('SpawnCR').getValue();

      return entry;
    }
    return undefined;
  }

}