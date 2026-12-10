import { Geometry, Material, Mesh, type Node } from "@gpu";
import type { Matrix4 } from "@math";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";

/** A walkmesh to show: where it sits and how opaque it is. */
export interface WalkmeshView {
  wok: OdysseyWalkMesh;
  /** Translation applied to the walkmesh's vertices. */
  position?: { x: number; y: number; z: number } | null;
  /** World transform for the walkmesh's vertices; overrides `position` when set. */
  matrix?: Matrix4 | null;
  opacity: number;
  visible: boolean;
  /** A face drawn in `highlightColor` instead of its surface colour (-1 for none). */
  highlightFace?: number;
  highlightColor?: { r: number; g: number; b: number };
  /**
   * Draw every face edge as a solid line in a lighter shade of its surface
   * colour, so a faint fill still reads (and doesn't hide what is under it).
   */
  edges?: boolean;
}

interface Entry {
  mesh: Mesh;
  /** The face edges, a child of `mesh`; built the first time they are shown. */
  edges: Mesh | null;
  edgesRevision: number;
  revision: number;
  highlight: string;
  seen: boolean;
}

/**
 * Pack a walkmesh as one triangle per face (so a face's vertices are
 * 3·i .. 3·i+2) with each face's surface colour on its three vertices.
 */
export function walkmeshTriangles(wok: OdysseyWalkMesh): { positions: Float32Array; colors: Float32Array } {
  const faces = wok.faces;
  const positions = new Float32Array(faces.length * 9);
  const colors = new Float32Array(faces.length * 9);
  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    const corners = [wok.vertices[face.a], wok.vertices[face.b], wok.vertices[face.c]];
    const c = face.color;
    for (let k = 0; k < 3; k++) {
      const v = corners[k], o = i * 9 + k * 3;
      positions[o] = v?.x ?? 0; positions[o + 1] = v?.y ?? 0; positions[o + 2] = v?.z ?? 0;
      colors[o] = c?.r ?? 0.5; colors[o + 1] = c?.g ?? 0.5; colors[o + 2] = c?.b ?? 0.5;
    }
  }
  return { positions, colors };
}

/** A walkmesh's edge lines, riding its fill mesh. Lines are never picked. */
function edgeMesh(fill: Mesh): Mesh {
  const material = new Material();
  material.name = 'walkmesh-edges';
  material.shader = 'basic';
  material.constants.USE_LIGHTING = false;
  material.side = 'double';
  // Solid, but drawn with the fills and writing no depth, so they never hide the faint fills behind them.
  material.transparent = true;
  material.depthWrite = false;
  const edges = new Mesh(new Geometry(), material);
  edges.name = `${fill.name} edges`;
  edges.topology = 'line-list';
  edges.pickable = false;
  // A little above the fill (and the floor it lies on), so they don't sink into either.
  edges.position.z = EDGE_LIFT;
  // Over the fill it rides on, among transparents at the same depth.
  edges.sortBias = 0.01;
  fill.add(edges);
  return edges;
}

/** How far the edges sit above their walkmesh, in its units (metres). */
const EDGE_LIFT = 0.02;

/** How far an edge's colour is taken towards white from its face's. */
const EDGE_LIGHTEN = 0.35;

/**
 * Each face edge once, as line-list positions, coloured by the first face
 * that has it, lightened. Faces sharing vertices share their edges.
 */
export function walkmeshEdges(wok: OdysseyWalkMesh): { positions: Float32Array; colors: Float32Array } {
  const seen = new Set<string>();
  const positions: number[] = [];
  const colors: number[] = [];
  for (const face of wok.faces) {
    const c = face.color;
    const r = c?.r ?? 0.5, g = c?.g ?? 0.5, b = c?.b ?? 0.5;
    for (const [i, j] of [[face.a, face.b], [face.b, face.c], [face.c, face.a]]) {
      const key = i < j ? `${i}|${j}` : `${j}|${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const index of [i, j]) {
        const v = wok.vertices[index];
        positions.push(v?.x ?? 0, v?.y ?? 0, v?.z ?? 0);
        colors.push(r + (1 - r) * EDGE_LIGHTEN, g + (1 - g) * EDGE_LIGHTEN, b + (1 - b) * EDGE_LIGHTEN);
      }
    }
  }
  return { positions: Float32Array.from(positions), colors: Float32Array.from(colors) };
}

/** Walkmeshes drawn natively, coloured by surface material, rebuilt when they change. */
export class GpuWalkmeshes {
  private readonly entries = new Map<OdysseyWalkMesh, Entry>();

  constructor(private readonly parent: Node) {}

  sync(views: Iterable<WalkmeshView>): void {
    for (const entry of this.entries.values()) entry.seen = false;
    for (const view of views) {
      const wok = view.wok;
      if (!wok?.faces?.length) continue;
      let entry = this.entries.get(wok);
      if (!entry) {
        const material = new Material();
        material.name = 'walkmesh';
        material.shader = 'basic';
        material.constants.USE_LIGHTING = false;
        material.side = 'double';
        material.transparent = true;
        material.depthWrite = false;
        const mesh = new Mesh(new Geometry(), material);
        mesh.name = `walkmesh ${wok.name ?? ''}`;
        mesh.userData.wok = wok;
        this.parent.add(mesh);
        entry = { mesh, edges: null, edgesRevision: -1, revision: -1, highlight: '', seen: true };
        this.entries.set(wok, entry);
      }
      entry.seen = true;
      const mesh = entry.mesh;
      const h = view.highlightFace ?? -1, hc = view.highlightColor;
      const highlight = h >= 0 && hc ? `${h}|${hc.r}|${hc.g}|${hc.b}` : '';
      if (entry.revision !== wok.renderRevision || entry.highlight !== highlight) {
        entry.revision = wok.renderRevision;
        entry.highlight = highlight;
        const { positions, colors } = walkmeshTriangles(wok);
        if (highlight && h < wok.faces.length) {
          for (let k = 0; k < 3; k++) colors.set([hc!.r, hc!.g, hc!.b], h * 9 + k * 3);
        }
        mesh.geometry.setAttribute('position', positions, 3);
        mesh.geometry.setAttribute('color', colors, 3);
      }
      if (view.edges && !entry.edges) entry.edges = edgeMesh(mesh);
      if (entry.edges) {
        entry.edges.visible = !!view.edges;
        if (view.edges && entry.edgesRevision !== wok.renderRevision) {
          entry.edgesRevision = wok.renderRevision;
          const { positions, colors } = walkmeshEdges(wok);
          entry.edges.geometry.setAttribute('position', positions, 3);
          entry.edges.geometry.setAttribute('color', colors, 3);
        }
      }
      const material = mesh.material;
      if (material.opacity !== view.opacity) {
        material.opacity = view.opacity;
        material.markDataChanged();
      }
      mesh.visible = view.visible;
      if (view.matrix) {
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(view.matrix);
        mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      } else {
        mesh.matrixAutoUpdate = true;
        const p = view.position;
        mesh.position.set(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0);
      }
      mesh.updateMatrixWorld(true);
    }
    for (const [wok, entry] of this.entries) {
      if (entry.seen) continue;
      entry.mesh.removeFromParent();
      this.entries.delete(wok);
    }
  }

  /** The walkmesh a mesh draws, if it is one of these. */
  wokOf(mesh: Node | null): OdysseyWalkMesh | null {
    return (mesh?.userData?.wok as OdysseyWalkMesh | undefined) ?? null;
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.mesh.removeFromParent();
    this.entries.clear();
  }
}
