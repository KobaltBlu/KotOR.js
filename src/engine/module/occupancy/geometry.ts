export interface XYPoint {
  x: number;
  y: number;
}

export function containsXYAabb(
  point: XYPoint,
  min: XYPoint,
  max: XYPoint
): boolean {
  return point.x >= min.x && point.x <= max.x &&
    point.y >= min.y && point.y <= max.y;
}

/** Whether two line pieces cross or touch on the XY plane. Parallel ones never do. */
export function segmentsCrossXY(
  a: XYPoint,
  b: XYPoint,
  c: XYPoint,
  d: XYPoint
): boolean {
  const abx = b.x - a.x, aby = b.y - a.y;
  const cdx = d.x - c.x, cdy = d.y - c.y;
  const det = abx * cdy - cdx * aby;
  if(det === 0) return false;
  const acx = c.x - a.x, acy = c.y - a.y;
  const t = (acx * cdy - cdx * acy) / det;
  const u = (acx * aby - abx * acy) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/** As {@link segmentsCrossXY}, also giving the point where they meet (its z is left alone). */
export function segmentCrossingXY(
  a: XYPoint,
  b: XYPoint,
  c: XYPoint,
  d: XYPoint,
  out: XYPoint
): boolean {
  if(!segmentsCrossXY(a, b, c, d)) return false;
  const abx = b.x - a.x, aby = b.y - a.y;
  const cdx = d.x - c.x, cdy = d.y - c.y;
  const t = ((c.x - a.x) * cdy - cdx * (c.y - a.y)) / (abx * cdy - cdx * aby);
  out.x = a.x + abx * t;
  out.y = a.y + aby * t;
  return true;
}

/** Whether a walked line touches any side of a polygon. */
export function crossesXYPolygon(
  from: XYPoint,
  to: XYPoint,
  vertices: readonly XYPoint[]
): boolean {
  for(let i = 0, j = vertices.length - 1; i < vertices.length; j = i++){
    if(segmentsCrossXY(from, to, vertices[j], vertices[i])) return true;
  }
  return false;
}

/** Whether a walked line cuts a circle's edge. */
export function crossesXYCircle(from: XYPoint, to: XYPoint, center: XYPoint, radius: number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y;
  const fx = from.x - center.x, fy = from.y - center.y;
  const a = dx * dx + dy * dy;
  if(a === 0) return false;
  const b = 2 * (fx * dx + fy * dy);
  const root = b * b - 4 * a * (fx * fx + fy * fy - radius * radius);
  if(root < 0) return false;
  const near = (-b - Math.sqrt(root)) / (2 * a), far = (-b + Math.sqrt(root)) / (2 * a);
  return (near >= 0 && near <= 1) || (far >= 0 && far <= 1);
}

export function containsSphere(
  point: XYPoint & { z: number },
  center: XYPoint & { z: number },
  radius: number
): boolean {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const dz = point.z - center.z;
  return (dx * dx + dy * dy + dz * dz) <= (radius * radius);
}

/** A rectangle whose length runs the way `facing` (a unit vector) points. */
export function containsXYRect(
  point: XYPoint,
  center: XYPoint,
  length: number,
  width: number,
  facing: XYPoint
): boolean {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const along = dx * facing.x + dy * facing.y;
  const across = dy * facing.x - dx * facing.y;
  return Math.abs(along) <= length / 2 && Math.abs(across) <= width / 2;
}

/**
 * Even-odd point-in-polygon test on the XY plane. Each edge counts once when
 * it straddles the point's y (half-open on y), so a point level with a vertex
 * is never counted twice. A point exactly on an edge may land either side.
 */
export function containsXYPolygon(
  point: XYPoint,
  vertices: readonly XYPoint[]
): boolean {
  const n = vertices.length;
  if(n < 3) return false;
  let inside = false;
  for(let i = 0, j = n - 1; i < n; j = i++){
    const a = vertices[i];
    const b = vertices[j];
    if((a.y > point.y) !== (b.y > point.y)){
      const x = a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y);
      if(point.x < x) inside = !inside;
    }
  }
  return inside;
}
