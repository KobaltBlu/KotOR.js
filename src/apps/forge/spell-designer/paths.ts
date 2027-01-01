import { Quaternion, Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";
import { copyKeys, delay, setKeys, type CurveKey } from "@apps/forge/spell-designer/curves";
import { keysIn, setRestValue } from "@apps/forge/spell-designer/parts";

const { OdysseyModelControllerType: Values } = KotOR;
type Animation = KotOR.OdysseyModelAnimation;
type Part = KotOR.OdysseyModelNode;

const LOOPS = "duration";
const FULL_TURN = Math.PI * 2;
const UP = new Vector3(0, 0, 1);

export type PathKind = "line" | "circle" | "spiral";
/** Whether it keeps one speed, or gets faster or slower on the way. */
export type PathPace = "even" | "faster" | "slower";

/** A way for a part to go, from where it is. Places are from what it hangs on, in meters. */
export interface Path {
  kind: PathKind;
  /** When it sets off and when it is there, in seconds. */
  from: number;
  to: number;
  pace: PathPace;
  /** Where a line ends. */
  end: readonly number[];
  /** How far from the middle a circle or spiral begins, and a spiral ends. */
  radius: number;
  endRadius: number;
  /** How often it goes round. Less than 0 is clockwise, seen from above. */
  turns: number;
  /** How far up it goes on the way. */
  rise: number;
}

/** Keys for each time round, and the most of them. */
const STEPS_A_TURN = 18;
const LEAST_STEPS = 12;
const MOST_STEPS = 240;

const PACES: Record<PathPace, (through: number) => number> = { even: (u) => u, faster: (u) => u ** 1.7, slower: (u) => 1 - (1 - u) ** 1.7 };

/** Where a part is, and when, on its way from `start`. A circle goes round what the part hangs on, from the side the part is on. */
export function pathKeys(start: readonly number[], { kind, from, to, pace, end, radius, endRadius, turns, rise }: Path): CurveKey[] {
  const [x, y, z] = start;
  const isLine = kind === "line";
  const steps = isLine ? (pace === "even" ? 1 : LEAST_STEPS) : Math.min(MOST_STEPS, Math.max(LEAST_STEPS, Math.ceil(Math.abs(turns) * STEPS_A_TURN)));
  const begins = Math.atan2(y, x);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const u = i / steps;
    const w = PACES[pace](u);
    const angle = begins + w * turns * FULL_TURN;
    const away = kind === "spiral" ? radius + (endRadius - radius) * w : radius;
    const values = isLine ? [x, y, z].map((value, axis) => value + (end[axis] - value) * w) : [Math.cos(angle) * away, Math.sin(angle) * away, z + rise * w];
    return { time: from + (to - from) * u, values };
  });
}

/** Have a part go along a path. They are keys like any other afterwards. */
export function followPath(model: KotOR.OdysseyModel, animation: Animation, node: Part, path: Path): void {
  if (!(path.to > path.from)) throw new Error("It has to arrive after it sets off.");
  const { x, y, z } = node.position;
  const keys = pathKeys([x, y, z], path);
  // It waits where the path begins.
  setRestValue(node, Values.Position, keys[0].values);
  setKeys(model, animation, node, Values.Position, keys);
}

const turnAbout = (angle: number): Quaternion => new Quaternion().setFromAxisAngle(UP, angle);
const quaternionOf = ([x, y, z, w]: readonly number[]): Quaternion => new Quaternion(x, y, z, w);
const partsOf = ({ x, y, z, w }: { x: number; y: number; z: number; w: number }): number[] => [x, y, z, w];

/** How far a spinning part turns from one key to the next, at the most. The games take the short way between two. */
const SPIN_STEP = Math.PI / 3;

/** Have a part turn on the spot about its own upright, by this many degrees a second. One that loops ends where it began. */
export function setSpin(model: KotOR.OdysseyModel, animation: Animation, node: Part, degrees: number): void {
  const { length, name } = animation;
  let total = degrees * Math.PI / 180 * length;
  if (name.toLowerCase() === LOOPS && total) total = Math.sign(total) * Math.max(1, Math.round(Math.abs(total) / FULL_TURN)) * FULL_TURN;
  if (!total) return setKeys(model, animation, node, Values.Orientation, []);
  const steps = Math.ceil(Math.abs(total) / SPIN_STEP - 1e-9);
  const rest = quaternionOf(partsOf(node.quaternion));
  setKeys(model, animation, node, Values.Orientation, Array.from({ length: steps + 1 }, (_, i) => (
    { time: length * i / steps, values: partsOf(rest.clone().multiply(turnAbout(total * i / steps))) }
  )));
}

/** How fast a part spins in an animation, in degrees a second. Nothing when it turns in some other way. */
export function spinOf(animation: Animation, node: Part): number | undefined {
  const keys = keysIn(animation, node, Values.Orientation);
  if (keys.length < 2) return 0;
  const speeds: number[] = [];
  for (let i = 1; i < keys.length; i++) {
    const by = quaternionOf(keys[i - 1].values).normalize().invert().multiply(quaternionOf(keys[i].values).normalize());
    if (Math.hypot(by.x, by.y) > 1e-3) return undefined;
    const angle = 2 * Math.atan2(by.z, by.w);
    const seconds = keys[i].time - keys[i - 1].time;
    if (seconds > 1e-4) speeds.push((angle > Math.PI ? angle - FULL_TURN : angle < -Math.PI ? angle + FULL_TURN : angle) / seconds * 180 / Math.PI);
  }
  const speed = speeds.reduce((sum, each) => sum + each, 0) / speeds.length;
  return speeds.every((each) => Math.abs(each - speed) < Math.max(1, Math.abs(speed) * 0.02)) ? speed : undefined;
}

/** Turn a part, and wherever it goes, about the upright of what it hangs on. */
export function turnAround(model: KotOR.OdysseyModel, node: Part, angle: number): void {
  const by = turnAbout(angle);
  const place = ([x, y, z]: readonly number[]): number[] => new Vector3(x, y, z).applyQuaternion(by).toArray();
  const turn = (values: readonly number[]): number[] => partsOf(by.clone().multiply(quaternionOf(values)));
  const tracks = model.animations.map((animation) => ({ animation, places: keysIn(animation, node, Values.Position), turns: keysIn(animation, node, Values.Orientation) }));
  setRestValue(node, Values.Position, place([node.position.x, node.position.y, node.position.z]));
  KotOR.setNodeRestOrientation(node, by.clone().multiply(quaternionOf(partsOf(node.quaternion))));
  for (const { animation, places, turns } of tracks) {
    if (places.length) setKeys(model, animation, node, Values.Position, places.map((key) => ({ ...key, values: place(key.values) })));
    if (turns.length) setKeys(model, animation, node, Values.Orientation, turns.map((key) => ({ ...key, values: turn(key.values) })));
  }
}

export interface Ring {
  /** With the one there is. */
  count: number;
  /** Seconds that each begins after the one before. */
  later: number;
  /** Whether they all end at once, however late they began. */
  isTogether: boolean;
}

/** Copy a part, and those under it, evenly around what it hangs on. Returns the last. */
export function repeatAround(model: KotOR.OdysseyModel, animation: Animation, node: Part, { count, later, isTogether }: Ring): Part {
  let last = node;
  for (let i = 1; i < count; i++) {
    const copy = KotOR.duplicateNode(model, last);
    copyKeys(model, last, copy);
    turnAround(model, copy, FULL_TURN / count);
    // One that loops has no beginning to be late for.
    if (later > 0 && animation.name.toLowerCase() !== LOOPS) delay(model, animation, copy, later, isTogether);
    last = copy;
  }
  return last;
}
