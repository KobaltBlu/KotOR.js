import * as KotOR from "@apps/forge/KotOR";
import { setKeys, type CurveKey } from "@apps/forge/spell-designer/curves";
import { addEmitter, addPart, BEGINS, burstTime, NEW_PARTS, setOffBursts, setRestValue } from "@apps/forge/spell-designer/parts";
import { followPath, setSpin } from "@apps/forge/spell-designer/paths";

const { OdysseyModelControllerType: Values, OdysseyModelEmitterFlag: Flags } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;

/** A part, or a few that go together, that looks like something from the start. */
export interface Preset {
  name: string;
  about: string;
  /** Pictures that come with Forge. The others are in both games. */
  pictures?: readonly string[];
  add: (model: Model, parent: Part) => Part;
}

/** Chest height, for what floats. */
const CHEST = 1.2;
const DEFAULT_FLAGS = Flags.P2P_SEL | Flags.INHERIT_LOCAL;
/** It goes where what it hangs on goes. */
const CARRIED = Flags.P2P_SEL | Flags.INHERIT;
/** What it leaves behind stays where it was. */
const LEFT_BEHIND = Flags.P2P_SEL;

const animationFor = (model: Model): KotOR.OdysseyModelAnimation => model.animations.find(({ name }) => name.toLowerCase() === BEGINS) ?? model.animations[0] ?? KotOR.newAnimation(model, BEGINS, 2, 0);

/** Lift one that hangs on nothing off the floor. One under a point is where the point is. */
function raise<T extends Part>(model: Model, parent: Part, node: T, height: number): T {
  if (parent === model.rootNode) KotOR.setNodeRestPosition(node, { x: 0, y: 0, z: height });
  return node;
}

/** Keys that begin at the burst. What is left of the effect holds them all, faster if it has to. */
function fromBurst(model: Model, keys: readonly (readonly [seconds: number, ...values: number[]])[]): CurveKey[] {
  const { length } = animationFor(model);
  const at = Math.min(burstTime(model), length * 0.9);
  const speed = Math.min(1, (length - at) / keys[keys.length - 1][0]);
  return keys.map(([seconds, ...values]) => ({ time: at + seconds * speed, values }));
}

const change = (model: Model, node: Part, type: number, keys: readonly CurveKey[]): void => setKeys(model, animationFor(model), node, type, keys);

/** A square lying flat, a meter from its middle to each side. */
export const FLAT: Omit<KotOR.NewMesh, "texture"> = {
  vertices: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]],
  uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  faces: [[0, 1, 2], [0, 2, 3]],
};

/** Upright sheets through one another, so that it has a width from any side. Each is seen from both. */
export function sheets(count: number, radius: number, height: number): Omit<KotOR.NewMesh, "texture"> {
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = [Math.cos(i * Math.PI / count) * radius, Math.sin(i * Math.PI / count) * radius];
    const at = vertices.length;
    vertices.push([-x, -y, 0], [x, y, 0], [x, y, height], [-x, -y, height]);
    uvs.push([0, 0], [1, 0], [1, 1], [0, 1]);
    faces.push([at, at + 1, at + 2], [at, at + 2, at + 3], [at + 2, at + 1, at], [at + 3, at + 2, at]);
  }
  return { vertices, uvs, faces };
}

const glow = (model: Model, parent: Part, name = "glow"): KotOR.OdysseyModelNodeEmitter => addEmitter(model, parent, name,
  { updateMode: "Single", loop: 1, textureResRef: "fx_flare02", nFlags: CARRIED },
  { BirthRate: 1, LifeExp: 1, Velocity: 0, RandomVelocity: 0, Spread: 0, XSize: 0, YSize: 0, SizeStart: 0.8, SizeMid: 0.8, SizeEnd: 0.8, AlphaMid: 1, AlphaEnd: 1, ColorStart: [1, 0.75, 0.4], ColorMid: [1, 0.75, 0.4], ColorEnd: [1, 0.75, 0.4] });

const trail = (model: Model, parent: Part): Part => addEmitter(model, parent, "trail",
  { updateMode: "Fountain", spaceType: 1, nFlags: LEFT_BEHIND },
  { BirthRate: 30, LifeExp: 0.5, Velocity: 0.08, RandomVelocity: 0.08, Spread: Math.PI * 2, XSize: 0, YSize: 0, PercentMid: 0.25, SizeStart: 0.2, SizeMid: 0.13, SizeEnd: 0.01, AlphaMid: 1 });

const PARTICLES: Preset[] = [
  {
    name: "Sparks", about: "Fly off all at once and fall",
    add: (model, parent) => {
      const sparks = raise(model, parent, addEmitter(model, parent, "sparks",
        { updateMode: "Explosion", renderMode: "Motion_Blur", twoSidedTex: 1, nFlags: DEFAULT_FLAGS },
        { BirthRate: 120, LifeExp: 1, Velocity: 6, RandomVelocity: 3, Mass: 0.75, PercentMid: 0.6, SizeStart: 0.1, SizeMid: 0.08, SizeEnd: 0.01, BlurLength: 0.09 }), CHEST);
      setOffBursts(model);
      return sparks;
    },
  },
  {
    name: "Embers", about: "Rise slowly from the floor",
    add: (model, parent) => addEmitter(model, parent, "embers", { updateMode: "Fountain", nFlags: DEFAULT_FLAGS },
      { BirthRate: 40, LifeExp: 1.5, Velocity: 1, RandomVelocity: 0.6, Mass: -0.03, XSize: 250, YSize: 250, PercentMid: 0.3, SizeStart: 0.03, SizeMid: 0.09, SizeEnd: 0.01, AlphaStart: 0, AlphaMid: 1, ColorStart: [1, 0.85, 0.5], ColorMid: [1, 0.5, 0.15], ColorEnd: [0.7, 0.1, 0.03] }),
  },
  {
    name: "Smoke", about: "Drifts up and thins out",
    add: (model, parent) => addEmitter(model, parent, "smoke",
      { updateMode: "Fountain", blendMode: "Normal", textureResRef: "fx_smoke", gridX: 4, gridY: 4, nFlags: DEFAULT_FLAGS | Flags.RANDOM },
      { BirthRate: 14, LifeExp: 2, Velocity: 0.5, RandomVelocity: 0.2, Spread: 0.4, Mass: -0.03, ParticleRot: 0.4, XSize: 60, YSize: 60, SizeStart: 0.4, SizeMid: 0.9, SizeEnd: 1.5, AlphaStart: 0, AlphaMid: 0.45, PercentMid: 0.25, FrameStart: 0, FrameEnd: 15, FPS: 0, ColorStart: [0.3, 0.3, 0.3], ColorMid: [0.4, 0.4, 0.4], ColorEnd: [0.6, 0.6, 0.6] }),
  },
  { name: "Glow", about: "One soft light that stays", add: (model, parent) => raise(model, parent, glow(model, parent), CHEST) },
  {
    name: "Flash", about: "Swells and is gone, with the burst",
    add: (model, parent) => {
      const flash = raise(model, parent, glow(model, parent, "flash"), CHEST);
      setRestValue(flash, Values.BirthRate, [0]);
      change(model, flash, Values.BirthRate, [{ time: 0, values: [0] }, ...fromBurst(model, [[0, 0], [0.01, 1], [0.6, 1], [0.61, 0]])]);
      for (const type of [Values.SizeStart, Values.SizeMid, Values.SizeEnd]) change(model, flash, type, fromBurst(model, [[0, 0.3], [0.1, 5], [0.25, 3.5], [0.61, 0.2]]));
      for (const type of [Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd]) change(model, flash, type, fromBurst(model, [[0, 1], [0.25, 0.9], [0.61, 0]]));
      return flash;
    },
  },
  { name: "Trail", about: "Left behind by a point that moves", add: trail },
  {
    name: "Comet", about: "A glow with a trail that winds up and in",
    add: (model, parent) => {
      const path = KotOR.addNode(model, parent, "dummy", "comet");
      KotOR.setNodeRestPosition(path, { x: 1.9, y: 0, z: 0.1 });
      const head = glow(model, path, "head");
      for (const type of [Values.SizeStart, Values.SizeMid, Values.SizeEnd]) setRestValue(head, type, [0.45]);
      setRestValue(head, Values.BirthRate, [0]);
      const tail = trail(model, path);
      setRestValue(tail, Values.BirthRate, [0]);
      const { length } = animationFor(model);
      const [from, to] = [Math.min(0.25, length * 0.1), Math.min(1.55, length * 0.75)];
      followPath(model, animationFor(model), path, { kind: "spiral", from, to, pace: "faster", end: [0, 0, 0], radius: 1.9, endRadius: 0, turns: 1.35, rise: 2.4 });
      for (const [node, value] of [[head, 1], [tail, 30]] as const) change(model, node, Values.BirthRate, [[0, 0], [from, 0], [from + 0.02, value], [to - 0.03, value], [to, 0]].map(([time, each]) => ({ time, values: [each] })));
      return path;
    },
  },
  {
    name: "Lightning", about: "A bolt from the part to its far end",
    add: (model, parent) => {
      const bolt = addEmitter(model, parent, "lightning",
        { updateMode: "Lightning", renderMode: "Linked", textureResRef: "fx_lightning", twoSidedTex: 1, nFlags: DEFAULT_FLAGS, branchCount: 1, controlPTSmoothing: 0 },
        {
          BirthRate: 0, LifeExp: 1, Velocity: 0, RandomVelocity: 0, Spread: 0, XSize: 0, YSize: 0, SizeStart: 0.15, SizeMid: 0.15, SizeEnd: 0.03, AlphaMid: 1, AlphaEnd: 1,
          ColorStart: [0.45, 0.7, 1], ColorMid: [0.45, 0.7, 1], ColorEnd: [0.75, 0.88, 1],
          LightningDelay: 0.06, LightningRadius: 0.25, LightningSubDiv: 3, LightningScale: 0.3, LightningZigZag: 20,
          ControlPTCount: 0.5, ControlPTRadius: 0.5, ControlPTDelay: 0.1, TangentSpread: 25, TangentLength: 0.5,
        });
      raise(model, parent, bolt, 0.1);
      const end = KotOR.addNode(model, bolt, "reference", "far_end") as KotOR.OdysseyModelNodeReference;
      Object.assign(end, { modelName: "fx_ref", reattachable: 1 });
      KotOR.setNodeRestPosition(end, { x: 0, y: 0, z: 3 });
      return bolt;
    },
  },
];

const SHAPES: Preset[] = [
  {
    name: "Ground Ring", about: "Runs out along the floor, with the burst", pictures: ["fx_eclring"],
    add: (model, parent) => {
      const ring = raise(model, parent, KotOR.addGlowingMesh(model, parent, "ring", { ...FLAT, texture: "fx_eclring" }), 0.08);
      setRestValue(ring, Values.Alpha, [0]);
      change(model, ring, Values.Alpha, [{ time: 0, values: [0] }, ...fromBurst(model, [[0, 0], [0.03, 1], [0.3, 0.8], [0.75, 0]])]);
      change(model, ring, Values.Scale, fromBurst(model, [[0, 0.2], [0.15, 2.2], [0.4, 4.2], [0.75, 5.4]]));
      return ring;
    },
  },
  {
    name: "Ground Disc", about: "Turns on the floor, and fades in and out", pictures: ["fx_eclsigil"],
    add: (model, parent) => {
      const disc = raise(model, parent, KotOR.addGlowingMesh(model, parent, "disc", { ...FLAT, texture: "fx_eclsigil" }), 0.05);
      const { length } = animationFor(model);
      setRestValue(disc, Values.Scale, [1.75]);
      change(model, disc, Values.Alpha, [[0, 0], [0.12, 0.85], [0.7, 0.75], [1, 0]].map(([part, value]) => ({ time: part * length, values: [value] })));
      setSpin(model, animationFor(model), disc, 30);
      return disc;
    },
  },
  {
    name: "Pillar", about: "Shoots up, with the burst", pictures: ["fx_eclbeam"],
    add: (model, parent) => {
      const pillar = KotOR.addGlowingMesh(model, parent, "pillar", { ...sheets(3, 0.8, 6.2), texture: "fx_eclbeam" });
      setRestValue(pillar, Values.Alpha, [0]);
      change(model, pillar, Values.Alpha, [{ time: 0, values: [0] }, ...fromBurst(model, [[0, 0], [0.08, 0.95], [0.35, 0.55], [0.95, 0]])]);
      return pillar;
    },
  },
];

const OTHERS: Preset[] = [
  {
    name: "Light Flare", about: "Lights up people and floor, with the burst",
    add: (model, parent) => {
      const light = addPart(model, parent, "light");
      setRestValue(light, Values.Color, [1, 0.7, 0.35]);
      setRestValue(light, Values.Radius, [0]);
      change(model, light, Values.Radius, [{ time: 0, values: [0] }, ...fromBurst(model, [[0, 0], [0.05, 14], [0.4, 9], [1.2, 0]])]);
      change(model, light, Values.Multiplier, fromBurst(model, [[0, 0], [0.05, 2.5], [0.4, 1.2], [1.2, 0]]));
      return light;
    },
  },
  { name: "Light", about: NEW_PARTS.light, add: (model, parent) => addPart(model, parent, "light") },
  { name: "Point", about: NEW_PARTS.point, add: (model, parent) => addPart(model, parent, "point") },
];

const PLAIN: Preset[] = [
  { name: "Stream", about: NEW_PARTS.stream, add: (model, parent) => addPart(model, parent, "stream") },
  { name: "Burst", about: NEW_PARTS.burst, add: (model, parent) => addPart(model, parent, "burst") },
];

export const PRESETS: { name: string; presets: Preset[] }[] = [
  { name: "Particles", presets: PARTICLES }, { name: "Shapes", presets: SHAPES }, { name: "Light and Movement", presets: OTHERS }, { name: "Plain", presets: PLAIN },
];
