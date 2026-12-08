import { describe, expect, test } from "@jest/globals";
import { generateAreaPath, PathFloorTriangle } from "@apps/forge/module-editor/ForgeAreaPathGenerator";

/** A floor of 1 m squares over [x0, x0 + w] x [y0, y0 + h] at height z, leaving out `holes` cells. */
function floor(w: number, h: number, holes: (x: number, y: number) => boolean = () => false, z = 0, x0 = 0, y0 = 0): PathFloorTriangle[] {
  const out: PathFloorTriangle[] = [];
  for(let x = 0; x < w; x++){
    for(let y = 0; y < h; y++){
      if(holes(x, y)) continue;
      const p = (dx: number, dy: number) => ({ x: x0 + x + dx, y: y0 + y + dy, z });
      out.push({ a: p(0, 0), b: p(1, 0), c: p(1, 1) });
      out.push({ a: p(0, 0), b: p(1, 1), c: p(0, 1) });
    }
  }
  return out;
}

const pillar = (x: number, y: number) => x >= 4 && x < 6 && y >= 4 && y < 6;

describe("area path generation", () => {
  test("an open floor needs no path", () => {
    const { path } = generateAreaPath(floor(10, 10));
    expect(path.points).toEqual([]);
  });

  test("a pillar gets a point off each corner, linked around it but not across", () => {
    const { path, corners } = generateAreaPath(floor(10, 10, pillar));
    expect(corners).toBe(4);
    expect(path.points.length).toBe(4);
    for(const point of path.points){
      // Just off a corner, outside the pillar.
      const inside = point.x > 4 && point.x < 6 && point.y > 4 && point.y < 6;
      expect(inside).toBe(false);
      const nearest = Math.min(...[[4, 4], [6, 4], [4, 6], [6, 6]].map(([x, y]) => Math.hypot(point.x - x, point.y - y)));
      expect(nearest).toBeLessThan(1);
    }
    // Each point links to its two neighbours round the pillar; the diagonals cross it.
    expect(path.links.length).toBe(4);
    path.points.forEach((_, index) => expect(path.neighbours(index).length).toBe(2));
  });

  test("alcoves along a straight corridor don't fill it with points", () => {
    // A 20 m corridor with three 1 m alcoves off one wall: every corner sees the others.
    const corridor = floor(20, 4, (x, y) => y === 3 && x !== 5 && x !== 10 && x !== 15);
    const { path, corners } = generateAreaPath(corridor);
    expect(corners).toBe(6);
    expect(path.points.length).toBeLessThanOrEqual(2);
  });

  test("rooms that meet edge to edge are one floor", () => {
    const left = floor(5, 10, (x, y) => x >= 4 && y >= 4 && y < 6);
    const right = floor(5, 10, (x, y) => x < 1 && y >= 4 && y < 6, 0, 5);
    const { path } = generateAreaPath([...left, ...right]);
    // The pillar straddles the seam; no corners appear along the seam itself.
    expect(path.points.length).toBe(4);
    expect(path.links.length).toBe(4);
  });

  test("links stay on their own level", () => {
    const lower = floor(10, 10, pillar, 0);
    const upper = floor(10, 10, pillar, 5, 0, 0);
    const { path } = generateAreaPath([...lower, ...upper]);
    expect(path.points.length).toBe(8);
    for(const [a, b] of path.links){
      expect(Math.abs(path.points[a].z - path.points[b].z)).toBeLessThan(0.01);
    }
  });
});
