/**
 * @jest-environment node
 *
 * Shoreline Foam's shore map: how far each point on the water is from the
 * nearest shore, and how much open water lies around it, so the foam follows
 * the water's edge and lapping lines appear only where the water is wide.
 */
import { describe, expect, it } from "@jest/globals";
import { SHORE_FOCUS, SHORE_NO_BED, buildShoreMap, maxFilter, shoreDistance } from "@engine/render/gpu/GpuWaterShore";
import { WaterRipples, WaterSurfaces } from "@engine/render/gpu/GpuWaterRipples";
import { createShaderComposer } from "@gpu";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import odysseyWaterSource from "@engine/render/gpu/shaders/odysseyWater.wgsl";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";

/** A flat rectangle at height `z`, as two world-space triangles. */
function rect(x0: number, y0: number, x1: number, y1: number, z: number): Float32Array {
  return new Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z]);
}

/** The map's values at world (x, y): distance to the shore, open water, bed depth. */
function at(map: NonNullable<ReturnType<typeof buildShoreMap>>, x: number, y: number): [number, number, number] {
  const cx = Math.floor((x - map.minX) / map.cell), cy = Math.floor((y - map.minY) / map.cell);
  const i = (cy * map.width + cx) * 4;
  return [map.data[i], map.data[i + 1], map.data[i + 2]];
}

describe("shore distance", () => {
  it("measures the straight-line distance in cells to the nearest shore cell", () => {
    const shore = new Uint8Array(7 * 7);
    shore[3 * 7 + 3] = 1;
    const d = shoreDistance(shore, 7, 7);
    expect(d[3 * 7 + 3]).toBe(0);
    expect(d[3 * 7 + 6]).toBeCloseTo(3);
    expect(d[0]).toBeCloseTo(Math.hypot(3, 3));
  });

  it("takes the largest value around each cell", () => {
    const values = new Float32Array(5 * 5);
    values[12] = 4;
    const out = maxFilter(values, 5, 5, 1);
    expect(out[6]).toBe(4);
    expect(out[18]).toBe(4);
    expect(out[0]).toBe(0);
  });
});

describe("shore map", () => {
  it("is empty without water", () => {
    expect(buildShoreMap([], [])).toBeNull();
  });

  it("gives a narrow stream little open water, and a wide pool plenty", () => {
    // A stream 2 units wide and a pool 20 by 16, both banked by ground
    // that rises out of the water on either side.
    const water = [rect(0, 0, 40, 30, 0)];
    const ground = [rect(0, 0, 40, 10, 1), rect(0, 12, 40, 14, 1), rect(0, 14, 10, 30, 1), rect(30, 14, 40, 30, 1)];
    const map = buildShoreMap(water, ground)!;
    const [streamAcross, streamOpen] = at(map, 20, 11);
    expect(streamAcross).toBeLessThanOrEqual(1.1);
    expect(streamOpen).toBeLessThanOrEqual(1.25);
    const [poolAcross, poolOpen] = at(map, 20, 22);
    expect(poolAcross).toBeGreaterThan(7);
    expect(poolOpen).toBeGreaterThan(7);
    // At the pool's bank the foam has room for lapping lines.
    expect(at(map, 11, 22)[1]).toBeGreaterThan(3);
  });

  it("keeps how fast each water flows, reaching just onto its banks", () => {
    // A stream flowing at 2 beside a still pool, with banks between.
    const water = [rect(0, 0, 10, 4, 0), rect(0, 10, 10, 20, 0)];
    const ground = [rect(0, 4, 10, 10, 0.5)];
    const map = buildShoreMap(water, ground, [], [2, 0])!;
    const flowAt = (x: number, y: number) => {
      const cx = Math.floor((x - map.minX) / map.cell), cy = Math.floor((y - map.minY) / map.cell);
      return map.data[(cy * map.width + cx) * 4 + 3];
    };
    expect(flowAt(5, 2)).toBe(2);
    expect(flowAt(5, 15)).toBe(0);
    // The bank right at the stream knows it, so the edge foam does too.
    expect(flowAt(5, 4.5)).toBe(2);
    // Without flows every water is still.
    expect(buildShoreMap(water, ground)!.data[3]).toBe(0);
  });

  it("counts ground below the water as river bed, not shore", () => {
    const map = buildShoreMap([rect(0, 0, 10, 10, 0)], [rect(0, 0, 10, 10, -0.5)])!;
    expect(at(map, 5, 5)[0]).toBeGreaterThan(4);
  });

  it("trusts the drawn bed over a walkmesh that passes above the water", () => {
    // A walkmesh bridging a stream at 0.4 over water at 0, with the bed drawn below.
    const map = buildShoreMap([rect(0, 0, 10, 10, 0)], [rect(0, 0, 10, 10, 0.4)], [rect(0, 0, 10, 10, -0.4)])!;
    expect(at(map, 5, 5)[0]).toBeGreaterThan(4);
    // Where nothing is drawn, the walkmesh still marks the shore.
    expect(at(buildShoreMap([rect(0, 0, 10, 10, 0)], [rect(0, 0, 10, 10, 0.4)])!, 5, 5)[0]).toBe(0);
  });

  it("keeps the depth of the bed under the water, the highest of walkmesh and surfaces", () => {
    const map = buildShoreMap([rect(0, 0, 10, 10, 0)], [rect(0, 0, 10, 10, -0.5)], [rect(0, 0, 5, 10, -0.2)])!;
    expect(at(map, 7, 5)[2]).toBeCloseTo(0.5);
    expect(at(map, 2, 5)[2]).toBeCloseTo(0.2);
    // Nothing under the water: deep enough that anything seen in it stands up from the bed.
    expect(at(buildShoreMap([rect(0, 0, 10, 10, 0)], [])!, 5, 5)[2]).toBe(SHORE_NO_BED);
  });

  it("counts a walkmesh deck high over the water as open water", () => {
    const map = buildShoreMap([rect(0, 0, 20, 20, 0)], [rect(5, 5, 15, 15, 7)])!;
    expect(at(map, 10, 10)[0]).toBeGreaterThan(4);
  });

  it("counts walls standing in the water as shore, but not walls hanging above it", () => {
    // An upright wall at x = 5 crossing the water from 3 below to 4 above,
    // and another at x = 8 hanging from 3 to 6 above.
    const wall = (x: number, z0: number, z1: number) => new Float32Array([x, 0, z0, x, 10, z0, x, 10, z1, x, 0, z0, x, 10, z1, x, 0, z1]);
    const map = buildShoreMap([rect(0, 0, 10, 10, 0)], [], [wall(5, -3, 4), wall(8, 3, 6)])!;
    expect(at(map, 5.05, 5)[0]).toBe(0);
    expect(at(map, 6.5, 5)[0]).toBeGreaterThan(1);
    expect(at(map, 8.05, 5)[0]).toBeGreaterThan(1);
  });

  it("gives foam only in front of a wall drawn from one side", () => {
    // An upright wall at x = 5 facing +x (seen from the +x side only).
    const wall = new Float32Array([5, 0, -3, 5, 10, -3, 5, 10, 4, 5, 0, -3, 5, 10, 4, 5, 0, 4]);
    const map = buildShoreMap([rect(0, 0, 10, 10, 0)], [], [wall])!;
    expect(at(map, 5.6, 5)[0]).toBeLessThan(1);
    expect(at(map, 4.4, 5)[0]).toBeGreaterThanOrEqual(2);
  });

  it("marks only where a slanted strut comes out of the water", () => {
    // A thin strut rising from 9 below at x = 1 to 1 above at x = 10.
    const strut = new Float32Array([1, 5, -9, 10, 5, 1, 10, 5.0001, 1.5]);
    const map = buildShoreMap([rect(0, 0, 12, 10, 0)], [], [strut])!;
    expect(at(map, 3, 5)[0]).toBeGreaterThan(1);
    // It crosses the water a little past x = 9.
    // (on whichever side the strut faces)
    expect(Math.min(at(map, 9.2, 4.75)[0], at(map, 9.2, 5.25)[0])).toBeLessThan(0.3);
  });

  it("covers only the water near the walkmesh, so an ocean keeps small cells for its pools", () => {
    const ocean = rect(-600, -600, 600, 600, 0);
    const pool = rect(0, 0, 10, 10, 8);
    // A quay just above the ocean, the pool raised on a block within it.
    const map = buildShoreMap([ocean, pool], [rect(-20, -20, 30, 30, 0.5)], [rect(-1, -1, 11, 11, 7)])!;
    expect(map.cell).toBeLessThan(0.3);
    expect(map.minX).toBeGreaterThanOrEqual(-20 - SHORE_FOCUS - 1);
    // The pool's middle is open water inside it, its rim is shore.
    expect(at(map, 5, 5)[0]).toBeGreaterThan(4);
    expect(at(map, 5, 0.1)[0]).toBeLessThan(0.5);
  });

  it("keeps cells small, growing them only on very large water", () => {
    expect(buildShoreMap([rect(0, 0, 10, 10, 0)], [])!.cell).toBe(0.25);
    const big = buildShoreMap([rect(0, 0, 1000, 1000, 0)], [])!;
    expect(big.width * big.height).toBeLessThanOrEqual(512 * 512 + 2048);
  });
});

describe("shore map placement", () => {
  it("rides in the ripple header and survives clearing the rings", () => {
    const ripples = new WaterRipples(new WaterSurfaces());
    ripples.setShore(-3, 7, 4);
    ripples.emit(0, 0, 0, 1, 1);
    ripples.clear();
    expect(Array.from(ripples.data.slice(0, 4))).toEqual([0, -3, 7, 4]);
  });

  it("drives the foam from the map when there is one, by depth when not", () => {
    const composer = createShaderComposer();
    composer.register("odyssey_soft_particles", softParticlesSource);
    composer.register("odyssey_water", odysseyWaterSource);
    const source = composer.compose(odysseyStaticSource, {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_BUMPMAP: true, USE_WATER: true, USE_WATER_ENHANCED: true, USE_WATER_FOAM: true,
      BUMPMAP_BINDING: 0, MAP_BINDING: 2,
    });
    expect(source).toContain("@group(0) @binding(12) var waterShore: texture_2d<f32>;");
    expect(source).toContain("let shore = water_shore(p);");
    // Water beyond the map is open water.
    expect(source).toContain("return vec4<f32>(1000.0, 1000.0, 10.0, 0.0);");
    expect(source).toContain("let roomy = smoothstep(WATER_FOAM_OPEN_MIN, WATER_FOAM_OPEN_FULL, open);");
    // The edge line keeps a visible width on narrow water, but never more than
    // half its open water, and takes the light's colour rather than white.
    expect(source).toContain("clamp(open * 0.4, WATER_FOAM_EDGE_MIN, WATER_FOAM_EDGE)");
    expect(source).toContain("open * 0.5);");
    // The same from every angle: foam around things standing in the water
    // needs them to rise above the bed, and lines stay in the outer half.
    expect(source).toContain("let raised = smoothstep(0.1, 0.2, shore.z - depth);");
    expect(source).toContain("let reachOut = min(WATER_FOAM_SHORE_REACH, open * 0.5);");
    expect(source).toContain("let tint = mix(vec3<f32>(1.0), light / max(");
    // Running water keeps no froth: only a thin line at the bank.
    expect(source).toContain("let still = 1.0 - smoothstep(WATER_FOAM_FLOW_STILL, WATER_FOAM_FLOW_FAST, shore.w);");
    expect(source).toContain("mix(0.5, 1.0, gather) * still;");
    // Foam gathers into a line at the bank and clumps of bubbles further out.
    expect(source).toContain("let froth = water_froth(p, distance, time);");
    // It blends into the water rather than sitting on it.
    expect(source).toContain("foamColor = mix(rgb, foamColor, WATER_FOAM_BLEND);");
    expect(source).toContain("let clumps = smoothstep(0.7 - gather * 0.6, 0.98 - gather * 0.6, clumpNoise)");
    // The depth-only foam stays as the fallback.
    expect(source).toContain("let reach = 1.0 - smoothstep(0.0, WATER_FOAM_REACH, depth);");
  });
});
