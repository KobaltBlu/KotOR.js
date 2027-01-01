import * as KotOR from "@apps/forge/KotOR";
import { seededRandom } from "@apps/forge/helpers/seededRandom";
import { setKeys } from "@apps/forge/spell-designer/curves";
import { addEmitter, BEGINS, setRestValue, type EmitterLook } from "@apps/forge/spell-designer/parts";
import { followPath, repeatAround, setSpin } from "@apps/forge/spell-designer/paths";
import { FLAT, sheets, type Preset } from "@apps/forge/spell-designer/presets";

const { OdysseyModelControllerType: Values, OdysseyModelEmitterFlag: Flags } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;
type Look = Partial<EmitterLook> & { chunkResRef?: string };
type Amounts = Parameters<typeof addEmitter>[4];
type Rgb = readonly [number, number, number];
/** A moment in seconds, and what it is then. */
type Key = readonly [time: number, ...values: number[]];

const FULL_TURN = Math.PI * 2;
const CHEST = 1.2;
const PLAIN = Flags.P2P_SEL | Flags.INHERIT_LOCAL;
/** It goes where what it hangs on goes. */
const CARRIED = Flags.P2P_SEL | Flags.INHERIT;
/** What it leaves behind stays where it was. */
const LEFT_BEHIND = Flags.P2P_SEL;
const SIZES = [Values.SizeStart, Values.SizeMid, Values.SizeEnd];
const ALPHAS = [Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd];

/** Sheets of pictures that both games have. */
const SMOKE: Look = { blendMode: "Normal", textureResRef: "fx_smoke", gridX: 4, gridY: 4, nFlags: PLAIN | Flags.RANDOM };
const SMOKE_FRAMES: Amounts = { FrameStart: 0, FrameEnd: 15, FPS: 0 };
const SPARK: Look = { renderMode: "Motion_Blur", twoSidedTex: 1, nFlags: PLAIN };

const FIRE: Rgb = [1, 0.62, 0.25];
const ICE: Rgb = [0.5, 0.8, 1];
const BOLT: Rgb = [0.55, 0.75, 1];
const DUST: Rgb = [0.42, 0.37, 0.3];

/** What a layer is made with: the parts of one model, whose times are in seconds from when it begins. */
class Maker {
  private readonly animation: KotOR.OdysseyModelAnimation;

  constructor(readonly model: Model, private readonly parent: Part, length: number) {
    this.animation = model.animations.find(({ name }) => name.toLowerCase() === BEGINS) ?? KotOR.newAnimation(model, BEGINS, length, 0);
    this.animation.length = Math.max(this.animation.length, length);
  }

  keys(node: Part, type: number, keys: readonly Key[]): void {
    setKeys(this.model, this.animation, node, type, keys.map(([time, ...values]) => ({ time, values })));
  }

  at<T extends Part>(node: T, x: number, y: number, z: number): T {
    KotOR.setNodeRestPosition(node, { x, y, z });
    return node;
  }

  point(name: string, x = 0, y = 0, z = 0, on = this.parent): Part {
    return this.at(KotOR.addNode(this.model, on, "dummy", name), x, y, z);
  }

  /** Particles from `from` until `to`, `rate` of them a second. */
  stream(name: string, look: Look, amounts: Amounts, [rate, from, to]: readonly [number, number, number], height = 0, on = this.parent): KotOR.OdysseyModelNodeEmitter {
    const { chunkResRef, ...rest } = look;
    const emitter = this.at(addEmitter(this.model, on, name, { updateMode: "Fountain", nFlags: PLAIN, ...rest }, { Drag: 0, Mass: 0, ...amounts }), 0, 0, height);
    if (chunkResRef) emitter.chunkResRef = chunkResRef;
    const soon = 0.01;
    setRestValue(emitter, Values.BirthRate, [0]);
    this.keys(emitter, Values.BirthRate, [...(from > 0 ? [[0, 0], [from, 0]] as Key[] : []), [from > 0 ? from + soon : 0, rate], [to - soon, rate], [to, 0]]);
    return emitter;
  }

  /** One soft light, as large and as bright as the keys say. */
  glow(name: string, color: Rgb, sizes: readonly Key[], alphas: readonly Key[], height = CHEST, on = this.parent, picture = "fx_flare02"): Part {
    const [from, to] = [sizes[0][0], sizes[sizes.length - 1][0]];
    const look: Look = { updateMode: "Single", loop: 1, textureResRef: picture, nFlags: CARRIED };
    const emitter = this.stream(name, look, { LifeExp: 1, Velocity: 0, RandomVelocity: 0, Spread: 0, XSize: 0, YSize: 0, ColorStart: color, ColorMid: color, ColorEnd: color }, [1, from, to], height, on);
    for (const type of SIZES) this.keys(emitter, type, sizes);
    for (const type of ALPHAS) this.keys(emitter, type, alphas);
    return emitter;
  }

  light(color: Rgb, radius: readonly Key[], strength: readonly Key[], height = 1.5): Part {
    const light = this.at(KotOR.addNode(this.model, this.parent, "light", "light"), 0, 0, height);
    setRestValue(light, Values.Color, color);
    setRestValue(light, Values.Radius, [0]);
    this.keys(light, Values.Radius, radius);
    this.keys(light, Values.Multiplier, strength);
    return light;
  }

  /** A flat picture or another shape, as large and as bright as the keys say. */
  shape(name: string, mesh: KotOR.NewMesh, sizes: readonly Key[], alphas: readonly Key[], height = 0.06): Part {
    const shape = this.at(KotOR.addGlowingMesh(this.model, this.parent, name, mesh), 0, 0, height);
    setRestValue(shape, Values.Alpha, [0]);
    setRestValue(shape, Values.Scale, [sizes[0][1]]);
    this.keys(shape, Values.Alpha, alphas);
    if (sizes.length > 1) this.keys(shape, Values.Scale, sizes);
    return shape;
  }

  /** Have a shape's picture run along it, so many times a second. */
  flow(shape: Part, along: number): void { Object.assign(shape, { nAnimateUV: true, fUVDirectionX: -along, fUVDirectionY: 0 }); }

  /** Where point to point particles and bolts go. */
  end(on: Part, x: number, y: number, z: number): void {
    const end = KotOR.addNode(this.model, on, "reference", "far_end") as KotOR.OdysseyModelNodeReference;
    Object.assign(end, { modelName: "fx_ref", reattachable: 1 });
    this.at(end, x, y, z);
  }

  /** A bolt or a straight beam, there while the keys give it a width. */
  bolt(name: string, color: Rgb, widths: readonly Key[], to: readonly [number, number, number], height: number, { picture = "fx_lightning", isStraight = false } = {}): Part {
    const bolt = this.at(addEmitter(this.model, this.parent, name,
      { updateMode: "Lightning", renderMode: "Linked", textureResRef: picture, twoSidedTex: 1, nFlags: PLAIN, branchCount: isStraight ? 0 : 1, controlPTSmoothing: 0 },
      {
        BirthRate: 0, LifeExp: 1, Velocity: 0, RandomVelocity: 0, Spread: 0, XSize: 0, YSize: 0, SizeStart: 0, SizeMid: 0, SizeEnd: 0, AlphaMid: 1, AlphaEnd: 1, ColorStart: color, ColorMid: color, ColorEnd: color,
        ...(isStraight
          ? { LightningDelay: 1, LightningRadius: 0, LightningSubDiv: 1, LightningScale: 0, LightningZigZag: 0, ControlPTCount: 0, ControlPTRadius: 0, ControlPTDelay: 1, TangentSpread: 0, TangentLength: 0 }
          : { LightningDelay: 0.06, LightningRadius: 0.25, LightningSubDiv: 3, LightningScale: 0.3, LightningZigZag: 20, ControlPTCount: 0.5, ControlPTRadius: 0.5, ControlPTDelay: 0.1, TangentSpread: 25, TangentLength: 0.5 }),
      }), 0, 0, height);
    for (const type of SIZES) this.keys(bolt, type, widths);
    this.end(bolt, ...to);
    return bolt;
  }

  /** Glowing heads with a trail that go round, each from another side. */
  comets(count: number, color: Rgb, [from, to]: readonly [number, number], path: { radius: number; endRadius: number; turns: number; rise: number; pace: "even" | "faster" }, height: number): void {
    const way = this.point("comet", path.radius, 0, height);
    const size = (many: number): Key[] => [[from, 0.05 * many], [from + 0.15, 0.45 * many], [to - 0.1, 0.4 * many], [to, 0.1 * many]];
    this.glow("head", color, size(1), [[from, 1], [to, 1]], 0, way);
    this.stream("tail", { spaceType: 1, nFlags: LEFT_BEHIND },
      { LifeExp: 0.5, Velocity: 0.08, RandomVelocity: 0.08, Spread: FULL_TURN, XSize: 0, YSize: 0, PercentMid: 0.25, SizeStart: 0.2, SizeMid: 0.13, SizeEnd: 0.01, AlphaMid: 1, ColorStart: [1, 1, 1], ColorMid: color, ColorEnd: color }, [45, from, to], 0, way);
    followPath(this.model, this.animation, way, { kind: "spiral", from, to, end: [0, 0, 0], ...path });
    repeatAround(this.model, this.animation, way, { count, later: 0, isTogether: true });
  }

  spin(node: Part, degrees: number): void { setSpin(this.model, this.animation, node, degrees); }
}

/** Spikes that lean outward, sharp at the top. */
function spikes(count: number): Omit<KotOR.NewMesh, "texture"> {
  const random = seededRandom(5);
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i * FULL_TURN) / count + (random() - 0.5) * 0.5;
    const away = i % 3 ? 0.35 + random() * 0.55 : 0.1 + random() * 0.15;
    const tall = (1.55 - away) * (0.75 + random() * 0.5);
    const wide = 0.1 + random() * 0.08;
    const [x, y] = [Math.cos(angle) * away, Math.sin(angle) * away];
    const lean = 1 + 0.55 * tall;
    // Each side has corners of its own, so that its edges stay sharp.
    for (let side = 0; side < 4; side++) {
      const corner = (turn: number): [number, number, number] => [x + Math.cos(angle + (turn * FULL_TURN) / 4) * wide, y + Math.sin(angle + (turn * FULL_TURN) / 4) * wide, -0.1];
      const at = vertices.length;
      vertices.push(corner(side), corner(side + 1), [x * lean, y * lean, tall]);
      uvs.push([side / 4, 0], [(side + 1) / 4, 0], [(side + 0.5) / 4, 1]);
      faces.push([at, at + 1, at + 2]);
    }
  }
  return { vertices, uvs, faces };
}

/** A ball, seen from outside and from in it. */
function ball(radius: number): Omit<KotOR.NewMesh, "texture"> {
  const [around, up] = [16, 10];
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let j = 0; j <= up; j++) for (let i = 0; i <= around; i++) {
    const [turn, tilt] = [(i / around) * FULL_TURN, (j / up) * Math.PI];
    vertices.push([Math.cos(turn) * Math.sin(tilt) * radius, Math.sin(turn) * Math.sin(tilt) * radius, -Math.cos(tilt) * radius]);
    uvs.push([(i / around) * 2, j / up]);
  }
  for (let j = 0; j < up; j++) for (let i = 0; i < around; i++) {
    const a = j * (around + 1) + i;
    const [b, c, d] = [a + 1, a + around + 2, a + around + 1];
    if (j > 0) faces.push([a, b, c]);
    if (j < up - 1) faces.push([a, c, d]);
  }
  return { vertices, uvs, faces };
}

/** Seen from below too, for what hangs in the air. */
const FLAT_BOTH: Omit<KotOR.NewMesh, "texture"> = { ...FLAT, faces: [...FLAT.faces, [2, 1, 0], [3, 2, 0]] };

/** A band that winds up round the middle and narrows to nothing at both ends. Its picture runs along it. */
function coil({ from, to, tall, turns, wide, begin }: { from: number; to: number; tall: number; turns: number; wide: number; begin: number }): Omit<KotOR.NewMesh, "texture"> {
  const count = Math.round(20 * turns) + 8;
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let i = 0; i <= count; i++) {
    const along = i / count;
    const turn = begin + along * turns * FULL_TURN;
    const away = from + (to - from) * along + 0.05 * Math.sin(along * FULL_TURN * 2.3 + begin);
    const half = (wide * Math.max(0, Math.sin(Math.PI * along)) ** 0.6) / 2;
    for (const side of [-1, 1]) {
      vertices.push([Math.cos(turn) * away, Math.sin(turn) * away, 0.05 + tall * along + side * half]);
      uvs.push([along * turns * 1.6, (side + 1) / 2]);
    }
    const at = i * 2;
    if (i) faces.push([at - 2, at, at + 1], [at - 2, at + 1, at - 1], [at + 1, at, at - 2], [at - 1, at + 1, at - 2]);
  }
  return { vertices, uvs, faces };
}

/** Two thin sheets through one another from one place up to another. */
function string([x, y, z]: readonly number[], [toX, toY, toZ]: readonly number[], half: number): Omit<KotOR.NewMesh, "texture"> {
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (const [dx, dy] of [[half, 0], [0, half]]) {
    const at = vertices.length;
    vertices.push([x - dx, y - dy, z], [x + dx, y + dy, z], [toX + dx, toY + dy, toZ], [toX - dx, toY - dy, toZ]);
    uvs.push([0, 0], [0, 1], [1.5, 1], [1.5, 0]);
    faces.push([at, at + 1, at + 2], [at, at + 2, at + 3], [at + 2, at + 1, at], [at + 3, at + 2, at]);
  }
  return { vertices, uvs, faces };
}

/** Standing lights in a ring, every other one taller. */
function stalks(count: number, away: number): Omit<KotOR.NewMesh, "texture"> {
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const turn = (i * FULL_TURN) / count;
    const one = sheets(2, 0.3, i % 2 ? 1.4 : 2.3);
    const at = vertices.length;
    vertices.push(...one.vertices.map(([x, y, z]): [number, number, number] => [x + Math.cos(turn) * away, y + Math.sin(turn) * away, z]));
    uvs.push(...one.uvs.map(([u, v]): [number, number] => [u, v]));
    faces.push(...one.faces.map(([a, b, c]): [number, number, number] => [a + at, b + at, c + at]));
  }
  return { vertices, uvs, faces };
}

/** Jagged slabs of floor that lean outward, side by side on a piece of a ring. */
function slabs(away: number, middle: number, tall: number, wide: number, random: () => number): Omit<KotOR.NewMesh, "texture"> {
  const between = (least: number, most: number): number => least + (most - least) * random();
  const vertices: [number, number, number][] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number, number][] = [];
  const slab = (turn: number, far: number, half: number, height: number): void => {
    const facing = turn + between(-0.5, 0.5);
    const lean = between(0.35, 0.8);
    const [long, spin] = [between(1, 1.7), random() * 6];
    const place = ([x, y, z]: readonly number[]): [number, number, number] => {
      const out = x + Math.max(0, z) * lean;
      return [Math.cos(turn) * far + Math.cos(facing) * out - Math.sin(facing) * y, Math.sin(turn) * far + Math.sin(facing) * out + Math.cos(facing) * y, z];
    };
    const sides = 5;
    const around = Array.from({ length: sides }, (_, i) => {
      const at = spin + (i * FULL_TURN) / sides;
      const reach = half * between(0.75, 1.15);
      const narrow = between(0.35, 0.85);
      const [x, y] = [Math.cos(at) * reach * 0.75, Math.sin(at) * reach * long];
      return { low: [x, y, -0.7], high: [x * narrow, y * narrow, height * between(0.45, 0.95)] };
    });
    const peak = [between(-0.1, 0.1) * half, between(-0.3, 0.3) * half * long, height * between(1.05, 1.3)];
    // Corners are not shared, so that its sides stay flat.
    const side = (corners: readonly (readonly number[])[], u: number): void => {
      const at = vertices.length;
      vertices.push(...corners.map(place));
      const [[fromX, fromY], [toX, toY]] = corners;
      const long = Math.hypot(toX - fromX, toY - fromY) || 1;
      uvs.push(...corners.map(([x, y, z]): [number, number] => [u + (((x - fromX) * (toX - fromX) + (y - fromY) * (toY - fromY)) / long) * 0.55, z * 0.55]));
      faces.push([at, at + 1, at + 2]);
    };
    around.forEach(({ low, high }, i) => {
      const next = around[(i + 1) % sides];
      side([low, next.low, next.high], i * 0.37);
      side([low, next.high, high], i * 0.37);
      side([high, next.high, peak], i * 0.37);
    });
  };
  for (const i of [-1, 0, 1]) slab(middle + (i * wide * 1.55) / away, away + between(-0.3, 0.3), wide * (i ? 0.75 : 1), tall * (i ? between(0.45, 0.75) : 1));
  for (let i = 0; i < 3; i++) slab(middle + (between(-1, 1) * wide * 2.6) / away, away + between(-0.7, 0.7), wide * between(0.25, 0.45), tall * between(0.1, 0.25));
  return { vertices, uvs, faces };
}

const sparks = (color: Rgb, speed: number): Amounts => ({
  LifeExp: 0.8, Velocity: speed, RandomVelocity: speed / 2, Spread: FULL_TURN, Mass: 0.75, XSize: 10, YSize: 10, PercentMid: 0.6, SizeStart: 0.1, SizeMid: 0.08, SizeEnd: 0.01, BlurLength: 0.09, AlphaMid: 1, ColorStart: [1, 1, 0.95], ColorMid: color, ColorEnd: color,
});
const smoke = (color: Rgb, life: number, [start, end]: readonly [number, number], alpha: number): Amounts => ({
  ...SMOKE_FRAMES, LifeExp: life, Velocity: 0.5, RandomVelocity: 0.4, Spread: 1.2, Mass: -0.03, ParticleRot: 0.3, XSize: 80, YSize: 80, SizeStart: start, SizeMid: (start + end) / 2, SizeEnd: end, AlphaStart: 0, AlphaMid: alpha, PercentMid: 0.25, ColorStart: color, ColorMid: color, ColorEnd: color,
});
const mist = (color: Rgb, area: number): Amounts => ({ ...smoke(color, 1.8, [1.2, 2.2], 0.28), Velocity: 0.12, RandomVelocity: 0.1, XSize: area, YSize: area, PercentMid: 0.4 });
const debris = (speed: number): Amounts => ({ LifeExp: 2, Velocity: speed, RandomVelocity: speed / 3, Spread: 1.9, Mass: 1, Bounce_Co: 0.3, ParticleRot: 5, XSize: 40, YSize: 40, AlphaMid: 1, AlphaEnd: 1 });
const ROCKS: Look = { blendMode: "Normal", textureResRef: "NULL", nFlags: PLAIN | Flags.BOUNCE };
const motes = (color: Rgb, area: number, speed: number): Amounts => ({
  LifeExp: 1.2, Velocity: speed, RandomVelocity: speed / 2, Spread: 0.3, XSize: area, YSize: area, PercentMid: 0.3, SizeStart: 0.03, SizeMid: 0.1, SizeEnd: 0.01, AlphaStart: 0, AlphaMid: 1, AlphaEnd: 0, ColorStart: [1, 1, 1], ColorMid: color, ColorEnd: color,
});

const ready = (name: string, about: string, length: number, build: (make: Maker) => void, pictures?: readonly string[]): Preset => ({
  name, about, ...(pictures && { pictures }),
  add: (model, parent) => {
    const from = parent.children.length;
    build(new Maker(model, parent, length));
    return parent.children[from];
  },
});

/** Layers of a few parts each that go well together. */
export const READY_MADE: { name: string; layers: Preset[] }[] = [
  {
    name: "Impact",
    layers: [
      ready("Explosion", "A flash, a ball of fire, sparks, smoke and flying rocks", 2.9, (make) => {
        make.stream("fireball", { textureResRef: "fx_explode_01", gridX: 4, gridY: 4, nFlags: PLAIN },
          { LifeExp: 0.9, FPS: 17, FrameStart: 0, FrameEnd: 15, Velocity: 0.8, RandomVelocity: 0.6, Spread: FULL_TURN, XSize: 50, YSize: 50, SizeStart: 1.4, SizeMid: 2.8, SizeEnd: 3, PercentMid: 0.3, AlphaMid: 1, AlphaEnd: 0.1, ColorStart: [1, 0.9, 0.7], ColorMid: [1, 0.62, 0.28], ColorEnd: [0.8, 0.25, 0.08] }, [90, 0, 0.1], 1);
        make.stream("sparks", SPARK, sparks(FIRE, 7), [900, 0, 0.1], 1);
        make.stream("smoke", SMOKE, smoke([0.2, 0.18, 0.17], 1.8, [1.4, 3.2], 0.5), [22, 0.2, 0.7], 1.2);
        make.stream("rocks", { ...ROCKS, chunkResRef: "fx_srock02" }, debris(6), [140, 0, 0.1], 0.3);
        make.glow("flash", [1, 0.8, 0.5], [[0, 0.5], [0.08, 6], [0.2, 4], [0.45, 0.3]], [[0, 1], [0.2, 0.9], [0.45, 0]], 1);
        make.light(FIRE, [[0, 0], [0.05, 14], [0.4, 9], [1.1, 0]], [[0, 0], [0.05, 2.5], [0.4, 1.2], [1.1, 0]]);
      }),
      ready("Shockwave", "Rings that run out along the floor, and dust", 1.7, (make) => {
        const ring: KotOR.NewMesh = { ...FLAT, texture: "fx_eclring" };
        make.shape("ring", ring, [[0, 0.2], [0.15, 2.2], [0.4, 4.2], [0.75, 5.4]], [[0, 0.9], [0.3, 0.8], [0.75, 0]], 0.08);
        make.shape("ring_late", ring, [[0.12, 0.2], [0.3, 1.5], [0.6, 2.9], [0.95, 3.6]], [[0, 0], [0.12, 0], [0.15, 0.6], [0.5, 0.45], [0.95, 0]], 0.1);
        make.stream("dust", SMOKE, { ...smoke(DUST, 1.1, [0.8, 2.2], 0.35), Velocity: 4, RandomVelocity: 1.5, Spread: FULL_TURN, Mass: 0 }, [260, 0, 0.12], 0.3);
      }, ["fx_eclring"]),
      ready("Ground Crack", "The floor breaks open and glows, with rocks and dust", 2.8, (make) => {
        make.shape("crack", { ...FLAT, texture: "fx_frgcrack" }, [[0, 0.5], [0.12, 2.3], [2.6, 2.4]], [[0, 0], [0.05, 1], [1.4, 0.9], [2.6, 0]], 0.05);
        make.stream("rocks", { ...ROCKS, chunkResRef: "fx_srock01" }, { ...debris(5), Spread: 1.2, XSize: 200, YSize: 200 }, [170, 0, 0.1], 0.2);
        make.stream("dust", SMOKE, { ...smoke(DUST, 1.5, [0.7, 1.9], 0.4), XSize: 240, YSize: 240 }, [60, 0, 0.35], 0.2);
      }, ["fx_frgcrack"]),
      ready("Rising Rocks", "Slabs of floor break through in rings, and sink back", 3.4, (make) => {
        const random = seededRandom(11);
        for (const [ring, [away, count, tall, wide]] of ([[1.8, 4, 0.5, 0.4], [3.2, 6, 0.75, 0.48], [4.7, 8, 0.95, 0.54]] as const).entries()) {
          const turn = random() * FULL_TURN;
          for (let i = 0; i < count; i++) {
            const deep = tall * 1.7 + 0.35;
            const at = ring * 0.12 + random() * 0.05;
            const down = 2.6 + random() * 0.15;
            const slab = make.shape("slab", { ...slabs(away, turn + (i * FULL_TURN) / count, tall, wide, random), texture: "m36_rock" }, [[0, 1]], [[0, 0], [at, 0], [at + 0.02, 1], [down + 0.55, 1], [down + 0.6, 0]], -deep);
            (slab as KotOR.OdysseyModelNodeMesh).transparencyHint = false;
            // No darker than this, whatever the light of the room.
            setRestValue(slab, Values.SelfIllumColor, [0.04, 0.04, 0.04]);
            make.keys(slab, Values.Position, [[0, 0, 0, 0], [at, 0, 0, 0], [at + 0.07, 0, 0, deep * 0.8], [at + 0.12, 0, 0, deep + 0.1], [at + 0.2, 0, 0, deep - 0.03], [at + 0.28, 0, 0, deep], [down, 0, 0, deep], [down + 0.6, 0, 0, 0]].map(([time, x, y, z]): Key => [time, x, y, z - deep]));
          }
        }
        make.stream("dust", SMOKE, { ...smoke(DUST, 1.5, [0.8, 2.4], 0.4), XSize: 900, YSize: 900 }, [90, 0, 0.5], 0.2);
      }),
      ready("Ice Burst", "Spikes of ice shoot up, with splinters and cold mist", 2.8, (make) => {
        const ice = make.shape("spikes", { ...spikes(13), texture: "fx_crystal01" }, [[0, 0.05], [0.12, 1.15], [0.2, 1], [2.6, 1]], [[0, 1], [1.8, 1], [2.5, 0]], 0);
        setRestValue(ice, Values.SelfIllumColor, [0.7, 0.88, 1]);
        make.stream("splinters", SPARK, sparks(ICE, 5), [700, 0, 0.1], 0.6);
        make.stream("mist", SMOKE, mist([0.6, 0.85, 1], 260), [22, 0, 1], 0.4);
        make.light(ICE, [[0, 0], [0.08, 8], [1.2, 5], [2.2, 0]], [[0, 0], [0.08, 1.6], [1.2, 0.8], [2.2, 0]]);
      }),
      ready("Lightning Strike", "A bolt from above, with a flash where it hits", 1.2, (make) => {
        make.bolt("bolt", BOLT, [[0, 0.5], [0.1, 0.3], [0.18, 0.05], [0.22, 0.45], [0.42, 0.2], [0.5, 0]], [0, 0, 7], 0.1);
        make.glow("hit", BOLT, [[0, 0.5], [0.05, 4], [0.18, 1.5], [0.24, 3.5], [0.55, 0.2]], [[0, 1], [0.24, 0.9], [0.55, 0]], 0.3);
        make.stream("sparks", SPARK, { ...sparks(BOLT, 5), LifeExp: 0.55 }, [450, 0, 0.1], 0.2);
        make.light(BOLT, [[0, 12], [0.14, 6], [0.22, 12], [0.6, 0]], [[0, 3], [0.14, 1], [0.22, 2.5], [0.6, 0]]);
      }),
    ],
  },
  {
    name: "Swirl",
    layers: [
      ready("Swirl", "Glowing trails that wind up and in", 2.4, (make) => make.comets(4, [1, 0.75, 0.4], [0, 1.8], { radius: 1.9, endRadius: 0.1, turns: 1.4, rise: 2.2, pace: "faster" }, 0.1)),
      ready("Orbit", "Trails that go round someone", 2.8, (make) => make.comets(3, [0.45, 0.8, 1], [0, 2.2], { radius: 0.9, endRadius: 0.9, turns: 2, rise: 0.5, pace: "even" }, 0.8)),
      ready("Coil", "Ribbons of light that wind up round someone", 3, (make) => {
        for (const [i, [begin, from, wide]] of ([[0, 0.78, 0.5], [2.1, 0.88, 0.42], [4.2, 0.7, 0.36]] as const).entries()) {
          const band = make.shape("band", { ...coil({ from, to: from - 0.35, tall: 1.9, turns: 1.5 + i * 0.35, wide, begin }), texture: "fx_frgribbon" }, [[0, 1]], [[0, 0], [i * 0.1, 0], [0.35 + i * 0.1, 1], [2.4, 0.9], [2.9, 0]], 0);
          make.flow(band, 0.8 + i * 0.25);
          make.spin(band, 95 + i * 28);
        }
      }, ["fx_frgribbon"]),
      ready("Vortex", "A column of smoke that turns", 3.2, (make) => {
        for (const [i, [radius, height]] of ([[1.3, 0.2], [0.9, 0.9], [0.6, 1.7]] as const).entries()) {
          const way = make.point("turning");
          for (const side of [-1, 1]) {
            const puff = make.stream("smoke", { ...SMOKE, spaceType: 1, nFlags: LEFT_BEHIND | Flags.RANDOM }, { ...smoke([0.5, 0.5, 0.55], 1, [0.7, 1.5], 0.3), Velocity: 0.9, RandomVelocity: 0.9, Spread: 0.9, XSize: 50, YSize: 50 }, [34, 0, 2.2], height, way);
            make.at(puff, radius * side, 0, height);
          }
          make.spin(way, 420 + i * 90);
        }
      }),
      ready("Gather", "Sparks are drawn to one point, which begins to glow", 2.2, (make) => {
        const drawn = make.stream("drawn", { ...SPARK, textureResRef: "fx_dot01", nFlags: Flags.P2P },
          { LifeExp: 1.1, Velocity: 0, RandomVelocity: 0, Spread: 0, Gravity: 14, Drag: 0.4, Threshold: 0.1, XSize: 340, YSize: 340, BlurLength: 10, SizeStart: 0.03, SizeMid: 0.09, SizeEnd: 0.04, PercentMid: 0.5, AlphaMid: 1, AlphaEnd: 1, ColorStart: [1, 1, 1], ColorMid: [0.75, 0.6, 1], ColorEnd: [0.75, 0.6, 1] }, [260, 0, 1.4], CHEST);
        make.end(drawn, 0, 0, 0);
        make.glow("held", [0.75, 0.6, 1], [[0, 0.1], [1.2, 1.3], [1.7, 1.6], [2.1, 0.1]], [[0, 0], [0.4, 0.5], [1.7, 1], [2.1, 0]]);
      }),
    ],
  },
  {
    name: "Around Someone",
    layers: [
      ready("Aura", "A soft glow, with sparks that rise", 2.8, (make) => {
        make.glow("glow", [0.45, 0.65, 1], [[0, 2], [0.6, 4.4], [1.2, 3.8], [1.8, 4.4], [2.4, 2]], [[0, 0], [0.5, 0.8], [1.8, 0.8], [2.4, 0]], 1);
        make.stream("motes", {}, { ...motes([0.45, 0.65, 1], 130, 1.3), SizeMid: 0.16 }, [90, 0, 1.6], 0.1);
      }),
      ready("Shield", "A shell around someone, with a flash as it begins", 2.6, (make) => {
        const shell = make.shape("shell", { ...ball(1.25), texture: "fx_tex_13" }, [[0, 0.3], [0.15, 1.08], [0.25, 1], [2.5, 1]], [[0, 0], [0.1, 0.7], [0.5, 0.45], [2, 0.45], [2.5, 0]], 1);
        setRestValue(shell, Values.SelfIllumColor, [0.3, 0.6, 1]);
        make.spin(shell, 40);
        make.glow("flash", ICE, [[0, 0.5], [0.1, 4], [0.4, 0.3]], [[0, 1], [0.4, 0]], 1);
      }),
      ready("Fire", "Flames with embers and smoke, and the light they give", 3, (make) => {
        make.stream("flames", { textureResRef: "fx_explode_01", gridX: 4, gridY: 4, nFlags: PLAIN },
          { LifeExp: 0.7, FPS: 20, FrameStart: 0, FrameEnd: 13, Velocity: 1.6, RandomVelocity: 0.5, Spread: 0.25, XSize: 60, YSize: 60, SizeStart: 1.5, SizeMid: 1.4, SizeEnd: 0.5, PercentMid: 0.4, AlphaStart: 0.5, AlphaMid: 1, AlphaEnd: 0, ColorStart: [1, 0.9, 0.6], ColorMid: [1, 0.6, 0.25], ColorEnd: [0.8, 0.2, 0.05] }, [45, 0, 2], 0.4);
        make.stream("embers", {}, motes(FIRE, 90, 1.8), [30, 0, 2], 0.5);
        make.stream("smoke", SMOKE, { ...smoke([0.16, 0.15, 0.15], 1.1, [0.6, 1.5], 0.35), Velocity: 1.5, Spread: 0.3 }, [10, 0.2, 1.9], 1.4);
        make.light(FIRE, [[0, 0], [0.2, 7], [0.5, 6], [0.8, 7.5], [1.2, 6], [1.5, 7.5], [2, 6.5], [2.5, 0]], [[0, 0], [0.2, 1.4], [2, 1.3], [2.5, 0]], 1);
      }),
      ready("Strings", "Threads of light from above, as if someone hung from them", 3, (make) => {
        for (const [i, [x, y, z]] of ([[-0.42, 0.05, 1.05], [0.42, 0.05, 1.05], [-0.16, 0, 1.6], [0.17, 0, 1.58], [0, -0.06, 1.85]] as const).entries()) {
          const at = i * 0.06;
          const thread = make.shape("thread", { ...string([x, y, z], [x * 1.3, y * 4, 2.6], 0.075), texture: "fx_frgribbon" }, [[0, 1]], [[0, 0], [at, 0], [at + 0.12, 1], [2.85, 1], [2.9, 0]], 0);
          make.flow(thread, -0.9);
        }
      }, ["fx_frgribbon"]),
      ready("Ghosts", "Faces that rise and fade", 3.6, (make) => {
        make.stream("ghosts", { textureResRef: "fx_frgghost", gridX: 2, gridY: 2, nFlags: PLAIN | Flags.RANDOM },
          { LifeExp: 1.6, Velocity: 0.8, RandomVelocity: 0.35, Spread: 0.3, Mass: -0.01, XSize: 260, YSize: 260, PercentMid: 0.35, FrameStart: 0, FrameEnd: 3, FPS: 0, SizeStart: 0.4, SizeMid: 0.9, SizeEnd: 1.3, AlphaStart: 0, AlphaMid: 0.95, AlphaEnd: 0, ColorStart: [1, 1, 1], ColorMid: [1, 1, 1], ColorEnd: [0.5, 0.7, 0.8] }, [6, 0, 1.9], 0.5);
      }, ["fx_frgghost"]),
      ready("Mist", "Hangs low over the floor and drifts up in the middle", 3.6, (make) => {
        make.stream("low", SMOKE, mist([0.65, 0.75, 0.8], 320), [18, 0, 1.8], 0.3);
        make.stream("rising", SMOKE, { ...smoke([0.7, 0.8, 0.85], 1.5, [0.5, 1.4], 0.25), Velocity: 1, Spread: 0.3 }, [10, 0, 1.8], 0.2);
      }),
      ready("Sparkle", "A column of small stars", 2.6, (make) => {
        make.stream("stars", { textureResRef: "fx_star", gridX: 2, gridY: 2, nFlags: PLAIN | Flags.RANDOM },
          { ...motes([0.7, 0.85, 1], 130, 0.9), FPS: 8, FrameStart: 0, FrameEnd: 3, Velocity: 1.3, SizeStart: 0.08, SizeMid: 0.34, SizeEnd: 0.03 }, [110, 0, 1.4], 0.2);
      }),
    ],
  },
  {
    name: "Shape",
    layers: [
      ready("Sigil", "A picture that turns on the floor, with embers over it", 3.2, (make) => {
        const disc = make.shape("disc", { ...FLAT, texture: "fx_eclsigil" }, [[0, 1.3], [0.3, 1.75], [3, 1.75]], [[0, 0], [0.3, 0.9], [2.3, 0.8], [3, 0]], 0.05);
        make.spin(disc, 30);
        make.stream("embers", {}, motes(FIRE, 280, 0.8), [45, 0.1, 1.9], 0.05);
      }, ["fx_eclsigil"]),
      ready("Rune Circle", "A circle of signs that turns, with a smaller one against it", 3.2, (make) => {
        const keys = (bright: number): Key[] => [[0, 0], [0.35, bright], [2.4, bright * 0.9], [3.1, 0]];
        const outer = make.shape("circle", { ...FLAT_BOTH, texture: "fx_frgrune" }, [[0, 1], [0.4, 1.9], [3.1, 1.9]], keys(0.95), 0.05);
        make.spin(outer, 20);
        const inner = make.shape("circle_within", { ...FLAT_BOTH, texture: "fx_frgrune" }, [[0, 0.5], [0.5, 0.85], [3.1, 0.85]], keys(0.7), 0.09);
        make.spin(inner, -40);
      }, ["fx_frgrune"]),
      ready("Light Stalks", "Lights that stand in a ring", 3.2, (make) => {
        const ring = make.shape("stalks", { ...stalks(12, 1.9), texture: "fx_frgstalk" }, [[0, 1]], [[0, 0], [0.35, 1], [1, 0.65], [1.6, 1], [2.3, 0.7], [3.1, 0]], 0);
        make.spin(ring, 14);
      }, ["fx_frgstalk"]),
      ready("Pillar", "A beam that shoots up, with sparks around it", 2, (make) => {
        make.shape("beam", { ...sheets(3, 0.8, 6.2), texture: "fx_eclbeam" }, [[0, 1]], [[0, 0], [0.08, 0.95], [0.6, 0.7], [1.3, 0]], 0);
        make.stream("sparks", {}, { ...motes(FIRE, 110, 4), LifeExp: 0.8 }, [90, 0, 0.9], 0.1);
        make.glow("foot", FIRE, [[0, 0.5], [0.1, 3], [0.7, 2], [1.3, 0.3]], [[0, 1], [0.7, 0.7], [1.3, 0]], 0.2);
      }, ["fx_eclbeam"]),
    ],
  },
  {
    name: "From One to Another",
    layers: [
      ready("Arc", "Lightning that jumps forward", 1.6, (make) => {
        make.bolt("arc", BOLT, [[0, 0.2], [0.3, 0.32], [0.9, 0.2], [1.2, 0]], [0, 5, 0], CHEST);
        make.glow("held", BOLT, [[0, 0.5], [0.1, 1.3], [0.9, 1.1], [1.2, 0.1]], [[0, 1], [0.9, 0.9], [1.2, 0]]);
      }),
      ready("Ray", "A straight beam going forward", 1.6, (make) => {
        make.bolt("ray", [1, 0.35, 0.25], [[0, 0.05], [0.12, 0.16], [0.9, 0.12], [1.2, 0]], [0, 6, 0], CHEST, { picture: "fx_white", isStraight: true });
        make.bolt("core", [1, 0.9, 0.85], [[0, 0.02], [0.12, 0.06], [0.9, 0.04], [1.2, 0]], [0, 6, 0], CHEST, { picture: "fx_white", isStraight: true });
        make.glow("held", [1, 0.4, 0.3], [[0, 0.3], [0.12, 1.4], [0.9, 1.1], [1.2, 0.1]], [[0, 1], [0.9, 0.9], [1.2, 0]]);
      }),
      ready("Spray", "A jet of cold breath going forward", 2.2, (make) => {
        const way = make.point("forward", 0, 0, CHEST);
        KotOR.setNodeRestOrientation(way, { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
        make.stream("breath", { ...SMOKE, blendMode: "Lighten" }, { ...smoke([0.5, 0.78, 1], 0.75, [0.25, 1.5], 0.35), AlphaStart: 0.6, Velocity: 6, RandomVelocity: 1, Spread: 0.25, Mass: 0, XSize: 8, YSize: 8 }, [55, 0, 1.3], 0, way);
        make.stream("flakes", SPARK, { ...sparks(ICE, 8), Spread: 0.35, Mass: 0.1, LifeExp: 0.6, SizeStart: 0.05, SizeMid: 0.05 }, [70, 0, 1.3], 0, way);
        make.glow("held", ICE, [[0, 0.3], [0.1, 0.9], [1.3, 0.9], [1.5, 0.1]], [[0, 1], [1.3, 0.9], [1.5, 0]]);
      }),
    ],
  },
];
