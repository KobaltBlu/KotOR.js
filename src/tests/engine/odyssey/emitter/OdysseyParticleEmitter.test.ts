import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import {
  OdysseyParticleEmitter, PARTICLE_AGE, PARTICLE_FLOATS, PARTICLE_FRAME, PARTICLE_NEWBORN, PARTICLE_POSITION, PARTICLE_RESTING, PARTICLE_SERIAL, PARTICLE_STATE,
  PARTICLE_TAIL, PARTICLE_VELOCITY, SIM_BOUNCE, SIM_INHERIT, SIM_LOOP, SIM_SHEET_LOOP, SIM_WIND, SIM_WEATHER, SIM_ROTATE_INHERIT, SIM_SINGLE,
} from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import { AREA_WIND_FLOATS, MAX_POINT_WINDS, packAreaWind, WIND_NOISE_CELLS } from "@engine/render/gpu/GpuAreaWind";
import { chunkResRef, EMITTER_HEADER_FLOATS, packEmitterHeader, packSimParams, particleRenderMode } from "@engine/render/gpu/GpuParticles";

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
  it("reads its parameters from the node controllers and leaves missing sizes at nothing", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 2],
      [OdysseyModelControllerType.ColorStart, [1, 0.5, 0]], [OdysseyModelControllerType.FrameEnd, 3],
    ]));
    expect(e.birthRate).toBe(10);
    expect(e.lifeExp).toBe(2);
    expect(e.colorStart.g).toBeCloseTo(0.5);
    expect(e.frameEnd).toBe(3);
    expect(e.sizes).toEqual([0, 0, 0]);
    expect(e.capacity).toBe(40);
  });

  it("goes by the chance there is as it runs, not as it was made", () => {
    const run = () => {
      const e = new OdysseyParticleEmitter(emitterNode({}, [
        [OdysseyModelControllerType.BirthRate, 30], [OdysseyModelControllerType.LifeExp, 2], [OdysseyModelControllerType.XSize, 100], [OdysseyModelControllerType.YSize, 100],
      ]));
      const { random } = Math;
      Math.random = seeded();
      try{
        for (let i = 0; i < 10; i++) e.tick(0.05, at(0));
      }finally{
        Math.random = random;
      }
      return Array.from(e.writeData.slice(0, e.liveCount * PARTICLE_FLOATS));
    };
    const first = run();
    expect(first.length).toBeGreaterThan(0);
    expect(run()).toEqual(first);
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
      expect(header[39]).toBe(particleRenderMode(renderMode));
      return header[32];
    };
    for (const mode of ['Normal', 'Billboard_to_World_Z', 'Aligned_to_World_Z', 'Aligned_to_Particle_Dir', 'Motion_Blur']) {
      expect(axes(mode, true)).toBe(0);
      expect(axes(mode, false)).toBeCloseTo(Math.cos(1));
    }
    expect(axes('Billboard_to_Local_Z', true)).toBeCloseTo(Math.cos(1));
  });

  it("takes every emitter but lightning", () => {
    expect(OdysseyParticleEmitter.supports(emitterNode())).toBe(true);
    expect(OdysseyParticleEmitter.supports(emitterNode({ renderMode: 'Linked' }))).toBe(true);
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
    expect(e.writeSlots.length).toBe(1);
    expect(e.writeSlots[0]).toBe(0);
    const d = e.writeData;
    expect(d[PARTICLE_STATE]).toBe(PARTICLE_NEWBORN);
    expect(d[PARTICLE_POSITION]).toBe(5);
    expect(d[PARTICLE_VELOCITY + 2]).toBeCloseTo(2);
    expect(d[PARTICLE_AGE]).toBe(0);
    expect(e.liveCount).toBe(e.writeSlots.length);
  });

  it("frees slots once they outlive their life, in float32 like the simulation", () => {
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
    expect(e.first).toBe(0);
  });

  it("keeps its live particles in one run of slots, oldest first, past the last slot and through growing", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 1],
    ]), seeded());
    // What a renderer holds: when each slot's particle was born.
    let born = new Array<number>(e.capacity).fill(-1);
    let births = 0, wrapped = 0, grown = 0, turned = 0;
    for (let i = 0; i < 400; i++) {
      if (i === 250) e.birthRate = 90;
      e.tick(0.03, at(0));
      if (e.capacity > born.length) {
        const turn = e.takeTurn();
        grown++;
        if (turn) turned++;
        born = [...born.slice(turn), ...born.slice(0, turn), ...new Array<number>(e.capacity - born.length).fill(-1)];
      }
      for (const slot of e.writeSlots) born[slot] = births++;
      if (e.first + e.liveCount > e.capacity) wrapped++;
      const order = Array.from({ length: e.liveCount }, (_, n) => born[(e.first + n) % e.capacity]);
      expect(order).toEqual(order.map((_, n) => births - e.liveCount + n));
    }
    expect(wrapped).toBeGreaterThan(5);
    expect(grown).toBeGreaterThan(0);
    expect(turned).toBeGreaterThan(0);
    expect(e.takeTurn()).toBe(0);
  });

  it("spreads its births over an area as large as its object, but not a single particle's", () => {
    const reach = (updateMode: string, scale: number) => {
      const e = new OdysseyParticleEmitter(emitterNode({ updateMode }, [
        [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 1], [OdysseyModelControllerType.XSize, 200],
      ]), () => 0.75);
      e.detonate();
      e.tick(0.1, at(0), { object: new Matrix4().makeScale(scale, scale, scale) });
      expect(e.liveCount).toBe(1);
      return e.writeData[PARTICLE_POSITION];
    };
    expect(reach('Explosion', 1)).toBeCloseTo(0.5);
    expect(reach('Explosion', 3)).toBeCloseTo(1.5);
    expect(reach('Single', 3)).toBeCloseTo(0.5);
  });

  it("keeps one looping particle in single mode and kills it at birthRate 0", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Single' }, [
      [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 0.15],
    ]), seeded());
    e.tick(0.1, at(0));
    expect(e.writeSlots).toEqual([0]);
    expect(e.step.flags & SIM_SINGLE).toBeTruthy();
    expect(e.step.flags & SIM_LOOP).toBeTruthy();
    for (let i = 0; i < 5; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(1);
    expect(e.writeSlots).toEqual([]);
    e.birthRate = 0;
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
    e.birthRate = 1;
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(1);
    expect(e.writeSlots).toEqual([0]);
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

  it("hides point-to-point emitters until they have a target, then pulls their particles to it", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true } }, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 20],
      [OdysseyModelControllerType.Gravity, 5], [OdysseyModelControllerType.Drag, 1], [OdysseyModelControllerType.Threshold, 0.5],
    ]), seeded());
    e.tick(0.1, at(0));
    e.tick(0.1, at(0));
    expect(e.drawable).toBe(false);
    expect(e.writeData[PARTICLE_POSITION]).toBe(0);
    e.target = at(4, 0, 0);
    e.tick(0.1, at(0));
    expect(e.drawable).toBe(true);
    // Pulled at 5 per second squared, and moved by the pull at once.
    expect(e.writeData[PARTICLE_VELOCITY]).toBeCloseTo(0.5);
    expect(e.writeData[PARTICLE_POSITION]).toBeCloseTo(0.05);
    e.birthRate = 0;
    for (let i = 0; i < 40; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
  });

  it("moves no later particle in the frame one is already at the target", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true } }, [
      [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 20], [OdysseyModelControllerType.Velocity, 1],
      [OdysseyModelControllerType.Gravity, 0], [OdysseyModelControllerType.Drag, 1], [OdysseyModelControllerType.Threshold, 0.5],
    ]), seeded());
    e.target = at(0, 0, 1.95);
    for (let i = 0; i < 21; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(2);
    const second = () => e.writeData[(e.liveCount - 1) * PARTICLE_FLOATS + PARTICLE_POSITION + 2];
    e.birthRate = 0;
    const seen: number[] = [];
    for (let i = 0; i < 12; i++) { e.tick(0.1, at(0)); if (e.liveCount) seen.push(second()); }
    const moves = seen.slice(1).map((z, i) => z - seen[i]);
    expect(e.liveCount).toBeGreaterThan(0);
    expect(moves.every((m) => m > -1e-6)).toBe(true);
  });

  it("carries curved particles onto the cubic from the emitter to its target", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ flags: { isP2P: true, isP2PSel: true } }, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.P2P_Bezier2, 2], [OdysseyModelControllerType.P2P_Bezier3, 3],
      [OdysseyModelControllerType.LifeExp, 1], [OdysseyModelControllerType.CombineTime, 0],
    ]), seeded());
    e.target = at(10, 0, 0, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI));
    e.tick(0.1, at(0));
    e.birthRate = 0;
    for (let i = 0; i < 5; i++) e.tick(0.1, at(0));
    const d = e.writeData;
    // Half way: 1/8 start, 3/8 first control (0, 0, 2), 3/8 second (10, 0, -3), 1/8 target (10, 0, 0).
    expect(d[PARTICLE_AGE]).toBeCloseTo(0.5);
    expect(d[PARTICLE_POSITION]).toBeCloseTo(5);
    expect(d[PARTICLE_POSITION + 2]).toBeCloseTo((3 * 2 - 3 * 3) / 8);
  });

  it("grows past its first capacity instead of dropping births", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion' }, [
      [OdysseyModelControllerType.BirthRate, 0], [OdysseyModelControllerType.LifeExp, 5],
    ]), seeded());
    const first = e.capacity;
    e.birthRate = 30;
    for (let burst = 0; burst < 12; burst++) { e.detonate(); e.tick(0.05, at(0)); e.tick(0.05, at(0)); }
    expect(e.liveCount).toBe(360);
    expect(e.capacity).toBeGreaterThan(first);
  });

  it("skips a burst right after another", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion' }, [
      [OdysseyModelControllerType.BirthRate, 3], [OdysseyModelControllerType.LifeExp, 5],
    ]), seeded());
    e.detonate(); e.tick(0.05, at(0));
    e.detonate(); e.tick(0.05, at(0));
    expect(e.liveCount).toBe(3);
    e.tick(0.05, at(0));
    e.detonate(); e.tick(0.05, at(0));
    expect(e.liveCount).toBe(6);
  });

  it("births nothing at a rate below one a second", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [[OdysseyModelControllerType.BirthRate, 0.9], [OdysseyModelControllerType.LifeExp, 50]]), seeded());
    for (let i = 0; i < 100; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
  });

  it("keeps a single particle that does not loop past the end of its life", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Single', loop: 0 }, [
      [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 0.15],
    ]), seeded());
    for (let i = 0; i < 6; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(1);
    expect(e.step.flags & SIM_LOOP).toBe(0);
    expect((e as unknown as { ages: Float32Array }).ages[0]).toBeCloseTo(0.5);
  });

  it("ends every particle by the emitter's present life", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion' }, [
      [OdysseyModelControllerType.BirthRate, 3], [OdysseyModelControllerType.LifeExp, 5],
    ]), seeded());
    e.detonate();
    for (let i = 0; i < 4; i++) e.tick(0.1, at(0));
    expect(e.liveCount).toBe(3);
    e.lifeExp = 0.2;
    e.tick(0.1, at(0));
    expect(e.liveCount).toBe(0);
  });

  it("starts already running after a warm-up", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 4], [OdysseyModelControllerType.Velocity, 1],
    ]), seeded());
    e.warmUp(at(0));
    expect(e.liveCount).toBeGreaterThan(30);
    expect(e.writeSlots.length).toBe(e.liveCount);
    const heights = e.writeSlots.map((_, i) => e.writeData[i * PARTICLE_FLOATS + PARTICLE_POSITION + 2]);
    expect(Math.max(...heights)).toBeGreaterThan(3.5);
    expect(Math.max(...heights)).toBeLessThanOrEqual(4.1);
    e.tick(0.1, at(0));
    expect(e.writeSlots.every((slot) => slot >= 0)).toBe(true);
    expect(e.liveCount).toBeGreaterThan(30);
  });

  it("births trail emitters by distance travelled", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ spaceType: 1 }, [[OdysseyModelControllerType.BirthRate, 4], [OdysseyModelControllerType.LifeExp, 1]]), seeded());
    e.tick(0.01, at(0));
    e.tick(0.01, at(1));
    expect(e.writeSlots.length).toBe(4);
    // Spread along the way travelled.
    const xs = e.writeSlots.map((_, i) => e.writeData[i * PARTICLE_FLOATS + PARTICLE_POSITION]);
    expect(xs).toEqual([0, 0.5, 0.75, 1]);
  });

  it("gives a trail tied to its object nothing for the object's own movement", () => {
    const flags = { ...emitterNode().flags, canInheritLocal: true };
    const e = new OdysseyParticleEmitter(emitterNode({ spaceType: 1, flags }, [[OdysseyModelControllerType.BirthRate, 4], [OdysseyModelControllerType.LifeExp, 1]]), seeded());
    e.tick(0.01, at(0), { object: at(0) });
    e.tick(0.01, at(1), { object: at(1) });
    expect(e.writeSlots.length).toBe(0);
    e.tick(0.01, at(2), { object: at(1) });
    expect(e.writeSlots.length).toBe(4);
  });
});

describe("particles moved with their emitter", () => {
  const linked = (extra: Record<string, boolean>, controls: [number, number][] = []) => new OdysseyParticleEmitter(emitterNode(
    { renderMode: 'Linked', updateMode: 'Explosion', flags: { ...emitterNode().flags, ...extra } },
    [[OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, 50], ...controls],
  ), seeded());

  it("keep the order they were born in", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ renderMode: 'Linked' }, [[OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 0.55]]), seeded());
    for (let i = 0; i < 30; i++) e.tick(0.1, at(i));
    const ages = Array.from({ length: e.liveCount }, (_, i) => e.writeData[i * PARTICLE_FLOATS + PARTICLE_AGE]);
    expect(ages.length).toBeGreaterThan(3);
    expect([...ages].sort((a, b) => b - a)).toEqual(ages);
    expect(e.writeSlots).toEqual(ages.map((_, i) => i));
  });

  it("follow the object they are tied to, tail and all", () => {
    const e = linked({ canInheritLocal: true });
    e.detonate();
    e.tick(0.1, at(0), { object: at(0) });
    e.tick(0.1, at(3), { object: at(2) });
    expect(e.writeData[PARTICLE_POSITION]).toBeCloseTo(2);
    expect(e.writeData[PARTICLE_TAIL]).toBeCloseTo(2);
  });

  it("only turn with an emitter that is tied to its object as well", () => {
    const e = linked({ canInherit: true, canInheritLocal: true });
    e.detonate();
    e.tick(0.1, at(0), { object: at(0) });
    e.tick(0.1, at(2), { object: at(2) });
    expect(e.writeData[PARTICLE_POSITION]).toBeCloseTo(0);
  });

  it("come to rest on a surface once slow", () => {
    const e = linked({ canBounce: true }, [[OdysseyModelControllerType.Mass, 1], [OdysseyModelControllerType.Bounce_Co, 0.4]]);
    const trace = (from: Vector3, delta: Vector3, normal: Vector3) => {
      const t = -from.z / delta.z;
      normal.set(0, 0, 1);
      return delta.z < 0 && t > 0 && t <= 1 ? t : null;
    };
    e.detonate();
    for (let i = 0; i < 100; i++) e.tick(0.05, at(0, 0, 2), { collision: true, trace });
    expect(e.writeData[PARTICLE_STATE]).toBe(PARTICLE_RESTING);
    expect(e.writeData[PARTICLE_POSITION + 2]).toBeCloseTo(0.02);
  });
});

describe("texture sheets", () => {
  const frames = (extra: Record<string, unknown>, start: number, end: number, steps: number, life = 50, fps = 10, sheetsLoop = false) => {
    const e = new OdysseyParticleEmitter(emitterNode({ renderMode: 'Linked', updateMode: 'Explosion', gridX: 4, gridY: 4, ...extra }, [
      [OdysseyModelControllerType.BirthRate, 1], [OdysseyModelControllerType.LifeExp, life], [OdysseyModelControllerType.FPS, fps],
      [OdysseyModelControllerType.FrameStart, start], [OdysseyModelControllerType.FrameEnd, end],
    ]), seeded());
    e.detonate();
    const out: number[] = [];
    for (let i = 0; i < steps; i++) { e.tick(0.1, at(0), { sheetsLoop }); out.push(e.writeData[PARTICLE_FRAME]); }
    return out;
  };

  it("play from the first frame and hold the last", () => {
    expect(frames({ loop: 0 }, 0, 3, 7, 50, 9.9)).toEqual([0, 0, 1, 2, 3, 3, 3]);
  });

  it("hold the last frame of a looping emitter in K1 and start over in TSL", () => {
    expect(frames({ loop: 1 }, 0, 3, 7, 50, 9.9)).toEqual([0, 0, 1, 2, 3, 3, 3]);
    // Its clock goes back to the sheet's start with it, so the time since then runs past the end again.
    expect(frames({ loop: 1 }, 0, 3, 7, 50, 9.9, true)).toEqual([0, 0, 1, 2, 3, 0, 0]);
    // A particle that lives forever counts its age afresh at every step, and so plays on.
    const endless = frames({ loop: 1 }, 0, 3, 60, -1, 9.9, true);
    expect(endless.filter((frame, i) => frame === 0 && endless[i - 1] === 3).length).toBeGreaterThan(1);
    const held = frames({ loop: 1 }, 0, 3, 60, -1, 9.9);
    expect(held.at(-1)).toBe(3);
    expect(frames({ loop: 0 }, 0, 3, 7, 50, 9.9, true)).toEqual([0, 0, 1, 2, 3, 3, 3]);
    const e = new OdysseyParticleEmitter(emitterNode());
    e.tick(0.1, at(0));
    expect(e.step.flags & (SIM_LOOP | SIM_SHEET_LOOP)).toBe(SIM_LOOP);
    e.tick(0.1, at(0), { sheetsLoop: true });
    expect(e.step.flags & (SIM_LOOP | SIM_SHEET_LOOP)).toBe(SIM_LOOP | SIM_SHEET_LOOP);
  });

  it("linger on a first frame part way down the sheet", () => {
    const seen = frames({ loop: 0 }, 4, 7, 12, 50, 9.9);
    // The first step comes at once; the next only when the age has passed frame 5's place on the sheet.
    expect(seen.slice(0, 3)).toEqual([4, 4, 5]);
    expect(seen[6]).toBe(5);
    expect(seen.at(-1)).toBeGreaterThan(5);
  });

  it("stay on the first frame of a sheet that runs backwards", () => {
    expect(new Set(frames({}, 4, 3, 20))).toEqual(new Set([4]));
  });

  it("start random sheets anywhere and wrap", () => {
    const flags = { ...emitterNode().flags, isRandom: true };
    const seen = frames({ flags }, 2, 5, 30);
    expect(Math.min(...seen)).toBe(2);
    expect(Math.max(...seen)).toBe(5);
    expect(new Set(seen).size).toBe(4);
  });
});

describe("GPU particle packing", () => {
  it("maps render modes", () => {
    expect(['Normal', 'Billboard_to_World_Z', 'Aligned_to_World_Z', 'Billboard_to_Local_Z', 'Aligned_to_Particle_Dir', 'Motion_Blur', 'Linked', 'Billboard_to_Particle'].map(particleRenderMode)).toEqual([1, 2, 3, 4, 5, 6, 7, 0]);
  });

  it("packs the emitter header and the sim step", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ blendMode: 'Punch-Through', flags: { isTinted: true } }, [[OdysseyModelControllerType.Mass, 1]]), seeded());
    e.tick(0.1, at(2, 3, 4));
    const header = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS));
    expect(header[11]).toBe(0); // punch-through alpha reference (set from the texture)
    expect(header[28]).toBe(2); // grid x
    expect(header[39]).toBe(1); // render mode 'Normal'
    expect(header[43]).toBe(-1); // life: forever
    const sim = packSimParams(e, new Float32Array(36));
    expect(sim[0]).toBeCloseTo(0.1);
    expect(sim[1]).toBeCloseTo(9.81);
    expect(Array.from(sim.slice(4, 7))).toEqual([2, 3, 4]);
    expect(sim[19]).toBe(-1);
    expect(PARTICLE_FLOATS).toBe(24);
  });

  it("draws quads from the newest particle back, streaks and links from the oldest on", () => {
    const draw = (renderMode: string) => {
      const e = new OdysseyParticleEmitter(emitterNode({ renderMode }, [
        [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 1],
      ]), seeded());
      for (let i = 0; i < 40; i++) e.tick(0.05, at(i));
      expect(e.liveCount).toBeGreaterThan(5);
      const [first, step, slots] = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS)).slice(44, 47);
      expect(slots).toBe(e.capacity);
      return Array.from({ length: e.liveCount }, (_, i) => ((first + step * i + slots) % slots - e.first + slots) % slots);
    };
    const oldestFirst = (order: number[]) => order.map((_, i) => i);
    for (const mode of ['Normal', 'Billboard_to_World_Z', 'Aligned_to_Particle_Dir']) expect(draw(mode)).toEqual(oldestFirst(draw(mode)).reverse());
    for (const mode of ['Motion_Blur', 'Linked']) expect(draw(mode)).toEqual(oldestFirst(draw(mode)));
  });

  it("scales particle sizes with the object the emitter belongs to", () => {
    const e = new OdysseyParticleEmitter(emitterNode({}, [
      [OdysseyModelControllerType.SizeStart, 0.5], [OdysseyModelControllerType.SizeEnd, 2], [OdysseyModelControllerType.SizeStart_Y, 1],
    ]));
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0.6, 0, 0.8), 0.7);
    e.tick(0.05, at(0), { object: new Matrix4().compose(new Vector3(), turn, new Vector3(1.5, 1.5, 1.5)) });
    const header = packEmitterHeader(e, new Float32Array(EMITTER_HEADER_FLOATS));
    expect(Array.from(header.slice(16, 19))).toEqual([0.75, 0, 3]);
    expect(header[20]).toBe(1.5);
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

  it("take wind only when wind-affected and some blows", () => {
    const wind = () => ({ x: 1, y: 0, z: 0 });
    const windy = new OdysseyParticleEmitter(emitterNode({ flags: { ...emitterNode().flags, affectedByWind: true } }));
    windy.tick(0.05, at(0, 0, 1), { wind });
    expect(windy.step.flags & SIM_WIND).toBe(SIM_WIND);
    windy.tick(0.05, at(0, 0, 1), { wind: null });
    expect(windy.step.flags & SIM_WIND).toBe(0);
    const still = new OdysseyParticleEmitter(emitterNode());
    still.tick(0.05, at(0, 0, 1), { wind });
    expect(still.step.flags & SIM_WIND).toBe(0);
  });

  it("drift with the wind of the place they were at when they are moved here", () => {
    const seen: number[][] = [];
    const wind = (p: Vector3, seconds: number) => { seen.push([p.x, p.y, p.z, seconds]); return { x: 3 * seconds, y: 0, z: 0 }; };
    const still = { flags: { ...emitterNode().flags, affectedByWind: true }, renderMode: 'Linked' };
    const e = new OdysseyParticleEmitter(emitterNode(still));
    e.birthRate = 20; e.lifeExp = 10; e.mass = 0; e.velocity = 0; e.randVelocity = 0;
    e.tick(0.1, at(5, 6, 7), { wind });
    const x = e.writeData[0];
    seen.length = 0;
    e.tick(0.1, at(5, 6, 7), { wind });
    expect(seen[0][0]).toBeCloseTo(x);
    expect(seen[0][3]).toBeCloseTo(0.1);
    expect(e.writeData[0] - x).toBeCloseTo(0.3);
  });

  it("hands a detonation's blast gust over once", () => {
    const e = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion', blastRadius: 4, blastLength: 1.5 }));
    expect(e.takeBlast()).toBeNull();
    e.birthRate = 5;
    e.detonate();
    e.tick(0.05, at(0));
    expect(e.takeBlast()).toEqual({ radius: 4, length: 1.5 });
    expect(e.takeBlast()).toBeNull();
    const quiet = new OdysseyParticleEmitter(emitterNode({ updateMode: 'Explosion', blastRadius: 0, blastLength: 1 }));
    quiet.birthRate = 5;
    quiet.detonate();
    quiet.tick(0.05, at(0));
    expect(quiet.takeBlast()).toBeNull();
  });
});

describe("area wind", () => {
  const field = (sources: any[]) => ({
    globalWind: { x: 0.7, y: 0.8, z: 0 }, windMaxDeviation: { x: 1.7, y: 0.05 }, pointSourceWinds: sources, blowing: true,
    writeNoise: (out: Float32Array, offset: number) => { for (let i = 0; i < WIND_NOISE_CELLS; i++) out[offset + i] = i; },
  });

  it("packs gusts (capped), the wind, its range and its noise", () => {
    const out = new Float32Array(AREA_WIND_FLOATS);
    expect(packAreaWind(field([{ position: { x: 1, y: 2, z: 3 }, radius: 5, strength: 0.5 }]), out)).toBe(1);
    expect(Array.from(out.subarray(0, 8))).toEqual([1, Math.fround(1.7), Math.fround(0.05), 0, 1, 2, 3, 5]);
    expect(out[4 + MAX_POINT_WINDS * 4]).toBe(0.5);
    const wind = 4 + MAX_POINT_WINDS * 8;
    expect(Array.from(out.subarray(wind, wind + 6))).toEqual([Math.fround(0.7), Math.fround(0.8), 0, 0, 0, 1]);
    expect(out[AREA_WIND_FLOATS - 1]).toBe(255);
    const many = Array.from({ length: 20 }, () => ({ position: { x: 0, y: 0, z: 0 }, radius: 1, strength: 1 }));
    expect(packAreaWind(field(many), out)).toBe(MAX_POINT_WINDS);
    expect(packAreaWind(field([]), out)).toBe(0);
  });
});

describe("chunk emitters", () => {
  it("names the chunk model, ignoring empty and 'NULL' resrefs", () => {
    expect(chunkResRef(emitterNode({ chunkResRef: 'PLC_Chunkybit02 ' }))).toBe('plc_chunkybit02');
    expect(chunkResRef(emitterNode({ chunkResRef: 'NULL' }))).toBe('');
    expect(chunkResRef(emitterNode())).toBe('');
  });

  it("moves its particles here and numbers each birth", () => {
    const emitter = new OdysseyParticleEmitter(emitterNode({ chunkResRef: 'rock' }, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 2],
    ]));
    expect(emitter.selfMoved).toBe(true);
    for (let i = 0; i < 10; i++) emitter.tick(0.05, at(0, 0, 3));
    const serials = Array.from({ length: emitter.liveCount }, (_, i) => emitter.writeData[i * PARTICLE_FLOATS + PARTICLE_SERIAL]);
    expect(serials.length).toBeGreaterThan(1);
    expect(new Set(serials).size).toBe(serials.length);
    expect(serials).not.toContain(0);
  });

  it("collides bouncing standard emitters with the walkmesh once it is loaded", () => {
    const flags = { ...emitterNode().flags, canBounce: true };
    const bouncy = new OdysseyParticleEmitter(emitterNode({ flags }, [[OdysseyModelControllerType.Bounce_Co, 0.4]]));
    bouncy.tick(0.05, at(0, 0, 3), { collision: true });
    expect(bouncy.step.flags & SIM_BOUNCE).toBe(SIM_BOUNCE);
    expect(packSimParams(bouncy, new Float32Array(36))[32]).toBeCloseTo(0.4);
    expect(packSimParams(bouncy, new Float32Array(36))[33]).toBe(0);
    // Debris rests its own size above the surface; flat splats do not.
    const size: [number, number][] = [[OdysseyModelControllerType.SizeStart, 0.3]];
    const debris = new OdysseyParticleEmitter(emitterNode({ flags, chunkResRef: 'rock' }, size));
    expect(packSimParams(debris, new Float32Array(36))[33]).toBeCloseTo(0.3);
    const splat = new OdysseyParticleEmitter(emitterNode({ flags: { ...flags, canSplat: true } }, size));
    expect(packSimParams(splat, new Float32Array(36))[33]).toBe(0);
    const unsized = new OdysseyParticleEmitter(emitterNode({ flags, chunkResRef: 'rock' }));
    expect(packSimParams(unsized, new Float32Array(36))[33]).toBe(0);

    bouncy.tick(0.05, at(0, 0, 3), {});
    expect(bouncy.step.flags & SIM_BOUNCE).toBe(0);
    const plain = new OdysseyParticleEmitter(emitterNode());
    plain.tick(0.05, at(0, 0, 3), { collision: true });
    expect(plain.step.flags & SIM_BOUNCE).toBe(0);
  });
});
