import { Node } from './Node';
import type { Geometry } from './Geometry';
import type { Material } from './Material';

export type MeshTopology = 'triangle-list' | 'triangle-strip' | 'line-list' | 'line-strip' | 'point-list';

/** Geometry drawn with a material. */
export class Mesh extends Node {
  readonly isMesh = true;
  type = 'Mesh';
  topology: MeshTopology = 'triangle-list';
  /**
   * Static meshes with the same bundle group are recorded into one render
   * bundle (e.g. one per VIS room). Only used when `static` is true.
   */
  bundleGroup: string | number = 'default';
  /** Bump via markStaticChanged() when a static mesh's transform or geometry changes. */
  staticVersion = 0;

  constructor(public geometry: Geometry, public material: Material) {
    super();
  }

  markStaticChanged(): void {
    this.staticVersion++;
  }
}
