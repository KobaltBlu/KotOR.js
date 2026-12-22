/**
 * @jest-environment node
 *
 * Room reflection probes capture six faces with a standard camera and blit
 * each into its cube layer mirrored left to right. A direction must land on
 * the same texel a cube lookup reads for it.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Vector3, Vector4 } from "@math";
import { GPUCamera, Geometry, createShaderComposer } from "@gpu";
import { PROBE_FACES, PROBE_MAX_GAIN, PROBE_MIPS, addSurfaceFacing, facingHemisphere, probeFaceMatrix, probeGain, probeLightingChanged, probeOrigin, type ProbeLighting, type SurfaceFacing } from "@engine/render/gpu/GpuReflectionProbes";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import probeBlitSource from "@engine/render/gpu/shaders/odysseyProbeBlit.wgsl";
import probeMeasureSource from "@engine/render/gpu/shaders/odysseyProbeMeasure.wgsl";

/** Face and (u, v) a cube lookup reads for direction d (sc / tc table of the cube map spec). */
function cubeLookup(d: Vector3): { face: number; u: number; v: number } {
  const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
  let face: number, sc: number, tc: number, ma: number;
  if (ax >= ay && ax >= az) { ma = ax; face = d.x > 0 ? 0 : 1; sc = d.x > 0 ? -d.z : d.z; tc = -d.y; }
  else if (ay >= az) { ma = ay; face = d.y > 0 ? 2 : 3; sc = d.x; tc = d.y > 0 ? d.z : -d.z; }
  else { ma = az; face = d.z > 0 ? 4 : 5; sc = d.z > 0 ? d.x : -d.x; tc = -d.y; }
  return { face, u: (sc / ma + 1) / 2, v: (tc / ma + 1) / 2 };
}

describe("reflection probe faces", () => {
  const origin = new Vector3(3, -2, 1.5);
  const camera = new GPUCamera(90, 1, 0.05, 100, true);
  const directions = [
    new Vector3(1, 0.3, -0.2), new Vector3(-1, -0.4, 0.5), new Vector3(0.2, 1, 0.6),
    new Vector3(-0.5, -1, 0.1), new Vector3(0.3, -0.6, 1), new Vector3(-0.7, 0.2, -1),
  ];

  it("cover the six cube layers in order", () => {
    expect(PROBE_FACES).toHaveLength(6);
    directions.forEach((d, i) => expect(cubeLookup(d).face).toBe(i));
  });

  it("put each direction on the texel the cube lookup reads, after the mirrored blit", () => {
    for (const d of directions) {
      const expected = cubeLookup(d);
      camera.setWorldMatrix(probeFaceMatrix(origin, expected.face));
      const p = new Vector4(origin.x + d.x, origin.y + d.y, origin.z + d.z, 1).applyMatrix4(camera.viewProjectionMatrix);
      const ndcX = p.x / p.w, ndcY = p.y / p.w;
      const renderedU = (ndcX + 1) / 2, renderedV = (1 - ndcY) / 2;
      expect(1 - renderedU).toBeCloseTo(expected.u, 5);
      expect(renderedV).toBeCloseTo(expected.v, 5);
    }
  });

  it("are captured from the middle of the room at eye height", () => {
    const box = new Box3(new Vector3(-4, 2, 0), new Vector3(6, 8, 5));
    expect(probeOrigin(box).toArray()).toEqual([1, 5, 1.6]);
    // A low room: half its height.
    expect(probeOrigin(new Box3(new Vector3(0, 0, 0), new Vector3(2, 2, 2))).z).toBe(1);
  });

  it("stand on the walkable floor nearest the middle of the room", () => {
    const box = new Box3(new Vector3(0, 0, -3), new Vector3(10, 10, 5));
    const floor = [new Vector3(1, 1, 0), new Vector3(6, 4, 0.5), new Vector3(9, 9, 0)];
    expect(probeOrigin(box, floor).toArray()).toEqual([6, 4, 2.1]);
  });

  it("ignore floor points outside the room", () => {
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(10, 10, 5));
    expect(probeOrigin(box, [new Vector3(-200, 50, 300)]).toArray()).toEqual([5, 5, 1.6]);
  });
});

describe("probe lookup", () => {
  const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_ENVMAP: true, ENVMAP_BINDING: 2 });

  it("is box-projected only when the material has a probe", () => {
    expect(source).toContain("fn probe_direction(");
    expect(source).toContain("if (origin.w < 0.5) { return r; }");
    expect(source).toContain("probe_direction(input.worldPosition, reflect(viewRay, n), material.params5, material.params6, material.params7)");
  });

  it("reads the probe's blurrier mips by the material's bias (0 for envmaps)", () => {
    expect(source).toContain("textureSampleBias(envTexture, envSampler, reflected, material.params6.w)");
  });

  it("scales a probe to its envmap's brightness, no brighter than a white texel, and screen-space reflections with it", () => {
    const at = source.indexOf("if (material.params7.w > 0.5) {");
    expect(at).toBeGreaterThan(source.indexOf("textureSampleBias(envTexture"));
    expect(source).toContain("env = min(env * material.params5.w, vec3<f32>(1.0));");
    expect(source).toContain("surfaceReflectivity = surfaceReflectivity * min(material.params5.w, 1.0);");
    // Added to the lit colour after the scale.
    expect(source.indexOf("rgb = rgb + env * (1.0 - textureAlpha);")).toBeGreaterThan(at);
  });
});

describe("probe capture", () => {
  it("clamps each face to what an 8-bit envmap can hold", () => {
    expect(probeBlitSource).toContain("min(sum / weight, vec3<f32>(1.0))");
  });

  it("measures 256 directions, a hemisphere or the whole sphere, each texel at most 1", () => {
    expect(probeMeasureSource).toContain("@compute @workgroup_size(256)");
    expect(probeMeasureSource).toContain("min(textureSampleLevel(cube, cubeSampler, d, level).rgb, vec3<f32>(1.0))");
    expect(probeMeasureSource).toContain("job.normal.w > 0.5");
  });

  it("has a full mip chain", () => {
    expect(PROBE_MIPS).toBe(8);
  });
});

describe("probe gain", () => {
  it("is the envmap's brightness over the probe's", () => {
    expect(probeGain(0.1, 0.4)).toBeCloseTo(0.25, 6);
    expect(probeGain(0.3, 0.3)).toBeCloseTo(1, 6);
    expect(probeGain(0.6, 0.3)).toBeCloseTo(2, 6);
  });

  it("is 0 for a black envmap (no reflection, as retail)", () => {
    expect(probeGain(0, 0.5)).toBe(0);
  });

  it("keeps the envmap when the probe is too dark to be brought up to it", () => {
    expect(probeGain(0.5, 0.5 / (PROBE_MAX_GAIN + 0.1))).toBeNull();
    expect(probeGain(0.2, 0)).toBeNull();
    expect(probeGain(0, 0)).toBe(1);
    expect(probeGain(NaN, 0.2)).toBeNull();
  });
});

describe("probe lighting", () => {
  const lighting = (): ProbeLighting => ({
    clearColor: { r: 0, g: 0, b: 0 },
    fog: { enabled: true, color: { r: 0.66, g: 0.67, b: 0.84 }, near: 25, far: 500 },
    ambientColor: { r: 0.32, g: 0.35, b: 0.4 },
    sun: { enabled: false, color: { r: 0, g: 0, b: 0 }, direction: { x: 0, y: 0, z: 1 } },
  });

  it("asks for a capture the first time, then only when the lighting changes", () => {
    const last: number[] = [];
    const now = lighting();
    expect(probeLightingChanged(now, last)).toBe(true);
    expect(probeLightingChanged(now, last)).toBe(false);
    expect(probeLightingChanged(lighting(), last)).toBe(false);
  });

  it("captures again once the area sets its clear colour, fog or sun", () => {
    const last: number[] = [];
    const now = lighting();
    probeLightingChanged(now, last);
    // The area's sky: its clear colour becomes the fog colour after the rooms are built.
    now.clearColor = { r: 0.66, g: 0.67, b: 0.84 };
    expect(probeLightingChanged(now, last)).toBe(true);
    now.fog.far = 300;
    expect(probeLightingChanged(now, last)).toBe(true);
    now.sun.enabled = true;
    expect(probeLightingChanged(now, last)).toBe(true);
    expect(probeLightingChanged(now, last)).toBe(false);
  });

  it("is not fooled by a NaN", () => {
    const last: number[] = [];
    const now = lighting();
    now.fog.far = NaN;
    probeLightingChanged(now, last);
    expect(probeLightingChanged(now, last)).toBe(false);
  });
});

describe("surface facing", () => {
  /** Quads (two triangles each) with the given world normals, laid out side by side. */
  function quads(normals: [number, number, number][], interleaved = false): Geometry {
    const positions: number[] = [], vertexNormals: number[] = [], index: number[] = [];
    normals.forEach((n, q) => {
      const base = q * 4;
      // A unit square in a plane perpendicular to n (only its area matters).
      const u = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        positions.push(q * 3 + a * u[0] + b * v[0], a * u[1] + b * v[1], a * u[2] + b * v[2]);
        vertexNormals.push(...n);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const geometry = new Geometry();
    if (interleaved) {
      const data = new Float32Array(positions.length * 2);
      for (let i = 0; i < positions.length / 3; i++) {
        data.set(positions.slice(i * 3, i * 3 + 3), i * 6);
        data.set(vertexNormals.slice(i * 3, i * 3 + 3), i * 6 + 3);
      }
      geometry.setAttribute('position', data, 3, { stride: 24, offset: 0 });
      geometry.setAttribute('normal', data, 3, { stride: 24, offset: 12 });
    } else {
      geometry.setAttribute('position', new Float32Array(positions), 3);
      geometry.setAttribute('normal', new Float32Array(vertexNormals), 3);
    }
    geometry.setIndex(index);
    return geometry;
  }

  it("matches a floor over the hemisphere above it", () => {
    const facing: SurfaceFacing = { normal: new Vector3(), area: 0 };
    addSurfaceFacing(quads([[0, 0, 1], [0, 0, 1], [0, 0, 1]]), new Matrix4(), facing);
    expect(facing.area).toBeCloseTo(3, 5);
    const [x, y, z, w] = facingHemisphere(facing);
    expect([x, y, z]).toEqual([expect.closeTo(0, 5), expect.closeTo(0, 5), expect.closeTo(1, 5)]);
    expect(w).toBe(1);
  });

  it("reads interleaved vertex data and turns with the mesh", () => {
    const facing: SurfaceFacing = { normal: new Vector3(), area: 0 };
    // A floor rotated a quarter turn about x faces -y.
    addSurfaceFacing(quads([[0, 0, 1]], true), new Matrix4().makeRotationX(Math.PI / 2), facing);
    const [x, y, z, w] = facingHemisphere(facing);
    expect([x, y, z]).toEqual([expect.closeTo(0, 5), expect.closeTo(-1, 5), expect.closeTo(0, 5)]);
    expect(w).toBe(1);
  });

  it("falls back to the whole sphere when the faces point every which way", () => {
    const facing: SurfaceFacing = { normal: new Vector3(), area: 0 };
    addSurfaceFacing(quads([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]), new Matrix4(), facing);
    expect(facingHemisphere(facing)[3]).toBe(0);
  });

  it("adds nothing for a mesh without normals", () => {
    const facing: SurfaceFacing = { normal: new Vector3(), area: 0 };
    const geometry = new Geometry().setAttribute('position', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3);
    addSurfaceFacing(geometry, new Matrix4(), facing);
    expect(facing.area).toBe(0);
    expect(facingHemisphere(facing)).toEqual([0, 0, 1, 0]);
  });
});
