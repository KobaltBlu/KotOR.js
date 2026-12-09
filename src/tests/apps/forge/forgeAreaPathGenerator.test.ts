import { describe, expect, test } from "@jest/globals";
import { generateAreaPath, PathFloorTriangle } from "@apps/forge/module-editor/ForgeAreaPathGenerator";
import type { ForgeAreaPath } from "@apps/forge/module-editor/ForgeAreaPath";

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

/** How many separate pieces the path is in. */
function pieces(path: ForgeAreaPath): number {
  const seen = new Set<number>();
  let count = 0;
  path.points.forEach((_, start) => {
    if(seen.has(start)) return;
    count++;
    const stack = [start];
    seen.add(start);
    while(stack.length){
      for(const n of path.neighbours(stack.pop()!)){
        if(!seen.has(n)){
          seen.add(n);
          stack.push(n);
        }
      }
    }
  });
  return count;
}

describe("area path generation", () => {
  test("no floor, no path", () => {
    expect(generateAreaPath([]).path.points).toEqual([]);
  });

  test("a corridor gets one line down its middle", () => {
    const { path } = generateAreaPath(floor(30, 3));
    expect(path.points.length).toBeGreaterThanOrEqual(2);
    expect(path.points.length).toBeLessThanOrEqual(5);
    expect(path.links.length).toBe(path.points.length - 1);
    for(const p of path.points) expect(Math.abs(p.y - 1.5)).toBeLessThan(0.5);
    // Ends stop short of the end walls, the whole runs most of its length.
    const xs = path.points.map((p) => p.x);
    expect(Math.min(...xs)).toBeGreaterThan(0.5);
    expect(Math.max(...xs)).toBeLessThan(29.5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(20);
  });

  test("a big pillar in a hall is looped round, not crossed", () => {
    const pillar = (x: number, y: number) => x >= 6 && x < 14 && y >= 6 && y < 14;
    const { path } = generateAreaPath(floor(20, 20, pillar));
    expect(pieces(path)).toBe(1);
    // A loop: as many links as points.
    expect(path.links.length).toBeGreaterThanOrEqual(path.points.length);
    for(const [a, b] of path.links){
      const p = path.points[a], q = path.points[b];
      for(let s = 0; s <= 20; s++){
        const x = p.x + (q.x - p.x) * s / 20, y = p.y + (q.y - p.y) * s / 20;
        expect(x > 6 && x < 14 && y > 6 && y < 14).toBe(false);
      }
    }
  });

  test("a crack in the floor is walked over", () => {
    const crack = (x: number, y: number) => x === 15 && y === 1;
    const whole = generateAreaPath(floor(30, 3)).path;
    const cracked = generateAreaPath(floor(30, 3, crack)).path;
    expect(pieces(cracked)).toBe(1);
    expect(cracked.points.length).toBeLessThanOrEqual(whole.points.length + 1);
  });

  test("rooms that meet edge to edge are one floor", () => {
    const left = floor(15, 3);
    const right = floor(15, 3, () => false, 0, 15);
    const { path } = generateAreaPath([...left, ...right]);
    expect(pieces(path)).toBe(1);
    const xs = path.points.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(20);
  });

  test("links stay on their own level", () => {
    const lower = floor(30, 3, () => false, 0);
    const upper = floor(30, 3, () => false, 5);
    const { path } = generateAreaPath([...lower, ...upper]);
    expect(path.points.some((p) => p.z > 4)).toBe(true);
    expect(path.points.some((p) => p.z < 1)).toBe(true);
    for(const [a, b] of path.links){
      expect(Math.abs(path.points[a].z - path.points[b].z)).toBeLessThan(0.01);
    }
  });

  test("floor nothing stands on is left out", () => {
    const near = floor(30, 3);
    const away = floor(30, 3, () => false, 0, 0, 50);
    const { path } = generateAreaPath([...near, ...away], { occupied: [{ x: 5, y: 1.5, z: 0 }] });
    expect(path.points.length).toBeGreaterThan(0);
    for(const p of path.points) expect(p.y).toBeLessThan(10);
  });

  test("a wide room is walked round near its walls, not across its middle", () => {
    const { path } = generateAreaPath(floor(20, 20));
    expect(pieces(path)).toBe(1);
    // A loop: as many links as points.
    expect(path.links.length).toBe(path.points.length);
    for(const p of path.points){
      const wall = Math.min(p.x, p.y, 20 - p.x, 20 - p.y);
      expect(wall).toBeGreaterThan(1.5);
      expect(wall).toBeLessThan(4);
    }
  });

  test("the loop follows the room's shape", () => {
    const missing = (x: number, y: number) => x >= 12 && y >= 12;
    const { path } = generateAreaPath(floor(30, 30, missing));
    expect(pieces(path)).toBe(1);
    expect(path.links.length).toBeGreaterThanOrEqual(path.points.length);
    // Nothing crosses the corner the room doesn't have.
    for(const [a, b] of path.links){
      const p = path.points[a], q = path.points[b];
      for(let s = 0; s <= 20; s++){
        const x = p.x + (q.x - p.x) * s / 20, y = p.y + (q.y - p.y) * s / 20;
        expect(x > 12 && y > 12).toBe(false);
      }
    }
    // It reaches down both arms of the L.
    expect(Math.max(...path.points.map((p) => p.x))).toBeGreaterThan(25);
    expect(Math.max(...path.points.map((p) => p.y))).toBeGreaterThan(25);
  });

  test("a room narrower than the loop width keeps one centre line", () => {
    const { path } = generateAreaPath(floor(30, 8));
    expect(path.links.length).toBe(path.points.length - 1);
    for(const p of path.points) expect(Math.abs(p.y - 4)).toBeLessThan(0.5);
  });

  test("loopWidth 0 leaves wide floor to its centre lines", () => {
    const { path } = generateAreaPath(floor(20, 20), { loopWidth: 0 });
    expect(path.links.length).toBeLessThan(path.points.length);
  });

  test("a wide open floor is covered without filling it", () => {
    const { path } = generateAreaPath(floor(60, 60));
    expect(pieces(path)).toBe(1);
    expect(path.points.length).toBeGreaterThan(1);
    // Retail spends roughly 40 m² of floor per point indoors; well under that density.
    expect(path.points.length).toBeLessThan(3600 / 40);
  });

  test("lines out into open ground run on to the path instead of stopping", () => {
    const { path } = generateAreaPath(floor(60, 60));
    const deadEnds = path.points.filter((_, i) => path.neighbours(i).length === 1);
    expect(deadEnds).toHaveLength(0);
    // No two links cross.
    const side = (u: any, v: any, w: any) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
    for(const [a, b] of path.links){
      for(const [c, d] of path.links){
        if(a === c || a === d || b === c || b === d) continue;
        const [p, q, r, t] = [path.points[a], path.points[b], path.points[c], path.points[d]];
        expect(side(p, q, r) * side(p, q, t) < 0 && side(r, t, p) * side(r, t, q) < 0).toBe(false);
      }
    }
    for(const [a, b] of path.links){
      const p = path.points[a], q = path.points[b];
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThanOrEqual(12.01);
    }
  });
});
