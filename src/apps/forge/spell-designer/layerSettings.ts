import { Quaternion, Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";
import { JUMP, SHORTEST_SPAN, showsBy, spanOf } from "@apps/forge/spell-designer/curves";
import { seededRandom } from "@apps/forge/helpers/seededRandom";
import type { Rgb } from "@apps/forge/spell-designer/drawPicture";
import { partsIn, pointOf, type Layer, type LayerCame, type LayeredEffect, type LayerSettings, type PartCame } from "@apps/forge/spell-designer/layers";
import { numberIn, putValues, sameValues, scaleFrames, turnOf, valuesOf, withNumber, type Frame, type PartValues, type Tracks } from "@apps/forge/spell-designer/partValues";
import { BEGINS, burstsOf, isLasting, kindOf, type PartKind } from "@apps/forge/spell-designer/parts";
import { typeOfPart, type PieceType } from "@apps/forge/spell-designer/pieceTypes";
import { tintedName } from "@apps/forge/spell-designer/tints";

const { OdysseyModelControllerType: Values } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;

/** How far a setting goes. */
export const SETTING_LIMITS = {
  size: [0.1, 5], amount: [0.05, 5], speed: [0.1, 5], length: [0.1, 5], starts: [0, 20], lasts: [SHORTEST_SPAN, 20], turn: [-180, 180], tilt: [-180, 180], shuffle: [1, 999999],
} as const satisfies Partial<Record<keyof LayerSettings, readonly [number, number]>>;

/** Fewer a second than this is one particle that is kept there, and there is no half of it. */
const FEW = 2;
/** How long a burst takes that is made with a stream. The games set off all bursts of an effect at once, and streams each at their own time. */
const QUICK = 0.1;
/** What burns off at its own pace, however long the rest of a layer lasts. */
const OWN_PACE: readonly PieceType[] = ["flash", "spark", "shell", "debris", "fireball"];
/** What hangs about for longer when a burst of it lasts longer. */
const LINGERS: readonly PieceType[] = ["smoke", "mist"];
const PALE: Rgb = [1, 1, 1];

const beginsIn = (model: Model): KotOR.OdysseyModelAnimation | undefined => model.animations.find(({ name }) => name.toLowerCase() === BEGINS);
/** One that lasts is there for as long as a script says, so it has no times of its own. */
const timedIn = (model: Model): KotOR.OdysseyModelAnimation | undefined => (isLasting(model) ? undefined : beginsIn(model));
const burstTimes = (model: Model): number[] => {
  const begins = beginsIn(model);
  return burstsOf(model).filter(({ animation }) => animation === begins).map(({ time }) => time);
};

/** Keep how a part is now. */
function partAsCame(model: Model, node: Part): PartCame {
  const values = valuesOf(model, node);
  const kind = kindOf(node);
  const type = typeOfPart(model, node);
  const facts = { kind, ...(type && { type }), values };
  const animation = timedIn(model);
  if (!animation) return facts;
  const shows = showsBy(model, animation, node);
  const bursts = kind === "burst" ? burstTimes(model) : undefined;
  const span = bursts ? bursts.length && { from: Math.min(...bursts), to: Math.max(...bursts) } : spanOf(model, animation, node);
  return { ...facts, ...(span && { span: [span.from, span.to] as [number, number] }), ...(shows && { shows }) };
}

export function layerAsCame(model: Model, layer: Layer): LayerCame {
  const point = pointOf(model, layer);
  const parts = partsIn(model, layer).filter((node) => node !== point).map((node) => [node.name.toLowerCase(), partAsCame(model, node)] as const);
  return { parts: Object.fromEntries(parts), length: beginsIn(model)?.length ?? 0 };
}

/** A part of the model with how it came. What it is now may be something else. */
interface PartFacts extends PartCame { node: Part; isTop: boolean }

function factsOf(model: Model, layer: Layer, came: LayerCame): PartFacts[] {
  const point = pointOf(model, layer);
  return partsIn(model, layer).flatMap((node) => {
    const part = came.parts[node.name.toLowerCase()];
    return node !== point && part ? [{ ...part, node, isTop: node.parent === (point ?? model.rootNode) }] : [];
  });
}

const isParticles = (kind: PartKind): boolean => kind === "stream" || kind === "burst" || kind === "single";
/** One sent out in one direction, which is as long as its particles are fast. */
const isJet = ({ kind, type, values }: PartCame): boolean => type === "jet" && kind === "stream" && peakIn(values, Values.Velocity) > 0;
/** The most of a value either way, in whichever keys count. */
const peakIn = ({ rest, changes }: PartValues, type: number): number => {
  const keys = Object.values(changes).flatMap((tracks) => tracks[type] ?? []);
  return Math.max(0, ...(keys.length ? keys : rest[type] ?? []).map((frame) => Math.abs(numberIn(frame))));
};

/** The settings that change something about a layer. */
export function settingsFor(model: Model, layer: Layer): Set<keyof LayerSettings> {
  const facts = factsOf(model, layer, layer.came ?? layerAsCame(model, layer));
  const has = (test: (fact: PartFacts) => boolean): boolean => facts.some(test);
  const found = new Set<keyof LayerSettings>();
  const bright = ({ values }: PartFacts, type: number): boolean => {
    const frames = [values.rest, ...Object.values(values.changes)].flatMap((tracks) => tracks[type] ?? []);
    return !frames.length || frames.some(({ x = 0, y = 0, z = 0 }) => Math.max(x, y, z) > 0);
  };
  if (has(({ kind, type }) => kind !== "end" && kind !== "point" && (type !== "debris" || kind === "shape")) || facts.filter(({ isTop, kind }) => isTop && kind !== "end").length > 1) found.add("size");
  const draws = ({ kind, type }: PartFacts): boolean => !!type && !hasOwnColors(type) && kind !== "light" && kind !== "shape";
  const isTinted = (fact: PartFacts): boolean => !!fact.type && !hasOwnColors(fact.type)
    && (draws(fact) ? bright(fact, Values.ColorStart) || bright(fact, Values.ColorMid) || bright(fact, Values.ColorEnd) : fact.kind === "light" || !!fact.values.picture);
  if (has(isTinted)) found.add("color");
  if (has((fact) => draws(fact) && bright(fact, Values.ColorEnd))) found.add("endColor");
  if (has((fact) => (fact.kind === "stream" || fact.kind === "burst") && peakIn(fact.values, Values.BirthRate) > FEW)) found.add("amount");
  if (has((fact) => fact.kind === "lightning" || (isParticles(fact.kind) && [Values.Velocity, Values.RandomVelocity, Values.Mass, Values.Gravity, Values.ParticleRot, Values.FPS].some((type) => peakIn(fact.values, type) > 0)))) found.add("speed");
  if (has((fact) => fact.kind === "end" || isJet(fact))) found.add("length");
  if (found.has("size") || found.has("amount")) found.add("shuffle");
  // A beam goes to someone. What was saved before its turn was kept can't be turned from how it came.
  if (has(({ kind }) => kind === "shape" || kind === "stream" || kind === "burst") && facts.every(({ kind, isTop, values }) => kind !== "end" && (!isTop || values.turn))) {
    found.add("turn");
    found.add("tilt");
  }
  const shown = facts.filter(({ span }) => span);
  if (shown.length) found.add("starts");
  if (shown.some(stretches)) found.add("lasts");
  return found;
}

/** Whether a part is there for longer when its layer is. */
const stretches = ({ kind, type }: Pick<PartFacts, "kind" | "type">): boolean => (kind === "burst" ? !!type && LINGERS.includes(type) : !type || !OWN_PACE.includes(type));

/** When a layer is there, as it came. */
interface Window { from: number; to: number }
/** How long a particle goes on. Those that never go out have a life below nothing. */
function lifeOf({ rest, changes }: PartValues): number {
  const keys = Object.values(changes).flatMap((tracks) => tracks[Values.LifeExp] ?? []);
  return Math.max(0, ...(keys.length ? keys : rest[Values.LifeExp] ?? []).map(numberIn));
}

/** When a part's own particles are still being sent out, or for a burst that lingers are still there. */
const windowOf = ({ kind, type, span, values }: PartFacts): Window | undefined =>
  span && { from: span[0], to: span[1] + (kind === "burst" && stretches({ kind, type }) ? lifeOf(values) : 0) };

function windowIn(facts: readonly PartFacts[]): Window | undefined {
  const windowsOf = (some: readonly PartFacts[]): Window[] => some.map(windowOf).filter((window) => window !== undefined);
  // What shows says when a layer is there. A point that turns all along does not.
  const shown = windowsOf(facts.filter(({ type }) => type));
  const windows = shown.length ? shown : windowsOf(facts);
  return windows.length ? { from: Math.min(...windows.map(({ from }) => from)), to: Math.max(...windows.map(({ to }) => to)) } : undefined;
}

/** When a layer begins and how long it goes on. Nothing for an effect whose length a script decides. */
export function timesOf(model: Model, layer: Layer): { starts: number; lasts: number } | undefined {
  const came = layer.came ?? (timedIn(model) ? layerAsCame(model, layer) : undefined);
  const window = came && windowIn(factsOf(model, layer, came));
  if (!window) return undefined;
  const { starts = window.from, lasts = window.to - window.from } = layer.settings;
  return { starts, lasts };
}

const mapTracks = (values: PartValues, map: (type: number, frames: Frame[]) => Frame[]): void => {
  for (const tracks of [values.rest, ...Object.values(values.changes)]) for (const key of Object.keys(tracks)) tracks[Number(key)] = map(Number(key), tracks[Number(key)]);
};

/** Have these values be so many times as much, wherever a part has them. */
function scale(values: PartValues, by: Partial<Record<number, number>>): void {
  mapTracks(values, (type, frames) => (by[type] === undefined || by[type] === 1 ? frames : scaleFrames(frames, by[type])));
}

function resize(values: PartValues, { kind, isTop }: PartFacts, by: number, middle: readonly number[]): void {
  if (kind === "end") return;
  const { place } = values;
  values.place = place.map((value, i) => (isTop ? middle[i] + (value - middle[i]) * by : value * by)) as PartValues["place"];
  // Its keys hold how far it goes from there.
  const sizes: Record<number, number> = { [Values.Position]: by };
  if (kind === "shape") {
    values.rest[Values.Scale] ??= [{ time: 0, value: 1 }];
    sizes[Values.Scale] = by;
  } else if (kind === "light") sizes[Values.Radius] = by;
  else if (isParticles(kind) || kind === "lightning") {
    for (const type of [
      Values.SizeStart, Values.SizeMid, Values.SizeEnd, Values.SizeStart_Y, Values.SizeMid_Y, Values.SizeEnd_Y, Values.XSize, Values.YSize, Values.TargetSize,
      // It goes as far for its size as it did.
      ...(kind === "lightning" ? [Values.LightningRadius, Values.ControlPTRadius] : [Values.Velocity, Values.RandomVelocity, Values.Mass, Values.Gravity, Values.Threshold]),
    ]) sizes[type] = by;
  }
  scale(values, sizes);
}

/** Have particles do the same in less time or in more: they get as far, and look as they did on the way. */
function hurry(values: PartValues, { kind }: PartFacts, by: number, span: PartCame["span"]): void {
  if (kind === "lightning") return scale(values, { [Values.LightningDelay]: 1 / by, [Values.ControlPTDelay]: 1 / by });
  if (!isParticles(kind)) return;
  const life = lifeOf(values);
  const faster = [Values.Velocity, Values.RandomVelocity, Values.ParticleRot, Values.FPS];
  // A stream that goes on for longer than one of its particles has to send out more of them to look as full.
  if (kind === "stream" && life > 0 && (!span || span[1] - span[0] >= life)) faster.push(Values.BirthRate, Values.RandomBirthRate);
  scale(values, {
    ...Object.fromEntries(faster.map((type) => [type, by])),
    [Values.Mass]: by * by, [Values.Gravity]: by * by, [Values.BlurLength]: 1 / by, [Values.CombineTime]: 1 / by,
    // Particles that never go out have a life below nothing.
    ...(life > 0 && kind !== "single" && { [Values.LifeExp]: 1 / by }),
  });
  if (peakIn(values, Values.Gravity) > 0) mapTracks(values, (type, frames) => (type === Values.Drag ? frames.map((frame) => withNumber(frame, Math.max(0, numberIn(frame)) ** by)) : frames));
}

const UP = new Vector3(0, 0, 1);
const SIDEWAYS = new Vector3(1, 0, 0);

/** Turn a layer's parts round its middle, with all they do on the way. */
function turnParts(parts: readonly { fact: PartFacts; values: PartValues }[], turn: Quaternion, [x, y, z]: readonly number[]): void {
  const turned = (from: { x?: number; y?: number; z?: number }): { x: number; y: number; z: number } => {
    const next = new Vector3(from.x ?? 0, from.y ?? 0, from.z ?? 0).applyQuaternion(turn);
    return { x: next.x, y: next.y, z: next.z };
  };
  for (const { fact: { kind, isTop }, values } of parts) {
    // What hangs on something turns with it.
    if (!isTop || kind === "end") continue;
    const [px, py, pz] = values.place;
    const place = turned({ x: px - x, y: py - y, z: pz - z });
    values.place = [place.x + x, place.y + y, place.z + z];
    if (values.turn) values.turn = turn.clone().multiply(new Quaternion(...values.turn)).toArray() as typeof values.turn;
    mapTracks(values, (type, frames) => {
      if (type === Values.Orientation) {
        return frames.map((frame) => {
          const next = turn.clone().multiply(new Quaternion(frame.x ?? 0, frame.y ?? 0, frame.z ?? 0, frame.w ?? 1));
          return { ...frame, x: next.x, y: next.y, z: next.z, w: next.w };
        });
      }
      if (type !== Values.Position) return frames;
      return frames.map((frame) => ({ ...frame, ...turned(frame), ...(frame.isBezier && { a: turned(frame.a ?? {}), b: turned(frame.b ?? {}), c: turned(frame.c ?? {}) }) }));
    });
  }
}

/** Turn a layer's parts round its middle, all by as much, and have each be a little larger or smaller, fuller or faster. */
function shuffleParts(parts: readonly { fact: PartFacts; values: PartValues }[], seed: number, middle: readonly number[]): void {
  const random = seededRandom(seed);
  const turn = new Quaternion().setFromAxisAngle(UP, random() * Math.PI * 2);
  const about = (most: number): number => 1 + (random() * 2 - 1) * most;
  for (const { fact: { kind }, values } of parts) {
    const [size, amount, speed] = [about(0.2), about(0.25), about(0.15)];
    if (isParticles(kind)) {
      scale(values, {
        [Values.SizeStart]: size, [Values.SizeMid]: size, [Values.SizeEnd]: size, [Values.Velocity]: speed, [Values.RandomVelocity]: speed,
        ...(peakIn(values, Values.BirthRate) > FEW && { [Values.BirthRate]: amount }),
      });
    } else if (kind === "shape") {
      values.rest[Values.Scale] ??= [{ time: 0, value: 1 }];
      scale(values, { [Values.Scale]: about(0.08) });
    }
  }
  turnParts(parts, turn, middle);
}

/** A picture, and the color a copy of it is drawn in. */
export interface PictureTint { picture: string; color: Rgb }

const hasOwnColors = (type: PieceType | undefined): boolean => type === "bend" || type === "debris";

/** The copy a part draws with in these colors, if it needs one. */
function tintOf({ kind, type, values: { picture } }: PartCame, { color, endColor, colored = [] }: LayerSettings): PictureTint | undefined {
  if (!picture || !type || hasOwnColors(type) || kind === "light") return undefined;
  // A shape only shows the colors of its picture.
  if (kind === "shape") return color && { picture, color };
  // Over a picture with a color of its own, another one only makes it darker.
  return (color || endColor) && colored.includes(picture.toLowerCase()) ? { picture, color: PALE } : undefined;
}

/** The copies of pictures a layer needs with these settings. */
export const tintsOf = ({ parts }: LayerCame, settings: LayerSettings): PictureTint[] =>
  Object.values(parts).map((part) => tintOf(part, settings)).filter((tint) => tint !== undefined);

/** The colors a layer came with, for one that has any but those of its pictures. */
export function colorsOf({ parts }: LayerCame): Pick<LayerSettings, "color" | "endColor"> {
  const most = ({ rest, changes }: PartValues, type: number): Rgb | undefined => {
    const colors = [rest, ...Object.values(changes)].flatMap((tracks) => tracks[type] ?? []).map(({ x = 0, y = 0, z = 0 }): Rgb => [x, y, z]);
    const color = colors.find((each) => Math.max(...each) > 0);
    const bright = color && Math.max(...color);
    return color && bright ? [color[0] / bright, color[1] / bright, color[2] / bright] : undefined;
  };
  const all = Object.values(parts).filter(({ type }) => type && !hasOwnColors(type));
  const particles = all.find(({ kind }) => kind !== "shape" && kind !== "light");
  if (particles) return { color: most(particles.values, Values.ColorStart), endColor: most(particles.values, Values.ColorEnd) };
  const light = all.find(({ kind }) => kind === "light");
  return { color: light && most(light.values, Values.Color) };
}

/** The pictures of a layer's particles, which are as they are or in a color. */
export const particlePictures = ({ parts }: LayerCame): string[] =>
  [...new Set(Object.values(parts).filter(({ kind, type, values }) => values.picture && type && !hasOwnColors(type) && kind !== "shape" && kind !== "light").map(({ values }) => values.picture!.toLowerCase()))];

function recolor(values: PartValues, fact: PartFacts, settings: LayerSettings): void {
  const { kind, type } = fact;
  const { color, endColor = color } = settings;
  const tint = tintOf(fact, settings);
  if (tint) values.picture = tintedName(tint.picture, tint.color);
  if (!endColor || !type || hasOwnColors(type) || kind === "shape") return;
  // As bright as it was there, in another color.
  const paint = (type: number, [r, g, b]: Rgb): void => {
    values.rest[type] ??= [{ time: 0, x: 1, y: 1, z: 1 }];
    mapTracks(values, (each, frames) => (each !== type ? frames : frames.map(({ time, x = 0, y = 0, z = 0, isBezier }) => {
      const bright = Math.max(x, y, z);
      const next = { x: r * bright, y: g * bright, z: b * bright };
      const flat = { x: 0, y: 0, z: 0 };
      return { time, ...next, ...(isBezier && { isBezier, a: next, b: flat, c: { ...flat } }) };
    })));
  };
  if (kind === "light") return color && paint(Values.Color, color);
  if (color) {
    paint(Values.ColorStart, color);
    const middle = (i: 0 | 1 | 2): number => (color[i] + endColor[i]) / 2;
    paint(Values.ColorMid, [middle(0), middle(1), middle(2)]);
  }
  paint(Values.ColorEnd, endColor);
}

const valueAt = (frames: readonly Frame[], time: number): number => {
  const next = frames.findIndex((frame) => frame.time > time);
  if (next < 0) return numberIn(frames[frames.length - 1]);
  if (next === 0) return numberIn(frames[0]);
  const [a, b] = [frames[next - 1], frames[next]];
  return numberIn(a) + ((numberIn(b) - numberIn(a)) * (time - a.time)) / (b.time - a.time);
};

/** Take a part to other times: all it does moves along, and it shows only from `since` until `until`. */
function retime(tracks: Tracks, rest: Tracks, { shows }: PartFacts, [from, to]: readonly [number, number], [since, until]: readonly [number, number], length: number): void {
  const stretch = (time: number, a: number, b: number, c: number, d: number): number => (b > a ? c + ((time - a) / (b - a)) * (d - c) : d);
  const moved = (time: number): number => {
    if (time < from) return stretch(time, 0, from, 0, since);
    if (time <= to) return stretch(time, from, to, since, until);
    return until + time - to;
  };
  for (const key of Object.keys(tracks)) {
    const type = Number(key);
    const all = tracks[type].map((frame) => ({ ...frame, time: moved(frame.time) }));
    const kept = all.filter(({ time }) => time <= length);
    // Turns and places are held where the cut is, which comes after the part has gone.
    if (kept.length < all.length) kept.push({ ...(shows?.types.includes(type) ? withNumber(all[kept.length], valueAt(all, length)) : all[kept.length]), time: length });
    tracks[type] = kept;
  }
  for (const type of shows?.types ?? []) {
    const atRest = rest[type]?.length ? numberIn(rest[type][0]) : shows!.otherwise;
    let frames = tracks[type];
    if (!frames) {
      if (atRest <= 0 || (since <= 0 && until >= length)) continue;
      frames = [{ time: 0, value: atRest }];
    }
    if (since > 0 && numberIn(frames[0]) > 0) {
      const [first, ...others] = frames;
      frames = [withNumber({ ...first, time: since }, 0), { ...first, time: Math.max(first.time, since + JUMP) }, ...others.filter(({ time }) => time > since + JUMP)];
      frames.unshift(withNumber({ ...first, time: 0 }, 0));
    }
    const last = frames[frames.length - 1];
    if (until < length && numberIn(last) > 0) {
      const off = Math.max(until - JUMP, since + JUMP);
      const end = withNumber(last, numberIn(last));
      frames = [...frames.filter(({ time }) => time < off), { ...end, time: off }, withNumber({ ...last, time: Math.max(until, off + JUMP) }, 0)];
    }
    tracks[type] = frames;
  }
}

/** Have a stream do what a burst did, at times of its own. */
function burstByStream(values: PartValues, times: readonly number[], length: number): void {
  const count = peakIn(values, Values.BirthRate);
  const keys: [number, number][] = [[0, 0]];
  // Many effects set theirs off a few times at one moment, which is one burst.
  const moments = [...new Set(times)].sort((a, b) => a - b).filter((time, i, all) => i === 0 || time - all[i - 1] > 3 * JUMP);
  moments.forEach((time, i) => {
    const takes = Math.min(QUICK, (moments[i + 1] ?? Infinity) - time);
    const many = count / (takes - JUMP);
    keys.push([time, 0], [time + JUMP, many], [time + takes - JUMP, many], [time + takes, 0]);
  });
  values.updateMode = "Fountain";
  values.rest[Values.BirthRate] = [{ time: 0, value: 0 }];
  (values.changes[BEGINS] ??= {})[Values.BirthRate] = keys.filter(([time], i) => time <= length && (i === 0 || time > 0)).map(([time, value]) => ({ time, value }));
}

/** Have a part that bursts do so at times of its own, and not when the rest of the effect does. */
export function burstAt(model: Model, node: Part, times: readonly number[]): void {
  const values = valuesOf(model, node);
  burstByStream(values, times, beginsIn(model)?.length ?? 0);
  putValues(model, node, values);
}

interface Built { parts: Map<Part, PartValues>; length: number }

/** What every part has to be for the effect to be as its settings say. Changes nothing. */
function build(model: Model, effect: LayeredEffect): Built {
  const all = effect.layers.map((layer) => {
    const came = layer.came!;
    const facts = factsOf(model, layer, came);
    return { settings: layer.settings, came, facts, window: windowIn(facts) };
  });
  const wasLength = effect.came!.length;
  const bursts = effect.came!.bursts;

  // Where each part goes, and with that how long the effect has to be.
  const times = new Map<Part, { was: readonly [number, number]; now: readonly [number, number] }>();
  const lives = new Map<Part, number>();
  let length = wasLength;
  for (const { settings, came, facts, window } of all) {
    if (!window) continue;
    const { starts = window.from, lasts = window.to - window.from } = settings;
    const longer = window.to > window.from ? lasts / (window.to - window.from) : 1;
    const placed = (time: number): number => (longer === 1 && starts === window.from ? time : starts + (time - window.from) * longer);
    for (const fact of facts) {
      const { span } = fact;
      const does = stretches(fact);
      const was = span ?? [window.from, window.to] as const;
      const since = placed(was[0]);
      const until = fact.kind !== "burst" && does ? placed(was[1]) : since === was[0] ? was[1] : since + was[1] - was[0];
      const now = [since, until] as const;
      times.set(fact.node, { was, now });
      const lingers = fact.kind === "burst" && does ? longer : 1;
      lives.set(fact.node, lingers);
      const life = isParticles(fact.kind) ? (lifeOf(fact.values) / (settings.speed ?? 1)) * lingers : 0;
      // What was cut short as it came may be cut short as soon.
      if (fact.type && span) length = Math.max(length, now[1] + (lingers === 1 ? Math.min(life, Math.max(0, came.length - span[1])) : life));
    }
  }

  const parts = new Map<Part, PartValues>();
  for (const { settings, came, facts } of all) {
    const tops = facts.filter(({ isTop, kind }) => isTop && kind !== "end").map(({ values }) => values.place);
    // It grows up from where it stands, and to all sides.
    const middle = [0, 1].map((i) => tops.reduce((sum, place) => sum + place[i], 0) / (tops.length || 1)).concat(Math.min(...(tops.length ? tops.map(([, , z]) => z) : [0])));
    const { size = 1, amount = 1, speed = 1, length: reach = 1, turn = 0, tilt = 0 } = settings;
    const all = facts.map((fact) => ({ fact, values: structuredClone(fact.values) }));
    if (settings.shuffle) shuffleParts(all, settings.shuffle, middle);
    if (turn || tilt) {
      const over = new Quaternion().setFromAxisAngle(SIDEWAYS, (-tilt * Math.PI) / 180);
      turnParts(all, new Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 180).multiply(over), middle);
    }
    for (const { fact, values } of all) {
      if (amount !== 1 && (fact.kind === "stream" || fact.kind === "burst") && peakIn(values, Values.BirthRate) > FEW) scale(values, { [Values.BirthRate]: amount, [Values.RandomBirthRate]: amount });
      if (size !== 1) resize(values, fact, size, middle);
      if (speed !== 1) hurry(values, fact, speed, fact.span);
      if (reach !== 1 && fact.kind === "end") values.place = values.place.map((value) => value * reach) as PartValues["place"];
      if (reach !== 1 && isJet(fact)) scale(values, { [Values.Velocity]: reach, [Values.RandomVelocity]: reach });
      recolor(values, fact, settings);
      const when = times.get(fact.node);
      if (when) {
        const longer = lives.get(fact.node)!;
        if (longer !== 1) scale(values, { [Values.LifeExp]: longer });
        const isMoved = when.was.some((time, i) => time !== when.now[i]);
        if (fact.kind === "burst" && isMoved) burstByStream(values, bursts.map((time) => time + when.now[0] - when.was[0]), length);
        else if (fact.kind !== "burst" && (isMoved || length !== came.length)) {
          const tracks = { ...values.changes[BEGINS] };
          retime(tracks, values.rest, fact, when.was, when.now, length);
          if (Object.keys(tracks).length) values.changes[BEGINS] = tracks;
        }
      }
      parts.set(fact.node, values);
    }
  }
  return { parts, length };
}

const isPlain = ({ settings }: Layer): boolean => !Object.values(settings).some((value) => value !== undefined);

/** Have the model be as the settings of its layers say, from how its parts came. */
export function applySettings(model: Model, effect: LayeredEffect): void {
  const begins = beginsIn(model);
  if (!effect.came) {
    if (effect.layers.every(isPlain)) return;
    effect.came = { length: begins?.length ?? 0, bursts: burstTimes(model) };
  }
  for (const layer of effect.layers) {
    layer.came ??= layerAsCame(model, layer);
    // No setting had turned anything when these were not kept.
    for (const { node, values } of factsOf(model, layer, layer.came)) values.turn ??= turnOf(node);
  }
  const { parts, length } = build(model, effect);
  if (begins && timedIn(model)) begins.length = length;
  for (const [node, values] of parts) putValues(model, node, values);
  // As it came again, so there is nothing to work out from it.
  if (length === effect.came.length && effect.layers.every(isPlain)) {
    delete effect.came;
    for (const layer of effect.layers) delete layer.came;
  }
}

/** Have an effect that plays once be this long, or as long as its layers need when that is longer. */
export function changeLength(model: Model, effect: LayeredEffect, seconds: number): void {
  for (const layer of effect.layers) layer.came ??= layerAsCame(model, layer);
  effect.came = { length: seconds, bursts: effect.came?.bursts ?? burstTimes(model) };
  applySettings(model, effect);
}

/** When the last of a layer is gone, in an effect that plays once. */
export function goneAt(model: Model, layer: Layer): number {
  const animation = timedIn(model);
  if (!animation) return 0;
  const ends = partsIn(model, layer).map((node) => {
    const kind = kindOf(node);
    const to = kind === "burst" ? Math.max(0, ...burstTimes(model)) : spanOf(model, animation, node)?.to ?? 0;
    // A point shows nothing itself.
    if (kind === "point" || kind === "end") return 0;
    if (!isParticles(kind)) return to;
    const values = valuesOf(model, node);
    // With a life below 0 they stay until the effect is over.
    return to + ((values.rest[Values.LifeExp] ?? []).some((frame) => numberIn(frame) < 0) ? Infinity : lifeOf(values));
  });
  return Math.min(animation.length, Math.max(0, ...ends));
}

/** How long something of a layer is still to be seen after it has stopped sending any out. */
export function fadeOf(model: Model, layer: Layer): number {
  const times = timesOf(model, layer);
  return times ? Math.max(0, goneAt(model, layer) - times.starts - times.lasts) : 0;
}

/** Change a layer's settings. One that is undefined is as the layer came again. */
export function changeSettings(model: Model, effect: LayeredEffect, layer: Layer, settings: Partial<LayerSettings>): void {
  const next: LayerSettings = { ...layer.settings, ...settings };
  for (const [key, [least, most]] of Object.entries(SETTING_LIMITS) as [keyof typeof SETTING_LIMITS, readonly [number, number]][]) {
    if (next[key] !== undefined) next[key] = Math.min(most, Math.max(least, next[key]));
  }
  for (const key of ["size", "amount", "speed", "length"] as const) if (next[key] === 1) delete next[key];
  if (!next.color && !next.endColor) delete next.colored;
  for (const key of Object.keys(next) as (keyof LayerSettings)[]) if (next[key] === undefined) delete next[key];
  layer.settings = next;
  applySettings(model, effect);
}

/**
 * Take up what was changed about the parts themselves, here or by another program. A layer whose parts are not as its
 * settings left them is from now on as it is, and its settings begin anew. Returns the names of those layers.
 */
export function takeUpChanges(model: Model, effect: LayeredEffect): string[] {
  if (!effect.came) return [];
  const begins = beginsIn(model);
  const bursts = burstTimes(model);
  const hasCame = effect.layers.every(({ came }) => came);
  const { parts, length } = hasCame ? build(model, effect) : { parts: new Map<Part, PartValues>(), length: -1 };
  // The times of every layer are measured by these.
  const isRetimed = (!!begins && !!timedIn(model) && Math.abs(begins.length - length) > 1e-4) || bursts.length !== effect.came.bursts.length || bursts.some((time, i) => Math.abs(time - effect.came!.bursts[i]) > 1e-4);
  const changed = effect.layers.filter((layer) => {
    if (isRetimed || !layer.came) return true;
    const point = pointOf(model, layer);
    const nodes = partsIn(model, layer).filter((node) => node !== point);
    return nodes.length !== Object.keys(layer.came.parts).length || nodes.some((node) => {
      const values = parts.get(node);
      return !values || !sameValues(values, valuesOf(model, node));
    });
  });
  if (isRetimed) effect.came = { length: begins?.length ?? 0, bursts };
  for (const layer of changed) {
    layer.settings = {};
    layer.came = layerAsCame(model, layer);
  }
  if (length === effect.came.length && effect.layers.every(isPlain)) {
    delete effect.came;
    for (const layer of effect.layers) delete layer.came;
  }
  return changed.map(({ name }) => name);
}


