/**
 * High-contrast vertex handles for trigger/encounter geometry editing.
 * The viewport draws each as a dark outline box behind a bright fill box,
 * always on top (see ForgeGameObject.polygonMarkers); the handle itself is a
 * scene node the transform gizmo attaches to.
 *
 * @file vertexHandleVisuals.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

export const VERTEX_HANDLE_FILL = 0xffcc33;
export const VERTEX_HANDLE_FILL_SELECTED = 0xffffff;
export const VERTEX_HANDLE_OUTLINE = 0x111111;
export const VERTEX_HANDLE_OUTLINE_SCALE = 1.35;

/**
 * Create a vertex handle of `size` (its scale). `meta` tags it so a pick
 * resolves to the polygon vertex and its object.
 */
export function createVertexHandle(
  size: number,
  meta?: { vertexIndex?: number; forgeGameObject?: unknown },
): KotOR.Gpu.Group {
  const group = new KotOR.Gpu.Group();
  group.name = "vertex-handle";
  group.scale.setScalar(size);
  group.userData.selected = false;
  if (meta) {
    group.userData.vertexIndex = meta.vertexIndex;
    group.userData.forgeGameObject = meta.forgeGameObject;
    group.userData.vertexHandleRoot = group;
  }
  return group;
}

/** Resolve a picked handle (or a node under it) to the handle root used for gizmo attach. */
export function resolveVertexHandleRoot<T extends { userData?: Record<string, any> }>(object: T): T {
  return (object.userData?.vertexHandleRoot as T | undefined) || object;
}

/** Mark a handle selected (its fill draws white). */
export function setVertexHandleSelected(handle: KotOR.Gpu.Node, selected: boolean): void {
  handle.userData.selected = selected;
}

/** The fill colour a handle draws with. */
export function vertexHandleFillColor(handle: KotOR.Gpu.Node): number {
  return handle.userData.selected ? VERTEX_HANDLE_FILL_SELECTED : VERTEX_HANDLE_FILL;
}

/** Take a handle out of the scene. */
export function disposeVertexHandle(handle: KotOR.Gpu.Node): void {
  handle.removeFromParent();
}
