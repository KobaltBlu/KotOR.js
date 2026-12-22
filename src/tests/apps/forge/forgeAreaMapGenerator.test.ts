import { describe, expect, test } from "@jest/globals";
import { areaMapShot, decodeTga, encodeTga, generateAreaMap, worldToMapPixel } from "@apps/forge/module-editor/ForgeAreaMapGenerator";
import { AreaMap } from "@engine/module/area/AreaMap";
import type { PathFloorTriangle } from "@apps/forge/module-editor/ForgeAreaPathGenerator";

/** A rectangle of floor from (x0, y0) to (x1, y1). */
function rect(x0: number, y0: number, x1: number, y1: number, z = 0): PathFloorTriangle[] {
  const p = (x: number, y: number) => ({ x, y, z });
  return [
    { a: p(x0, y0), b: p(x1, y0), c: p(x1, y1) },
    { a: p(x0, y0), b: p(x1, y1), c: p(x0, y1) },
  ];
}

/** The pixel of the drawn map at a logical map pixel (KotOR: 1:1). */
function pixel(result: { width: number; rgba: Uint8Array }, x: number, y: number): number[] {
  const o = (Math.floor(y) * result.width + Math.floor(x)) * 4;
  return [...result.rgba.slice(o, o + 4)];
}

describe("area map generation", () => {
  test("no floor, no map", () => {
    expect(generateAreaMap([])).toBeNull();
  });

  test("the game places world points where the floor is drawn", () => {
    // An L-shaped floor off the origin.
    const floor = [...rect(100, 40, 160, 50), ...rect(100, 50, 110, 80)];
    const result = generateAreaMap(floor, { northAxis: 0 })!;
    expect(result.width).toBe(512);
    expect(result.height).toBe(256);
    const map = new AreaMap();
    Object.assign(map, result.calibration);
    for(const [x, y, onFloor] of [[105, 75, true], [155, 45, true], [150, 70, false], [130, 45, true]] as const){
      const engine = map.toMapPixels(x, y, { width: 440, height: 256 });
      const ours = worldToMapPixel(result.calibration, x, y);
      expect(engine.valid).toBe(true);
      expect([engine.x, engine.y]).toEqual([ours.x, ours.y]);
      const [r, g, b] = pixel(result, engine.x, engine.y);
      if(onFloor) expect(r + g + b).toBeGreaterThan(300);
      else expect(r + g + b).toBe(0);
    }
  });

  test("north is up: a point further north is higher on the map", () => {
    const result = generateAreaMap(rect(0, 0, 40, 20), { northAxis: 0 })!;
    const south = worldToMapPixel(result.calibration, 20, 2);
    const north = worldToMapPixel(result.calibration, 20, 18);
    expect(north.y).toBeLessThan(south.y);
    const west = worldToMapPixel(result.calibration, 2, 10);
    const east = worldToMapPixel(result.calibration, 38, 10);
    expect(east.x).toBeGreaterThan(west.x);
  });

  test("the floor fills the map, keeping its shape and a margin", () => {
    const result = generateAreaMap(rect(0, 0, 40, 20), { northAxis: 0 })!;
    const a = worldToMapPixel(result.calibration, 0, 20);
    const b = worldToMapPixel(result.calibration, 40, 0);
    // Width-bound: 40 m across 440 - 16 pixels.
    expect(b.x - a.x).toBeGreaterThan(400);
    expect(b.x - a.x).toBeLessThanOrEqual(424);
    expect((b.x - a.x) / (b.y - a.y)).toBeCloseTo(2, 1);
    expect(a.x).toBeGreaterThanOrEqual(7);
    // Nothing is drawn past the logical map.
    expect(pixel(result, 470, 128).slice(0, 3)).toEqual([0, 0, 0]);
  });

  test("a tall area is turned on its side", () => {
    const result = generateAreaMap(rect(0, 0, 10, 60))!;
    expect(result.calibration.northAxis).toBe(3);
    const map = new AreaMap();
    Object.assign(map, result.calibration);
    const engine = map.toMapPixels(5, 55, { width: 440, height: 256 });
    expect(engine).toMatchObject(worldToMapPixel(result.calibration, 5, 55));
    expect(pixel(result, engine.x, engine.y)[0]).toBeGreaterThan(100);
  });

  test("every north axis lands on the floor", () => {
    const floor = [...rect(0, 0, 30, 10), ...rect(0, 10, 8, 40)];
    for(const northAxis of [0, 1, 2, 3]){
      const result = generateAreaMap(floor, { northAxis })!;
      const map = new AreaMap();
      Object.assign(map, result.calibration);
      for(const [x, y] of [[25, 5], [4, 35]]){
        const p = map.toMapPixels(x, y, { width: 440, height: 256 });
        expect(pixel(result, p.x, p.y)[0]).toBeGreaterThan(100);
      }
    }
  });

  test("each north axis turns the map the way the shipped maps do, so the minimap arrow agrees", () => {
    // Where world +Y points on the map: up for axis 0, down for 1, left for 2, right for 3.
    const expected = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    for(const northAxis of [0, 1, 2, 3]){
      const result = generateAreaMap(rect(0, 0, 40, 40), { northAxis })!;
      const a = worldToMapPixel(result.calibration, 20, 10);
      const b = worldToMapPixel(result.calibration, 20, 30);
      expect([Math.sign(b.x - a.x), Math.sign(b.y - a.y)]).toEqual(expected[northAxis]);
    }
  });

  test("exits are drawn in blue", () => {
    const result = generateAreaMap(rect(0, 0, 40, 20), { northAxis: 0, markers: [{ x: 40, y: 10, angle: Math.PI / 2, length: 4 }] })!;
    const p = worldToMapPixel(result.calibration, 40, 10);
    const [r, , b] = pixel(result, p.x - 1, p.y);
    expect(b).toBeGreaterThan(r + 60);
  });

  test("TSL calibration uses its finer map grid", () => {
    const result = generateAreaMap(rect(0, 0, 40, 20), { northAxis: 0, game: 'tsl' })!;
    const p = worldToMapPixel(result.calibration, 20, 10, 'tsl');
    // TSL's 588 x 294 grid covers the whole 512 x 256 texture.
    expect(p.x).toBeGreaterThan(280);
    expect(p.x).toBeLessThan(310);
    const [r] = pixel(result, p.x * 512 / 588, p.y * 256 / 294);
    expect(r).toBeGreaterThan(100);
  });

  test("TGA round trip", () => {
    const result = generateAreaMap(rect(0, 0, 40, 20))!;
    const tga = encodeTga(result.width, result.height, result.rgba);
    const back = decodeTga(tga)!;
    expect(back.width).toBe(512);
    expect(back.height).toBe(256);
    expect(Buffer.from(back.rgba).equals(Buffer.from(result.rgba))).toBe(true);
  });

  test("frames the rooms' picture on the map: the floor at the same pixels", () => {
    const floor = rect(10, 20, 50, 40);
    const shot = areaMapShot(floor)!;
    expect(shot.pixelWidth).toBe(2048);
    expect(shot.pixelHeight).toBe(1024);
    expect(shot.right).toEqual({ x: 1, y: 0 });
    expect(shot.up).toEqual({ x: 0, y: 1 });
    // A world point maps to the same place on the picture as on the map.
    const map = generateAreaMap(floor)!;
    const at = worldToMapPixel(map.calibration, 30, 30);
    const px = (shot.pixelWidth / 2) + ((30 - shot.center.x) / shot.widthMetres) * shot.pixelWidth;
    const py = (shot.pixelHeight / 2) - ((30 - shot.center.y) / shot.heightMetres) * shot.pixelHeight;
    expect(Math.abs(px / 4 - at.x)).toBeLessThan(1.5);
    expect(Math.abs(py / 4 - at.y)).toBeLessThan(1.5);
  });

  test("lays the floor over the rooms' picture: floor washed light, the rest darker", () => {
    const floor = rect(10, 20, 50, 40);
    const shot = areaMapShot(floor)!;
    const rgba = new Uint8Array(shot.pixelWidth * shot.pixelHeight * 4);
    for(let i = 0; i < rgba.length; i += 4){ rgba[i] = 100; rgba[i + 1] = 80; rgba[i + 2] = 60; rgba[i + 3] = 255; }
    const map = generateAreaMap(floor, { backdrop: { width: shot.pixelWidth, height: shot.pixelHeight, rgba } })!;
    const middle = worldToMapPixel(map.calibration, 30, 30);
    const [r, g, b] = pixel(map, middle.x, middle.y);
    expect(r).toBeGreaterThan(100);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    const [or, og, ob] = pixel(map, 2, 2);
    expect(or).toBe(70);
    expect(og).toBe(56);
    expect(ob).toBe(42);
  });
});
