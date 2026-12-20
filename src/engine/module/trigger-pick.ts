import { ShapeUtils, Vector3 } from "@math";
import type { Ray } from "@math";

/**
 * Index triples that cover a trigger's polygon, triangulated in the XY plane.
 * The mouse picks a trigger on these floor triangles, not on its bounds.
 */
export function floorPolygonTriangles(vertices: readonly Vector3[]): number[][] {
  if(vertices.length < 3) return [];
  return ShapeUtils.triangulateShape(vertices.map((v) => ({ x: v.x, y: v.y })));
}

/**
 * Where `ray` meets the polygon's floor triangles, or null when it misses them.
 * Either side of a triangle counts.
 */
export function rayHitFloorPolygon(
  ray: Ray,
  vertices: readonly Vector3[],
  triangles: readonly (readonly number[])[],
  target: Vector3,
): Vector3 | null {
  for(let i = 0; i < triangles.length; i++){
    const [a, b, c] = triangles[i];
    if(ray.intersectTriangle(vertices[a], vertices[b], vertices[c], false, target)){
      return target;
    }
  }
  return null;
}
