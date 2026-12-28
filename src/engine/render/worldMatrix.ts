import { Node } from "@gpu/scene/Node";

/**
 * Explicit world-matrix flush for GameState.scene when
 * matrixWorldAutoUpdate is disabled (GUI-style). Dirty roots are
 * refreshed once before frustum / render instead of a full scene walk.
 *
 * @file worldMatrix.ts
 */

const _dirty = new Set<Node>();

/**
 * Freeze a gameplay container after placement: stop per-frame local
 * matrix recomposes. Call {@link commitWorldTransform} when it moves.
 */
export function freezeWorldContainer(obj: Node | undefined | null): void {
  if(!obj) return;
  obj.matrixAutoUpdate = false;
  obj.updateMatrix();
  markWorldMatrixDirty(obj);
}

/**
 * Mark a node so the next {@link flushWorldMatrices} refreshes its world
 * matrix (and descendants).
 */
export function markWorldMatrixDirty(obj: Node | undefined | null): void {
  if(obj){
    _dirty.add(obj);
  }
}

/**
 * Recompute local matrix from position/quaternion/scale, refresh the node's
 * world matrix immediately, and queue a descendant flush for the next draw.
 * Descendants are not recomposed here: ticks outpace drawn frames, and any
 * reader of a child's world matrix updates it through its parents first.
 */
export function commitWorldTransform(obj: Node | undefined | null): void {
  if(!obj) return;
  obj.updateMatrix();
  // Immediate world compose so locomotion Z is current before the next
  // render-time flush (scene.matrixWorldAutoUpdate is false).
  obj.updateWorldMatrix(true, false, true);
  markWorldMatrixDirty(obj);
}

/**
 * Apply pending world-matrix updates for dirty gameplay roots.
 * Call before frustum cull and before the world composer render.
 */
export function flushWorldMatrices(): void {
  if(_dirty.size === 0) return;
  for(const obj of _dirty){
    // Ensure local matrix matches position before the world compose —
    // frozen containers skip matrixAutoUpdate inside updateWorldMatrix.
    obj.updateMatrix();
    // Force self + descendants (Three r186 third arg) so animated leaves
    // with matrixWorldNeedsUpdate pick up parent motion.
    obj.updateWorldMatrix(true, true, true);
  }
  _dirty.clear();
}

/**
 * {@link flushWorldMatrices} for the dirty roots alone. Their descendants
 * follow when they are prepared or drawn (a recomposed parent makes them
 * stale), or when a reader updates them through their parents, so most of a
 * moving creature's bones are composed once a frame. The roots stay queued
 * when `keep` is set, for the flush before the draw.
 */
export function flushWorldRoots(keep = false): void {
  if(_dirty.size === 0) return;
  for(const obj of _dirty){
    obj.updateMatrix();
    obj.updateWorldMatrix(true, false, true);
  }
  if(!keep) _dirty.clear();
}

/** Test helper — number of nodes waiting for a world flush. */
export function getWorldMatrixDirtyCount(): number {
  return _dirty.size;
}

/** Test helper — clear the dirty set without flushing. */
export function clearWorldMatrixDirty(): void {
  _dirty.clear();
}

/**
 * Bring an offscreen view's scene and root camera world matrices current
 * before the GPU reads them (what a scene-graph render pass used to do).
 */
export function updateViewMatrices(scene: Node | null | undefined, camera?: Node | null): void {
  if(scene && scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
  if(camera && !camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
}
