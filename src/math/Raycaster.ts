/**
 * Ray picking helper. API-compatible with three.js `Raycaster`.
 *
 * The raycaster itself is renderer-agnostic: `intersectObject(s)` walks any
 * node that exposes `layers`, `children` and a `raycast(raycaster, hits)`
 * method, which is how both three.js meshes and the engine's own scene
 * nodes plug in. Pure logic code should prefer `ray` with the
 * Box3/Triangle/walkmesh tests and never touch scene nodes at all.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Matrix4 } from './Matrix4';
import { Ray } from './Ray';
import { Layers } from './Layers';
import type { Vector2 } from './Vector2';
import type { Vector3 } from './Vector3';
import type { CameraLike, Vector2Like } from './types';

/** One hit reported by `Raycaster.intersectObject(s)`. */
export interface Intersection<TObject = any> {
  distance: number;
  distanceToRay?: number;
  point: Vector3;
  index?: number;
  face?: {
    a: number;
    b: number;
    c: number;
    normal: Vector3;
    materialIndex: number;
  } | null;
  faceIndex?: number;
  barycoord?: Vector3;
  object: TObject;
  uv?: Vector2;
  uv1?: Vector2;
  normal?: Vector3;
  instanceId?: number;
  pointOnLine?: Vector3;
  batchId?: number;
}

/** Anything the raycaster can walk. */
export interface Raycastable {
  layers: { mask: number; test(layers: { mask: number }): boolean };
  children: ArrayLike<Raycastable>;
  raycast(raycaster: Raycaster, intersects: Intersection[]): boolean | void;
}

export interface RaycasterParameters {
  Mesh: Record<string, unknown>;
  Line: { threshold: number };
  LOD: Record<string, unknown>;
  Points: { threshold: number };
  Sprite: Record<string, unknown>;
}

export class Raycaster {
  ray: Ray;
  near: number;
  far: number;
  camera: CameraLike | null;
  layers: Layers;
  params: RaycasterParameters;

  constructor(origin?: Vector3, direction?: Vector3, near = 0, far = Infinity) {
    this.ray = new Ray(origin, direction);
    this.near = near;
    this.far = far;
    this.camera = null;
    this.layers = new Layers();
    this.params = {
      Mesh: {},
      Line: { threshold: 1 },
      LOD: {},
      Points: { threshold: 1 },
      Sprite: {},
    };
  }

  set(origin: Vector3, direction: Vector3): void {
    this.ray.set(origin, direction);
  }

  setFromCamera(coords: Vector2Like, camera: CameraLike | any): void {
    if (camera.isPerspectiveCamera) {
      this.ray.origin.setFromMatrixPosition(camera.matrixWorld);
      this.ray.direction.set(coords.x, coords.y, 0.5).unproject(camera).sub(this.ray.origin).normalize();
      this.camera = camera;
    } else if (camera.isOrthographicCamera) {
      this.ray.origin.set(coords.x, coords.y, camera.projectionMatrix.elements[14]).unproject(camera);
      this.ray.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);
      this.camera = camera;
    } else {
      console.error('Raycaster: Unsupported camera type: ' + camera.type);
    }
  }

  setFromXRController(controller: { matrixWorld: Matrix4 }): this {
    _matrix.identity().extractRotation(controller.matrixWorld);
    this.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    this.ray.direction.set(0, 0, -1).applyMatrix4(_matrix);
    return this;
  }

  intersectObject<T = any>(object: Raycastable | any, recursive = true, intersects: Intersection<T>[] = []): Intersection<T>[] {
    intersect(object, this, intersects, recursive);
    intersects.sort(ascSort);
    return intersects;
  }

  intersectObjects<T = any>(
    objects: ArrayLike<Raycastable | any>, recursive = true, intersects: Intersection<T>[] = [],
  ): Intersection<T>[] {
    for (let i = 0, l = objects.length; i < l; i++) {
      intersect(objects[i], this, intersects, recursive);
    }
    intersects.sort(ascSort);
    return intersects;
  }
}

function ascSort(a: Intersection, b: Intersection): number {
  return a.distance - b.distance;
}

function intersect(object: Raycastable, raycaster: Raycaster, intersects: Intersection[], recursive: boolean): void {
  let propagate = true;
  if (object.layers.test(raycaster.layers)) {
    const result = object.raycast(raycaster, intersects);
    if (result === false) propagate = false;
  }
  if (propagate === true && recursive === true) {
    const children = object.children;
    for (let i = 0, l = children.length; i < l; i++) {
      intersect(children[i], raycaster, intersects, true);
    }
  }
}

const _matrix = new Matrix4();
