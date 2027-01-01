/**
 * Edits to a model's own animations: making, copying, renaming and removing
 * them, their timing and events, and the tracks of keys their nodes hold.
 *
 * An animation's node stands for the model node of the same name: the game
 * reads its name through the model's name list, and its node number
 * matches that model node's. A node an animation keys that the model
 * lacks (one a supermodel has) still gets an entry in the name list.
 *
 * Position keys hold where a node is relative to where it rests; the
 * other keys hold the value itself.
 *
 * @file editModelAnimation.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyControllerFactory } from "@engine/odyssey/controllers/OdysseyControllerFactory";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { controllerTypeToAscii } from "@engine/odyssey/export/odysseyModelAsciiValues";
import { writtenName } from "@engine/odyssey/writtenNames";

/** Animation names: one word, up to 32 characters, as the file holds them. */
export function isAnimationName(name: string): boolean {
  return /^[^\s]{1,32}$/.test(String(name ?? ''));
}

function findAnimation(model: OdysseyModel, name: string): OdysseyModelAnimation | undefined {
  const n = String(name ?? '').toLowerCase();
  return (model.animations ?? []).find((a) => String(a.name ?? '').toLowerCase() === n);
}

function checkFreeName(model: OdysseyModel, name: string, except?: OdysseyModelAnimation): string {
  const next = String(name ?? '').trim().toLowerCase();
  if(!isAnimationName(next)) throw new Error(`"${name}" isn't an animation name (one word, up to 32 characters).`);
  const taken = findAnimation(model, next);
  if(taken && taken !== except) throw new Error(`The model already has an animation named "${next}".`);
  return next;
}

/** A free animation name like `wanted`. */
export function freeAnimationName(model: OdysseyModel, wanted: string): string {
  const base = String(wanted ?? '').trim().toLowerCase().replace(/\s+/g, '_') || 'anim';
  if(!findAnimation(model, base) && isAnimationName(base)) return base;
  const stem = base.replace(/\d+$/, '').slice(0, 28) || 'anim';
  for(let i = 1; i < 10000; i++){
    const name = `${stem}${i}`;
    if(!findAnimation(model, name)) return name;
  }
  throw new Error(`No free name like "${wanted}".`);
}

/** The model's name-list entry for a node name, added if it has none. */
function nameEntry(model: OdysseyModel, name: string, written: string = name): number {
  model.names ??= [];
  const n = String(name ?? '').toLowerCase();
  const node = model.nodes.get(n);
  if(node && typeof node.nameIndex === 'number' && String(model.names[node.nameIndex] ?? '').toLowerCase() === n) return node.nameIndex;
  let index = model.names.findIndex((entry) => String(entry).toLowerCase() === n);
  if(index < 0){
    index = model.names.length;
    model.names.push(n);
    (model.writtenNames ??= [])[index] = written;
  }
  return index;
}

/** Point an animation's nodes at this model's name list and node numbers. */
function bindAnimationNodes(model: OdysseyModel, animation: OdysseyModelAnimation): void {
  const numbers = new Set([...model.nodes.values()].map((node) => node.nodeNumber));
  let freeNumber = Math.max(model.names?.length ?? 0, model.geometryHeader?.nodeCount ?? 0);
  const visit = (node: OdysseyModelAnimationNode) => {
    node.name = String(node.name ?? '').toLowerCase();
    // Two nodes' names can differ only in case: a clip copied within its model keeps the one it had.
    const own = node.nameIndex, written = writtenName(node, 'name');
    const keeps = typeof own === 'number' && String(model.names?.[own] ?? '').toLowerCase() === node.name && model.writtenNames?.[own] === written;
    node.nameIndex = keeps ? own : nameEntry(model, node.name, written);
    const modelNode = model.nodes.get(node.name);
    if(modelNode && modelNode.nameIndex === node.nameIndex && typeof modelNode.nodeNumber === 'number') node.nodeNumber = modelNode.nodeNumber;
    // A bone this model lacks keeps its number, unless a node here has it and would be moved by it.
    else if(typeof node.nodeNumber !== 'number' || (!modelNode && numbers.has(node.nodeNumber))) node.nodeNumber = freeNumber++;
    node.animation = animation;
    node.odysseyModel = model;
    node.uuid = '';
    node.children?.forEach(visit);
  };
  if(animation.rootNode) visit(animation.rootNode);
  animation.nodes = [];
  const collect = (node: OdysseyModelAnimationNode) => { animation.nodes.push(node); node.children?.forEach(collect); };
  if(animation.rootNode) collect(animation.rootNode);
  animation.odysseyModel = model;
}

/** An animation node for each of the model's nodes, in the same tree. */
function mirrorTree(model: OdysseyModel, animation: OdysseyModelAnimation): OdysseyModelAnimationNode {
  const mirror = (node: OdysseyModelNode, parent?: OdysseyModelAnimationNode): OdysseyModelAnimationNode => {
    const an = new OdysseyModelAnimationNode(animation);
    an.name = String(node.name ?? '').toLowerCase();
    an.nodeType = OdysseyModelNodeType.Header;
    an.type = OdysseyModelNodeType.Header;
    an.parent = parent as OdysseyModelNode;
    an.children = (node.children ?? []).map((child) => mirror(child, an));
    return an;
  };
  return mirror(model.rootNode);
}

/** Add an empty animation, with a node for each of the model's. */
export function newAnimation(model: OdysseyModel, name: string, length = 1, transition = 0.25): OdysseyModelAnimation {
  const next = checkFreeName(model, name);
  const animation = new OdysseyModelAnimation();
  animation.name = next;
  animation.length = Math.max(0, length);
  animation.transition = Math.max(0, transition);
  animation.animRoot = String(model.rootNode?.name ?? '').toLowerCase();
  animation.modelName = animation.animRoot;
  animation.events = [];
  animation.rootNode = mirrorTree(model, animation);
  bindAnimationNodes(model, animation);
  model.animations.push(animation);
  return animation;
}

/**
 * Copy an animation of `source` (this model, or a supermodel it takes
 * animations from) into `model` under `name`.
 */
export function copyAnimation(model: OdysseyModel, source: OdysseyModel, animationName: string, name: string = animationName): OdysseyModelAnimation {
  const next = checkFreeName(model, name);
  if(!findAnimation(source, animationName)) throw new Error(`"${animationName}" isn't one of the animations.`);
  const written = OdysseyModelBinaryWriter.write(source, { preferSourceMdl: false, game: source.engine });
  const copy = OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
  const animation = findAnimation(copy, animationName)!;
  animation.name = next;
  bindAnimationNodes(model, animation);
  model.animations.push(animation);
  return animation;
}

export function renameAnimation(model: OdysseyModel, animation: OdysseyModelAnimation, name: string): void {
  animation.name = checkFreeName(model, name, animation);
}

export function deleteAnimation(model: OdysseyModel, animation: OdysseyModelAnimation): void {
  const i = model.animations.indexOf(animation);
  if(i < 0) throw new Error(`"${animation.name}" isn't one of the model's own animations.`);
  model.animations.splice(i, 1);
}

/** An animation's timing. A shorter length drops the keys and events past it. */
export function setAnimationTiming(animation: OdysseyModelAnimation, timing: { length?: number; transition?: number; animRoot?: string }): void {
  if(timing.length !== undefined){
    const length = Math.max(0, timing.length);
    if(!Number.isFinite(length)) throw new Error('The length must be a number of seconds.');
    animation.length = length;
    for(const node of animation.nodes ?? []){
      for(const controller of node.controllers.values()){
        controller.data = controller.data.filter((key) => key.time <= length + 1e-6);
        controller.frameCount = controller.data.length;
      }
      cutUnreadKeys(node, length);
    }
    animation.events = (animation.events ?? []).filter((event) => event.length <= length + 1e-6);
  }
  if(timing.transition !== undefined) animation.transition = Math.max(0, timing.transition);
  if(timing.animRoot !== undefined){
    const root = String(timing.animRoot).trim().toLowerCase();
    if(!/^[^\s]{1,32}$/.test(root)) throw new Error(`"${timing.animRoot}" isn't a node name.`);
    animation.animRoot = root;
  }
}

/** Keys of a kind the node's type has no use for aren't read into frames, and are saved as the file had them. */
function cutUnreadKeys(node: OdysseyModelAnimationNode, length: number): void {
  const source = node.controllerSource;
  if(!source?.keys.some((key) => key.frameCount && !key.controller?.data?.length)) return;
  const words: number[] = [];
  for(const key of source.keys){
    const times = new Float32Array(Uint32Array.from(key.times).buffer), width = key.values.length / (key.frameCount || 1);
    const kept = key.controller?.data?.length ? [...times.keys()] : [...times.keys()].filter((i) => times[i] <= length + 1e-6);
    key.values = Uint32Array.from(kept.flatMap((i) => [...key.values.slice(i * width, (i + 1) * width)]));
    key.times = Uint32Array.from(kept.map((i) => key.times[i]));
    key.frameCount = kept.length;
    key.timeKeyIndex = words.length;
    key.dataValueIndex = words.length + kept.length;
    words.push(...key.times, ...key.values);
  }
  source.data = Uint32Array.from(words);
}

/** Events: a name the game acts on (a footstep, a hit) at a time. Kept in time order. */
export function setAnimationEvent(animation: OdysseyModelAnimation, index: number | undefined, event: { time: number; name: string }): number {
  const name = String(event.name ?? '').trim();
  if(!/^[^\s]{1,32}$/.test(name)) throw new Error(`"${event.name}" isn't an event name (one word, up to 32 characters).`);
  const time = Math.max(0, Math.min(animation.length, event.time));
  animation.events ??= [];
  const entry = index !== undefined && animation.events[index] ? animation.events[index] : { length: 0, name: '' };
  entry.length = time;
  entry.name = name;
  if(!animation.events.includes(entry)) animation.events.push(entry);
  animation.events.sort((a, b) => a.length - b.length);
  return animation.events.indexOf(entry);
}

export function deleteAnimationEvent(animation: OdysseyModelAnimation, index: number): void {
  animation.events?.splice(index, 1);
}

/** Keys that hold three values (a vector or a colour). */
const THREE_VALUES = new Set<number>([
  OdysseyModelControllerType.Position,
  OdysseyModelControllerType.Color,
  OdysseyModelControllerType.SelfIllumColor,
  OdysseyModelControllerType.ColorStart,
  OdysseyModelControllerType.ColorMid,
  OdysseyModelControllerType.ColorEnd,
]);

/** How many values a key of this type holds on a node of `nodeType`: the number of a mesh's glow is an emitter's drag and a light's displacement. */
export function keyValueCount(type: number, nodeType: number): number {
  if(type === OdysseyModelControllerType.SelfIllumColor && nodeType & (OdysseyModelNodeType.Emitter | OdysseyModelNodeType.Light)) return 1;
  if(type === OdysseyModelControllerType.Orientation) return 4;
  return THREE_VALUES.has(type) ? 3 : 1;
}

/** The kinds of track a node of this type can hold, with their names. */
export function trackTypesFor(nodeType: number): { type: number; label: string }[] {
  const types = new Set<number>([OdysseyModelControllerType.Position, OdysseyModelControllerType.Orientation, OdysseyModelControllerType.Scale]);
  const all = Object.values(OdysseyModelControllerType).filter((v): v is number => typeof v === 'number');
  for(const type of all){
    if(controllerTypeToAscii(type, nodeType) !== `controller_${type}`) types.add(type);
  }
  return [...types].map((type) => ({ type, label: controllerTypeToAscii(type, nodeType) }));
}

/** The animation's node for a model node, added under its parent's when the animation lacks it. */
export function animationNodeFor(model: OdysseyModel, animation: OdysseyModelAnimation, name: string): OdysseyModelAnimationNode {
  const n = String(name ?? '').toLowerCase();
  const found = animation.nodes.find((node) => String(node.name ?? '').toLowerCase() === n);
  if(found) return found;
  const modelNode = model.nodes.get(n);
  if(!modelNode) throw new Error(`The model has no node named "${n}".`);
  const parent = modelNode.parent ? animationNodeFor(model, animation, modelNode.parent.name) : undefined;
  const node = new OdysseyModelAnimationNode(animation);
  node.name = n;
  node.nodeType = OdysseyModelNodeType.Header;
  node.type = OdysseyModelNodeType.Header;
  node.nameIndex = nameEntry(model, n);
  node.nodeNumber = typeof modelNode.nodeNumber === 'number' ? modelNode.nodeNumber : node.nameIndex;
  node.odysseyModel = model;
  if(parent){
    node.parent = parent;
    parent.children.push(node);
  }else{
    animation.rootNode = node;
  }
  animation.nodes.push(node);
  return node;
}

/** What a new key holds when nothing else says: the node's value at rest, or none at all. */
function restValue(model: OdysseyModel, nodeName: string, type: number): Partial<IOdysseyControllerFrameGeneric> {
  if(type === OdysseyModelControllerType.Position) return { x: 0, y: 0, z: 0 };
  const node = model.nodes.get(String(nodeName).toLowerCase());
  if(type === OdysseyModelControllerType.Orientation){
    const q = node?.quaternion;
    return { x: q?.x ?? 0, y: q?.y ?? 0, z: q?.z ?? 0, w: q?.w ?? 1 };
  }
  const rest = node?.controllers.get(type)?.data?.[0];
  if(keyValueCount(type, node?.nodeType ?? 0) === 3) return { x: rest?.x ?? 1, y: rest?.y ?? 1, z: rest?.z ?? 1 };
  return { value: typeof rest?.value === 'number' ? rest.value : (type === OdysseyModelControllerType.Scale ? 1 : 0) };
}

/** Add a track of keys of `type` to a node of the animation, with one key at `time`. */
export function addTrack(model: OdysseyModel, animation: OdysseyModelAnimation, nodeName: string, type: number, time = 0): void {
  const node = animationNodeFor(model, animation, nodeName);
  if(node.controllers.has(type)) throw new Error(`"${node.name}" already has a ${controllerTypeToAscii(type, model.nodes.get(node.name)?.nodeType ?? 0)} track.`);
  const nodeType = model.nodes.get(node.name)?.nodeType ?? node.nodeType;
  const frame = { time: Math.max(0, Math.min(animation.length, time)), ...restValue(model, node.name, type) } as IOdysseyControllerFrameGeneric;
  const controller = trackController(type, nodeType);
  controller.data.push(frame);
  controller.frameCount = 1;
  node.controllers.set(type, controller);
}

/** An empty track of keys of `type` for a node of `nodeType`. */
export function trackController(type: number, nodeType: number){
  return OdysseyControllerFactory.From({
    type, nodeType, frameCount: 0, timeKeyIndex: 0, dataValueIndex: 0,
    columnCount: keyValueCount(type, nodeType), supermodelLink: -1, data: [],
  });
}

export function deleteTrack(animation: OdysseyModelAnimation, nodeName: string, type: number): void {
  const n = String(nodeName ?? '').toLowerCase();
  const node = animation.nodes.find((entry) => String(entry.name ?? '').toLowerCase() === n);
  node?.controllers.delete(type);
}
