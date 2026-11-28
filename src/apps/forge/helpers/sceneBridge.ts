import type * as THREE from "three";
import type * as KotOR from "@apps/forge/KotOR";

/**
 * Forge's viewport scene, controls and helpers are still three objects while
 * engine models and cameras are native scene nodes. Both share the same
 * transform and hierarchy fields, so they parent under each other at runtime;
 * these casts mark every place that crossing happens.
 */
export function asThree<T>(node: T): THREE.Object3D {
  return node as unknown as THREE.Object3D;
}

/** A three object (camera, helper) parented under a native node. */
export function asNode<T>(object: T): KotOR.Gpu.Node {
  return object as unknown as KotOR.Gpu.Node;
}
