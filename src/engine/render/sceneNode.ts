import type { Node } from "@gpu/scene/Node";

/**
 * True for any scene-graph node. Lets game logic test "is this a node?"
 * without importing the renderer's base class.
 */
export function isSceneNode(value: unknown): value is Node {
  return !!value && (value as { isObject3D?: unknown }).isObject3D === true;
}

/** Payload of a model `playEvent` (animation event keyed by name). */
export interface ModelPlayEvent {
  type?: string;
  event?: string;
  [key: string]: unknown;
}
