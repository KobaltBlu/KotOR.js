import type { OdysseyModelChangeEvent } from "@engine/odyssey/OdysseyModel";
import type { GpuOdysseyModel, GpuOdysseyNode } from "@engine/render/gpu/GpuOdysseyModel";

/** Fired on the old model when a full rebuild replaces it. */
export interface GpuOdysseyInstanceReplacedEvent {
  type: 'odysseyInstanceReplaced';
  previous: GpuOdysseyModel;
  next: GpuOdysseyModel;
}

/**
 * Keeps a model in step with edits to the MDL it was built from (editor
 * views): transform edits move the node, material and geometry edits rebuild
 * it, hierarchy edits rebuild its subtree. Changes made in one task are
 * applied together in a microtask, one per node and kind. A full rebuild
 * swaps in a new model and follows it.
 */
export class GpuOdysseyModelEditorSync {
  private unsubscribe: (() => void) | null = null;
  private pending: OdysseyModelChangeEvent[] = [];
  private scheduled = false;

  constructor(public model: GpuOdysseyModel) {
    this.unsubscribe = model.sourceModel?.addChangeListener?.((event) => this.onSourceModelChange(event)) ?? null;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.pending.length = 0;
  }

  onSourceModelChange(event: OdysseyModelChangeEvent): void {
    this.pending.push(event);
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => this.flushSyncEvents());
  }

  flushSyncEvents(): void {
    this.scheduled = false;
    if (!this.pending.length) return;
    const latest = new Map<string, OdysseyModelChangeEvent>();
    for (const event of this.pending.splice(0)) latest.set(`${event.kind}:${event.nodeUUID || 'model'}`, event);
    for (const event of latest.values()) {
      switch (event.kind) {
        case 'node.transform':
          this.syncNodeTransform(event.nodeUUID);
          break;
        case 'node.material':
        case 'node.geometry':
          this.rebuildNode(event.nodeUUID);
          break;
        case 'node.hierarchy':
          this.rebuildSubtree(event.nodeUUID);
          break;
        // Keyframe edits are read live: the clips are the edited animations.
        // Model meta edits don't change what is drawn.
        case 'controller.keyframes':
        case 'model.meta':
          break;
      }
    }
  }

  syncNodeTransform(nodeUUID?: string): boolean {
    const node = this.model.findNodeBySourceUUID(nodeUUID);
    return !!node && this.model.syncNodeTransform(node);
  }

  rebuildNode(nodeUUID?: string): boolean {
    const node = this.model.findNodeBySourceUUID(nodeUUID);
    return !!node && this.model.rebuildNode(node);
  }

  rebuildSubtree(nodeUUID?: string): boolean {
    const root = this.model.findNodeBySourceUUID(nodeUUID);
    if (!root) return false;
    const nodes: GpuOdysseyNode[] = [];
    root.traverse((object) => {
      if ((object as GpuOdysseyNode).odysseyModelNode) nodes.push(object as GpuOdysseyNode);
    });
    for (const node of nodes) this.model.rebuildNode(node);
    return true;
  }

  /** Build the model again from its MDL and put the new one where the old one was. */
  async rebuildFromSourceModel(): Promise<GpuOdysseyModel | null> {
    const model = this.model;
    try {
      const rebuilt = await model.rebuild();
      if (!rebuilt || rebuilt === model) return null;
      rebuilt.position.copy(model.position);
      rebuilt.quaternion.copy(model.quaternion);
      rebuilt.scale.copy(model.scale);
      const parent = model.parent;
      if (parent) parent.add(rebuilt);
      this.model = rebuilt;
      const event: GpuOdysseyInstanceReplacedEvent = { type: 'odysseyInstanceReplaced', previous: model, next: rebuilt };
      model.dispatchEvent({ ...event });
      model.dispose();
      return rebuilt;
    } catch (error) {
      console.error('GpuOdysseyModelEditorSync.rebuildFromSourceModel', error);
      return null;
    }
  }
}
