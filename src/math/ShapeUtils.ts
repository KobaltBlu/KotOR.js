/**
 * Planar polygon helpers: signed area, winding and triangulation of simple
 * (non self-intersecting) contours in the XY plane by ear clipping.
 *
 * @file ShapeUtils.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface PlanarPoint {
  x: number;
  y: number;
}

const EPSILON = 1e-10;

function cross(a: PlanarPoint, b: PlanarPoint, c: PlanarPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function insideTriangle(p: PlanarPoint, a: PlanarPoint, b: PlanarPoint, c: PlanarPoint): boolean {
  return cross(a, b, p) >= -EPSILON && cross(b, c, p) >= -EPSILON && cross(c, a, p) >= -EPSILON;
}

export class ShapeUtils {
  /** Twice-signed area halved: positive for counter-clockwise contours. */
  static area(contour: readonly PlanarPoint[]): number {
    const n = contour.length;
    let a = 0;
    for (let p = n - 1, q = 0; q < n; p = q++) {
      a += contour[p].x * contour[q].y - contour[q].x * contour[p].y;
    }
    return a * 0.5;
  }

  static isClockWise(points: readonly PlanarPoint[]): boolean {
    return ShapeUtils.area(points) < 0;
  }

  /**
   * Triangulate `contour` into index triples of the input points, each wound
   * counter-clockwise whatever the contour's winding. Holes are not supported and must be
   * empty; collinear and duplicate points are tolerated.
   */
  static triangulateShape(contour: readonly PlanarPoint[], holes: readonly (readonly PlanarPoint[])[] = []): number[][] {
    if (holes.some((hole) => hole.length > 0)) {
      throw new Error('ShapeUtils.triangulateShape: holes are not supported');
    }
    let n = contour.length;
    // A closing point equal to the first adds nothing.
    while (n > 2 && contour[n - 1].x === contour[0].x && contour[n - 1].y === contour[0].y) n--;
    if (n < 3) return [];

    const ccw = ShapeUtils.area(contour.slice(0, n)) >= 0;
    // Work in counter-clockwise order.
    const remaining: number[] = [];
    for (let i = 0; i < n; i++) remaining.push(ccw ? i : n - 1 - i);

    const triangles: number[][] = [];
    let guard = 2 * remaining.length;
    let i = 0;
    while (remaining.length > 3) {
      if (guard-- <= 0) {
        // Degenerate input: fan out what is left rather than loop forever.
        for (let k = 1; k < remaining.length - 1; k++) {
          triangles.push([remaining[0], remaining[k], remaining[k + 1]]);
        }
        return triangles;
      }
      const count = remaining.length;
      const prev = remaining[(i + count - 1) % count];
      const curr = remaining[i % count];
      const next = remaining[(i + 1) % count];
      const a = contour[prev], b = contour[curr], c = contour[next];
      let ear = cross(a, b, c) > EPSILON;
      if (ear) {
        for (let k = 0; k < count; k++) {
          const idx = remaining[k];
          if (idx === prev || idx === curr || idx === next) continue;
          const p = contour[idx];
          if ((p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y) || (p.x === c.x && p.y === c.y)) continue;
          if (insideTriangle(p, a, b, c)) { ear = false; break; }
        }
      } else if (Math.abs(cross(a, b, c)) <= EPSILON) {
        // Collinear or duplicate middle point: drop it without a triangle.
        remaining.splice(i % count, 1);
        guard = 2 * remaining.length;
        continue;
      }
      if (ear) {
        triangles.push([prev, curr, next]);
        remaining.splice(i % count, 1);
        guard = 2 * remaining.length;
        i = (i + count - 2) % (count - 1);
      } else {
        i = (i + 1) % count;
      }
    }
    if (Math.abs(cross(contour[remaining[0]], contour[remaining[1]], contour[remaining[2]])) > EPSILON) {
      triangles.push([remaining[0], remaining[1], remaining[2]]);
    }
    return triangles;
  }

}
