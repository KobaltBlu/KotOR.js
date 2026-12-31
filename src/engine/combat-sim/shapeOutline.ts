import type { CastPoint } from "@engine/combat-sim/CastRecord";
import { GameObjectManager } from "@engine/managers/GameObjectManager";
import { Vector3 } from "@math";

const POINTS = 72;
const HALVINGS = 12;

export function circleOutline(center: Vector3, radius: number): CastPoint[] {
  return Array.from({ length: POINTS + 1 }, (_, i): CastPoint => {
    const angle = (i % POINTS) / POINTS * Math.PI * 2;
    return [center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, center.z];
  });
}

/**
 * The edge of an area as the game's own test draws it, at the height of its
 * middle. Empty when the area holds none of its own points.
 */
export function shapeOutline(shape: number, size: number, center: Vector3, origin: Vector3): CastPoint[] {
  const inside = (point: Vector3) => GameObjectManager.isPointInShape(shape, point, center, size, origin);
  const middle = [center, new Vector3().addVectors(center, origin).multiplyScalar(0.5), origin].find(inside);
  if (!middle) return [];
  // Nothing in a shape is further off than this.
  const furthest = center.distanceTo(origin) + Math.abs(size) * 2 + 1;
  const probe = new Vector3();
  return Array.from({ length: POINTS + 1 }, (_, i): CastPoint => {
    const angle = (i % POINTS) / POINTS * Math.PI * 2;
    let near = 0;
    let far = furthest;
    for (let n = 0; n < HALVINGS; n++) {
      const distance = (near + far) / 2;
      probe.set(middle.x + Math.cos(angle) * distance, middle.y + Math.sin(angle) * distance, middle.z);
      if (inside(probe)) near = distance;
      else far = distance;
    }
    return [middle.x + Math.cos(angle) * near, middle.y + Math.sin(angle) * near, middle.z];
  });
}
