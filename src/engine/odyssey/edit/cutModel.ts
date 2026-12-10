/**
 * Cut a model at a plane and keep one side of it.
 *
 * The plane is square to one of the model's axes, in the model's own space
 * (as its root sees it). Faces wholly on the kept side stay, faces wholly
 * on the other side go, and faces the plane crosses are cut along it: each
 * new corner takes its place, normal, colour, texture and lightmap
 * coordinates and tangents from the two corners of the side it lies on, so
 * the cut faces draw as the whole ones did.
 *
 * Only plain meshes are cut. Walkmeshes (AABB nodes) are left as they are,
 * as are skins, dangly meshes, animated meshes and sabers, whose vertices
 * carry data a cut can't share out; the result names any of those the
 * plane crosses.
 *
 * @file cutModel.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { GeometryEditError, refreshMeshData } from "@engine/odyssey/edit/editModelGeometry";

export type CutAxis = 'x' | 'y' | 'z';

export interface CutPlane {
  axis: CutAxis;
  /** Where the plane crosses the axis, in the model's space. */
  position: number;
  /** Keep what lies below the position along the axis, or above it. */
  keep: 'below' | 'above';
}

export interface CutResult {
  /** Meshes the plane crossed, which were cut. */
  cut: string[];
  /** Meshes wholly on the far side, left with no faces. */
  emptied: string[];
  /** Meshes the plane crossed that can't be cut (walkmeshes, skins and the like). */
  skipped: string[];
}

/** Corners this close to the plane count as on it. */
const ON_PLANE = 1e-5;
/** The most vertices a mesh can hold: faces index them with 16 bits. */
const MAX_VERTICES = 0xffff;

const UNCUTTABLE = OdysseyModelNodeType.AABB | OdysseyModelNodeType.Skin | OdysseyModelNodeType.Dangly
  | OdysseyModelNodeType.Anim | OdysseyModelNodeType.Saber;

/** Whether the cut can change a mesh's faces (plain meshes only). */
export function isCuttableMesh(node: OdysseyModelNode | undefined): boolean {
  return node instanceof OdysseyModelNodeMesh && !(node.nodeType & UNCUTTABLE);
}

/** The node's rest transform in the model's space: its own, then each parent's up to the root. */
export function nodeModelMatrix(node: OdysseyModelNode): Matrix4 {
  const matrix = new Matrix4();
  const one = new Vector3(1, 1, 1);
  for (let at: OdysseyModelNode | undefined = node; at; at = at.parent) {
    const q = at.quaternion;
    const local = new Matrix4().compose(
      new Vector3(at.position.x, at.position.y, at.position.z),
      new Quaternion(q.x, q.y, q.z, q.w),
      one,
    );
    matrix.premultiply(local);
  }
  return matrix;
}

function meshesOf(model: OdysseyModel): OdysseyModelNodeMesh[] {
  const out: OdysseyModelNodeMesh[] = [];
  const visit = (node: OdysseyModelNode) => {
    if (node instanceof OdysseyModelNodeMesh) out.push(node);
    node.children?.forEach(visit);
  };
  if (model.rootNode) visit(model.rootNode);
  return out;
}

/**
 * Each vertex's distance past the plane toward the kept side (negative on
 * the side that goes), with corners near the plane put on it.
 */
function sideDistances(mesh: OdysseyModelNodeMesh, plane: CutPlane): Float64Array {
  const count = mesh.verticesCount | 0;
  const matrix = nodeModelMatrix(mesh);
  const sign = plane.keep === 'below' ? -1 : 1;
  const out = new Float64Array(count);
  const p = new Vector3();
  const v = mesh.vertices;
  for (let i = 0; i < count; i++) {
    p.set(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).applyMatrix4(matrix);
    const d = sign * (p[plane.axis] - plane.position);
    out[i] = Math.abs(d) < ON_PLANE ? 0 : d;
  }
  return out;
}

type Floats = ArrayLike<number> & { [i: number]: number };
type VertexList = Float32Array | number[];

/** A per-vertex list of `size` values, grown as cut corners are added. */
class Channel {
  readonly values: number[];
  constructor(readonly source: Floats, readonly size: number, readonly unit: boolean) {
    this.values = Array.from(source as ArrayLike<number>);
  }
  /** Add the value between vertices a and b, `t` of the way to b. */
  between(a: number, b: number, t: number): void {
    const s = this.size, out: number[] = [];
    for (let k = 0; k < s; k++) {
      const x = this.values[a * s + k] ?? 0, y = this.values[b * s + k] ?? 0;
      out.push(x + (y - x) * t);
    }
    if (this.unit) {
      const length = Math.hypot(...out) || 1;
      for (let k = 0; k < s; k++) out[k] /= length;
    }
    this.values.push(...out);
  }
  /** The values of the kept vertices, in their new order, as the type they came in. */
  keep(order: number[]): VertexList {
    const s = this.size;
    const out: VertexList = this.source instanceof Float32Array ? new Float32Array(order.length * s) : new Array<number>(order.length * s);
    order.forEach((old, i) => { for (let k = 0; k < s; k++) out[i * s + k] = this.values[old * s + k] ?? 0; });
    return out;
  }
}

/** Work out one mesh's cut: how to make it, or null when the plane leaves the mesh as it is. */
function planMeshCut(mesh: OdysseyModelNodeMesh, d: Float64Array): (() => void) | null {
  const faceCount = mesh.faceCount | 0;
  const vertexCount = mesh.verticesCount | 0;
  const f = mesh.faceIndices;
  const distances = Array.from(d);

  // Every per-vertex list the file keeps, each the length the vertices give it.
  const channels: { set: (values: VertexList) => void; channel: Channel }[] = [];
  const add = (values: Floats | undefined, size: number, unit: boolean, set: (values: VertexList) => void) => {
    if (values && values.length >= vertexCount * size && vertexCount) channels.push({ channel: new Channel(values, size, unit), set });
  };
  add(mesh.vertices, 3, false, (v) => { mesh.vertices = v; });
  add(mesh.normals, 3, true, (v) => { mesh.normals = v; });
  add(mesh.colors, 3, false, (v) => { mesh.colors = v; });
  (mesh.tvectors ?? []).forEach((uv, i) => add(uv, 2, false, (v) => { mesh.tvectors[i] = v; }));
  for (const name of ['tangent1', 'tangent2', 'tangent3', 'tangent4'] as const) {
    const t = mesh[name];
    if (!t) continue;
    add(t.tangents as Floats, 3, true, (v) => { t.tangents = v as any; });
    add(t.bitangents as Floats, 3, true, (v) => { t.bitangents = v as any; });
    add(t.normals as Floats, 3, true, (v) => { t.normals = v as any; });
  }

  // A corner on the side between a and b, made once and shared by the faces on that side.
  const made = new Map<string, number>();
  let next = vertexCount;
  const corner = (a: number, b: number): number => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const known = made.get(key);
    if (known !== undefined) return known;
    const [p, q] = a < b ? [a, b] : [b, a];
    const t = distances[p] / (distances[p] - distances[q]);
    for (const { channel } of channels) channel.between(p, q, t);
    distances.push(0);
    made.set(key, next);
    return next++;
  };

  const faces: number[] = [];
  const materials: number[] = [];
  const groups: number[] = [];
  const groupsOf = mesh.faceSmoothingGroups?.length === faceCount ? mesh.faceSmoothingGroups : undefined;
  let changed = false;
  for (let i = 0; i < faceCount; i++) {
    const tri = [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
    const ds = tri.map((v) => distances[v]);
    const keep = (polygon: number[]) => {
      for (let k = 1; k + 1 < polygon.length; k++) {
        faces.push(polygon[0], polygon[k], polygon[k + 1]);
        materials.push(mesh.faceMaterialIndices?.[i] ?? 0);
        groups.push(groupsOf?.[i] ?? 0);
      }
    };
    if (ds.every((x) => x >= 0)) { keep(tri); continue; }
    changed = true;
    if (ds.every((x) => x <= 0)) continue;
    // Walk the corners in order, keeping those on the kept side and adding one where each side crosses.
    const polygon: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      const da = ds[k], db = ds[(k + 1) % 3];
      if (da >= 0) polygon.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) polygon.push(corner(a, b));
    }
    if (polygon.length >= 3) keep(polygon);
  }
  if (!changed) return null;

  // Keep only the vertices a face still uses, in their old order.
  const used = new Uint8Array(next);
  for (const v of faces) used[v] = 1;
  const order: number[] = [];
  const remap = new Int32Array(next).fill(-1);
  for (let v = 0; v < next; v++) if (used[v]) { remap[v] = order.length; order.push(v); }
  if (order.length > MAX_VERTICES) {
    throw new GeometryEditError(`Cutting "${mesh.name}" would leave it ${order.length} vertices, more than a mesh can hold.`);
  }

  return () => {
    for (const { channel, set } of channels) set(channel.keep(order));
    const count = faces.length / 3;
    mesh.verticesCount = order.length;
    mesh.faceCount = count;
    mesh.faceIndices = Uint16Array.from(faces, (v) => remap[v]);
    mesh.faceMaterialIndices = Uint32Array.from(materials);
    mesh.faceSmoothingGroups = groupsOf ? Uint32Array.from(groups) : undefined;
    mesh.faceNormals = new Float32Array(count * 3);
    mesh.faceDistances = new Float32Array(count);
    mesh.faceAdjacent = new Int16Array(count * 3);
    mesh.indices = Uint32Array.from(mesh.faceIndices);
    refreshMeshData(mesh);
  };
}

/** The box the model's meshes fill, in the model's space, or null when it has none. */
export function modelExtent(model: OdysseyModel): { min: Vector3; max: Vector3 } | null {
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  const p = new Vector3();
  for (const mesh of meshesOf(model)) {
    const matrix = nodeModelMatrix(mesh);
    const v = mesh.vertices;
    for (let i = 0; i < (mesh.verticesCount | 0); i++) {
      p.set(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).applyMatrix4(matrix);
      min.min(p);
      max.max(p);
    }
  }
  return min.x <= max.x ? { min, max } : null;
}

/** Whether the model's bounds hold its meshes (some files keep a stock box instead). */
function boundsHoldMeshes(model: OdysseyModel): boolean {
  const mh = model.modelHeader, extent = modelExtent(model);
  if (!mh || !extent) return false;
  const e = 1e-3;
  return mh.boundingMinX <= extent.min.x + e && mh.boundingMinY <= extent.min.y + e && mh.boundingMinZ <= extent.min.z + e
    && mh.boundingMaxX >= extent.max.x - e && mh.boundingMaxY >= extent.max.y - e && mh.boundingMaxZ >= extent.max.z - e;
}

/** Fit the model's bounds to its meshes again, in the model's space. */
function refitModelBounds(model: OdysseyModel): void {
  const mh = model.modelHeader, extent = modelExtent(model);
  if (!mh || !extent) return;
  mh.boundingMinX = extent.min.x; mh.boundingMinY = extent.min.y; mh.boundingMinZ = extent.min.z;
  mh.boundingMaxX = extent.max.x; mh.boundingMaxY = extent.max.y; mh.boundingMaxZ = extent.max.z;
}

/**
 * Cut the model at a plane square to one of its axes and keep one side.
 * Throws GeometryEditError, changing nothing, when the plane cuts nothing.
 */
export function cutModelAtPlane(model: OdysseyModel, plane: CutPlane): CutResult {
  if (!['x', 'y', 'z'].includes(plane.axis)) throw new GeometryEditError(`"${plane.axis}" isn't an axis.`);
  if (!Number.isFinite(plane.position)) throw new GeometryEditError('The plane needs a position.');
  const result: CutResult = { cut: [], emptied: [], skipped: [] };
  const work: { mesh: OdysseyModelNodeMesh; d: Float64Array }[] = [];
  for (const mesh of meshesOf(model)) {
    if (!(mesh.verticesCount | 0) || !(mesh.faceCount | 0)) continue;
    const d = sideDistances(mesh, plane);
    if (d.every((x) => x >= 0)) continue;
    if (!isCuttableMesh(mesh)) { result.skipped.push(mesh.name); continue; }
    work.push({ mesh, d });
  }
  if (!work.length) {
    throw new GeometryEditError(result.skipped.length
      ? `The plane only crosses meshes that can't be cut: ${result.skipped.join(', ')}.`
      : 'Nothing lies on the side that would be cut away.');
  }
  // Bounds that held the meshes are fitted to them again; a stock box is left as it is.
  const refit = boundsHoldMeshes(model);
  // Every cut is worked out before any is made, so a mesh that can't be cut leaves the model as it was.
  const plans = work.map(({ mesh, d }) => ({ mesh, apply: planMeshCut(mesh, d) }));
  for (const { mesh, apply } of plans) {
    if (!apply) continue;
    apply();
    (mesh.faceCount ? result.cut : result.emptied).push(mesh.name);
  }
  if (refit) refitModelBounds(model);
  return result;
}
