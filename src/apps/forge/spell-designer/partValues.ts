import * as KotOR from "@apps/forge/KotOR";

const { OdysseyModelControllerType: Values, OdysseyModelNodeType: Nodes } = KotOR;
type Part = KotOR.OdysseyModelNode;
type Animation = KotOR.OdysseyModelAnimation;
type Point = { x: number; y: number; z: number };

/** A key as a model holds it, without what is worked out from it. */
export interface Frame { time: number; value?: number; x?: number; y?: number; z?: number; w?: number; isBezier?: true; a?: Point; b?: Point; c?: Point }
/** Keys by the number of the value they are of. */
export type Tracks = Record<number, Frame[]>;

/** All about a part that a layer's settings can change, as plain data. */
export interface PartValues {
  /** Where it rests, from what it hangs on. */
  place: [number, number, number];
  /** How it is turned at rest. Effects that were saved before it was kept do not have it. */
  turn?: [number, number, number, number];
  rest: Tracks;
  /** By the name of the animation, in small letters. */
  changes: Record<string, Tracks>;
  picture?: string;
  /** How an emitter sends out its particles. */
  updateMode?: string;
}

const NUMBERS = ["time", "value", "x", "y", "z", "w"] as const;
const HANDLES = ["a", "b", "c"] as const;

function plain(frame: KotOR.IOdysseyControllerFrameGeneric): Frame {
  const copy: Frame = { time: frame.time };
  for (const key of NUMBERS) if (typeof frame[key] === "number") copy[key] = frame[key];
  if (frame.isBezier) copy.isBezier = true;
  for (const key of HANDLES) if (frame[key]) copy[key] = { x: frame[key].x, y: frame[key].y, z: frame[key].z };
  return copy;
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** A part's keys in an animation, which are found by its name. */
export const tracksIn = (animation: Animation, node: Part) => animation.nodes.find(({ name }) => sameName(name, node.name));

const isShape = (node: Part): node is KotOR.OdysseyModelNodeMesh => !!(node.nodeType & Nodes.Mesh);
const isEmitter = (node: Part): node is KotOR.OdysseyModelNodeEmitter => !!(node.nodeType & Nodes.Emitter);

export const turnOf = ({ quaternion: { x, y, z, w } }: Part): NonNullable<PartValues["turn"]> => [x, y, z, w];
/** One turn can be written two ways. */
const sameTurn = (a: PartValues["turn"], b: PartValues["turn"]): boolean => !a || !b || [1, -1].some((way) => a.every((value, i) => Math.abs(value - b[i] * way) < 1e-5));

export function valuesOf(model: KotOR.OdysseyModel, node: Part): PartValues {
  const tracks = (controllers: Part["controllers"], isRest: boolean): Tracks => {
    const all: Tracks = {};
    for (const [type, { data }] of controllers) {
      // A part's own place and turn are kept apart.
      if (!data?.length || (isRest && (type === Values.Position || type === Values.Orientation))) continue;
      all[type] = (data as KotOR.IOdysseyControllerFrameGeneric[]).map(plain);
    }
    return all;
  };
  const changes: PartValues["changes"] = {};
  for (const animation of model.animations) {
    const found = tracks(tracksIn(animation, node)?.controllers ?? new Map(), false);
    if (Object.keys(found).length) changes[animation.name.toLowerCase()] = found;
  }
  return {
    place: [node.position.x, node.position.y, node.position.z],
    turn: turnOf(node),
    rest: tracks(node.controllers, true),
    changes,
    ...(isShape(node) && { picture: node.textureMap1 }),
    ...(isEmitter(node) && { picture: node.textureResRef, updateMode: node.updateMode }),
  };
}

/** Have a part be as these values say, and nothing else. */
export function putValues(model: KotOR.OdysseyModel, node: Part, { place, turn, rest, changes, picture, updateMode }: PartValues): void {
  const put = (controllers: Part["controllers"], tracks: Tracks, isRest: boolean): void => {
    for (const type of [...controllers.keys()]) {
      if (!(type in tracks) && !(isRest && (type === Values.Position || type === Values.Orientation))) controllers.delete(type);
    }
    for (const [key, frames] of Object.entries(tracks)) {
      const type = Number(key);
      const controller = controllers.get(type) ?? KotOR.trackController(type, node.nodeType);
      controller.data = structuredClone(frames) as KotOR.IOdysseyControllerFrameGeneric[];
      controller.frameCount = frames.length;
      controllers.set(type, controller);
    }
  };
  if ([node.position.x, node.position.y, node.position.z].some((value, i) => value !== place[i])) KotOR.setNodeRestPosition(node, { x: place[0], y: place[1], z: place[2] });
  if (turn && !sameTurn(turn, turnOf(node))) KotOR.setNodeRestOrientation(node, { x: turn[0], y: turn[1], z: turn[2], w: turn[3] });
  put(node.controllers, rest, true);
  for (const animation of model.animations) {
    const tracks = changes[animation.name.toLowerCase()];
    const inAnimation = tracks ? KotOR.animationNodeFor(model, animation, node.name) : tracksIn(animation, node);
    if (inAnimation) put(inAnimation.controllers, tracks ?? {}, false);
  }
  if (picture !== undefined) {
    if (isShape(node)) node.textureMap1 = picture;
    else if (isEmitter(node)) node.textureResRef = picture;
  }
  if (updateMode !== undefined && isEmitter(node)) node.updateMode = updateMode;
}

/** A model's file holds fewer digits than it is worked out with. */
const NEAR = 1e-5;
const near = (a = 0, b = 0): boolean => Math.abs(a - b) <= NEAR * Math.max(1, Math.abs(a));

function sameFrame(a: Frame, b: Frame, isTurn: boolean): boolean {
  if (!near(a.time, b.time) || !!a.isBezier !== !!b.isBezier) return false;
  // A turn can be written two ways, and one of its numbers is worked out from the others, which makes more of what was rounded off.
  if (isTurn) return Math.abs((["x", "y", "z", "w"] as const).reduce((sum, key) => sum + (a[key] ?? 0) * (b[key] ?? 0), 0)) > 1 - 1e-7;
  return near(a.value ?? a.x, b.value ?? b.x) && (["y", "z", "w"] as const).every((key) => near(a[key], b[key]))
    && HANDLES.every((key) => (["x", "y", "z"] as const).every((axis) => near(a[key]?.[axis], b[key]?.[axis])));
}

function sameTracks(a: Tracks, b: Tracks): boolean {
  const types = Object.keys(a).map(Number);
  return types.length === Object.keys(b).length && types.every((type) => a[type].length === b[type]?.length
    && a[type].every((frame, i) => sameFrame(frame, b[type][i], type === Values.Orientation)));
}

/** Whether two are the same, give or take what saving a model rounds off. */
export function sameValues(a: PartValues, b: PartValues): boolean {
  const animations = Object.keys(a.changes);
  return a.place.every((value, i) => near(value, b.place[i])) && sameTurn(a.turn, b.turn) && sameTracks(a.rest, b.rest)
    && animations.length === Object.keys(b.changes).length && animations.every((name) => !!b.changes[name] && sameTracks(a.changes[name], b.changes[name]))
    && (a.picture ?? "").toLowerCase() === (b.picture ?? "").toLowerCase() && a.updateMode === b.updateMode;
}

const scaled = (point: Point | undefined, by: number): Point | undefined => point && { x: point.x * by, y: point.y * by, z: point.z * by };

/** Make every key of a value so many times as much. */
export function scaleFrames(frames: readonly Frame[], by: number): Frame[] {
  return frames.map((frame) => {
    const next = { ...frame };
    for (const key of ["value", "x", "y", "z", "w"] as const) if (next[key] !== undefined) next[key] *= by;
    for (const key of HANDLES) if (next[key]) next[key] = scaled(next[key], by);
    return next;
  });
}

/** What a value with one number is in a key. */
export const numberIn = ({ value, x }: Frame): number => value ?? x ?? 0;

/** A key with another number, and no curve to it. */
export function withNumber(frame: Frame, number: number): Frame {
  const { time, value, x, isBezier } = frame;
  const flat = (at: number): Point => ({ x: at, y: 0, z: 0 });
  return { time, ...(value === undefined && x !== undefined ? { x: number } : { value: number }), ...(isBezier && { isBezier, a: flat(number), b: flat(0), c: flat(0) }) };
}
