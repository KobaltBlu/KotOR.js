import * as KotOR from "@apps/forge/KotOR";
import { BEGINS, isLasting, keysIn, kindOf, readValue, setKeyValues, setRestValue, type PartKey } from "@apps/forge/spell-designer/parts";

const { OdysseyModelControllerType: Values } = KotOR;
type Animation = KotOR.OdysseyModelAnimation;
type Part = KotOR.OdysseyModelNode;

/** A key as it should be. One without a frame is new. */
export type CurveKey = Pick<PartKey, "time" | "values"> & Partial<Pick<PartKey, "frame">>;

/** Between something being off and on, in seconds. The games have no jumps, only very steep slopes. */
export const JUMP = 0.01;
/** The least a part can be there for. */
export const SHORTEST_SPAN = 0.05;
export const LOOPS = "duration";
const ENDS = "cessation";

/** What a value is at a moment. The first key holds before it, and the last after it. */
export function valueAt(keys: readonly CurveKey[], time: number): number[] {
  const next = keys.findIndex((key) => key.time > time);
  if (next < 0) return [...keys[keys.length - 1].values];
  if (next === 0) return [...keys[0].values];
  const [from, to] = [keys[next - 1], keys[next]];
  const through = (time - from.time) / (to.time - from.time);
  return from.values.map((value, i) => value + (to.values[i] - value) * through);
}

/** Give a part these keys in an animation, in place of those it had. */
export function setKeys(model: KotOR.OdysseyModel, animation: Animation, node: Part, type: number, keys: readonly CurveKey[]): void {
  if (!keys.length) return KotOR.deleteTrack(animation, node.name, type);
  const inAnimation = KotOR.animationNodeFor(model, animation, node.name);
  const controller = inAnimation.controllers.get(type) ?? KotOR.trackController(type, node.nodeType);
  // The keys of a track are all curved or none is.
  const isCurved = !!controller.data?.[0]?.isBezier;
  const flat = () => ({ x: 0, y: 0, z: 0 });
  controller.data = [...keys].sort((a, b) => a.time - b.time).map(({ frame, time, values }) => {
    const key = frame ?? { ...(values.length === 1 ? { value: 0 } : {}), ...(isCurved ? { isBezier: true, a: flat(), b: flat(), c: flat() } : {}) } as KotOR.IOdysseyControllerFrameGeneric;
    key.time = Math.min(animation.length, Math.max(0, time));
    setKeyValues(node, type, key, values);
    return key;
  });
  controller.frameCount = controller.data.length;
  inAnimation.controllers.set(type, controller);
}

/** Have a copy of a part, and those under it, do in every animation what the part does. */
export function copyKeys(model: KotOR.OdysseyModel, from: Part, to: Part): void {
  for (const animation of model.animations) {
    for (const [type, { data }] of animation.nodes.find(({ name }) => name.toLowerCase() === from.name.toLowerCase())?.controllers ?? []) {
      const copy = KotOR.trackController(type, to.nodeType);
      Object.assign(copy, { data: structuredClone(data), frameCount: data.length });
      KotOR.animationNodeFor(model, animation, to.name).controllers.set(type, copy);
    }
  }
  from.children.forEach((child, i) => to.children[i] && copyKeys(model, child, to.children[i]));
}

/** Have a value change in an animation. It begins as it is at rest, with a key at each end to pull on. */
export function startChanging(model: KotOR.OdysseyModel, animation: Animation, node: Part, type: number, otherwise: readonly number[]): void {
  const values = [...readValue(model, node, type).rest ?? otherwise];
  setKeys(model, animation, node, type, [{ time: 0, values }, { time: animation.length, values: [...values] }]);
}

/** Have a value stay the same in every animation: the most it was. */
export function stopChanging(model: KotOR.OdysseyModel, node: Part, type: number): void {
  const size = (values: readonly number[]) => Math.hypot(...values);
  const keys = readValue(model, node, type).changes.flatMap((change) => change.keys);
  const { values } = keys.reduce((most, key) => (size(key.values) > size(most.values) ? key : most));
  for (const animation of model.animations) KotOR.deleteTrack(animation, node.name, type);
  setRestValue(node, type, values);
}

/** When a part is there in an animation. */
export interface PartSpan {
  from: number;
  to: number;
  /** How much of it there is over time, 1 being the most. */
  amounts: { time: number; amount: number }[];
}

/** The values that say whether a part shows, the one that says most first, and what the games take them as when the model has none. */
export function showsBy(model: KotOR.OdysseyModel, animation: Animation, node: Part): { types: number[]; otherwise: number } | undefined {
  switch (kindOf(node)) {
    case "point": case "end": case "other": return undefined;
    case "shape": return { types: [Values.Alpha], otherwise: 1 };
    case "light": return { types: [!keysIn(animation, node, Values.Multiplier).length && keysIn(animation, node, Values.Radius).length ? Values.Radius : Values.Multiplier], otherwise: 1 };
    case "lightning": {
      // The games work out how many points a bolt has. It is off while it has no width.
      const most = (type: number) => Math.max(0, ...(keysIn(animation, node, type).map(({ values }) => values[0])), ...(keysIn(animation, node, type).length ? [] : readValue(model, node, type).rest ?? []));
      const types = [Values.SizeStart, Values.SizeMid, Values.SizeEnd].filter((type) => most(type) > 0).sort((a, b) => most(b) - most(a));
      return { types: types.length ? types : [Values.SizeStart], otherwise: 0 };
    }
    default: return { types: [Values.BirthRate], otherwise: 0 };
  }
}

const tracksOf = (animation: Animation, node: Part) =>
  [...animation.nodes.find(({ name }) => name.toLowerCase() === node.name.toLowerCase())?.controllers.values() ?? []].filter(({ data }) => data?.length);

/** When a part shows, or when it moves for one that shows nothing itself. Nothing when it never does. */
export function spanOf(model: KotOR.OdysseyModel, animation: Animation, node: Part): PartSpan | undefined {
  const shows = showsBy(model, animation, node);
  if (!shows) {
    const times = tracksOf(animation, node).filter(({ data }) => data.length > 1).flatMap(({ data }) => data.map(({ time }) => time));
    return times.length ? { from: Math.min(...times), to: Math.max(...times), amounts: [] } : undefined;
  }
  const [type] = shows.types;
  const keys = keysIn(animation, node, type);
  const { length } = animation;
  if (!keys.length) {
    const amount = readValue(model, node, type).rest?.[0] ?? shows.otherwise;
    return amount > 0 ? { from: 0, to: length, amounts: [{ time: 0, amount: 1 }, { time: length, amount: 1 }] } : undefined;
  }
  const isOn = keys.map(({ values }) => values[0] > 0);
  const [first, last] = [isOn.indexOf(true), isOn.lastIndexOf(true)];
  if (first < 0) return undefined;
  const from = first === 0 ? 0 : keys[first - 1].time;
  const to = last === keys.length - 1 ? length : keys[last + 1].time;
  const most = Math.max(...keys.map(({ values }) => values[0]));
  const times = [...new Set([from, ...keys.map(({ time }) => time).filter((time) => time > from && time < to), to])];
  return { from, to, amounts: times.map((time) => ({ time, amount: Math.max(0, valueAt(keys, time)[0]) / most })) };
}

/** Have a part show from one moment to another. All that changes about it is moved and stretched to match. */
export function moveSpan(model: KotOR.OdysseyModel, animation: Animation, node: Part, from: number, to: number): void {
  const span = spanOf(model, animation, node);
  if (!span) throw new Error(`"${node.name}" shows nothing to move.`);
  const { length } = animation;
  const until = Math.min(length, Math.max(to, SHORTEST_SPAN));
  const since = Math.min(until - SHORTEST_SPAN, Math.max(0, from));
  const stretch = (value: number, [a, b]: number[], [c, d]: number[]) => (b > a ? c + (value - a) / (b - a) * (d - c) : d);
  const moved = (time: number): number => {
    if (time <= span.from) return stretch(time, [0, span.from], [0, since]);
    if (time < span.to) return stretch(time, [span.from, span.to], [since, until]);
    return span.to < length ? stretch(time, [span.to, length], [until, length]) : until;
  };
  for (const track of tracksOf(animation, node)) {
    const times = track.data.map(({ time }) => time);
    for (const key of track.data) key.time = moved(key.time);
    // Of those pushed up against an end only the last counts. Two that were at one moment before are a jump, and stay.
    track.data = track.data.filter((key, i) => !(track.data[i + 1]?.time <= key.time && times[i + 1] > times[i]));
    track.frameCount = track.data.length;
  }

  const shows = showsBy(model, animation, node);
  if (!shows) return;
  const [on, off] = [since + JUMP, until - JUMP];
  for (const type of shows.types) {
    let keys: CurveKey[] = keysIn(animation, node, type);
    if (!keys.length) {
      if (since === 0 && until === length) continue;
      keys = [{ time: 0, values: [...readValue(model, node, type).rest ?? [shows.otherwise]] }];
    }
    if (since > 0 && keys[0].values[0] > 0) {
      const [first, ...rest] = keys;
      keys = first.time <= on ? [{ ...first, time: on }, ...rest] : [{ time: on, values: [...first.values] }, ...keys];
      keys.unshift({ time: since, values: [0] });
    }
    const last = keys[keys.length - 1];
    if (until < length && last.values[0] > 0) {
      if (last.time >= off) keys[keys.length - 1] = { ...last, time: off };
      else keys.push({ time: off, values: [...last.values] });
      keys.push({ time: until, values: [0] });
    }
    setKeys(model, animation, node, type, keys);
  }
}

/**
 * Have all that a part and those under it do in an animation happen later. With `isTogether` they still end when they
 * did, and only begin later. What would come after the end of the animation is cut off there.
 */
export function delay(model: KotOR.OdysseyModel, animation: Animation, node: Part, by: number, isTogether = false): void {
  const parts: Part[] = [];
  const collect = (each: Part): void => { parts.push(each); each.children.forEach(collect); };
  collect(node);
  const ends = Math.max(0, ...parts.flatMap((part) => tracksOf(animation, part)).flatMap(({ data }) => data.map(({ time }) => time)));
  const later = Math.min(by, animation.length - SHORTEST_SPAN);
  const moved = (time: number): number => time + (isTogether && ends > 0 ? Math.min(later, ends) * Math.max(0, 1 - time / ends) : later);
  for (const part of parts) {
    for (const [type] of animation.nodes.find(({ name }) => name.toLowerCase() === part.name.toLowerCase())?.controllers ?? []) {
      const was = keysIn(animation, part, type).map((key) => ({ ...key, time: moved(key.time) }));
      const keys = was.filter(({ time }) => time <= animation.length);
      if (keys.length < was.length) keys.push({ ...was[keys.length], time: animation.length, values: valueAt(was, animation.length) });
      setKeys(model, animation, part, type, keys);
    }
    // One that was always there comes in later too.
    const shows = showsBy(model, animation, part);
    for (const type of shows?.types ?? []) {
      const value = readValue(model, part, type).rest?.[0] ?? shows!.otherwise;
      if (value > 0 && !keysIn(animation, part, type).length) setKeys(model, animation, part, type, [{ time: later, values: [0] }, { time: later + JUMP, values: [value] }]);
    }
  }
}

const named = (model: KotOR.OdysseyModel, name: string): Animation | undefined => model.animations.find((each) => each.name.toLowerCase() === name);

/** Which animation an effect is in, and where in it, `seconds` after it began. One that lasts is taken away after `lasts` of them. */
export function momentOf(model: KotOR.OdysseyModel, seconds: number, lasts: number): { animation: Animation; time: number } | undefined {
  const [begins, loops, ends] = [BEGINS, LOOPS, ENDS].map((name) => named(model, name));
  if (!isLasting(model)) return begins && { animation: begins, time: Math.min(seconds, begins.length) };
  if (seconds >= lasts && ends) return { animation: ends, time: Math.min(seconds - lasts, ends.length) };
  if (begins && seconds < begins.length) return { animation: begins, time: seconds };
  const looped = Math.min(seconds, lasts) - (begins?.length ?? 0);
  return loops && { animation: loops, time: loops.length > 0 ? looped % loops.length : 0 };
}

/** How long after the effect began a moment of an animation first is. The other way round from `momentOf`. */
export function secondsAt(model: KotOR.OdysseyModel, animation: Animation, time: number, lasts: number): number {
  const name = animation.name.toLowerCase();
  if (name === LOOPS) return (named(model, BEGINS)?.length ?? 0) + time;
  return name === ENDS && isLasting(model) ? lasts + time : time;
}

/** A round number a little over the most there is, for the top of a graph. */
export function topOf(most: number): number {
  if (!(most > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(most * 1.2));
  return [1, 2, 3, 5, 10].map((times) => times * unit).find((top) => top >= most * 1.2 - 1e-9)!;
}
