import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";

/** A mesh's bounds, centre, radius and total face area, from its vertices and faces. */
export function meshBounds(mesh: OdysseyModelNodeMesh): {
  min: [number, number, number];
  max: [number, number, number];
  average: [number, number, number];
  radius: number;
  totalArea: number;
} {
  const v = mesh.vertices ?? [];
  const count = Math.floor(v.length / 3);
  // The box always takes in the node's own origin.
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [0, 0, 0];
  for(let i = 0; i < count; i++){
    for(let a = 0; a < 3; a++){
      const value = v[i * 3 + a];
      if(value < min[a]) min[a] = value;
      if(value > max[a]) max[a] = value;
    }
  }
  // The centre is the mean of the distinct vertex positions (a vertex split
  // at a UV seam counts once).
  const average: [number, number, number] = [0, 0, 0];
  const seen = new Set<string>();
  for(let i = 0; i < count; i++){
    const key = `${v[i * 3]},${v[i * 3 + 1]},${v[i * 3 + 2]}`;
    if(seen.has(key)) continue;
    seen.add(key);
    for(let k = 0; k < 3; k++) average[k] += v[i * 3 + k];
  }
  if(seen.size) for(let k = 0; k < 3; k++) average[k] /= seen.size;
  let totalArea = 0;
  const faces: ArrayLike<number> = mesh.faceIndices ?? [];
  for(let f = 0; f < (mesh.faceCount | 0); f++){
    totalArea += triangleArea(v, faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]);
  }
  // The radius reaches the farthest vertex from the centre.
  let radius = 0;
  for(let i = 0; i < count; i++){
    const d = Math.hypot(v[i * 3] - average[0], v[i * 3 + 1] - average[1], v[i * 3 + 2] - average[2]);
    if(d > radius) radius = d;
  }
  return { min, max, average, radius, totalArea };
}

function triangleArea(v: ArrayLike<number>, a: number, b: number, c: number): number {
  const ux = v[b * 3] - v[a * 3], uy = v[b * 3 + 1] - v[a * 3 + 1], uz = v[b * 3 + 2] - v[a * 3 + 2];
  const wx = v[c * 3] - v[a * 3], wy = v[c * 3 + 1] - v[a * 3 + 1], wz = v[c * 3 + 2] - v[a * 3 + 2];
  return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
}

/**
 * For each face edge (a-b, b-c, c-a), the first other face that shares it,
 * or -1. Edges match on vertex positions, so faces split at UV seams still
 * meet.
 */
export function faceAdjacency(mesh: OdysseyModelNodeMesh): Int16Array {
  const count = mesh.faceCount | 0;
  const v = mesh.vertices ?? [];
  const faces: ArrayLike<number> = mesh.faceIndices ?? [];
  const out = new Int16Array(count * 3).fill(-1);
  const point = (i: number) => `${v[i * 3]},${v[i * 3 + 1]},${v[i * 3 + 2]}`;
  const edges = new Map<string, number[]>();
  for(let f = 0; f < count; f++){
    for(let e = 0; e < 3; e++){
      const pa = point(faces[f * 3 + e]), pb = point(faces[f * 3 + ((e + 1) % 3)]);
      const key = pa < pb ? `${pa}|${pb}` : `${pb}|${pa}`;
      const list = edges.get(key);
      if(list) list.push(f * 3 + e); else edges.set(key, [f * 3 + e]);
    }
  }
  for(const list of edges.values()){
    for(const edge of list){
      const face = Math.floor(edge / 3);
      const other = list.find((x) => Math.floor(x / 3) !== face);
      if(other !== undefined) out[edge] = Math.floor(other / 3);
    }
  }
  return out;
}

/**
 * Vertex normals: each vertex takes the area-weighted sum of the normals of
 * the faces that use it. With smoothing groups, faces at the same position
 * that share a group with the vertex's own faces count too, so a split
 * vertex stays smooth across the split and hard across group borders.
 */
export function vertexNormals(mesh: OdysseyModelNodeMesh): Float32Array {
  const v = mesh.vertices ?? [];
  const count = Math.floor(v.length / 3);
  const faces: ArrayLike<number> = mesh.faceIndices ?? [];
  const faceCount = mesh.faceCount | 0;
  const groups = mesh.faceSmoothingGroups;
  // Each face's normal; its length is twice its area, so sums weight by area.
  const normals = new Float32Array(faceCount * 3);
  for(let f = 0; f < faceCount; f++){
    const a = faces[f * 3], b = faces[f * 3 + 1], c = faces[f * 3 + 2];
    const ux = v[b * 3] - v[a * 3], uy = v[b * 3 + 1] - v[a * 3 + 1], uz = v[b * 3 + 2] - v[a * 3 + 2];
    const wx = v[c * 3] - v[a * 3], wy = v[c * 3 + 1] - v[a * 3 + 1], wz = v[c * 3 + 2] - v[a * 3 + 2];
    normals[f * 3] = uy * wz - uz * wy;
    normals[f * 3 + 1] = uz * wx - ux * wz;
    normals[f * 3 + 2] = ux * wy - uy * wx;
  }
  const out = new Float32Array(count * 3);
  const add = (i: number, f: number) => { out[i * 3] += normals[f * 3]; out[i * 3 + 1] += normals[f * 3 + 1]; out[i * 3 + 2] += normals[f * 3 + 2]; };

  if(groups?.length && groups.some((g) => g !== 0)){
    const point = (i: number) => `${v[i * 3]},${v[i * 3 + 1]},${v[i * 3 + 2]}`;
    const facesAt = new Map<string, number[]>();
    const ownGroups = new Uint32Array(count);
    for(let f = 0; f < faceCount; f++){
      for(let k = 0; k < 3; k++){
        const i = faces[f * 3 + k];
        ownGroups[i] |= groups[f];
        const key = point(i);
        const list = facesAt.get(key);
        if(list){ if(!list.includes(f)) list.push(f); } else facesAt.set(key, [f]);
      }
    }
    for(let i = 0; i < count; i++){
      for(const f of facesAt.get(point(i)) ?? []){
        const uses = faces[f * 3] === i || faces[f * 3 + 1] === i || faces[f * 3 + 2] === i;
        if(uses || (groups[f] & ownGroups[i])) add(i, f);
      }
    }
  }else{
    for(let f = 0; f < faceCount; f++){
      add(faces[f * 3], f); add(faces[f * 3 + 1], f); add(faces[f * 3 + 2], f);
    }
  }
  for(let i = 0; i < count; i++){
    const length = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1;
    out[i * 3] /= length; out[i * 3 + 1] /= length; out[i * 3 + 2] /= length;
  }
  return out;
}

/**
 * The three directions a bump map is read along at each vertex: the second
 * runs against the texture's U, the third is the vertex normal, and the first
 * is square to both. That holds for mirrored textures too.
 */
export function vertexTangents(mesh: OdysseyModelNodeMesh): { tangents: Float32Array; bitangents: Float32Array; normals: Float32Array; computed: any[] } {
  const v = mesh.vertices ?? [], uv = mesh.tvectors?.[0] ?? [], n = mesh.normals ?? [], faces: ArrayLike<number> = mesh.faceIndices ?? [];
  const count = Math.floor(v.length / 3);
  const tangents = new Float32Array(count * 3), bitangents = new Float32Array(count * 3);
  const normals = Float32Array.from({ length: count * 3 }, (_, i) => n[i] ?? 0);
  for(let f = 0; f < (mesh.faceCount | 0); f++){
    const [a, b, c] = [faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]];
    const v1 = uv[b * 2 + 1] - uv[a * 2 + 1], v2 = uv[c * 2 + 1] - uv[a * 2 + 1];
    const area = (uv[b * 2] - uv[a * 2]) * v2 - (uv[c * 2] - uv[a * 2]) * v1;
    if(!area) continue;
    const along = [0, 1, 2].map((k) => ((v[c * 3 + k] - v[a * 3 + k]) * v1 - (v[b * 3 + k] - v[a * 3 + k]) * v2) / area);
    const length = Math.hypot(...along) || 1;
    for(const corner of [a, b, c]) for(let k = 0; k < 3; k++) bitangents[corner * 3 + k] += along[k] / length;
  }
  for(let i = 0; i < count * 3; i += 3){
    unit(bitangents, i);
    for(let k = 0; k < 3; k++){
      const y = i + (k + 1) % 3, z = i + (k + 2) % 3;
      tangents[i + k] = bitangents[y] * normals[z] - bitangents[z] * normals[y];
    }
    unit(tangents, i);
    // The games' own meshes with no UVs to go by have these two along X.
    if(!tangents[i] && !tangents[i + 1] && !tangents[i + 2]) tangents[i] = bitangents[i] = 1;
  }
  return { tangents, bitangents, normals, computed: [] };
}

function unit(values: Float32Array, at: number): void {
  const length = Math.hypot(values[at], values[at + 1], values[at + 2]) || 1;
  for(let k = 0; k < 3; k++) values[at + k] /= length;
}
