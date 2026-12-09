/**
 * An area's path (.pth) as the module editor edits it: points on the floor
 * and the links between them.
 *
 * @file ForgeAreaPath.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";

/** A path point. The file holds X and Y; Z is the floor under it, for drawing. */
export interface AreaPathPoint {
  x: number;
  y: number;
  z: number;
}

/** Struct types the game's own .pth files use. */
const POINT_STRUCT = 2;
const CONNECTION_STRUCT = 3;

/**
 * Creatures walk between path points to get around what blocks a straight
 * line. A link is two-way: the file lists it under both points.
 */
export class ForgeAreaPath {
  points: AreaPathPoint[] = [];
  /** Each link once, as [lower index, higher index]. */
  links: [number, number][] = [];

  /** Read a .pth. Z is left at 0 for the caller to set from the floor. */
  static fromBuffer(buffer: Uint8Array): ForgeAreaPath {
    return ForgeAreaPath.fromGFF(new GFFObject(buffer));
  }

  static fromGFF(gff: GFFObject): ForgeAreaPath {
    const path = new ForgeAreaPath();
    const pointStructs = gff.RootNode.hasField("Path_Points") ? gff.getFieldByLabel("Path_Points").getChildStructs() : [];
    const connections = gff.RootNode.hasField("Path_Conections") ? gff.getFieldByLabel("Path_Conections").getChildStructs() : [];
    for (const struct of pointStructs) {
      path.points.push({
        x: Number(struct.getFieldByLabel("X")?.getValue() ?? 0),
        y: Number(struct.getFieldByLabel("Y")?.getValue() ?? 0),
        z: 0,
      });
    }
    pointStructs.forEach((struct, index) => {
      const first = Number(struct.getFieldByLabel("First_Conection")?.getValue() ?? 0);
      const count = Number(struct.getFieldByLabel("Conections")?.getValue() ?? 0);
      for (let i = 0; i < count; i++) {
        const destination = Number(connections[first + i]?.getFieldByLabel("Destination")?.getValue());
        if (Number.isInteger(destination) && destination >= 0 && destination < path.points.length) {
          path.link(index, destination);
        }
      }
    });
    return path;
  }

  /** The .pth: each point with its links listed after the previous point's. */
  toGFF(): GFFObject {
    const gff = new GFFObject();
    gff.FileType = "PTH ";
    const root = gff.RootNode;
    const connectionsField = root.addField(new GFFField(GFFDataType.LIST, "Path_Conections"));
    const pointsField = root.addField(new GFFField(GFFDataType.LIST, "Path_Points"));
    let first = 0;
    this.points.forEach((point, index) => {
      const neighbours = this.neighbours(index);
      const struct = new GFFStruct(POINT_STRUCT);
      struct.addField(new GFFField(GFFDataType.DWORD, "First_Conection", first));
      struct.addField(new GFFField(GFFDataType.DWORD, "Conections", neighbours.length));
      struct.addField(new GFFField(GFFDataType.FLOAT, "X", point.x));
      struct.addField(new GFFField(GFFDataType.FLOAT, "Y", point.y));
      pointsField.addChildStruct(struct);
      for (const neighbour of neighbours) {
        const connection = new GFFStruct(CONNECTION_STRUCT);
        connection.addField(new GFFField(GFFDataType.DWORD, "Destination", neighbour));
        connectionsField.addChildStruct(connection);
      }
      first += neighbours.length;
    });
    return gff;
  }

  toBuffer(): Uint8Array {
    return this.toGFF().getExportBuffer();
  }

  /** The points linked to `index`, lowest first. */
  neighbours(index: number): number[] {
    const out: number[] = [];
    for (const [a, b] of this.links) {
      if (a === index) out.push(b);
      else if (b === index) out.push(a);
    }
    return out.sort((x, y) => x - y);
  }

  isLinked(a: number, b: number): boolean {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    return this.links.some(([x, y]) => x === lo && y === hi);
  }

  /** Link two points (no-op for a point to itself or an existing link). */
  link(a: number, b: number): boolean {
    if (a === b || !this.points[a] || !this.points[b] || this.isLinked(a, b)) return false;
    this.links.push(a < b ? [a, b] : [b, a]);
    return true;
  }

  unlink(a: number, b: number): boolean {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const index = this.links.findIndex(([x, y]) => x === lo && y === hi);
    if (index < 0) return false;
    this.links.splice(index, 1);
    return true;
  }

  /** Add a point, linked to `linkTo` when given; returns its index. */
  addPoint(point: AreaPathPoint, linkTo?: number): number {
    this.points.push({ x: point.x, y: point.y, z: point.z });
    const index = this.points.length - 1;
    if (linkTo !== undefined && linkTo >= 0) this.link(index, linkTo);
    return index;
  }

  /** Remove a point and its links; later points move down one. */
  removePoint(index: number): boolean {
    if (!this.points[index]) return false;
    this.points.splice(index, 1);
    this.links = this.links
      .filter(([a, b]) => a !== index && b !== index)
      .map(([a, b]) => [a > index ? a - 1 : a, b > index ? b - 1 : b] as [number, number]);
    return true;
  }

  clone(): ForgeAreaPath {
    const copy = new ForgeAreaPath();
    copy.points = this.points.map((point) => ({ ...point }));
    copy.links = this.links.map(([a, b]) => [a, b] as [number, number]);
    return copy;
  }
}
