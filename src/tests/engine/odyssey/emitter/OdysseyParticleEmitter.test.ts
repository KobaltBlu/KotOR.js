import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import {
  OdysseyParticleEmitter, PARTICLE_FLOATS, PARTICLE_MAX_AGE, PARTICLE_NEWBORN, PARTICLE_POSITION, PARTICLE_STATE,
  PARTICLE_VELOCITY, SIM_BOUNCE, SIM_INHERIT, SIM_POINT_WIND, SIM_WEATHER, SIM_P2P_BEZIER, SIM_P2P_GRAVITY, SIM_ROTATE_INHERIT, SIM_SINGLE,
} from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import { MAX_POINT_WINDS, packPointWinds, POINT_WIND_FLOATS } from "@engine/render/gpu/GpuPointWind";
import { chunkResRef, EMITTER_HEADER_FLOATS, EMITTER_HEADER_SPARE, packEmitterHeader, packSimParams, particleRenderMode } from "@engine/render/gpu/GpuParticles";

const controller = (type: number, value: number | [number, number, number]) => [type, {
  type,
  data: [Array.isArray(value) ? { x: value[0], y: value[1], z: value[2] } : { value }],
}] as const;

function emitterNode(extra: Record<string, unknown> = {}, controls: [number, number | [number, number, number]][] = []) {
  return {
    name: 'smoke', renderMode: 'Normal', updateMode: 'Fountain', blendMode: 'Normal', spaceType: 0,
    textureResRef: 'fx_smoke', chunkResRef: '', deadSpace: 0, gridX: 2, gridY: 2, loop: 1, renderOrder: 0, twoSidedTex: 0,
    flags: { isP2P: false, isRandom: false, canInherit: false, canInheritPart: false, canInheritLocal: false, canInheritVelocity: false, affectedByWind: false, isTinted: false },
    controllers: new Map(controls.map(([t, v]) => controller(t, v))),
    ...extra,
  } as any;
}

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const at = (x: number, y = 0, z = 0, q = new Quaternion()) => new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1));

describe("OdysseyParticleEmitter", () => {
  it("reads its parameters from the node controllers and defaults missing sizes", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 2],
      [OdysseyModelControllerType.ColorStart, [1, 0.5, 0]], [OdysseyModelControllerType.FrameEnd, 3],
    ]));
    expect(e.birthRate).toBe(10);
    expect(e.lifeExp).toBe(2);
    expect(e.colorStart.g).toBeCloseTo(0.5);
    expect(e.frameEnd).toBe(3);
    expect(e.sizes).toEqual([0.04, 0.04, 0.02]);
    expect(e.capacity).toBe(40);
  });

  it("reports its pose and turn the same whether it moves or stands", () => {
    const e = new OdysseyParticleEmitter(emitterNode());
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0.6, 0, 0.8), 0.7);
    // Moves, stands, turns, stands, moves back: one matrix written in place, as a node's is.
    const matrix = new Matrix4();
    const poses = [at(1), at(1), at(1), at(1, 2, 3, turn), at(1, 2, 3, turn), at(1, 2, 3, turn), at(1), at(1)];
    const p = new Vector3(), q = new Quaternion(), s = new Vector3();
    const lastP = new Vector3(), lastQ = new Quaternion();
    poses.forEach((pose, i) => {
      matrix.copy(pose);
      e.tick(1 / 60, matrix);
      pose.decompose(p, q, s);
      expect(e.step.position).toEqual(p);
      expect(e.step.rotation.toArray()).toEqual(q.toArray());
      expect(e.step.previousPosition).toEqual(i ? lastP : p);
      expect(e.step.deltaRotation.toArray()).toEqual((i ? lastQ.clone().invert().premultiply(q) : new Quaternion()).toArray());
      const x = new Vector3(1, 0, 0).applyQuaternion(q), z = new Vector3(0, 0, 1).applyQuaternion(q);
      const axes = e.axes();
      expect([axes[0], axes[1], axes[2], axes[6], axes[7], axes[8]]).toEqual([x.x, x.y, x.z, z.x, z.y, z.z]);
      lastP.copy(p); lastQ.copy(q);
    });
  });

  it("packs its axes only for the quads placed along them", () => {
    const turned = at(0, 0, 0, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1));
    const axes = (renderMode: string, quads: boolean) => {
      const e = new OdysseyParticleEmitter(emitterNode({ renderMode }));
      e.tick(1 / 60, turned);
      const header = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS).fill(7), { quads });
      expect(header[EMITTER_HEADER_SPARE]).toBe(0);
      expect(header[39]).toBe(particleRenderMode(renderMode));
      return header[32];
    };
    for (const mode of ['Normal', 'Billboard_to_World_Z', 'Aligned_to_World_Z', 'Motion_Blur']) {
      expect(axes(mode, true)).toBe(0);
      expect(axes(mode, false)).toBeCloseTo(Math.cos(1));
    }
    for (const mode of ['Billboard_to_Local_Z', 'Aligned_to_Particle_Dir']) expect(axes(mode, true)).toBeCloseTo(Math.cos(1));
  });

  it("skips linked trails and lightning", () => {
    expect(OdysseyParticleEmitter.supports(emitterNode())).toBe(true);
    expect(OdysseyParticleEmitter.supports(emitterNode({ renderMode: 'Linked' }))).toBe(false);
    expect(OdysseyParticleEmitter.supports(emitterNode({ updateMode: 'Lightning' }))).toBe(false);
    expect(OdysseyParticleEmitter.supports(emitterNode({ flags: { isP2P: true } }))).toBe(true);
    expect(OdysseyParticleEmitter.supports(emitterNode({ chunkResRef: 'chunk01' }))).toBe(true);
  });

  it("births fountain batches into free slots as newborn records moving along the emitter Z", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 1], [OdysseyModelControllerType.Velocity, 2],
    ]), seeded());
    e.tick(0.05, at(5));
    expect(e.writeSlots).toEqual([]);
    e.tick(0.06, at(5));
    expect(e.writeSlots.length).toBeGreaterThan(0);
    expect(e.writeSlots[0]).toBe(0);
    const d = e.writeData;
    expect(d[PARTICLE_STATE]).toBe(PARTICLE_NEWBORN);
    expect(d[PARTICLE_POSITION]).toBe(5);
    expect(d[PARTICLE_VELOCITY + 2]).toBeCloseTo(2);
    expect(d[PARTICLE_MAX_AGE]).toBe(1);
    expect(e.liveCount).toBe(e.writeSlots.length);
    expect(e.highWater).toBe(e.writeSlots.length);
  });

  it("frees slots once they outlive their max age, in float32 like the simulation", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion' }, [
      [OdysseyModelControllerType.BirthRate, 3], [OdysseyModelControllerType.LifeExp, 0.25],
    ]), seeded());
    e.detonate();
    e.tick(0.1, at(0));
    expect(e.writeSlots).toEqual([0, 1, 2]);
    e.tick(0.1, at(0));
    expect(e.writeSlots).toEqual([]);
    expect(e.liveCount).toBe(3);
    e.tick(0.1, at(0));
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(3);
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
    expect(e.highWater).toBe(0);
  });

  it("keeps one looping particle in single mode and kills it at birthRate 0", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Single' }, [
      [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 0.15],
    ]), seeded());
    e.tick(0.1, at(0));
    expect(e.writeSlots).toEqual([0]);
    expect(e.step.flags & SIM_SINGLE).toBeTruthy();
    for (let i = 0; i < 5; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(1);
    expect(e.writeSlots).toEqual([]);
    e.birthRate = 0;
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
    expect(e.writeSlots).toEqual([0]);
    expect(e.writeData[PARTICLE_STATE]).toBe(0);
  });

  it("reports the emitter's motion for inheriting emitters", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { canInherit: true } }), seeded());
    e.tick(0.1, at(0));
    expect(e.step.flags & SIM_INHERIT).toBe(0);
    e.tick(0.1, at(1, 0, 0, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.5)));
    expect(e.step.flags & SIM_INHERIT).toBeTruthy();
    expect(e.step.flags & SIM_ROTATE_INHERIT).toBeTruthy();
    expect(e.step.previousPosition.x).toBe(0);
    expect(e.step.position.x).toBe(1);
  });

  it("hides point-to-point emitters until they have a target, then steps gravity towards it", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true } }, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.Threshold, 0.5],
    ]), seeded());
    e.tick(0.1, at(0));
    expect(e.drawable).toBe(false);
    expect(e.step.flags & SIM_P2P_GRAVITY).toBe(0);
    e.target = at(4, 0, 2);
    e.tick(0.1, at(0));
    expect(e.drawable).toBe(true);
    expect(e.step.flags & SIM_P2P_GRAVITY).toBeTruthy();
    expect(e.step.p2pTarget.toArray()).toEqual([4, 0, 2]);
    expect(e.step.p2pThresholdSq).toBeCloseTo(0.25);
  });

  it("lays Bezier control points along the emitter and target Z axes", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true, isP2PSel: true } }, [
      [OdysseyModelControllerType.P2P_Bezier2, 2], [OdysseyModelControllerType.P2P_Bezier3, 3], [OdysseyModelControllerType.LifeExp, 1.5],
    ]), seeded());
    e.target = at(10, 0, 0, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI));
    e.tick(0.1, at(0));
    expect(e.step.flags & SIM_P2P_BEZIER).toBeTruthy();
    expect(e.step.p2pControl1.toArray()).toEqual([0, 0, 2]);
    expect(e.step.p2pControl2.x).toBeCloseTo(10);
    expect(e.step.p2pControl2.z).toBeCloseTo(-3);
    expect(e.step.p2pTransit).toBe(1.5);
  });

  it("recycles the oldest slot when forever-lived gravity particles fill every slot", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true } }, [[OdysseyModelControllerType.BirthRate, 4]]), seeded());
    e.target = at(5);
    for (let i = 0; i < 40; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(e.capacity);
    let reborn = 0;
    for (let i = 0; i < 3; i++) { e.tick(0.1, at(0)); reborn += e.writeSlots.length; }
    expect(reborn).toBeGreaterThan(0);
    expect(e.liveCount).toBe(e.capacity);
  });

  it("births trail emitters by distance travelled", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ spaceType: 1 }, [[OdysseyModelControllerType.BirthRate, 4], [OdysseyModelControllerType.LifeExp, 1]]), seeded());
    e.tick(0.01, at(0));
    e.tick(0.01, at(1));
    expect(e.writeSlots.length).toBe(4);
  });
});

describe("GPU particle packing", () => {
  it("maps render modes", () => {
    expect(['Normal', 'Billboard_to_World_Z', 'Aligned_to_World_Z', 'Billboard_to_Local_Z', 'Aligned_to_Particle_Dir', 'Motion_Blur', 'Billboard_to_Particle'].map(particleRenderMode)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  it("packs the emitter header and the sim step", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ blendMode: 'Punch-Through', flags: { isTinted: true } }, [[OdysseyModelControllerType.Mass, 1]]), seeded());
    e.tick(0.1, at(2, 3, 4));
    const header = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS));
    expect(header[11]).toBe(0); // punch-through alpha reference (set from the texture)
    expect(header[28]).toBe(2); // grid x
    expect(header[39]).toBe(1); // render mode 'Normal'
    // The tinted flag leaves particle colour alone: no ambient tint is packed.
    expect(header[43]).toBe(0);
    expect(Array.from(header.slice(44, 47))).toEqual([0, 0, 0]);
    const sim = packSimParams(e, new Float32Array(36));
    expect(sim[0]).toBeCloseTo(0.1);
    expect(sim[1]).toBeCloseTo(9.81);
    expect(Array.from(sim.slice(4, 7))).toEqual([2, 3, 4]);
    expect(PARTICLE_FLOATS).toBe(16);
  });
});

describe("soft particles", () => {
  it("packs the soft fade distance only for scene-depth emitters", () => {
    const hard = new OdysseyParticleEmitter(emitterNode());
    hard.tick(0.05, at(0));
    expect(packEmitterHeader(hard, new Float32Array(EMITTER_HEADER_FLOATS))[47]).toBe(0);
    const soft = new OdysseyParticleEmitter(emitterNode({ flags: { ...emitterNode().flags, isDepthTexture: true } }));
    soft.tick(0.05, at(0));
    expect(packEmitterHeader(soft, new Float32Array(EMITTER_HEADER_FLOATS))[47]).toBeCloseTo(0.5);
  });
});

describe("weather emitters", () => {
  it("wrap around the camera only when marked as weather", () => {
    const e = new OdysseyParticleEmitter(emitterNode());
    const cameraPosition = new Vector3(12, -4, 3);
    e.tick(0.05, at(0, 0, 8), { cameraPosition });
    expect(e.step.flags & SIM_WEATHER).toBe(0);
    e.weather = true;
    e.tick(0.05, at(0, 0, 8), { cameraPosition });
    expect(e.step.flags & SIM_WEATHER).toBe(SIM_WEATHER);
    const sim = packSimParams(e, new Float32Array(36));
    expect([sim[34], sim[35]]).toEqual([12, -4]);
    e.tick(0.05, at(0, 0, 8), {});
    expect(e.step.flags & SIM_WEATHER).toBe(0);
  });

  it("feel point-source gusts only when wind-affected and gusts blow", () => {
    const windy = new OdysseyParticleEmitter(emitterNode({ flags: { ...emitterNode().flags, affectedByWind: true } }));
    windy.tick(0.05, at(0, 0, 1), { pointWind: true });
    expect(windy.step.flags & SIM_POINT_WIND).toBe(SIM_POINT_WIND);
    windy.tick(0.05, at(0, 0, 1), {});
    expect(windy.step.flags & SIM_POINT_WIND).toBe(0);
    const still = new OdysseyParticleEmitter(emitterNode());
    still.tick(0.05, at(0, 0, 1), { pointWind: true });
    expect(still.step.flags & SIM_POINT_WIND).toBe(0);
  });

  it("hands a detonation's blast gust over once", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion', blastRadius: 4, blastLength: 1.5 }));
    expect(e.takeBlast()).toBeNull();
    e.detonate();
    expect(e.takeBlast()).toEqual({ radius: 4, length: 1.5 });
    expect(e.takeBlast()).toBeNull();
    const quiet = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion', blastRadius: 0, blastLength: 1 }));
    quiet.detonate();
    expect(quiet.takeBlast()).toBeNull();
  });
});

describe("point winds", () => {
  it("pack count, centre + radius and strength, capped", () => {
    const out = new Float32Array(POINT_WIND_FLOATS);
    expect(packPointWinds([{ position: { x: 1, y: 2, z: 3 }, radius: 5, strength: 0.5 }], out)).toBe(1);
    expect(Array.from(out.subarray(0, 8))).toEqual([1, 0, 0, 0, 1, 2, 3, 5]);
    expect(out[4 + MAX_POINT_WINDS * 4]).toBe(0.5);
    const many = Array.from({ length: 20 }, () => ({ position: { x: 0, y: 0, z: 0 }, radius: 1, strength: 1 }));
    expect(packPointWinds(many, out)).toBe(MAX_POINT_WINDS);
    expect(packPointWinds([], out)).toBe(0);
    expect(out[0]).toBe(0);
  });
});

describe("chunk emitters", () => {
  it("names the chunk model, ignoring empty and 'NULL' resrefs", () => {
    expect(chunkResRef(emitterNode({ chunkResRef: 'PLC_Chunkybit02 ' }))).toBe('plc_chunkybit02');
    expect(chunkResRef(emitterNode({ chunkResRef: 'NULL' }))).toBe('');
    expect(chunkResRef(emitterNode())).toBe('');
  });

  it("defaults chunk sizes to the model's own scale", () => {
    expect(new OdysseyParticleEmitter(emitterNode({ chunkResRef: 'rock' })).sizes).toEqual([1, 1, 1]);
  });

  it("collides bouncing standard emitters with the walkmesh once it is loaded", () => {
    const flags = { ...emitterNode().flags, canBounce: true };
    const bouncy = new OdysseyParticleEmitter(emitterNode({ flags }, [[OdysseyModelControllerType.Bounce_Co, 0.4]]));
    bouncy.tick(0.05, at(0, 0, 3), { collision: true });
    expect(bouncy.step.flags & SIM_BOUNCE).toBe(SIM_BOUNCE);
    expect(packSimParams(bouncy, new Float32Array(36))[32]).toBeCloseTo(0.4);
    expect(packSimParams(bouncy, new Float32Array(36))[33]).toBe(0);
    const splat = new OdysseyParticleEmitter(emitterNode({ flags: { ...flags, canSplat: true } }, [[OdysseyModelControllerType.SizeStart, 0.3]]));
    expect(packSimParams(splat, new Float32Array(36))[33]).toBeCloseTo(0.3);

    bouncy.tick(0.05, at(0, 0, 3), {});
    expect(bouncy.step.flags & SIM_BOUNCE).toBe(0);
    const plain = new OdysseyParticleEmitter(emitterNode());
    plain.tick(0.05, at(0, 0, 3), { collision: true });
    expect(plain.step.flags & SIM_BOUNCE).toBe(0);
    const p2p = new OdysseyParticleEmitter(emitterNode({ flags: { ...flags, isP2P: true } }));
    p2p.target = at(5);
    p2p.tick(0.05, at(0, 0, 3), { collision: true });
    expect(p2p.step.flags & SIM_BOUNCE).toBe(0);
  });
});
