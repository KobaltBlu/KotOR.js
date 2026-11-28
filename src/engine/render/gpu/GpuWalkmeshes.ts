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
}

interface Entry {
  mesh: Mesh;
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
        entry = { mesh, revision: -1, highlight: '', seen: true };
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
