import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { IOdysseyArrayDefinition } from "@core/interface/odyssey/IOdysseyArrayDefinition";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { readMdxInterleavedFloats } from "@engine/odyssey/binary/OdysseyModelMdxAttributeReader";

/**
 * OdysseyModelNodeSkin class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyModelNodeSkin.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
 export class OdysseyModelNodeSkin extends OdysseyModelNodeMesh {
  weights_def: IOdysseyArrayDefinition;
  MDXBoneWeightOffset: number;
  MDXBoneIndexOffset: number;
  boneMapOffset: number;
  boneMapCount: number;
  boneQuaternionDefinition: IOdysseyArrayDefinition;
  bonePositionDefinition: IOdysseyArrayDefinition;
  boneConstantsDefinition: IOdysseyArrayDefinition;
  bone_parts: number[];
  /** The two bytes after the bone parts. */
  bonePartsPadding: number = 0;
  weights: Float32Array | number[];
  boneIdx: Float32Array | number[];
  bone_mapping: number[];
  bone_constants: number[];
  bone_quaternions: Quaternion[];
  bone_translations: Vector3[];
  bone_inverse_matrix: Matrix4[];

  constructor(parent: OdysseyModelNode){
    super(parent);
    this.type |= OdysseyModelNodeType.Skin;
  }

  readBinary(odysseyModel: OdysseyModel){
    super.readBinary(odysseyModel);

    this.weights_def = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);

    this.MDXBoneWeightOffset = this.odysseyModel.mdlReader.readUInt32();
    this.MDXBoneIndexOffset = this.odysseyModel.mdlReader.readUInt32();
    this.boneMapOffset = this.odysseyModel.mdlReader.readUInt32();
    this.boneMapCount = this.odysseyModel.mdlReader.readUInt32();

    this.boneQuaternionDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);
    this.bonePositionDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);
    this.boneConstantsDefinition = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);

    this.bone_parts = [];

    //Models appear have up to 17 bones. Not sure if this is the limit or just the known max used.
    //Example: c_ithorian.mdl uses 17 bones, while most other models use 16
    for(let i = 0; i < 17; i++){
      this.bone_parts[i] = this.odysseyModel.mdlReader.readUInt16();
    }
    this.bonePartsPadding = this.odysseyModel.mdlReader.readUInt16();

    this.bone_mapping = [];
    this.bone_constants = [];
    this.bone_quaternions = [];
    this.bone_translations = [];
    this.bone_inverse_matrix = [];

    const mdxBuffer = this.odysseyModel.mdxReader.buffer;
    const stride = this.MDXDataSize | 0;
    const n = this.verticesCount | 0;
    const base = this.MDXNodeDataOffset | 0;
    this.weights = readMdxInterleavedFloats(mdxBuffer, base, stride, this.MDXBoneWeightOffset, n, 4);
    this.boneIdx = readMdxInterleavedFloats(mdxBuffer, base, stride, this.MDXBoneIndexOffset, n, 4);

    if (this.boneMapCount > 0) {
      this.odysseyModel.mdlReader.seek(this.odysseyModel.fileHeader.modelDataOffset + this.boneMapOffset);
      for(let i = 0; i < this.boneMapCount; i++){
        this.bone_mapping[i] = this.odysseyModel.mdlReader.readSingle();
      }
    

      //Inverse Bone Quaternions
      if (this.boneQuaternionDefinition.count > 0) {
        this.odysseyModel.mdlReader.seek(this.odysseyModel.fileHeader.modelDataOffset + this.boneQuaternionDefinition.offset);
        for(let i = 0; i < this.boneQuaternionDefinition.count; i++){
          let w = this.odysseyModel.mdlReader.readSingle();
          this.bone_quaternions[i] = new Quaternion(this.odysseyModel.mdlReader.readSingle(), this.odysseyModel.mdlReader.readSingle(), this.odysseyModel.mdlReader.readSingle(), w);
        }
      }

      //Inverse Bone Translations
      if (this.bonePositionDefinition.count > 0) {
        this.odysseyModel.mdlReader.seek(this.odysseyModel.fileHeader.modelDataOffset + this.bonePositionDefinition.offset);
        for(let i = 0; i < this.bonePositionDefinition.count; i++){
          this.bone_translations[i] = new Vector3(this.odysseyModel.mdlReader.readSingle(), this.odysseyModel.mdlReader.readSingle(), this.odysseyModel.mdlReader.readSingle());
        }
      }

      //Unused Array of Bytes
      if (this.boneConstantsDefinition.count > 0) {
        this.odysseyModel.mdlReader.seek(this.odysseyModel.fileHeader.modelDataOffset + this.boneConstantsDefinition.offset);
        for(let i = 0; i < this.boneConstantsDefinition.count; i++){
          this.bone_constants[i] = this.odysseyModel.mdlReader.readUInt32();
        }
      }

      //Rebuild the inverse bone matrix from the QBone and TBone values
      if (this.bonePositionDefinition.count > 0) {
        for(let i = 0; i < this.bonePositionDefinition.count; i++){
          this.bone_inverse_matrix[i] = new Matrix4();
          this.bone_inverse_matrix[i].compose( this.bone_translations[i], this.bone_quaternions[i], new Vector3(1, 1, 1) );
        }
      }
    }

  }

}
