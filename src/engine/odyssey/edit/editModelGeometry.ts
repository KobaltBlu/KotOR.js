/**
 * Change a mesh node's geometry: flip its faces, work out its normals
 * again, scale it, or move its pivot to its centre; and rebuild the face
 * tree of an AABB (walkmesh) node.
 *
 * Every change ends by working out again what the file keeps beside the
 * vertices and faces: each face's plane and neighbours, the bounds, the
 * centre, the radius and the total area, and an AABB node's tree.
 *
 * @file editModelGeometry.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Box3, Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyModelAABBNode } from "@engine/interface/odyssey/IOdysseyModelAABBNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";
import { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { aabbSplitFlags } from "@engine/odyssey/export/odysseyModelAsciiParser";
import { setNodeRestPosition } from "@engine/odyssey/edit/editModelNode";

export class GeometryEditError extends Error {}

type Vec = { x: number; y: number; z: number };
type Tangents = { tangents: ArrayLike<number> & { [i: number]: number }; bitangents: ArrayLike<number> & { [i: number]: number }; normals: ArrayLike<number> & { [i: number]: number } };

/** Whether a node has geometry these edits can change. */
export function hasGeometry(node: OdysseyModelNode | undefined): node is OdysseyModelNodeMesh {
  return node instanceof OdysseyModelNodeMesh && (node.verticesCount | 0) > 0 && (node.faceCount | 0) > 0;
}

function isSkin(mesh: OdysseyModelNodeMesh): boolean {
  return !!(mesh.nodeType & OdysseyModelNodeType.Skin);
}

function vertex(mesh: OdysseyModelNodeMesh, i: number): Vector3 {
  const v = mesh.vertices;
  return new Vector3(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
}

/** The vertex's position as a key: vertices at one place share it. */
function placeKey(mesh: OdysseyModelNodeMesh, i: number): string {
  const v = mesh.vertices;
  return `${v[i * 3]},${v[i * 3 + 1]},${v[i * 3 + 2]}`;
}

function tangentBlocks(mesh: OdysseyModelNodeMesh): Tangents[] {
  const m = mesh as any;
  return [m.tangent1, m.tangent2, m.tangent3, m.tangent4].filter((t) => t?.normals?.length);
}

/** Work out again each face's plane and neighbours, the bounds, centre, radius and area, and an AABB node's tree. */
export function refreshMeshData(mesh: OdysseyModelNodeMesh): void {
  const faceCount = mesh.faceCount | 0;
  const vertexCount = mesh.verticesCount | 0;
  const f = mesh.faceIndices;

  if (!mesh.faceNormals || mesh.faceNormals.length !== faceCount * 3) mesh.faceNormals = new Float32Array(faceCount * 3);
  if (!mesh.faceDistances || mesh.faceDistances.length !== faceCount) mesh.faceDistances = new Float32Array(faceCount);
  if (!mesh.faceAdjacent || mesh.faceAdjacent.length !== faceCount * 3) mesh.faceAdjacent = new Int16Array(faceCount * 3);

  // Each face's plane: its normal by its winding, and the distance that puts its corners on it.
  let area = 0;
  const ab = new Vector3(), ac = new Vector3();
  for (let i = 0; i < faceCount; i++) {
    const a = vertex(mesh, f[i * 3]), b = vertex(mesh, f[i * 3 + 1]), c = vertex(mesh, f[i * 3 + 2]);
    const n = ab.subVectors(b, a).cross(ac.subVectors(c, a));
    area += n.length() / 2;
    n.normalize();
    mesh.faceNormals[i * 3] = n.x;
    mesh.faceNormals[i * 3 + 1] = n.y;
    mesh.faceNormals[i * 3 + 2] = n.z;
    mesh.faceDistances[i] = -n.dot(a);
  }
  mesh._totalArea = area;

  // Each face's neighbour across each side: side k runs from corner k to the next.
  // Vertices at one place count as one, so faces meet across texture seams.
  const sides = new Map<string, number[]>();
  const sideKey = (i: number, k: number) => {
    const p = placeKey(mesh, f[i * 3 + k]), q = placeKey(mesh, f[i * 3 + ((k + 1) % 3)]);
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };
  for (let i = 0; i < faceCount; i++) {
    for (let k = 0; k < 3; k++) {
      const key = sideKey(i, k);
      const list = sides.get(key);
      if (list) list.push(i); else sides.set(key, [i]);
    }
  }
  for (let i = 0; i < faceCount; i++) {
    for (let k = 0; k < 3; k++) {
      const other = sides.get(sideKey(i, k))!.find((j) => j !== i);
      mesh.faceAdjacent[i * 3 + k] = other ?? -1;
    }
  }

  // Bounds (which always take in the node's own origin), and the centre of the
  // places vertices stand (each place once) with the radius around it.
  const box = new Box3(new Vector3(), new Vector3());
  const places = new Map<string, number>();
  for (let i = 0; i < vertexCount; i++) {
    box.expandByPoint(vertex(mesh, i));
    places.set(placeKey(mesh, i), i);
  }
  const average = new Vector3();
  places.forEach((i) => average.add(vertex(mesh, i)));
  if (places.size) average.divideScalar(places.size);
  let radius = 0;
  places.forEach((i) => { radius = Math.max(radius, vertex(mesh, i).distanceTo(average)); });
  mesh.boundingBox = { min: box.min.clone(), max: box.max.clone() };
  mesh.average = average;
  mesh.radius = radius;

  // The drawn index list follows the faces.
  if (mesh.indices && mesh.indices.length === faceCount * 3) {
    for (let i = 0; i < faceCount * 3; i++) mesh.indices[i] = f[i];
  }
  mesh.clearFaceCache();

  if (mesh instanceof OdysseyModelNodeAABB) rebuildAabbTree(mesh);
}

/**
 * Build an AABB node's face tree again. Each box holds its faces exactly;
 * a box's faces are put in order along its longest side by their centres,
 * and the first half (rounded down) go in the first child, the rest in the
 * second. Each parent records the direction from its first child to its
 * second, as the game would work it out.
 */
export function rebuildAabbTree(mesh: OdysseyModelNodeAABB): void {
  const faceCount = mesh.faceCount | 0;
  const f = mesh.faceIndices;
  if (!faceCount) { mesh.rootAABBNode = undefined as any; return; }
  const faceBoxes: Box3[] = [];
  const centres: Vector3[] = [];
  for (let i = 0; i < faceCount; i++) {
    const a = vertex(mesh, f[i * 3]), b = vertex(mesh, f[i * 3 + 1]), c = vertex(mesh, f[i * 3 + 2]);
    faceBoxes.push(new Box3().setFromPoints([a, b, c]));
    centres.push(a.add(b).add(c).divideScalar(3));
  }
  const axes = ['x', 'y', 'z'] as const;
  const build = (faces: number[]): IOdysseyModelAABBNode => {
    const box = new Box3();
    for (const i of faces) box.union(faceBoxes[i]);
    const node: IOdysseyModelAABBNode = {
      type: 'AABB', box, leftNodeOffset: 0, rightNodeOffset: 0,
      faceIdx: -1, mostSignificantPlane: 0, leftNode: undefined, rightNode: undefined, face: undefined,
    };
    if (faces.length === 1) {
      node.faceIdx = faces[0];
      return node;
    }
    const size = box.getSize(new Vector3());
    const axis = size.x >= size.y && size.x >= size.z ? axes[0] : size.y >= size.z ? axes[1] : axes[2];
    const sorted = [...faces].sort((p, q) => centres[p][axis] - centres[q][axis] || p - q);
    const half = Math.floor(sorted.length / 2);
    node.leftNode = build(sorted.slice(0, half));
    node.rightNode = build(sorted.slice(half));
    node.mostSignificantPlane = aabbSplitFlags(node);
    return node;
  };
  mesh.rootAABBNode = build([...Array(faceCount).keys()]);
}

/** Turn every face the other way: its corners run backwards and its normals point the other side. */
export function flipFaces(mesh: OdysseyModelNodeMesh): void {
  const f = mesh.faceIndices;
  for (let i = 0; i < (mesh.faceCount | 0); i++) {
    const b = f[i * 3 + 1];
    f[i * 3 + 1] = f[i * 3 + 2];
    f[i * 3 + 2] = b;
  }
  const n = mesh.normals;
  for (let i = 0; i < (n?.length ?? 0); i++) n[i] = -n[i];
  for (const t of tangentBlocks(mesh)) for (let i = 0; i < t.normals.length; i++) t.normals[i] = -t.normals[i];
  refreshMeshData(mesh);
}

/**
 * Work out each vertex's normal again from the faces around it, larger
 * faces counting for more. Vertices at one place are smoothed together
 * (across texture seams) when their faces share a smoothing group, or
 * always when the mesh has no groups.
 */
export function recalculateNormals(mesh: OdysseyModelNodeMesh): void {
  const faceCount = mesh.faceCount | 0;
  const vertexCount = mesh.verticesCount | 0;
  const f = mesh.faceIndices;
  const groups = mesh.faceSmoothingGroups && mesh.faceSmoothingGroups.length === faceCount ? mesh.faceSmoothingGroups : undefined;
  const ab = new Vector3(), ac = new Vector3();
  const faceNormal: Vector3[] = [];
  for (let i = 0; i < faceCount; i++) {
    const a = vertex(mesh, f[i * 3]), b = vertex(mesh, f[i * 3 + 1]), c = vertex(mesh, f[i * 3 + 2]);
    faceNormal.push(ab.subVectors(b, a).cross(ac.subVectors(c, a)).clone()); // length is twice the area
  }
  // The faces that touch each place, and those that use each vertex.
  const atPlace = new Map<string, number[]>();
  const ofVertex: number[][] = Array.from({ length: vertexCount }, (): number[] => []);
  for (let i = 0; i < faceCount; i++) {
    for (let k = 0; k < 3; k++) {
      const v = f[i * 3 + k];
      ofVertex[v]?.push(i);
      const key = placeKey(mesh, v);
      const list = atPlace.get(key);
      if (list) list.push(i); else atPlace.set(key, [i]);
    }
  }
  const normals = mesh.normals && mesh.normals.length === vertexCount * 3 ? mesh.normals : new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) {
    const own = ofVertex[v];
    let mask = 0;
    if (groups) for (const i of own) mask |= groups[i];
    const sum = new Vector3();
    const used = new Set<number>(own);
    for (const i of atPlace.get(placeKey(mesh, v)) ?? []) {
      if (!groups || (groups[i] & mask) || used.has(i)) used.add(i);
    }
    used.forEach((i) => sum.add(faceNormal[i]));
    if (sum.lengthSq() > 0) sum.normalize(); else sum.set(0, 0, 1);
    normals[v * 3] = sum.x;
    normals[v * 3 + 1] = sum.y;
    normals[v * 3 + 2] = sum.z;
  }
  mesh.normals = normals;
  for (const t of tangentBlocks(mesh)) for (let i = 0; i < Math.min(t.normals.length, normals.length); i++) t.normals[i] = normals[i];
  refreshMeshData(mesh);
}

/** Change every sampled position of an animated mesh: its own samples, and those `model`'s clips play on it. */
function editSamples(mesh: OdysseyModelNodeMesh, model: OdysseyModel | undefined, change: (row: { [i: number]: number }, at: number) => void): void {
  const name = String(mesh.name ?? '').toLowerCase();
  const clips = (model?.animations ?? []).flatMap((clip) => clipMeshes(clip)).filter((m) => String(m.name ?? '').toLowerCase() === name);
  for (const samples of [mesh, ...clips]) {
    if (!(samples instanceof OdysseyModelNodeAnimMesh)) continue;
    for (const row of samples.animVerts) change(row, 0);
    for (let i = 0; i < samples.positionTracks.length; i += 3) change(samples.positionTracks, i);
    if (samples !== mesh) for (let i = 0; i < (samples.vertices?.length ?? 0); i += 3) change(samples.vertices, i);
  }
}

/** Scale the mesh about its own origin, with what `model`'s clips play on it. A skin can't be: its bones place it. */
export function scaleMesh(mesh: OdysseyModelNodeMesh, scale: Vec, model?: OdysseyModel): void {
  if (isSkin(mesh)) throw new GeometryEditError("A skin's vertices are placed by its bones, so it can't be scaled here.");
  if (!scale.x || !scale.y || !scale.z) throw new GeometryEditError('A scale of zero would flatten the mesh.');
  const s = [scale.x, scale.y, scale.z];
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i++) v[i] *= s[i % 3];
  editSamples(mesh, model, (row, at) => { for (let k = 0; k < 3; k++) row[at + k] *= s[k]; });
  // Normals follow the inverse scale; tangents follow the scale.
  const rescale = (arr: ArrayLike<number> & { [i: number]: number } | undefined, by: (k: number) => number) => {
    if (!arr?.length) return;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const x = arr[i] * by(0), y = arr[i + 1] * by(1), z = arr[i + 2] * by(2);
      const l = Math.hypot(x, y, z) || 1;
      arr[i] = x / l; arr[i + 1] = y / l; arr[i + 2] = z / l;
    }
  };
  rescale(mesh.normals, (k) => 1 / s[k]);
  for (const t of tangentBlocks(mesh)) {
    rescale(t.normals, (k) => 1 / s[k]);
    rescale(t.tangents, (k) => s[k]);
    rescale(t.bitangents, (k) => s[k]);
  }
  // Mirroring on an odd number of axes turns the faces inside out; turn them back.
  if (s[0] * s[1] * s[2] < 0) {
    const f = mesh.faceIndices;
    for (let i = 0; i < (mesh.faceCount | 0); i++) { const b = f[i * 3 + 1]; f[i * 3 + 1] = f[i * 3 + 2]; f[i * 3 + 2] = b; }
  }
  refreshMeshData(mesh);
}

/**
 * Move the mesh's pivot to the centre of its bounds: the vertices move one
 * way and the node the other, so nothing moves in the model, and the
 * node's children keep their places. Returns how far the pivot moved, in
 * the node's own space. What `model`'s clips play on the mesh moves with it.
 */
export function centerMeshPivot(mesh: OdysseyModelNodeMesh, model?: OdysseyModel): Vec {
  if (isSkin(mesh)) throw new GeometryEditError("A skin's vertices are placed by its bones, so its pivot can't move.");
  const box = new Box3();
  for (let i = 0; i < (mesh.verticesCount | 0); i++) box.expandByPoint(vertex(mesh, i));
  const offset = box.getCenter(new Vector3());
  if (offset.lengthSq() < 1e-12) return { x: 0, y: 0, z: 0 };
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i += 3) { v[i] -= offset.x; v[i + 1] -= offset.y; v[i + 2] -= offset.z; }
  editSamples(mesh, model, (row, at) => { row[at] -= offset.x; row[at + 1] -= offset.y; row[at + 2] -= offset.z; });
  // The node moves by the offset as its parent sees it: turned by the node's own rotation.
  const q = mesh.quaternion;
  const moved = offset.clone().applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w));
  setNodeRestPosition(mesh, { x: mesh.position.x + moved.x, y: mesh.position.y + moved.y, z: mesh.position.z + moved.z });
  for (const child of mesh.children ?? []) {
    setNodeRestPosition(child, { x: child.position.x - offset.x, y: child.position.y - offset.y, z: child.position.z - offset.z });
  }
  refreshMeshData(mesh);
  return { x: offset.x, y: offset.y, z: offset.z };
}
