import type { Mesh } from '../scene/Mesh';
import type { Sphere } from '@math';
import { restingChanges } from '../scene/restingChanges';
import type { FrustumPlanes } from './Culling';

/** A mesh's model matrix at the frame it was last prepared, and the world version it was copied at (-1: none to go by). */
export interface PreviousModel {
  frame: number;
  version: number;
  matrix: Float32Array;
  /** The place its mesh rests at (RestingObjects), or -1. */
  resting: number;
}

/** Numbers kept per place: bounds in world space, the mesh's world version, the plane it is outside of (-1: not resting). */
const STRIDE = 6;
/** A geometry that changed this often while its mesh rested is looked at every frame. */
const RESTLESS = 4;

/**
 * Transparent objects standing still out of view. Most of an area's plants
 * and glass are behind the camera, and all there is to ask of one is whether
 * the camera turned to it: its bounds are kept in one flat array, so that
 * neither its geometry, its material nor its matrices are read for it.
 */
export class RestingObjects {
  private data = new Float64Array(0);
  private readonly meshes: (Mesh | null)[] = [];
  private readonly models: (PreviousModel | null)[] = [];
  private changes = -1;
  private view: object | null = null;
  /** The motion frame before the one being prepared: what a resting object was last seen in. */
  private lastFrame = -1;
  private frame = -1;
  /** Objects resting. */
  count = 0;

  /**
   * Start a frame of `places` objects for the camera whose motion history is
   * `view` (null without motion vectors). All are looked at again when
   * something at rest changed, for another camera, or when they are not
   * `kept` at their places.
   */
  begin(places: number, view: object | null, frame: number, kept: boolean): void {
    this.lastFrame = this.frame;
    this.frame = frame;
    if (!kept || view !== this.view || restingChanges.count !== this.changes) {
      for (let i = 0; i < this.meshes.length; i++) this.wake(i);
      this.view = view;
      this.changes = restingChanges.count;
    }
    for (let i = places; i < this.meshes.length; i++) this.wake(i);
    this.meshes.length = this.models.length = Math.min(this.meshes.length, places);
    if (this.data.length < places * STRIDE) {
      const data = new Float64Array(Math.max(places, 256) * 2 * STRIDE);
      data.set(this.data);
      this.data = data;
    }
    while (this.meshes.length < places) {
      this.data[this.meshes.length * STRIDE + 5] = -1;
      this.meshes.push(null);
      this.models.push(null);
    }
  }

  /** Whether the mesh at place `i` still rests there out of view; it is awake when not. */
  rests(i: number, mesh: Mesh, planes: FrustumPlanes): boolean {
    const d = this.data, o = i * STRIDE, plane = d[o + 5];
    if (plane < 0) return false;
    if (this.meshes[i] === mesh && d[o + 4] === mesh.worldVersion && mesh.matrixWorldAutoUpdate === true) {
      const outside = planes.outsideAt(d[o], d[o + 1], d[o + 2], d[o + 3], plane);
      if (outside >= 0) {
        d[o + 5] = outside;
        return true;
      }
    }
    this.wake(i);
    return false;
  }

  /** Let a mesh found out of view past `plane` rest at place `i`, if what it is drawn from says when it changes. */
  rest(i: number, mesh: Mesh, world: Sphere, plane: number, model: PreviousModel | null): void {
    const { geometry, material } = mesh;
    if (!material.transparent || mesh.instances !== null || mesh.skin !== null) return;
    if (mesh.matrixWorldAutoUpdate !== true || geometry.restless >= RESTLESS) return;
    mesh.resting = geometry.resting = material.resting = true;
    const d = this.data, o = i * STRIDE;
    d[o] = world.center.x; d[o + 1] = world.center.y; d[o + 2] = world.center.z; d[o + 3] = world.radius;
    d[o + 4] = mesh.worldVersion; d[o + 5] = plane;
    this.meshes[i] = mesh;
    this.models[i] = model;
    if (model !== null) model.resting = i;
    this.count++;
  }

  /** The object at place `i` is looked at again: its history goes on as if it had been all along. */
  wake(i: number): void {
    const o = i * STRIDE + 5;
    if (!(this.data[o] >= 0)) return;
    this.data[o] = -1;
    const model = this.models[i];
    if (model !== null) {
      model.frame = this.lastFrame;
      model.resting = -1;
    }
    this.meshes[i] = this.models[i] = null;
    this.count--;
  }
}
