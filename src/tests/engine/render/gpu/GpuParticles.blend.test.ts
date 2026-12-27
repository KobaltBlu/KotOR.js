/**
 * @jest-environment node
 *
 * Emitter particles blend the way both games draw them: the MDL blend name
 * (any case) picks alpha blending ('Normal'), an unblended alpha test
 * ('PunchThrough' / 'Punch-Through') or additive blending (any other name);
 * blended and punch-through particles take area fog, added ones do not; the
 * owning model's alpha fades every particle; frame-blended emitters draw four
 * extra additive passes over the neighbouring sheet frames.
 */
import { ParticleStore } from "@engine/render/gpu/ParticleStore";
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { createShaderComposer, DrawLayer, Material } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import { OdysseyParticleEmitter } from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import {
  configureEmitterMaterial, createGpuEmitter, createParticleQuad, EMITTER_HEADER_FLOATS, emitterBlend, FRAME_BLEND_PASSES,
  GpuEmitter, packEmitterHeader, registerParticleRecords, punchAlphaRef, PUNCH_TEXTURE_ALPHA_REF,
} from "@engine/render/gpu/GpuParticles";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";
import odysseyParticleSource from "@engine/render/gpu/shaders/odysseyParticle.wgsl";

function emitterNode(extra: Record<string, unknown> = {}, controls: [number, number][] = []) {
  return {
    name: 'fx', renderMode: 'Normal', updateMode: 'Fountain', blendMode: 'Normal', spaceType: 0,
    textureResRef: 'fx_tex', chunkResRef: '', deadSpace: 0, gridX: 4, gridY: 4, loop: 1, renderOrder: 0, twoSidedTex: 0,
    branchCount: 0, controlPTSmoothing: 0, frameBlending: 0,
    flags: { isP2P: false, isRandom: false, canInherit: false, canInheritPart: false, canInheritLocal: false, canInheritVelocity: false, affectedByWind: false, isTinted: false },
    controllers: new Map(controls.map(([type, value]) => [type, { type, data: [{ value }] }])),
    ...extra,
  } as any;
}

const FOUNTAIN: [number, number][] = [
  [OdysseyModelControllerType.BirthRate, 20],
  [OdysseyModelControllerType.LifeExp, 2],
  [OdysseyModelControllerType.Velocity, 1],
];

function fakeSystem() {
  const headers: Float32Array[] = [];
  const system = {
    device: {
      queue: {
        writeBuffer: (_buffer: unknown, _offset: number, data: Float32Array) => {
          if (data.length === EMITTER_HEADER_FLOATS) headers.push(Float32Array.from(data));
        },
        submit: () => {},
      },
      createBuffer: () => ({ destroy() {} }),
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
    },
    quad: createParticleQuad(),
    emitters: new Set(),
    environment: {},
    collision: { loaded: false },
  };
  (system as any).store = new ParticleStore(system.device as any, () => {});
  return { system: system as any, headers };
}

/** A texture cache whose one texture carries the given TXI blending. */
function textureCache(blending = TXIBlending.NONE) {
  return { load: () => Promise.resolve({ uploaded: { texture: {} }, txi: { blending } }) } as any;
}

const at = (x: number) => new Matrix4().compose(new Vector3(x, 0, 0), new Quaternion(), new Vector3(1, 1, 1));

describe("emitter blend names", () => {
  it("maps Normal, both punch-through spellings and everything else, in any case", () => {
    expect(emitterBlend('Normal')).toBe('normal');
    expect(emitterBlend('normal')).toBe('normal');
    expect(emitterBlend('PunchThrough')).toBe('punch');
    expect(emitterBlend('Punch-Through')).toBe('punch');
    expect(emitterBlend('punch-through')).toBe('punch');
    expect(emitterBlend('Lighten')).toBe('additive');
    expect(emitterBlend('Additive')).toBe('additive');
    expect(emitterBlend('')).toBe('additive');
    expect(emitterBlend(undefined)).toBe('additive');
  });

  it("tests punch-through above 0, or above 0.35 for a TXI punch-through texture", () => {
    expect(punchAlphaRef(TXIBlending.NONE)).toBe(0);
    expect(punchAlphaRef(TXIBlending.ADDITIVE)).toBe(0);
    expect(punchAlphaRef(undefined)).toBe(0);
    expect(punchAlphaRef(TXIBlending.PUNCHTHROUGH)).toBeCloseTo(0.35);
    expect(PUNCH_TEXTURE_ALPHA_REF).toBeCloseTo(0.35);
  });
});

describe("emitter material state", () => {
  const configure = (extra: Record<string, unknown>, pass = 0, options = {}) => configureEmitterMaterial(new Material(), emitterNode(extra), pass, options);

  it("alpha-blends Normal particles with fog and no depth writes", () => {
    const m = configure({ blendMode: 'Normal' });
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.blending).toBe('normal');
    expect(m.defines.PARTICLE_FOG).toBe(true);
    expect(m.defines.PARTICLE_ALPHA_TEST).toBeUndefined();
  });

  it("adds Lighten and unknown blends without fog", () => {
    for (const blendMode of ['Lighten', 'Glow', '']) {
      const m = configure({ blendMode });
      expect(m.blending).toBe('additive');
      expect(m.defines.PARTICLE_FOG).toBeUndefined();
    }
  });

  it("draws punch-through unblended behind the alpha test, fogged", () => {
    for (const blendMode of ['PunchThrough', 'Punch-Through']) {
      const m = configure({ blendMode });
      expect(m.blending).toBe('none');
      expect(m.depthWrite).toBe(false);
      expect(m.defines.PARTICLE_ALPHA_TEST).toBe(true);
      expect(m.defines.PARTICLE_FOG).toBe(true);
    }
  });

  it("leaves fog off for models that skip area fog", () => {
    expect(configure({ blendMode: 'Normal' }, 0, { fogged: false }).defines.PARTICLE_FOG).toBeUndefined();
  });

  it("marks frame-blended draws and their passes", () => {
    const base = configure({ blendMode: 'Normal', frameBlending: 1 });
    expect(base.defines.FRAME_BLEND).toBe(true);
    expect(base.defines.FRAME_PASS).toBeUndefined();
    expect(base.blending).toBe('normal');
    for (let pass = 1; pass <= FRAME_BLEND_PASSES; pass++) {
      const m = configure({ blendMode: 'Normal', frameBlending: 1 }, pass);
      expect(m.defines.FRAME_PASS).toBe(pass);
      expect(m.blending).toBe('additive');
      expect(m.defines.PARTICLE_FOG).toBeUndefined();
    }
    // Punch-through passes stay unblended behind the alpha test.
    const punch = configure({ blendMode: 'Punch-Through', frameBlending: 1 }, 2);
    expect(punch.blending).toBe('none');
    expect(punch.defines.PARTICLE_ALPHA_TEST).toBe(true);
    expect(configure({ blendMode: 'Normal' }).defines.FRAME_BLEND).toBeUndefined();
  });
});

describe("emitter header draw values", () => {
  it("multiplies the model alpha into the emitter alpha and packs the alpha reference", () => {
    const e = new OdysseyParticleEmitter(emitterNode());
    e.tick(0.05, at(0));
    const full = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS));
    expect(full[3]).toBe(1);
    expect(full[11]).toBe(0);
    const faded = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS), { objectAlpha: 0.25, alphaRef: 0.35 });
    expect(faded[3]).toBeCloseTo(0.25);
    expect(faded[11]).toBeCloseTo(0.35);
    expect(packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS), { objectAlpha: 3 })[3]).toBe(1);
  });
});

describe("GpuEmitter draws", () => {
  it("adds four frame-blend passes over the same particles, each drawn after the last", async () => {
    const { system } = fakeSystem();
    const pending: Promise<void>[] = [];
    const emitter = createGpuEmitter(system, emitterNode({ frameBlending: 1 }, FOUNTAIN), textureCache(), pending) as GpuEmitter;
    await Promise.all(pending);
    expect(emitter.framePasses.length).toBe(FRAME_BLEND_PASSES);
    expect(emitter.mesh.children).toEqual(emitter.framePasses);
    emitter.framePasses.forEach((pass, i) => {
      expect(pass.material.defines.FRAME_PASS).toBe(i + 1);
      expect(pass.sortBias).toBeGreaterThan(i === 0 ? 0 : emitter.framePasses[i - 1].sortBias);
      expect(pass.material.visible).toBe(true);
    });
    for (let i = 0; i < 5; i++) { emitter.update(0.05, at(0)); emitter.takeStep(); }
    expect(emitter.mesh.instances!.count).toBeGreaterThan(0);
    for (const pass of emitter.framePasses) {
      expect(pass.instances!.count).toBe(emitter.mesh.instances!.count);
      expect(pass.sortCenter).toBe(emitter.mesh.sortCenter);
    }
  });

  it("draws one pass without frame blending", () => {
    const { system } = fakeSystem();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textureCache(), []) as GpuEmitter;
    expect(emitter.framePasses.length).toBe(0);
    expect(emitter.material.defines.FRAME_BLEND).toBeUndefined();
  });

  it("takes the punch-through reference from the texture's TXI", async () => {
    const { system, headers } = fakeSystem();
    const pending: Promise<void>[] = [];
    const emitter = createGpuEmitter(system, emitterNode({ blendMode: 'Punch-Through' }, FOUNTAIN), textureCache(TXIBlending.PUNCHTHROUGH), pending) as GpuEmitter;
    await Promise.all(pending);
    emitter.update(0.05, at(0));
    expect(headers.at(-1)![11]).toBeCloseTo(0.35);
  });

  it("fades its particles with the model, even while paused", () => {
    const { system, headers } = fakeSystem();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textureCache(), []) as GpuEmitter;
    emitter.update(0.05, at(0));
    const alpha = headers.at(-1)![3];
    expect(alpha).toBeGreaterThan(0);
    const count = headers.length;
    emitter.update(0, at(0), null, 0.5);
    expect(headers.length).toBe(count + 1);
    expect(headers.at(-1)![3]).toBeCloseTo(alpha * 0.5);
    emitter.update(0, at(0), null, 0.5);
    expect(headers.length).toBe(count + 1);
  });

  it("gives trails, streaks and bolts the blend rules but no frame passes", () => {
    const { system } = fakeSystem();
    for (const extra of [{ renderMode: 'Linked' }, { renderMode: 'Motion_Blur' }, { renderMode: 'Linked', updateMode: 'Lightning' }]) {
      const strip = createGpuEmitter(system, emitterNode({ ...extra, blendMode: 'Punch-Through', frameBlending: 1 }, FOUNTAIN), textureCache(), []) as GpuEmitter;
      expect(strip.material.blending).toBe('none');
      expect(strip.material.side).toBe('double');
      expect(strip.material.defines.PARTICLE_ALPHA_TEST).toBe(true);
      expect(strip.material.defines.FRAME_BLEND).toBeUndefined();
      expect(strip.framePasses ?? []).toEqual([]);
    }
  });

  it("draws a trail as one quad between each pair of neighbours, moved without a simulation step", () => {
    const { system } = fakeSystem();
    const trail = createGpuEmitter(system, emitterNode({ renderMode: 'Linked' }, FOUNTAIN), textureCache(), []) as GpuEmitter;
    for (let i = 0; i < 10; i++) trail.update(0.05, at(i));
    expect(trail.control.liveCount).toBeGreaterThan(2);
    expect(trail.mesh.instances!.count).toBe(trail.control.liveCount - 1);
    expect(trail.takeStep()).toBe(0);
  });

  it("fades a bolt with the model it belongs to", () => {
    const { system, headers } = fakeSystem();
    const bolt = createGpuEmitter(system, emitterNode({ renderMode: 'Linked', updateMode: 'Lightning' }, [[OdysseyModelControllerType.LightningSubDiv, 2]]), textureCache(), []) as GpuEmitter;
    bolt.update(0.05, at(0), at(5), 1);
    const alpha = headers.at(-1)![3];
    bolt.update(0.05, at(0), at(5), 0.25);
    expect(headers.at(-1)![3]).toBeCloseTo(alpha * 0.25);
    expect(bolt.mesh.instances!.count).toBe(bolt.control.liveCount - 1);
    expect(bolt.takeStep()).toBe(0);
  });

  it("shows only the front of flat quads unless the node is two-sided", () => {
    const { system } = fakeSystem();
    const side = (extra: Record<string, unknown>) => (createGpuEmitter(system, emitterNode(extra, FOUNTAIN), textureCache(), []) as GpuEmitter).material.side;
    expect(side({ renderMode: 'Billboard_to_Local_Z' })).toBe('front');
    expect(side({ renderMode: 'Billboard_to_Local_Z', twoSidedTex: 1 })).toBe('double');
  });

  it("starts already running when warmed before its first update, and only then", () => {
    const { system } = fakeSystem();
    const warm = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textureCache(), []) as GpuEmitter;
    warm.warm();
    warm.update(0.05, at(0));
    expect(warm.control.liveCount).toBeGreaterThan(20);
    const cold = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textureCache(), []) as GpuEmitter;
    cold.update(0.05, at(0));
    cold.warm();
    cold.update(0.05, at(0));
    expect(cold.control.liveCount).toBeLessThan(5);
  });
});

describe("particle draw order", () => {
  it("sorts an object's emitters by where it stands, a room's by their own place", () => {
    const { system } = fakeSystem();
    const emitter = new GpuEmitter(system, emitterNode({ renderOrder: 3, blendMode: 'Lighten' }, FOUNTAIN), textureCache(), []);
    expect(emitter.mesh.renderOrder).toBe(0);
    expect(emitter.mesh.order).toMatchObject({ layer: DrawLayer.PARTICLES, late: true, rank: 3 });
    emitter.update(0.1, at(5), null, 1, at(2));
    expect(emitter.mesh.sortCenter!.x).toBe(5);
    emitter.order.group = {};
    emitter.update(0.1, at(5), null, 1, at(2));
    expect(emitter.mesh.sortCenter!.x).toBe(2);
  });
});

describe("particle shaders", () => {
  const composer = createShaderComposer();
  composer.register('odyssey_soft_particles', softParticlesSource);
  registerParticleRecords(composer);

  it("fogs and alpha-tests only under their defines", () => {
    const plain = composer.compose(odysseyParticleSource, { MAP_BINDING: 0 });
    expect(plain).not.toContain("rgb = apply_fog(");
    expect(plain).not.toContain("alpha <= input.alphaTest");
    const full = composer.compose(odysseyParticleSource, { MAP_BINDING: 0, PARTICLE_FOG: true, PARTICLE_ALPHA_TEST: true });
    expect(full).toContain("rgb = apply_fog(rgb, input.position.xy, input.distance)");
    expect(full).toContain("if (alpha <= input.alphaTest) { discard; }");
  });

  it("turn grey under Force Sight, before the fog", () => {
    const full = composer.compose(odysseyParticleSource, { MAP_BINDING: 0, PARTICLE_FOG: true });
    const grey = full.indexOf("dot(rgb, vec3<f32>(0.3, 0.59, 0.11)) * frame.fogParams.z");
    expect(grey).toBeGreaterThan(0);
    expect(full.indexOf("rgb = apply_fog(rgb, input")).toBeGreaterThan(grey);
  });

  it("weights the frame-blend passes", () => {
    const base = composer.compose(odysseyParticleSource, { MAP_BINDING: 0, FRAME_BLEND: true });
    expect(base).toContain("alpha = alpha * 0.5;");
    const pass = composer.compose(odysseyParticleSource, { MAP_BINDING: 0, FRAME_BLEND: true, FRAME_PASS: 2 });
    expect(pass).toContain("const FRAME_PASS = 2;");
    expect(pass).toContain("weight = 1.0 - through * 0.5");
    expect(pass).not.toContain("alpha = alpha * 0.5;");
  });

  it("no longer hides particles by dead space at draw time", () => {
    expect(composer.compose(odysseyParticleSource, { MAP_BINDING: 0 })).not.toContain("colorMid.w");
  });
});
