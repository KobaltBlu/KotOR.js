import type { Box3, Matrix4, Quaternion, Vector3 } from "@math";

/**
 * A node name, or a list tried in order (first one the model has wins).
 * Names resolve the way MDL hooks do: the engine hook field (`camerahook`,
 * `rhand`, ...), then the lowercased node name, then the name as given.
 */
export type ModelNodeName = string | readonly string[];

/**
 * What game logic may ask of a loaded model without touching the scene graph.
 * Positions and poses are in world space and always reflect the model's
 * current transform (the implementation brings world matrices up to date).
 *
 * Implemented by the render backend's model class (OdysseyModel3D today).
 */
export interface IModelHandle {
  /** True when the model has a node for `name`. */
  hasNode(name: ModelNodeName): boolean;

  /** Write the node's world position into `out`; false (out untouched) when missing. */
  getNodeWorldPosition(name: ModelNodeName, out: Vector3): boolean;

  /** Write the node's world position and orientation; false when missing. */
  getNodeWorldPose(name: ModelNodeName, outPosition: Vector3, outQuaternion: Quaternion): boolean;

  /** Write the node's local-to-world matrix; false when missing. */
  getNodeWorldMatrix(name: ModelNodeName, out: Matrix4): boolean;

  /** World-space bounds of the model's geometry, written into `out`. */
  computeWorldBounds(out: Box3): Box3;
}
