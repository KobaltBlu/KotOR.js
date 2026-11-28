import { Material, Mesh, type Node } from "@gpu";

/** An object to outline: every model drawn under `root`, shown as a back-face hull. */
export interface ForgeHighlight {
  root: unknown;
  /** 0xRRGGBB, linear. */
  color: number;
  opacity: number;
  /** Hull scale about each mesh's origin (1.05 = 5% larger). */
  scale: number;
}

interface Hull { mesh: Mesh; seen: boolean }

/** Whether a model mesh should get a hull: drawn triangles, not particles or distortion masks. */
function outlinable(mesh: Mesh): boolean {
  return mesh.visible && !mesh.instances && !mesh.overlay && mesh.topology === 'triangle-list'
    && !mesh.material.distortionMask && !mesh.name.endsWith('_forceshield') && mesh.name !== 'selection-hull';
}

/**
 * Selection outlines for the editor: each highlighted object's model meshes
 * redrawn slightly larger with only their back faces, in a flat colour,
 * so a rim shows around the silhouette. Hulls share the source mesh's
 * geometry and skin, so they follow animation.
 */
export class GpuHighlights {
  private readonly hulls = new Map<Mesh, Hull>();

  /** `modelsUnder(root)` lists the GPU models drawn for a highlighted root. */
  sync(highlights: Iterable<ForgeHighlight>, modelsUnder: (root: unknown) => Iterable<Node>): void {
    for (const hull of this.hulls.values()) hull.seen = false;
    for (const highlight of highlights) {
      for (const model of modelsUnder(highlight.root)) {
        model.traverse((node) => {
          const source = node as Mesh;
          if (!source.isMesh || !outlinable(source)) return;
          let hull = this.hulls.get(source);
          if (!hull) {
            hull = { mesh: createHull(source), seen: true };
            this.hulls.set(source, hull);
          }
          hull.seen = true;
          update(hull.mesh, source, highlight);
        });
      }
    }
    for (const [source, hull] of this.hulls) {
      if (hull.seen && hull.mesh.parent === source) continue;
      hull.mesh.removeFromParent();
      this.hulls.delete(source);
    }
  }

  clear(): void {
    for (const hull of this.hulls.values()) hull.mesh.removeFromParent();
    this.hulls.clear();
  }
}

function createHull(source: Mesh): Mesh {
  const material = new Material();
  material.name = 'selection-hull';
  material.shader = 'basic';
  material.constants.USE_LIGHTING = false;
  material.side = 'back';
  material.transparent = true;
  material.depthWrite = false;
  const hull = new Mesh(source.geometry, material);
  hull.name = 'selection-hull';
  hull.skin = source.skin;
  hull.dangly = source.dangly;
  hull.pickable = false;
  hull.renderOrder = source.renderOrder + 1;
  source.add(hull);
  return hull;
}

function update(hull: Mesh, source: Mesh, highlight: ForgeHighlight): void {
  if (hull.geometry !== source.geometry) hull.geometry = source.geometry;
  hull.skin = source.skin;
  hull.dangly = source.dangly;
  hull.drawRange = source.drawRange;
  if (hull.scale.x !== highlight.scale) {
    hull.scale.set(highlight.scale, highlight.scale, highlight.scale);
    hull.updateMatrixWorld();
  }
  const material = hull.material;
  const r = ((highlight.color >> 16) & 255) / 255, g = ((highlight.color >> 8) & 255) / 255, b = (highlight.color & 255) / 255;
  if (material.color.r !== r || material.color.g !== g || material.color.b !== b || material.opacity !== highlight.opacity) {
    material.color.setRGB(r, g, b);
    material.opacity = highlight.opacity;
    material.markDataChanged();
  }
}
