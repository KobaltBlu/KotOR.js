import { Geometry, Material, Mesh } from "@gpu";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";

/** The walkmesh (AABB) faces an MDL node carries: typed arrays, or parsed faces. */
export interface AabbNodeFaces {
  vertices?: ArrayLike<number>;
  faceCount?: number;
  faceIndices?: ArrayLike<number>;
  faceMaterialIndices?: ArrayLike<number>;
  faces?: readonly { a: number; b: number; c: number; materialIndex: number }[];
}

/** Non-indexed triangles of an AABB node, each face in its surface material's colour. */
export function aabbTriangles(node: AabbNodeFaces): { positions: Float32Array; colors: Float32Array } {
  const typed = !!node.faceIndices && (node.faceCount ?? 0) > 0;
  const count = typed ? node.faceCount! | 0 : node.faces?.length ?? 0;
  const vertices = node.vertices ?? [];
  const positions = new Float32Array(count * 9);
  const colors = new Float32Array(count * 9);
  for (let f = 0; f < count; f++) {
    let a: number, b: number, c: number, material: number;
    if (typed) {
      a = node.faceIndices![f * 3]; b = node.faceIndices![f * 3 + 1]; c = node.faceIndices![f * 3 + 2];
      material = node.faceMaterialIndices?.[f] ?? 0;
    } else {
      const face = node.faces![f];
      a = face.a; b = face.b; c = face.c; material = face.materialIndex;
    }
    const color = OdysseyWalkMesh.colorForMaterialIndex(material);
    const corners = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const v = corners[k] * 3, o = f * 9 + k * 3;
      positions[o] = vertices[v] ?? 0; positions[o + 1] = vertices[v + 1] ?? 0; positions[o + 2] = vertices[v + 2] ?? 0;
      colors[o] = color.r; colors[o + 1] = color.g; colors[o + 2] = color.b;
    }
  }
  return { positions, colors };
}

/**
 * An editor view of an MDL walkmesh node: its faces in their surface
 * colours, half transparent, unlit and not writing depth (Forge's walkmesh
 * layer shows and hides it with the node).
 */
export function buildAabbMesh(node: AabbNodeFaces): Mesh | null {
  const { positions, colors } = aabbTriangles(node);
  if (!positions.length) return null;
  const geometry = new Geometry();
  geometry.setAttribute('position', positions, 3);
  geometry.setAttribute('color', colors, 3);
  const material = new Material();
  material.name = 'aabb';
  material.shader = 'basic';
  material.constants.USE_LIGHTING = false;
  material.transparent = true;
  material.opacity = 0.5;
  material.depthWrite = false;
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = false;
  return mesh;
}
