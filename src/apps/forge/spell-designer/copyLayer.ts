import * as KotOR from "@apps/forge/KotOR";
import { JUMP, LOOPS, setKeys, showsBy } from "@apps/forge/spell-designer/curves";
import { layerName, POINT, separateNames, topsOf, type Layer, type LayeredEffect, type LayerSettings } from "@apps/forge/spell-designer/layers";
import { burstAt, changeSettings } from "@apps/forge/spell-designer/layerSettings";
import { BEGINS, burstsOf, isLasting, kindOf, setBurst } from "@apps/forge/spell-designer/parts";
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

/** Which animation of the one goes into each of the other, and how long a round of it is when it has to go on. */
function pairUp(from: Model, to: Model): { source: Animation; target: Animation; every?: number }[] {
  const begins = named(from, BEGINS);
  const loops = named(from, LOOPS);
  if (!isLasting(to)) {
    const target = named(to, BEGINS);
    // Something for the hand is called after how it is cast.
    const source = loops ?? begins ?? from.animations[0];
    return source && target ? [{ source, target, ...(loops && { every: loops.length }) }] : [];
  }
  return to.animations.flatMap((target) => {
    const source = named(from, target.name.toLowerCase());
    return source ? [{ source, target, ...(target.name.toLowerCase() === LOOPS && { every: source.length }) }] : [];
  });
}

/**
 * Put a copy of another effect's layer into this one, with all it does over time. It comes in when it did there, or when
 * `settings` say. Returns the new layer.
 */
export function copyLayer(from: Model, layer: Layer, model: Model, effect: LayeredEffect, settings: LayerSettings = {}): Layer {
  separateNames(from);
  const tops = topsOf(from, layer);
  const point = KotOR.addNode(model, model.rootNode, "dummy", POINT + layer.type);
  const pairs = pairUp(from, model);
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

  for (const top of tops) {
    const pasted = KotOR.pasteNodeTree(model, point, KotOR.copyNodeTree(from, top), top.name);
    const source = from.nodes.get(top.name.toLowerCase())!;
    follow(source, pasted);
  }
  for (const { source, target, every } of pairs) if (!every) target.length = Math.max(target.length, source.length);

  // All bursts of an effect go off together, so those that came with other times need their own.
  const begins = named(model, BEGINS);
  const timesOf = (each: Model): number[] => [...new Set(burstsOf(each).map(({ time }) => time))];
  const wantedTimes = timesOf(from);
  if (bursts.length && begins && wantedTimes.length) {
    const times = timesOf(model);
    if (!times.length) for (const time of wantedTimes) setBurst({ animation: begins }, Math.min(time, begins.length));
    else if (times.length !== wantedTimes.length || times.some((time, i) => Math.abs(time - wantedTimes[i]) > JUMP)) for (const node of bursts) burstAt(model, node, wantedTimes);
  }

  const copy: Layer = { name: layerName(layer.name, effect.layers), type: layer.type, parts: [point.name], isGrouped: true, settings: {} };
  effect.layers.push(copy);
  if (effect.came || Object.keys(settings).length) changeSettings(model, effect, copy, settings);
  return copy;
}
