import { Matrix4 } from "@math";
import { Geometry, Material, Mesh, type Node } from "@gpu";
import type { LineBuilder } from "@engine/render/gpu/GpuDebugLines";

/** A marker's solid, in its own space (cones and cylinders stand along +Y, centred). */
export type MarkerShape =
  | { kind: 'sphere'; radius: number; widthSegments?: number; heightSegments?: number }
  | { kind: 'box'; x: number; y: number; z: number }
  | { kind: 'cone'; radius: number; height: number; segments?: number }
  | { kind: 'cylinder'; radius: number; height: number; segments?: number }
  /** Arbitrary triangles; `id` names this geometry and must change when it does. */
  | { kind: 'mesh'; id: string; positions: ArrayLike<number>; index: ArrayLike<number> };

/**
 * An editor marker: an unlit solid (a path point, a waypoint cone, a sound
 * radius). `key` is handed back when a pick lands on it.
 */
export interface ForgeMarker {
  key: unknown;
  /** Identifies the marker between frames when several share a `key` (defaults to `key`). */
  id?: unknown;
  /** Where it sits; ignored when `matrix` is given. */
  position?: { x: number; y: number; z: number };
  /** A sphere of this radius when no `shape` is given. */
  radius?: number;
  shape?: MarkerShape;
  /** World matrix (column-major) placing the shape. */
  matrix?: ArrayLike<number>;
  /** 0xRRGGBB, linear. */
  color: number;
  opacity?: number;
  visible?: boolean;
  /** Draw the shape's triangle edges as lines; it stays pickable by its solid. */
  wireframe?: boolean;
  /** Drawn over everything (no depth test). */
  onTop?: boolean;
  /** False keeps it out of picks (a placement preview, an overlay). */
  pickable?: boolean;
  /** Draw both faces (flat polygons). */
  doubleSided?: boolean;
  /** Draw order among markers; later orders draw over earlier ones when `onTop`. */
  renderOrder?: number;
}

interface ShapeData { positions: Float32Array; normals: Float32Array; index: Uint16Array }

/** A unit UV sphere: positions, matching normals and a triangle index. */
export function sphereGeometryData(widthSegments = 16, heightSegments = 12): ShapeData {
  const cols = widthSegments + 1, rows = heightSegments + 1;
  const positions = new Float32Array(cols * rows * 3);
  for (let y = 0; y < rows; y++) {
    const theta = (y / heightSegments) * Math.PI;
    for (let x = 0; x < cols; x++) {
      const phi = (x / widthSegments) * Math.PI * 2;
      const o = (y * cols + x) * 3;
      positions[o] = -Math.cos(phi) * Math.sin(theta);
      positions[o + 1] = Math.cos(theta);
      positions[o + 2] = Math.sin(phi) * Math.sin(theta);
    }
  }
  const index: number[] = [];
  for (let y = 0; y < heightSegments; y++) {
    for (let x = 0; x < widthSegments; x++) {
      const a = y * cols + x, b = a + cols, c = b + 1, d = a + 1;
      if (y !== 0) index.push(a, b, d);
      if (y !== heightSegments - 1) index.push(b, c, d);
    }
  }
  return { positions, normals: positions.slice(), index: Uint16Array.from(index) };
}

/** An axis-aligned box of the given size centred on the origin. */
export function boxGeometryData(x: number, y: number, z: number): ShapeData {
  const hx = x / 2, hy = y / 2, hz = z / 2;
  const positions: number[] = [], normals: number[] = [], index: number[] = [];
  // Each face: normal axis, and two in-plane axes.
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const base = positions.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push((n[0] + u[0] * su + v[0] * sv) * hx, (n[1] + u[1] * su + v[1] * sv) * hy, (n[2] + u[2] * su + v[2] * sv) * hz);
      normals.push(n[0], n[1], n[2]);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), index: Uint16Array.from(index) };
}

/** A cylinder along +Y (a cone when `top` is 0), centred, with caps. */
export function cylinderGeometryData(top: number, bottom: number, height: number, segments = 12): ShapeData {
  const positions: number[] = [], normals: number[] = [], index: number[] = [];
  const half = height / 2;
  const slope = (bottom - top) / height;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    const len = Math.hypot(1, slope);
    positions.push(top * s, half, top * c, bottom * s, -half, bottom * c);
    normals.push(s / len, slope / len, c / len, s / len, slope / len, c / len);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    if (top > 0) index.push(a, b, c);
    index.push(c, b, d);
  }
  for (const [r, y, ny] of [[top, half, 1], [bottom, -half, -1]] as const) {
    if (r <= 0) continue;
    const center = positions.length / 3;
    positions.push(0, y, 0);
    normals.push(0, ny, 0);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(r * Math.sin(a), y, r * Math.cos(a));
      normals.push(0, ny, 0);
    }
    for (let i = 0; i < segments; i++) {
      if (ny > 0) index.push(center, center + 1 + i, center + 2 + i);
      else index.push(center, center + 2 + i, center + 1 + i);
    }
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), index: Uint16Array.from(index) };
}

/** Each distinct triangle edge once, as vertex index pairs (what a wireframe draws). */
export function triangleEdges(index: ArrayLike<number>, positions: ArrayLike<number>): number[] {
  // Weld by position so seams (and per-face box vertices) do not double edges.
  const weld = new Map<string, number>();
  const id = (v: number): number => {
    const k = `${positions[v * 3].toFixed(5)},${positions[v * 3 + 1].toFixed(5)},${positions[v * 3 + 2].toFixed(5)}`;
    let w = weld.get(k);
    if (w === undefined) weld.set(k, w = v);
    return w;
  };
  const seen = new Set<string>();
  const edges: number[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = id(index[t + k]), b = id(index[t + ((k + 1) % 3)]);
      if (a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(a, b);
    }
  }
  return edges;
}

function shapeKey(shape: MarkerShape): string {
  switch (shape.kind) {
    case 'sphere': return `s|${shape.radius}|${shape.widthSegments ?? 16}|${shape.heightSegments ?? 12}`;
    case 'box': return `b|${shape.x}|${shape.y}|${shape.z}`;
    case 'cone': return `c|${shape.radius}|${shape.height}|${shape.segments ?? 12}`;
    case 'cylinder': return `y|${shape.radius}|${shape.height}|${shape.segments ?? 12}`;
    case 'mesh': return `m|${shape.id}`;
  }
}

function shapeData(shape: MarkerShape): ShapeData {
  switch (shape.kind) {
    case 'sphere': {
      const data = sphereGeometryData(shape.widthSegments ?? 16, shape.heightSegments ?? 12);
      for (let i = 0; i < data.positions.length; i++) data.positions[i] *= shape.radius;
      return data;
    }
    case 'box': return boxGeometryData(shape.x, shape.y, shape.z);
    case 'cone': return cylinderGeometryData(0, shape.radius, shape.height, shape.segments ?? 12);
    case 'cylinder': return cylinderGeometryData(shape.radius, shape.radius, shape.height, shape.segments ?? 12);
    case 'mesh': {
      const positions = Float32Array.from(shape.positions);
      const normals = new Float32Array(positions.length);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      return { positions, normals, index: Uint16Array.from(shape.index) };
    }
  }
}

interface ShapeEntry { geometry: Geometry; positions: Float32Array; edges: number[]; seen: boolean }

interface Entry {
  mesh: Mesh;
  shape: string;
  seen: boolean;
}

const UNIT_SPHERE: MarkerShape = { kind: 'sphere', radius: 1 };
const _matrix = new Matrix4();

/** Editor markers drawn as GPU solids (or wireframes with invisible pickable solids), synced every frame. */
export class GpuMarkers {
  private readonly entries = new Map<unknown, Entry>();
  private readonly shapes = new Map<string, ShapeEntry>();

  /** `release` frees a dropped geometry's GPU ranges straight away. */
  constructor(private readonly parent: Node, private readonly release?: (geometry: Geometry) => void) {}

  /** `lines` receives wireframe markers' edges. */
  sync(markers: Iterable<ForgeMarker>, lines?: LineBuilder): void {
    for (const entry of this.entries.values()) entry.seen = false;
    for (const shape of this.shapes.values()) shape.seen = false;
    for (const marker of markers) {
      const shape = marker.shape ?? UNIT_SPHERE;
      const key = shapeKey(shape);
      const data = this.shape(key, shape);
      data.seen = true;
      const id = marker.id ?? marker.key;
      let entry = this.entries.get(id);
      if (entry && entry.shape !== key) {
        entry.mesh.geometry = data.geometry;
        entry.shape = key;
      }
      if (!entry) {
        const material = new Material();
        material.name = 'marker';
        material.shader = 'basic';
        material.constants.USE_LIGHTING = false;
        const mesh = new Mesh(data.geometry, material);
        mesh.name = 'marker';
        mesh.userData.markerKey = marker.key;
        this.parent.add(mesh);
        entry = { mesh, shape: key, seen: true };
        this.entries.set(id, entry);
      }
      entry.seen = true;
      const mesh = entry.mesh, material = mesh.material;
      const visible = marker.visible !== false;
      const pickable = marker.pickable !== false;
      // An unpickable wireframe needs no solid at all.
      mesh.visible = visible && (pickable || !marker.wireframe);
      mesh.pickable = pickable;
      mesh.userData.markerKey = marker.key;
      mesh.renderOrder = marker.renderOrder ?? 0;
      if (!visible) continue;
      if (marker.matrix) {
        _matrix.fromArray(marker.matrix);
      } else {
        const p = marker.position ?? { x: 0, y: 0, z: 0 };
        const r = marker.shape ? 1 : marker.radius ?? 1;
        _matrix.makeScale(r, r, r).setPosition(p.x, p.y, p.z);
      }
      _matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.updateMatrixWorld();

      const wireframe = !!marker.wireframe;
      const opacity = marker.opacity ?? 1;
      const r = ((marker.color >> 16) & 255) / 255, g = ((marker.color >> 8) & 255) / 255, b = (marker.color & 255) / 255;
      if (material.color.r !== r || material.color.g !== g || material.color.b !== b || material.opacity !== opacity) {
        material.color.setRGB(r, g, b);
        material.opacity = opacity;
        material.markDataChanged();
      }
      // A wireframe's solid only feeds the pick: no colour, no depth, and in
      // the transparent pass so no depth prepass writes it over its own edges.
      const transparent = wireframe || opacity < 1;
      const depthWrite = !transparent && !marker.onTop;
      const depthTest = !marker.onTop;
      const side = marker.doubleSided ? 'double' : 'front';
      if (material.transparent !== transparent || material.colorWrite !== !wireframe || material.depthWrite !== depthWrite || material.depthTest !== depthTest || material.side !== side) {
        material.side = side;
        material.transparent = transparent;
        material.colorWrite = !wireframe;
        material.depthWrite = depthWrite;
        material.depthTest = depthTest;
        material.markStateChanged();
      }
      if (wireframe && lines) {
        const pos = data.positions, edges = data.edges;
        for (let i = 0; i < edges.length; i += 2) {
          const a = edges[i] * 3, c = edges[i + 1] * 3;
          lines.segment(pos[a], pos[a + 1], pos[a + 2], pos[c], pos[c + 1], pos[c + 2], marker.color, mesh.matrixWorld);
        }
      }
    }
    for (const [key, entry] of this.entries) {
      if (entry.seen) continue;
      entry.mesh.removeFromParent();
      this.entries.delete(key);
    }
    // Geometry of edited meshes (a polygon whose id moved on) is let go.
    for (const [key, shape] of this.shapes) {
      if (shape.seen || !key.startsWith('m|')) continue;
      this.release?.(shape.geometry);
      this.shapes.delete(key);
    }
  }

  /** The marker key a picked mesh carries, if it is a marker. */
  keyOf(mesh: Node | null): unknown {
    return mesh?.userData?.markerKey;
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.mesh.removeFromParent();
    this.entries.clear();
  }

  private shape(key: string, shape: MarkerShape): ShapeEntry {
    let entry = this.shapes.get(key);
    if (!entry) {
      const data = shapeData(shape);
      const geometry = new Geometry();
      geometry.name = `marker-${shape.kind}`;
      geometry.setAttribute('position', data.positions, 3);
      geometry.setAttribute('normal', data.normals, 3);
      geometry.setIndex(data.index);
      entry = { geometry, positions: data.positions, edges: triangleEdges(data.index, data.positions), seen: true };
      this.shapes.set(key, entry);
    }
    return entry;
  }
}
