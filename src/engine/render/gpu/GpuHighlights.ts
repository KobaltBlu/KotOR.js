import type { Mesh, Node, OutlineGroup, OutlineStyle } from "@gpu";

/**
 * An object to outline: every model drawn under `root`, outlined as one
 * shape in screen space (see OutlineEffect).
 */
export interface ForgeHighlight extends OutlineStyle {
  root: unknown;
  /** Higher draws over lower where outlines meet (selected over hover over idle). */
  priority?: number;
}

/** Whether a model mesh belongs in an outline: drawn triangles, not particles or distortion masks. */
function outlinable(mesh: Mesh): boolean {
  return mesh.visible && !mesh.instances && !mesh.overlay && mesh.topology.startsWith('triangle')
    && !mesh.material.distortionMask && !mesh.name.endsWith('_forceshield');
}

/**
 * Selection outlines for the editor: gathers each highlighted object's model
 * meshes into one outline group, which the renderer draws as an even line
 * around the object's silhouette (dimmer where it is behind geometry).
 */
export class GpuHighlights {
  /**
   * The outline groups for this frame. `modelsUnder(root)` lists the GPU
   * models drawn for a highlighted root; `pixelRatio` scales line widths
   * from CSS to render pixels.
   */
  groups(highlights: Iterable<ForgeHighlight>, modelsUnder: (root: unknown) => Iterable<Node>, pixelRatio = 1): OutlineGroup[] {
    const groups: OutlineGroup[] = [];
    for (const highlight of highlights) {
      const meshes: Mesh[] = [];
      for (const model of modelsUnder(highlight.root)) {
        model.traverse((node) => {
          const mesh = node as Mesh;
          if (mesh.isMesh && outlinable(mesh)) meshes.push(mesh);
        });
      }
      if (!meshes.length) continue;
      const { root: _root, ...style } = highlight;
      groups.push({ ...style, width: style.width * pixelRatio, meshes });
    }
    return groups;
  }
}
