import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import {
  MDX_SENTINEL_NON_SKIN,
  MDX_SENTINEL_SKIN,
} from "@engine/odyssey/binary/OdysseyModelBinaryLayout";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";

type MDXMeshEntry = {
  mesh: OdysseyModelNodeMesh;
  isSkin: boolean;
};

/**
 * Builds an MDX blob: per-mesh interleaved vertex data, an end row, and a gap between meshes.
 */
export class OdysseyModelBinaryMDXWriter {
  static write(model: OdysseyModel): Uint8Array {
    const meshes = this.collectMeshes(model);
    if (meshes.length === 0) {
      return new Uint8Array(0);
    }

    // Each mesh's rows go in a block of their own, joined once at the end.
    const blocks: Uint8Array[] = [];
    let length = 0;
    for (let i = 0; i < meshes.length; i++) {
      const { mesh, isSkin } = meshes[i];
      const stride = mesh.MDXDataSize || this.inferStride(mesh);
      if (stride <= 0 || mesh.verticesCount <= 0) {
        continue;
      }

      // Meshes are spaced as the original tools did: as many bytes as the
      // last one ran past a 16-byte boundary (not a true alignment).
      const gap = length % 16;
      if (blocks.length && gap) {
        blocks.push(new Uint8Array(gap));
        length += gap;
      }

      const block = new Uint8Array((mesh.verticesCount + 1) * stride);
      mesh.MDXNodeDataOffset = length;
      this.writeMeshVertices(block, mesh, stride);

      // The end row: the sentinel in the position, zero elsewhere, but a
      // skin's first bone weight is one.
      const end = new DataView(block.buffer, mesh.verticesCount * stride, stride);
      const sentinel = isSkin ? MDX_SENTINEL_SKIN : MDX_SENTINEL_NON_SKIN;
      end.setFloat32(0, sentinel, true);
      end.setFloat32(4, sentinel, true);
      end.setFloat32(8, sentinel, true);
      if (isSkin && mesh instanceof OdysseyModelNodeSkin) {
        const weightAt = mesh.MDXBoneWeightOffset;
        if (weightAt >= 12 && weightAt + 4 <= stride) {
          end.setFloat32(weightAt, 1, true);
        }
      }

      blocks.push(block);
      length += block.length;
    }

    const out = new Uint8Array(length);
    let at = 0;
    for (const block of blocks) {
      out.set(block, at);
      at += block.length;
    }
    return out;
  }

  private static collectMeshes(model: OdysseyModel): MDXMeshEntry[] {
    const nonSkin: MDXMeshEntry[] = [];
    const skin: MDXMeshEntry[] = [];

    const walk = (node: OdysseyModelNode) => {
      if (node instanceof OdysseyModelNodeMesh) {
        const entry: MDXMeshEntry = {
          mesh: node,
          isSkin: (node.nodeType & OdysseyModelNodeType.Skin) === OdysseyModelNodeType.Skin,
        };
        if (entry.isSkin) {
          skin.push(entry);
        } else {
          nonSkin.push(entry);
        }
      }
      for (const child of node.children) {
        walk(child);
      }
    };

    if (model.rootNode) {
      walk(model.rootNode);
    }
    // Plain meshes go in name-table order, then skins in tree order.
    const nameOrder = (entry: MDXMeshEntry) =>
      typeof entry.mesh.nameIndex === "number" ? entry.mesh.nameIndex : Number.MAX_SAFE_INTEGER;
    nonSkin.sort((a, b) => nameOrder(a) - nameOrder(b));
    // The animated meshes of the clips have rows of their own.
    const clips = (model.animations ?? []).flatMap((animation) => clipMeshes(animation))
      .map((mesh): MDXMeshEntry => ({ mesh, isSkin: false }));
    return [...nonSkin, ...skin, ...clips];
  }

  private static inferStride(mesh: OdysseyModelNodeMesh): number {
    let stride = 0;
    const add = (n: number) => {
      stride += n;
    };
    const flags = mesh.MDXDataBitmap;
    if (flags & OdysseyModelMDXFlag.VERTEX) add(12);
    if (flags & OdysseyModelMDXFlag.NORMAL) add(12);
    if (mesh.MDXVertexColorsOffset >= 0) add(4);
    if (flags & OdysseyModelMDXFlag.UV1) add(8);
    if (flags & OdysseyModelMDXFlag.UV2) add(8);
    if (flags & OdysseyModelMDXFlag.UV3) add(8);
    if (flags & OdysseyModelMDXFlag.UV4) add(8);
    if (flags & OdysseyModelMDXFlag.TANGENT1) add(36);
    if (flags & OdysseyModelMDXFlag.TANGENT2) add(36);
    if (flags & OdysseyModelMDXFlag.TANGENT3) add(36);
    if (flags & OdysseyModelMDXFlag.TANGENT4) add(36);
    if (mesh instanceof OdysseyModelNodeSkin) {
      add(16);
      add(16);
    }
    return stride || mesh.MDXDataSize || 0;
  }

  private static writeMeshVertices(
    block: Uint8Array,
    mesh: OdysseyModelNodeMesh,
    stride: number,
  ): void {
    const flags = mesh.MDXDataBitmap;
    const n = mesh.verticesCount;
    const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
    let rowAt = 0;

    const putF32 = (byteOff: number, value: number) => {
      if (byteOff < 0 || byteOff + 4 > stride) return;
      dv.setFloat32(rowAt + byteOff, value, true);
    };

    for (let i = 0; i < n; i++) {
      rowAt = i * stride;
      const vi = i * 3;
      const ui = i * 2;

      if (flags & OdysseyModelMDXFlag.VERTEX) {
        putF32(mesh.MDXVertexOffset, mesh.vertices[vi] ?? 0);
        putF32(mesh.MDXVertexOffset + 4, mesh.vertices[vi + 1] ?? 0);
        putF32(mesh.MDXVertexOffset + 8, mesh.vertices[vi + 2] ?? 0);
      }
      if (flags & OdysseyModelMDXFlag.NORMAL) {
        putF32(mesh.MDXVertexNormalsOffset, mesh.normals[vi] ?? 0);
        putF32(mesh.MDXVertexNormalsOffset + 4, mesh.normals[vi + 1] ?? 0);
        putF32(mesh.MDXVertexNormalsOffset + 8, mesh.normals[vi + 2] ?? 0);
      }
      // The game reads vertex colors as red, green and blue bytes.
      if (mesh.MDXVertexColorsOffset >= 0 && mesh.MDXVertexColorsOffset + 3 <= stride) {
        for (let c = 0; c < 3; c++) {
          const value = Math.round(Math.min(1, Math.max(0, mesh.colors[vi + c] ?? 0)) * 255);
          dv.setUint8(rowAt + mesh.MDXVertexColorsOffset + c, value);
        }
      }
      if (flags & OdysseyModelMDXFlag.UV1 && mesh.MDXUVOffset1 >= 0) {
        putF32(mesh.MDXUVOffset1, mesh.tvectors[0][ui] ?? 0);
        putF32(mesh.MDXUVOffset1 + 4, mesh.tvectors[0][ui + 1] ?? 0);
      }
      if (flags & OdysseyModelMDXFlag.UV2 && mesh.MDXUVOffset2 >= 0) {
        putF32(mesh.MDXUVOffset2, mesh.tvectors[1][ui] ?? 0);
        putF32(mesh.MDXUVOffset2 + 4, mesh.tvectors[1][ui + 1] ?? 0);
      }
      if (flags & OdysseyModelMDXFlag.UV3 && mesh.MDXUVOffset3 >= 0 && mesh.tvectors[2]?.length) {
        putF32(mesh.MDXUVOffset3, mesh.tvectors[2][ui] ?? 0);
        putF32(mesh.MDXUVOffset3 + 4, mesh.tvectors[2][ui + 1] ?? 0);
      }
      if (flags & OdysseyModelMDXFlag.UV4 && mesh.MDXUVOffset4 >= 0 && mesh.tvectors[3]?.length) {
        putF32(mesh.MDXUVOffset4, mesh.tvectors[3][ui] ?? 0);
        putF32(mesh.MDXUVOffset4 + 4, mesh.tvectors[3][ui + 1] ?? 0);
      }
      if (flags & OdysseyModelMDXFlag.TANGENT1 && mesh.tangent1) {
        this.putTangentRow(putF32, mesh.offsetToMdxTangent1, mesh.tangent1, i);
      }
      if (flags & OdysseyModelMDXFlag.TANGENT2 && mesh.tangent2) {
        this.putTangentRow(putF32, mesh.offsetToMdxTangent2, mesh.tangent2, i);
      }
      if (flags & OdysseyModelMDXFlag.TANGENT3 && mesh.tangent3) {
        this.putTangentRow(putF32, mesh.offsetToMdxTangent3, mesh.tangent3, i);
      }
      if (flags & OdysseyModelMDXFlag.TANGENT4 && mesh.tangent4) {
        this.putTangentRow(putF32, mesh.offsetToMdxTangent4, mesh.tangent4, i);
      }
      if (mesh instanceof OdysseyModelNodeSkin) {
        const wi = i * 4;
        putF32(mesh.MDXBoneWeightOffset, mesh.weights[wi] ?? 0);
        putF32(mesh.MDXBoneWeightOffset + 4, mesh.weights[wi + 1] ?? 0);
        putF32(mesh.MDXBoneWeightOffset + 8, mesh.weights[wi + 2] ?? 0);
        putF32(mesh.MDXBoneWeightOffset + 12, mesh.weights[wi + 3] ?? 0);
        putF32(mesh.MDXBoneIndexOffset, mesh.boneIdx[wi] ?? 0);
        putF32(mesh.MDXBoneIndexOffset + 4, mesh.boneIdx[wi + 1] ?? 0);
        putF32(mesh.MDXBoneIndexOffset + 8, mesh.boneIdx[wi + 2] ?? 0);
        putF32(mesh.MDXBoneIndexOffset + 12, mesh.boneIdx[wi + 3] ?? 0);
      }
    }
  }

  private static putTangentRow(
    putF32: (byteOff: number, value: number) => void,
    baseOff: number,
    tangent: { tangents: ArrayLike<number>; bitangents: ArrayLike<number>; normals: ArrayLike<number> },
    i: number,
  ): void {
    if (baseOff < 0) return;
    const j = i * 3;
    putF32(baseOff, tangent.tangents[j] ?? 0);
    putF32(baseOff + 4, tangent.tangents[j + 1] ?? 0);
    putF32(baseOff + 8, tangent.tangents[j + 2] ?? 0);
    putF32(baseOff + 12, tangent.bitangents[j] ?? 0);
    putF32(baseOff + 16, tangent.bitangents[j + 1] ?? 0);
    putF32(baseOff + 20, tangent.bitangents[j + 2] ?? 0);
    putF32(baseOff + 24, tangent.normals[j] ?? 0);
    putF32(baseOff + 28, tangent.normals[j + 1] ?? 0);
    putF32(baseOff + 32, tangent.normals[j + 2] ?? 0);
  }
}
