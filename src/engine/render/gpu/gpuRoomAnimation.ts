import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { AnimRun } from "@engine/odyssey/AnimRun";
import { isOverlayRun } from "@engine/odyssey/AnimRun";
import { startsWithRoom } from "@engine/module/area/roomLoopClips";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";

/** Whether a room clip plays on its own (see startsWithRoom) or from PlayRoomAnimation (scriptloopNN). */
export function isRoomLoopClip(name: string | undefined): boolean {
  return startsWithRoom(name) || (name ?? '').toLowerCase().includes('scriptloop');
}

interface ClipNode {
  name?: string;
  controllers?: Map<unknown, { frameCount?: number; data?: ArrayLike<unknown> }>;
  children?: ClipNode[];
  /** Mesh samples it plays. */
  animMesh?: { positionFrames: number; uvFrames: number };
}

function keyframed(node: ClipNode): boolean {
  if (node.animMesh && (node.animMesh.positionFrames > 0 || node.animMesh.uvFrames > 0)) return true;
  for (const controller of node.controllers?.values() ?? []) {
    if ((controller.frameCount ?? controller.data?.length ?? 0) > 1) return true;
  }
  return false;
}

/**
 * Lowercased names of a room's nodes that move or change: those a loop clip
 * keyframes (more than one key) or plays mesh samples on, everything under them, and dangly meshes.
 * Their meshes can't sit in the room's static bundle. In both games only the
 * room's object (see roomObjectNodes) is animated: a key on any other part
 * does nothing.
 */
export function animatedRoomNodes(model: Pick<OdysseyModel, 'rootNode' | 'animations'>, roomObjects: ReadonlySet<OdysseyModelNode>): Set<string> {
  const driven = new Set<string>();
  for (const clip of model.animations ?? []) {
    if (!isRoomLoopClip(clip.name)) continue;
    const visit = (node: ClipNode): void => {
      if (node.name && keyframed(node)) driven.add(node.name.toLowerCase());
      for (const child of node.children ?? []) visit(child);
    };
    if (clip.rootNode) visit(clip.rootNode as ClipNode);
    for (const node of clip.nodes ?? []) if (node.name && keyframed(node as ClipNode)) driven.add(node.name.toLowerCase());
  }
  const animated = new Set<string>();
  const walk = (node: OdysseyModelNode, inherited: boolean): void => {
    const name = (node.name ?? '').toLowerCase();
    const moving = inherited || (driven.has(name) && roomObjects.has(node)) || (node.nodeType & OdysseyModelNodeType.Dangly) !== 0;
    if (moving && name) animated.add(name);
    for (const child of node.children ?? []) walk(child, moving);
  };
  if (model.rootNode) walk(model.rootNode, false);
  return animated;
}

/**
 * The nodes of a room that stand in it as an object of their own: everything
 * under the node named after the room with an "a" on the end. Both games light
 * them like any object, by the area's ambient light, its sun and the nearest
 * lights, not like the room's walls.
 */
export function roomObjectNodes(model: Pick<OdysseyModel, 'rootNode'>, roomName: string): Set<OdysseyModelNode> {
  const objectName = `${roomName}a`.toLowerCase();
  const nodes = new Set<OdysseyModelNode>();
  const visit = (node: OdysseyModelNode, inside: boolean): void => {
    const within = inside || (node.name ?? '').toLowerCase() === objectName;
    if (within) nodes.add(node);
    for (const child of node.children ?? []) visit(child, within);
  };
  if (model.rootNode) visit(model.rootNode, false);
  return nodes;
}

/** Lowercased names of a room's lights among its animated nodes. */
export function animatedRoomLights(model: Pick<OdysseyModel, 'rootNode'>, animated: ReadonlySet<string>): Set<string> {
  const lights = new Set<string>();
  const visit = (node: OdysseyModelNode): void => {
    const name = (node.name ?? '').toLowerCase();
    if ((node.nodeType & OdysseyModelNodeType.Light) !== 0 && animated.has(name)) lights.add(name);
    for (const child of node.children ?? []) visit(child);
  };
  if (model.rootNode) visit(model.rootNode);
  return lights;
}

/** Whether a room model has emitters (they simulate on a live room model). */
export function roomHasEmitters(model: Pick<OdysseyModel, 'rootNode'>): boolean {
  const visit = (node: OdysseyModelNode): boolean =>
    (node.nodeType & OdysseyModelNodeType.Emitter) !== 0 || (node.children ?? []).some(visit);
  return !!model.rootNode && visit(model.rootNode);
}

/** Whether a room model has reference nodes (each hangs a live model of its own). */
export function roomHasReferences(model: Pick<OdysseyModel, 'rootNode'>): boolean {
  const visit = (node: OdysseyModelNode): boolean =>
    (node.nodeType & OdysseyModelNodeType.Reference) !== 0 || (node.children ?? []).some(visit);
  return !!model.rootNode && visit(model.rootNode);
}

/** What playRoomScriptClips needs of a room's live model. */
interface ScriptClipModel {
  animLoops: unknown[];
  animationManager: { runs: AnimRun[] };
  playOverlay(name: string, loop: boolean): boolean;
  stopOverlay(): void;
}

/**
 * Keep a room's scripted clips (oldest first) looping over the model's own.
 * With `alone` the newest stops everything else the model plays.
 */
export function playRoomScriptClips(model: ScriptClipModel, clips: readonly string[] | undefined, alone: boolean): void {
  if (!clips?.length) return;
  const running = (name: string) => model.animationManager.runs.find((run) => isOverlayRun(run) && run.animation?.name?.toLowerCase() === name);
  for (const name of clips) {
    if (running(name)) continue;
    if (alone) {
      model.animLoops = [];
      model.stopOverlay();
    }
    model.playOverlay(name, true);
  }
  // A clip asked for again goes on from where it is, but over the others.
  const runs = model.animationManager.runs;
  const newest = running(clips[clips.length - 1]);
  if (newest && runs[runs.length - 1] !== newest) {
    runs.splice(runs.indexOf(newest), 1);
    runs.push(newest);
  }
}
