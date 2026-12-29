import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { IOdysseyArrayDefinition } from "@core/interface/odyssey/IOdysseyArrayDefinition";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { populateAnimMeshFromDecoded } from "@engine/odyssey/domain/populateMeshFromDecoded";

/**
 * Animated mesh (AnimMesh, node type 0x00A1).
 *
 * Extends TriMesh with time-sampled vertex positions and texture coordinates.
 * Binary layout: the TriMesh extra, then a 56-byte AnimMesh extra. A clip's
 * node may be one too, and then its samples are the ones that clip plays.
 * 
 * @see <https://synchro.codeberg.page/rakata/api/rakata_formats/mdl/types/struct.MdlAnimMesh.html>
 */
export class OdysseyModelNodeAnimMesh extends OdysseyModelNodeMesh {
  /** AnimMesh sampling period. */
  samplePeriod: number = 0;

  /** Animated vertex positions. */
  animVerts: [number, number, number][] = [];

  /** Animated texture coordinates, 3 floats per entry. */
  animTVerts: [number, number, number][] = [];

  /** Animated vertex normals, 3 floats per entry. Neither game draws with them. */
  animNormals: Float32Array = new Float32Array(0);

  /** Frames in {@link positionTracks} and {@link uvTracks}. */
  positionFrames: number = 0;
  uvFrames: number = 0;

  /** What the games play: each vertex's positions (3 floats a frame), vertex by vertex. See animMeshTracks. */
  positionTracks: Float32Array = new Float32Array(0);
  /** Each vertex's texture coordinates (2 floats a frame), vertex by vertex. */
  uvTracks: Float32Array = new Float32Array(0);

  animVertsArrayDefinition: IOdysseyArrayDefinition;
  animTVertsArrayDefinition: IOdysseyArrayDefinition;
  animNormalsArrayDefinition: IOdysseyArrayDefinition;

  constructor(parent: OdysseyModelNode) {
    super(parent);
    this.type |= OdysseyModelNodeType.Anim;
  }

  readBinary(odysseyModel: OdysseyModel) {
    super.readBinary(odysseyModel);

    const base = odysseyModel.fileHeader.modelDataOffset;

    const samplePeriod = this.odysseyModel.mdlReader.readSingle();

    this.animVertsArrayDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);
    this.animTVertsArrayDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);

    const animVerts = this.readVec3Array(base, this.animVertsArrayDefinition);
    const animTVerts = this.readVec3Array(base, this.animTVertsArrayDefinition);

    this.animNormalsArrayDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);
    const animNormals = this.readFloats(base + this.animNormalsArrayDefinition.offset, this.animNormalsArrayDefinition.count * 3);

    const positionsAt = this.odysseyModel.mdlReader.readUInt32();
    const uvsAt = this.odysseyModel.mdlReader.readUInt32();
    let positionFrames = this.odysseyModel.mdlReader.readUInt32();
    let uvFrames = this.odysseyModel.mdlReader.readUInt32();
    const positionTracks = this.readFloats(base + positionsAt, positionFrames * this.verticesCount * 3);
    const uvTracks = this.readFloats(base + uvsAt, uvFrames * this.verticesCount * 2);
    if (!positionTracks.length) positionFrames = 0;
    if (!uvTracks.length) uvFrames = 0;

    populateAnimMeshFromDecoded(this, {
      samplePeriod,
      animVerts,
      animTVerts,
      animNormals,
      positionFrames,
      positionTracks,
      uvFrames,
      uvTracks,
    });
  }

  /** A copy of `count` floats; none if the file ends before they do. */
  private readFloats(at: number, count: number): Float32Array {
    const reader = this.odysseyModel.mdlReader;
    if (!count || at + count * 4 > reader.buffer.byteLength) {
      if (count) console.warn(`${this.name}: animated mesh samples run past the end of the model`);
      return new Float32Array(0);
    }
    return OdysseyModelUtility.ReadArrayFloats(reader, at, count).slice();
  }

  private readVec3Array(
    modelDataOffset: number,
    def: IOdysseyArrayDefinition,
  ): [number, number, number][] {
    if (!def?.count) {
      return [];
    }

    const floats = OdysseyModelUtility.ReadArrayFloats(
      this.odysseyModel.mdlReader,
      modelDataOffset + def.offset,
      def.count * 3,
    );

    const out: [number, number, number][] = new Array(def.count);
    for (let i = 0; i < def.count; i++) {
      const j = i * 3;
      out[i] = [floats[j], floats[j + 1], floats[j + 2]];
    }
    return out;
  }
}
