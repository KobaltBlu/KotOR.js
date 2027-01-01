import * as KotOR from "@apps/forge/KotOR";

/** What a part of an effect is to someone making one. */
export type PartKind = "stream" | "burst" | "single" | "lightning" | "shape" | "light" | "point" | "end" | "other";

export const PART_KINDS: Record<PartKind, string> = {
  stream: "Stream", burst: "Burst", single: "Single particle", lightning: "Lightning", shape: "Shape", light: "Light", point: "Point", end: "Far end", other: "Other",
};

/** Kinds that can be added. */
export const NEW_PARTS = {
  stream: "Particles that keep coming",
  burst: "Particles that all come at once",
  light: "Lights up what is near it",
  point: "Holds and moves other parts",
} satisfies Partial<Record<PartKind, string>>;
export type NewPartKind = keyof typeof NEW_PARTS;

export interface EffectPart {
  node: KotOR.OdysseyModelNode;
  kind: PartKind;
  /** How many parts it is under. */
  depth: number;
}

/** An animation event that sets off every burst of the effect. */
const DETONATE = "detonate";
/** The animation of an effect that plays once, and how one that lasts begins. */
export const BEGINS = "impact";
const LOOPS = "duration";

const { OdysseyModelControllerType: Values, OdysseyModelNodeType: Nodes } = KotOR;

export function kindOf(node: KotOR.OdysseyModelNode): PartKind {
  if (node.nodeType & Nodes.Emitter) {
    const { updateMode } = node as KotOR.OdysseyModelNodeEmitter;
    return updateMode === "Explosion" ? "burst" : updateMode === "Single" ? "single" : updateMode === "Lightning" ? "lightning" : "stream";
  }
  if (node.nodeType & Nodes.Mesh) return "shape";
  if (node.nodeType & Nodes.Light) return "light";
  // What lightning goes to is a reference under it.
  if (node.nodeType & Nodes.Reference && node.parent && kindOf(node.parent) === "lightning") return "end";
  return node.nodeType === Nodes.Header ? "point" : "other";
}

/** The parts of an effect, each right before those under it. The model's root is the effect itself. */
export function partsOf(model: KotOR.OdysseyModel): EffectPart[] {
  const parts: EffectPart[] = [];
  const add = (node: KotOR.OdysseyModelNode, depth: number): void => {
    if (depth >= 0) parts.push({ node, kind: kindOf(node), depth });
    for (const child of node.children ?? []) add(child, depth + 1);
  };
  if (model.rootNode) add(model.rootNode, -1);
  return parts;
}

/** A value of a part at one moment of an animation. */
export interface PartKey {
  frame: KotOR.IOdysseyControllerFrameGeneric;
  time: number;
  values: number[];
}

export interface PartValue {
  /** What it is while no animation says otherwise. Missing when the model has none. */
  rest?: number[];
  /** By animation. These win over what it is at rest. */
  changes: { animation: string; keys: PartKey[] }[];
}

const numbersOf = (frame: KotOR.IOdysseyControllerFrameGeneric, count: number): number[] =>
  (count === 1 ? [frame.value ?? frame.x ?? 0] : [frame.x, frame.y, frame.z, ...(count === 4 ? [frame.w] : [])].map((value) => value ?? 0));

/** Keys of a place hold how far the part has moved from where it rests. */
const startOf = (node: KotOR.OdysseyModelNode, type: number): number[] =>
  (type === Values.Position ? [node.position.x, node.position.y, node.position.z] : [0, 0, 0, 0]);

/** The keys of a part's value in one animation. */
export function keysIn(animation: KotOR.OdysseyModelAnimation, node: KotOR.OdysseyModelNode, type: number): PartKey[] {
  const name = node.name.toLowerCase();
  const data = animation.nodes.find((each) => each.name.toLowerCase() === name)?.controllers.get(type)?.data ?? [];
  const count = KotOR.keyValueCount(type, node.nodeType);
  const from = startOf(node, type);
  return data.map((frame) => ({ frame, time: frame.time, values: numbersOf(frame, count).map((value, i) => value + from[i]) }));
}

export function readValue(model: KotOR.OdysseyModel, node: KotOR.OdysseyModelNode, type: number): PartValue {
  const count = KotOR.keyValueCount(type, node.nodeType);
  const rest = type === Values.Position ? startOf(node, type) : node.controllers.get(type)?.data?.[0];
  return {
    rest: Array.isArray(rest) ? rest : rest && numbersOf(rest, count),
    changes: model.animations.flatMap((animation) => {
      const keys = keysIn(animation, node, type);
      return keys.length ? [{ animation: animation.name, keys }] : [];
    }),
  };
}

export function setKeyValues(node: KotOR.OdysseyModelNode, type: number, frame: KotOR.IOdysseyControllerFrameGeneric, values: readonly number[]): void {
  const from = startOf(node, type);
  const [x, y, z, w] = values.map((value, i) => value - from[i]);
  if (values.length === 1) {
    if (frame.value === undefined && frame.x !== undefined) frame.x = x;
    else frame.value = x;
  } else Object.assign(frame, { x, y, z }, values.length === 4 ? { w } : {});
}

export function setRestValue(node: KotOR.OdysseyModelNode, type: number, values: readonly number[]): void {
  if (type === Values.Position) KotOR.setNodeRestPosition(node, { x: values[0], y: values[1], z: values[2] });
  else if (node.controllers.get(type)?.data?.length) KotOR.setRestKey(node, type, [...values]);
  else KotOR.putRestKey(node, type, values);
}

/** Every value of a part that changes in an animation. */
export function changingValues(model: KotOR.OdysseyModel, node: KotOR.OdysseyModelNode): { type: number; label: string }[] {
  const name = node.name.toLowerCase();
  const types = new Set(model.animations.flatMap((animation) => [...animation.nodes.find((each) => each.name.toLowerCase() === name)?.controllers.keys() ?? []]));
  return KotOR.trackTypesFor(node.nodeType).filter(({ type }) => types.has(type));
}

/** Values the games know for a part and the model does not have. */
export function missingValues(node: KotOR.OdysseyModelNode): { type: number; label: string }[] {
  return KotOR.trackTypesFor(node.nodeType).filter(({ type }) => type !== Values.Position && type !== Values.Orientation && !node.controllers.has(type));
}

/** Whether a script says how long it stays. */
export const isLasting = (model: KotOR.OdysseyModel): boolean => model.animations.some(({ name }) => name.toLowerCase() === LOOPS);

/** Whether an effect bends what is behind it. The games do that by the kind of model, with all of its particles or with none. */
export const isBending = ({ modelHeader }: KotOR.OdysseyModel): boolean => modelHeader.classification === KotOR.OdysseyModelClass.TILE;
export function setBends({ modelHeader }: KotOR.OdysseyModel, bends: boolean): void {
  modelHeader.classification = bends ? KotOR.OdysseyModelClass.TILE : KotOR.OdysseyModelClass.EFFECT;
}

/** When the bursts go off, by animation. */
export function burstsOf(model: KotOR.OdysseyModel): { animation: KotOR.OdysseyModelAnimation; index: number; time: number }[] {
  return model.animations.flatMap((animation) => (animation.events ?? [])
    .map(({ name, length }, index) => ({ animation, index, time: length, name }))
    .filter(({ name }) => name.toLowerCase() === DETONATE)
    .map(({ name: _, ...burst }) => burst));
}

export function setBurst({ animation, index }: { animation: KotOR.OdysseyModelAnimation; index?: number }, time: number): void {
  KotOR.setAnimationEvent(animation, index, { time, name: DETONATE });
}

/** What a new part looks like: small sparks that go out and fall. Sizes are in meters. */
const NEW_VALUES: [type: number, stream: number[], burst: number[]][] = [
  [Values.BirthRate, [40], [60]], [Values.LifeExp, [1.2], [0.8]], [Values.Velocity, [1.2], [4]], [Values.RandomVelocity, [0.4], [2]],
  [Values.Spread, [0.6], [Math.PI * 2]], [Values.Mass, [0], [0.3]], [Values.Drag, [0], [0]],
  [Values.SizeStart, [0.2], [0.2]], [Values.SizeMid, [0.16], [0.16]], [Values.SizeEnd, [0.04], [0.04]],
  [Values.AlphaStart, [1], [1]], [Values.AlphaMid, [0.8], [1]], [Values.AlphaEnd, [0], [0]],
  [Values.PercentStart, [0], [0]], [Values.PercentMid, [0.5], [0.5]], [Values.PercentEnd, [1], [1]],
  [Values.ColorStart, [1, 1, 0.9], [1, 1, 0.9]], [Values.ColorMid, [1, 0.7, 0.3], [1, 0.7, 0.3]], [Values.ColorEnd, [0.9, 0.2, 0.05], [0.9, 0.2, 0.05]],
  [Values.XSize, [20], [10]], [Values.YSize, [20], [10]],
];
/** One of the games' own, and in both. */
const NEW_PICTURE = "fx_flare01";
/** Meters up, for a light to reach someone and not only the floor. */
const LIGHT_HEIGHT = 1.5;
const NEW_LENGTH = 2;
const NEW_BURST_AT = 0.5;

export type EmitterLook = Pick<KotOR.OdysseyModelNodeEmitter, "updateMode"> & Partial<Pick<KotOR.OdysseyModelNodeEmitter, "blendMode" | "renderMode" | "textureResRef" | "twoSidedTex" | "loop" | "renderOrder" | "gridX" | "gridY" | "spaceType" | "nFlags" | "branchCount" | "controlPTSmoothing">>;

/** Add an emitter that looks like the sparks of a new part, but for what is said here. Values go by what they are called. */
export function addEmitter(model: KotOR.OdysseyModel, parent: KotOR.OdysseyModelNode, name: string, look: EmitterLook, values: Partial<Record<keyof typeof Values, number | readonly number[]>> = {}): KotOR.OdysseyModelNodeEmitter {
  const emitter = KotOR.addNode(model, parent, "emitter", name) as KotOR.OdysseyModelNodeEmitter;
  Object.assign(emitter, { blendMode: "Lighten", textureResRef: NEW_PICTURE }, look);
  if (look.nFlags !== undefined) {
    // They are kept twice: as one number, and each by its name.
    for (const flag of Object.values(KotOR.OdysseyModelEmitterFlag)) if (typeof flag === "number") KotOR.setEmitterFlag(emitter, flag, (look.nFlags & flag) !== 0);
  }
  for (const [type, stream, burst] of NEW_VALUES) setRestValue(emitter, type, look.updateMode === "Explosion" ? burst : stream);
  for (const [type, value] of Object.entries(values)) setRestValue(emitter, Values[type as keyof typeof Values], typeof value === "number" ? [value] : value);
  return emitter;
}

/** When the bursts of an effect that plays once go off, or would. One with no burst can be given one. */
export function burstTime(model: KotOR.OdysseyModel): number {
  const begins = model.animations.find(({ name }) => name.toLowerCase() === BEGINS);
  return burstsOf(model).find(({ animation }) => animation === begins)?.time ?? Math.min(NEW_BURST_AT, begins?.length ?? NEW_BURST_AT);
}

/** Have the bursts of an effect go off, if nothing sets them off yet. */
export function setOffBursts(model: KotOR.OdysseyModel): void {
  if (burstsOf(model).length) return;
  const animation = model.animations.find(({ name }) => name.toLowerCase() === BEGINS) ?? KotOR.newAnimation(model, BEGINS, NEW_LENGTH, 0);
  setBurst({ animation }, Math.min(NEW_BURST_AT, animation.length));
}

/** Add a part that can be seen at once. */
export function addPart(model: KotOR.OdysseyModel, parent: KotOR.OdysseyModelNode, kind: NewPartKind): KotOR.OdysseyModelNode {
  if (kind === "point") return KotOR.addNode(model, parent, "dummy", "point");
  if (kind === "light") {
    const light = KotOR.addNode(model, parent, "light", "light");
    if (parent === model.rootNode) KotOR.setNodeRestPosition(light, { x: 0, y: 0, z: LIGHT_HEIGHT });
    return light;
  }
  const emitter = addEmitter(model, parent, kind, { updateMode: kind === "burst" ? "Explosion" : "Fountain" });
  if (kind === "burst") setOffBursts(model);
  return emitter;
}

/** An effect that plays once and has nothing in it. */
export function emptyEffect(name: string, engine: KotOR.OdysseyModel["engine"]): KotOR.OdysseyModel {
  const model = KotOR.newEffectModel(name, engine);
  KotOR.newAnimation(model, BEGINS, NEW_LENGTH, 0);
  return model;
}

/** The pictures an effect draws with. */
export function picturesOf(model: KotOR.OdysseyModel): string[] {
  const pictures = new Set(KotOR.modelTextures(model).textures.map((name) => name.toLowerCase()));
  for (const { node } of partsOf(model)) {
    const { textureResRef } = node as Partial<KotOR.OdysseyModelNodeEmitter>;
    if (textureResRef) pictures.add(textureResRef.toLowerCase());
  }
  return [...pictures].filter((name) => name && name !== "null").sort();
}

/** The effect as it is while some of its parts are silent. */
export function withSilent(model: KotOR.OdysseyModel, isSilent: (name: string) => boolean): KotOR.OdysseyModel {
  const silent = partsOf(model).map(({ node }) => node.name).filter(isSilent);
  if (!silent.length) return model;
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  const copy = KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
  for (const name of silent) KotOR.silenceNode(copy, copy.nodes.get(name.toLowerCase())!);
  return copy;
}

/** An emitter's values by what they do. Whatever is in none of these comes under Other. */
const EMITTER_GROUPS: [name: string, types: number[]][] = [
  ["Births and Life", [Values.BirthRate, Values.RandomBirthRate, Values.LifeExp, Values.XSize, Values.YSize, Values.Detonate]],
  ["Motion", [Values.Velocity, Values.RandomVelocity, Values.Spread, Values.Mass, Values.Drag, Values.Bounce_Co, Values.ParticleRot, Values.BlurLength]],
  ["Color and Opacity", [Values.ColorStart, Values.ColorMid, Values.ColorEnd, Values.AlphaStart, Values.AlphaMid, Values.AlphaEnd]],
  ["Size", [Values.SizeStart, Values.SizeMid, Values.SizeEnd, Values.SizeStart_Y, Values.SizeMid_Y, Values.SizeEnd_Y, Values.TargetSize]],
  ["When Midway Is", [Values.PercentStart, Values.PercentMid, Values.PercentEnd]],
  ["Moving Pictures", [Values.FPS, Values.FrameStart, Values.FrameEnd]],
  ["Point to Point", [Values.Gravity, Values.Threshold, Values.CombineTime, Values.P2P_Bezier2, Values.P2P_Bezier3, Values.TangentSpread, Values.TangentLength, Values.ControlPTCount, Values.ControlPTRadius, Values.ControlPTDelay]],
  ["Lightning", [Values.LightningDelay, Values.LightningRadius, Values.LightningSubDiv, Values.LightningScale, Values.LightningZigZag]],
];

/** The values a part has at rest, in groups. */
export function valueGroups(node: KotOR.OdysseyModelNode): { name: string; types: Set<number> }[] {
  const rest = new Set(node.controllers.keys());
  const groups = node.nodeType & Nodes.Emitter ? EMITTER_GROUPS : [];
  const found = groups.map(([name, types]) => ({ name, types: new Set(types.filter((type) => rest.delete(type))) }));
  return [...found, { name: groups.length ? "Other" : "Values", types: rest }].filter(({ types }) => types.size);
}
