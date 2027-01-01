import * as KotOR from "@apps/forge/KotOR";
import { JUMP, LOOPS, setKeys, showsBy, spanOf } from "@apps/forge/spell-designer/curves";
import { layerName, partsIn, POINT, pointOf, separateNames, topsOf, type Layer, type LayeredEffect, type LayerSettings } from "@apps/forge/spell-designer/layers";
import { burstAt, changeSettings, goneAt, timesOf as timesOfLayer } from "@apps/forge/spell-designer/layerSettings";
import { BEGINS, burstsOf, isLasting, kindOf, setBends, setBurst } from "@apps/forge/spell-designer/parts";
import { numberIn, tracksIn, type Frame } from "@apps/forge/spell-designer/partValues";

type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;
type Animation = KotOR.OdysseyModelAnimation;

const named = (model: Model, name: string): Animation | undefined => model.animations.find((each) => each.name.toLowerCase() === name);

/** Play keys over and over for as long as there is. */
function repeated(frames: readonly Frame[], every: number, length: number): Frame[] {
  if (frames.length < 2 || every <= 0) return frames.map((frame) => ({ ...frame }));
  const all: Frame[] = [];
  for (let from = 0; from < length - 1e-6; from += every) {
    for (const frame of frames) {
      const time = from + frame.time;
      if (time <= length + 1e-6) all.push({ ...structuredClone(frame), time: Math.min(time, length) });
    }
  }
  return all;
}

/** The animation in which a layer does the most, such as the one of a mine going off. */
function busiest(model: Model, layer: Layer): Animation | undefined {
  const parts = partsIn(model, layer);
  const shown = (animation: Animation): number => {
    const isSetOff = burstsOf(model).some((burst) => burst.animation === animation);
    return parts.filter((node) => (kindOf(node) === "burst" ? isSetOff : kindOf(node) !== "point" && kindOf(node) !== "end" && spanOf(model, animation, node))).length;
  };
  // Of those that are as good, the first.
  return [...model.animations].map((animation) => ({ animation, much: shown(animation) })).sort((a, b) => b.much - a.much)[0]?.animation;
}

/** Which animation of the one goes into each of the other, and how long a round of it is when it has to go on. */
function pairUp(from: Model, layer: Layer, to: Model): { source: Animation; target: Animation; every?: number }[] {
  const begins = named(from, BEGINS);
  const loops = named(from, LOOPS);
  if (!isLasting(to)) {
    const target = named(to, BEGINS);
    // Something for the hand is called after how it is cast, and a mine has one for each thing it does.
    const source = loops ?? begins ?? busiest(from, layer);
    return source && target ? [{ source, target, ...(loops && { every: loops.length }) }] : [];
  }
  return to.animations.flatMap((target) => {
    const source = named(from, target.name.toLowerCase());
    return source ? [{ source, target, ...(target.name.toLowerCase() === LOOPS && { every: source.length }) }] : [];
  });
}

const isSame = (a: Frame, b: Frame): boolean => (["value", "x", "y", "z", "w"] as const).every((each) => a[each] === b[each]);

/** How long an animation has to be for a layer to do all it does until it is gone. */
function neededBy(model: Model, animation: Animation, layer: Layer): number {
  const tracks = partsIn(model, layer).flatMap((node) => [...tracksIn(animation, node)?.controllers.values() ?? []].map(({ data }) => data as unknown as Frame[]));
  let until = Math.ceil((goneAt(model, layer) + JUMP) * 20) / 20;
  // What is on its way to something by then would not be without the key it goes to. Before its first key it is as that says.
  for (let isLonger = true; isLonger;) {
    isLonger = false;
    for (const frames of tracks) {
      const next = frames.findIndex(({ time }) => time > until);
      if (next < 0 || (next > 0 && isSame(frames[next - 1], frames[next]))) continue;
      until = frames[next].time;
      isLonger = true;
    }
  }
  return Math.min(until, animation.length);
}

/**
 * Put a copy of another effect's layer into this one, with all it does over time. It comes in when it did there, or when
 * `settings` say. Returns the new layer.
 */
export function copyLayer(from: Model, layer: Layer, model: Model, effect: LayeredEffect, settings: LayerSettings = {}): Layer {
  separateNames(from);
  // One that has a point comes with it, and with that where it is.
  const held = pointOf(from, layer);
  let point = held ? undefined : KotOR.addNode(model, model.rootNode, "dummy", POINT + layer.type);
  const pairs = pairUp(from, layer, model);
  const isNewToTime = !isLasting(from) && isLasting(model);
  const bursts: Part[] = [];

  const follow = (source: Part, copy: Part): void => {
    if (kindOf(copy) === "burst") bursts.push(copy);
    for (const { source: played, target, every } of pairs) {
      for (const [type, { data }] of tracksIn(played, source)?.controllers ?? []) {
        if (!data?.length) continue;
        const track = KotOR.trackController(type, copy.nodeType);
        const frames = data as unknown as Frame[];
        track.data = (every ? repeated(frames, every, target.length) : structuredClone(frames)) as unknown as typeof track.data;
        track.frameCount = track.data.length;
        KotOR.animationNodeFor(model, target, copy.name).controllers.set(type, track);
      }
    }
    // One that came and went would be there all along.
    const stays = isNewToTime ? named(model, LOOPS) : undefined;
    const last = stays && named(from, BEGINS);
    if (stays && last) {
      const shows = showsBy(from, last, source);
      for (const type of shows?.types ?? []) {
        const keys = tracksIn(last, source)?.controllers.get(type)?.data as Frame[] | undefined;
        if (keys?.length && numberIn(keys[keys.length - 1]) <= 0) setKeys(model, stays, copy, type, [{ time: 0, values: [0] }]);
      }
    }
    source.children.forEach((child, i) => copy.children[i] && follow(child, copy.children[i]));
  };

  for (const top of topsOf(from, layer)) {
    const pasted = KotOR.pasteNodeTree(model, point ?? model.rootNode, KotOR.copyNodeTree(from, top), top.name);
    follow(top, pasted);
    point ??= pasted;
  }
  if (!point) throw new Error(`There is nothing in ${layer.name} to copy.`);
  const wasLength = named(model, BEGINS)?.length ?? 0;
  for (const { source, target, every } of pairs) if (!every) target.length = Math.max(target.length, source.length);

  // All bursts of an effect go off together, so those that came with other times need their own.
  const begins = named(model, BEGINS);
  const timesOf = (each: Model, within: readonly Animation[]): number[] => [...new Set(burstsOf(each).filter(({ animation }) => within.includes(animation)).map(({ time }) => time))];
  const wantedTimes = timesOf(from, pairs.map(({ source }) => source));
  if (bursts.length && begins && wantedTimes.length) {
    const times = timesOf(model, [begins]);
    if (!times.length) for (const time of wantedTimes) setBurst({ animation: begins }, Math.min(time, begins.length));
    else if (times.length !== wantedTimes.length || times.some((time, i) => Math.abs(time - wantedTimes[i]) > JUMP)) for (const node of bursts) burstAt(model, node, wantedTimes);
  }

  const copy: Layer = { name: layerName(layer.name, effect.layers), type: layer.type, parts: [point.name], isGrouped: true, settings: {} };
  effect.layers.push(copy);
  if (effect.layers.every(({ type }) => type === "bend")) setBends(model, true);
  // No longer than it needs, as the effect it is from may have gone on for other layers.
  if (begins && begins.length > wasLength) KotOR.setAnimationTiming(begins, { length: Math.max(wasLength, neededBy(model, begins, copy)) });
  const { starts } = settings;
  const isThere = starts !== undefined && Math.abs((timesOfLayer(model, copy)?.starts ?? starts) - starts) < JUMP;
  const wanted = isThere ? { ...settings, starts: undefined } : settings;
  if (effect.came || Object.values(wanted).some((value) => value !== undefined)) changeSettings(model, effect, copy, wanted);
  return copy;
}
