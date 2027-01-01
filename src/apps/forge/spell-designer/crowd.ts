import * as KotOR from "@apps/forge/KotOR";
import { LOOPS, spanOf, valueAt } from "@apps/forge/spell-designer/curves";
import { BEGINS, burstsOf, keysIn, kindOf, partsOf, readValue } from "@apps/forge/spell-designer/parts";

const { OdysseyModelControllerType: Values } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;
type Animation = KotOR.OdysseyModelAnimation;

/** Seconds between two looks. */
const STEP = 0.1;

/** The parts of an effect at one moment that there is the most of. */
export interface Crowd {
  /** How many there are of them in all. */
  count: number;
  /** How many each part has of them, most first. */
  parts: [part: string, count: number][];
}

/** The animation that an effect goes on in, or the one that plays once. */
const played = (model: Model): Animation | undefined => [LOOPS, BEGINS].map((name) => model.animations.find((each) => each.name.toLowerCase() === name)).find(Boolean) ?? model.animations[0];

function valueIn(model: Model, animation: Animation | undefined, node: Part, type: number): (time: number) => number {
  const keys = animation ? keysIn(animation, node, type) : [];
  const rest = readValue(model, node, type).rest?.[0] ?? 0;
  return keys.length ? (time) => valueAt(keys, time)[0] : () => rest;
}

function most(model: Model, countAt: (animation: Animation | undefined, length: number) => [part: string, at: (time: number) => number][]): Crowd {
  const animation = played(model);
  const length = animation?.length ?? 0;
  const each = countAt(animation, length);
  let best: Crowd = { count: 0, parts: [] };
  for (let time = 0; time <= length + STEP / 2; time += STEP) {
    const now = each.map(([part, at]): [string, number] => [part, at(Math.min(time, length))]).filter(([, count]) => count > 0);
    const count = now.reduce((sum, [, one]) => sum + one, 0);
    if (count > best.count) best = { count, parts: now.sort((a, b) => b[1] - a[1]) };
  }
  return best;
}

/** How many particles there are when there are the most. */
export function mostParticles(model: Model): Crowd {
  return most(model, (animation, length) => partsOf(model).flatMap(({ node }): [string, (time: number) => number][] => {
    const kind = kindOf(node);
    if (kind === "single") return [[node.name, () => 1]];
    if (kind !== "stream" && kind !== "burst") return [];
    const rate = valueIn(model, animation, node, Values.BirthRate);
    const life = valueIn(model, animation, node, Values.LifeExp);
    if (kind === "burst") {
      const times = burstsOf(model).filter((burst) => burst.animation === animation).map(({ time }) => time);
      return [[node.name, (time) => times.filter((at) => at <= time && time < at + Math.max(life(at), STEP)).reduce((sum, at) => sum + Math.round(rate(at)), 0)]];
    }
    const isLooped = animation?.name.toLowerCase() === LOOPS;
    return [[node.name, (time) => {
      const lives = Math.max(0, life(time));
      let count = 0;
      // What was sent out since then is still there. In a round that goes on, also what is from the one before.
      for (let back = STEP / 2; back < lives; back += STEP) {
        const at = time - back;
        if (at >= 0) count += rate(at) * STEP;
        else if (isLooped && length > 0) count += rate(((at % length) + length) % length) * STEP;
      }
      return Math.round(Math.max(count, Math.min(1, rate(time) * lives)));
    }]];
  }));
}

/** The lights that are on when the most are. */
export function mostLights(model: Model): Crowd {
  return most(model, (animation) => partsOf(model).filter(({ kind }) => kind === "light").map(({ node }) => {
    const span = animation && spanOf(model, animation, node);
    return [node.name, (time) => (animation ? Number(!!span && span.from <= time && time <= span.to) : 1)];
  }));
}
