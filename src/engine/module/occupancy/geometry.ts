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

export function containsXYCircle(
  point: XYPoint,
  center: XYPoint,
  radius: number
): boolean {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return (dx * dx + dy * dy) <= (radius * radius);
}

export function containsXYRect(
  point: XYPoint,
  center: XYPoint,
  length: number,
  width: number
): boolean {
  return Math.abs(point.x - center.x) <= length / 2 &&
    Math.abs(point.y - center.y) <= width / 2;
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
