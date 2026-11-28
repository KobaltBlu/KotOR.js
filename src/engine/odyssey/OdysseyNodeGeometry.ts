import { Box3, Sphere, Vector3 } from "@math";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";

/** Read-only xyz view over an MDL vertex array (BufferAttribute-shaped). */
class OdysseyNodePositions {
  readonly itemSize = 3;
  readonly count: number;

  constructor(readonly array: ArrayLike<number>) {
    this.count = Math.floor(array.length / 3);
  }

  getX(i: number): number { return this.array[i * 3]; }
  getY(i: number): number { return this.array[i * 3 + 1]; }
  getZ(i: number): number { return this.array[i * 3 + 2]; }
}

/** Read-only view over an MDL triangle index list. */
class OdysseyNodeIndex {
  readonly count: number;

  constructor(readonly array: ArrayLike<number>) {
    this.count = array.length;
  }

  getX(i: number): number { return this.array[i]; }
}

const _point = new Vector3();

/**
 * A mesh node's MDL vertices and triangles in node-local space, shaped like
 * a scene-graph geometry so bounds (`Box3.setFromObject`) and triangle tests
 * read model data directly. The WebGPU renderer builds its own GPU buffers.
 */
export class OdysseyNodeGeometry {
  readonly isOdysseyNodeGeometry = true;
  readonly attributes: { position: OdysseyNodePositions };
  readonly index: OdysseyNodeIndex | null;
  readonly drawRange = { start: 0, count: Infinity };
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;

  constructor(readonly node: OdysseyModelNodeMesh) {
    this.attributes = { position: new OdysseyNodePositions(node.vertices ?? []) };
    const indices = node.indices;
    this.index = indices && indices.length ? new OdysseyNodeIndex(indices) : null;
  }

  getAttribute(name: string): OdysseyNodePositions | undefined {
    return name === "position" ? this.attributes.position : undefined;
  }

  computeBoundingBox(): void {
    const box = this.boundingBox ?? (this.boundingBox = new Box3());
    box.makeEmpty();
    const position = this.attributes.position;
    for (let i = 0; i < position.count; i++) {
      box.expandByPoint(_point.set(position.getX(i), position.getY(i), position.getZ(i)));
    }
  }

  computeBoundingSphere(): void {
    if (!this.boundingBox) this.computeBoundingBox();
    const sphere = this.boundingSphere ?? (this.boundingSphere = new Sphere());
    const box = this.boundingBox!;
    if (box.isEmpty()) {
      sphere.center.set(0, 0, 0);
      sphere.radius = -1;
      return;
    }
    box.getCenter(sphere.center);
    let maxSq = 0;
    const position = this.attributes.position;
    for (let i = 0; i < position.count; i++) {
      maxSq = Math.max(maxSq, sphere.center.distanceToSquared(_point.set(position.getX(i), position.getY(i), position.getZ(i))));
    }
    sphere.radius = Math.sqrt(maxSq);
  }

  dispose(): void {}
}
