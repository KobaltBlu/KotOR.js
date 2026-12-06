/**
 * Deep copy of a GFF struct.
 *
 * @file cloneGffStruct.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";

/** Deep copy of a GFF struct, so each key gets its own control struct. */
export function cloneGffStruct(src: GFFStruct): GFFStruct {
  const out = new GFFStruct(src.getType());
  for(const field of src.getFields()){
    const type = field.getType();
    const copy = new GFFField(type, field.getLabel());
    if(type === GFFDataType.STRUCT || type === GFFDataType.LIST){
      for(const child of field.getChildStructs()) copy.addChildStruct(cloneGffStruct(child));
    }else if(type === GFFDataType.VECTOR){
      const v = field.getVector();
      copy.setVector({ x: v.x, y: v.y, z: v.z });
    }else if(type === GFFDataType.ORIENTATION){
      const o = field.getOrientation();
      copy.setOrientation({ x: o.x, y: o.y, z: o.z, w: o.w });
    }else if(type === GFFDataType.CEXOLOCSTRING){
      copy.setCExoLocString(field.getCExoLocString());
    }else{
      copy.setValue(field.getValue());
    }
    out.addField(copy);
  }
  return out;
}
