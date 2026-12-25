import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { Vector3 } from "@math";
import type { GFFRoot } from '@engine/module/serialization/types';

export type GeometryVertexLabels = 'PointXYZ' | 'XYZ';

export interface GeometryHost {
  geometry?: GFFStruct[];
  vertices: Vector3[];
}

const ORIGIN = new Vector3();

/**
 * Polygon vertex lists — Trigger uses PointX/Y/Z; Encounter uses X/Y/Z.
 * Files store the points relative to the object. `origin` is the object's
 * position for hosts that keep their vertices in world space.
 */
export class GeometrySerializer {
  static deserialize(target: GeometryHost, root: GFFRoot, labels: GeometryVertexLabels, origin: Vector3 = ORIGIN): void {
    if (!root.hasField('Geometry')) return;
    const structs = root.getFieldByLabel('Geometry').getChildStructs?.() || [];
    target.geometry = structs as GFFStruct[];
    target.vertices = [];
    const xLabel = labels === 'PointXYZ' ? 'PointX' : 'X';
    const yLabel = labels === 'PointXYZ' ? 'PointY' : 'Y';
    const zLabel = labels === 'PointXYZ' ? 'PointZ' : 'Z';
    for (let i = 0; i < structs.length; i++) {
      const tgv = structs[i];
      target.vertices[i] = new Vector3(
        tgv.hasField(xLabel) ? tgv.getFieldByLabel(xLabel).getValue() : 0,
        tgv.hasField(yLabel) ? tgv.getFieldByLabel(yLabel).getValue() : 0,
        tgv.hasField(zLabel) ? tgv.getFieldByLabel(zLabel).getValue() : 0,
      ).add(origin);
    }
  }

  static writeField(
    parent: { addField: (f: GFFField) => GFFField },
    source: GeometryHost,
    labels: GeometryVertexLabels,
    structType = 3,
    origin: Vector3 = ORIGIN,
  ): void {
    const geometry = parent.addField(new GFFField(GFFDataType.LIST, 'Geometry'));
    const xLabel = labels === 'PointXYZ' ? 'PointX' : 'X';
    const yLabel = labels === 'PointXYZ' ? 'PointY' : 'Y';
    const zLabel = labels === 'PointXYZ' ? 'PointZ' : 'Z';
    for (let i = 0; i < source.vertices.length; i++) {
      const vertStruct = new GFFStruct(structType);
      vertStruct.addField(new GFFField(GFFDataType.FLOAT, xLabel)).setValue(source.vertices[i].x - origin.x);
      vertStruct.addField(new GFFField(GFFDataType.FLOAT, yLabel)).setValue(source.vertices[i].y - origin.y);
      vertStruct.addField(new GFFField(GFFDataType.FLOAT, zLabel)).setValue(source.vertices[i].z - origin.z);
      geometry.addChildStruct(vertStruct);
    }
  }
}
