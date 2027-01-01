import type { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { animationNodeFor, deleteTrack, keyValueCount, trackController } from "@engine/odyssey/edit/editModelAnimation";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";
import { isNodeName } from "@engine/odyssey/edit/editModelNode";
import { parseOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAsciiParser";

/** A time in seconds, and one value, three (a place or a colour) or four (a rotation as x, y, z, w). */
export type EffectKey = [time: number, ...values: number[]];

/** An effect with no parts yet: only its root, and nothing that plays. */
export function newEffectModel(name: string, engine: OdysseyModelEngine): OdysseyModel {
  const root = String(name ?? '').trim().toLowerCase();
  if(!isNodeName(root)) throw new Error(`"${name}" isn't a model name.`);
  const model = parseOdysseyModelAscii([
    `newmodel ${root}`, `setsupermodel ${root} null`, 'classification effect', 'ignorefog 1', 'setanimationscale 1',
    `beginmodelgeom ${root}`, '  bmin -5 -5 -1', '  bmax 5 5 10', '  radius 7',
    `node dummy ${root}`, '  parent NULL', 'endnode',
    `endmodelgeom ${root}`, `donemodel ${root}`, '',
  ].join('\n'));
  model.engine = engine;
  return model;
}

function frame(type: number, nodeType: number, time: number, values: readonly number[]): IOdysseyControllerFrameGeneric {
  const count = keyValueCount(type, nodeType);
  if(values.length !== count || !values.every(Number.isFinite) || !Number.isFinite(time)) throw new Error(`A key of this kind holds ${count === 1 ? 'one number' : `${count} numbers`}.`);
  const [x, y, z, w] = values;
  return (count === 1 ? { time, value: x } : count === 3 ? { time, x, y, z } : { time, x, y, z, w }) as IOdysseyControllerFrameGeneric;
}

/** What a part has at rest, added when it holds no such value yet. For its place and rotation, see setNodeRestPosition and setNodeRestOrientation. */
export function putRestKey(node: OdysseyModelNode, type: number, values: readonly number[]): void {
  const controller = trackController(type, node.nodeType);
  controller.data.push(frame(type, node.nodeType, 0, values));
  controller.frameCount = 1;
  node.controllers.set(type, controller);
}

/** Give a part all of its keys of one kind at once, in place of those it had. Places are measured as the part's own is, from its parent. */
export function setTrackKeys(model: OdysseyModel, animation: OdysseyModelAnimation, nodeName: string, type: number, keys: readonly EffectKey[]): void {
  const node = animationNodeFor(model, animation, nodeName);
  if(!keys.length){
    node.controllers.delete(type);
    return;
  }
  const part = model.nodes.get(node.name);
  const nodeType = part?.nodeType ?? node.nodeType;
  const controller = trackController(type, nodeType);
  controller.data = [...keys].sort((a, b) => a[0] - b[0]).map(([time, ...values]) => {
    if(time < 0 || time > animation.length + 1e-6) throw new Error(`A key at ${time} s is outside the animation's ${animation.length} s.`);
    const key = frame(type, nodeType, time, values);
    // The file holds how far the part has moved.
    if(type === OdysseyModelControllerType.Position && part){
      key.x -= part.position.x;
      key.y -= part.position.y;
      key.z -= part.position.z;
    }
    return key;
  });
  controller.frameCount = controller.data.length;
  node.controllers.set(type, controller);
}

/** Have a model be written for another game from now on, also one that was read from a file of this one. */
export function setModelEngine(model: OdysseyModel, engine: OdysseyModelEngine): void {
  model.engine = engine;
  // Without the words its headers begin with, it gets those of the game it is written for.
  model.geometryHeader.functionPointer0 = 0;
  model.geometryHeader.functionPointer1 = 0;
  const clear = (node: OdysseyModelNode): void => {
    if(node.nodeType & OdysseyModelNodeType.Mesh) (node as OdysseyModelNodeMesh).functionPointer0 = 0;
    node.children?.forEach(clear);
  };
  if(model.rootNode) clear(model.rootNode);
  for(const animation of model.animations ?? []){
    animation.functionPointer0 = 0;
    clipMeshes(animation).forEach(clear);
  }
}

const EMITTER_SHOWS = [
  OdysseyModelControllerType.BirthRate, OdysseyModelControllerType.RandomBirthRate,
  OdysseyModelControllerType.AlphaStart, OdysseyModelControllerType.AlphaMid, OdysseyModelControllerType.AlphaEnd,
  OdysseyModelControllerType.SizeStart, OdysseyModelControllerType.SizeMid, OdysseyModelControllerType.SizeEnd,
];
const LIGHT_SHOWS = [OdysseyModelControllerType.Multiplier, OdysseyModelControllerType.Radius];

/** Have a part show nothing. The parts under it go on as they are. Its look can't be got back, so do this to a copy. */
export function silenceNode(model: OdysseyModel, node: OdysseyModelNode): void {
  if(node.nodeType & OdysseyModelNodeType.Mesh){
    const mesh = node as OdysseyModelNodeMesh;
    mesh.flagRender = false;
    mesh.flagShadow = false;
    return;
  }
  const isEmitter = !!(node.nodeType & OdysseyModelNodeType.Emitter);
  const shows = isEmitter ? EMITTER_SHOWS : node.nodeType & OdysseyModelNodeType.Light ? LIGHT_SHOWS : [];
  // These are models of their own, whatever the size of the particles.
  if(isEmitter) (node as OdysseyModelNodeEmitter).chunkResRef = '';
  for(const type of shows){
    node.controllers.delete(type);
    putRestKey(node, type, [0]);
    for(const animation of model.animations ?? []) deleteTrack(animation, node.name, type);
  }
}
