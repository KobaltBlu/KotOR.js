/**
 * Edit a room model as a model rather than as bytes: give it a new name,
 * turn it about its vertical axis, or swap its textures, then write it out
 * again with the binary writer.
 *
 * A room is placed in an area by its layout, which can't turn it, and
 * found by its name, so a room used somewhere new (or twice) is a copy
 * under a name of its own, with any turn built into the copy.
 *
 * @file editRoomModel.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { asWritten, keepWritten, writtenName } from "@engine/odyssey/writtenNames";

export class ModelTurnError extends Error {}

/** The longest name a game resource can have. */
export const RESREF_MAX_LENGTH = 16;

export interface RoomModelFiles {
  mdl: Uint8Array;
  mdx: Uint8Array;
}

export interface RoomModelEdit {
  /** Name the copy this: the model and its root node take it. */
  name?: string;
  /** Turn it this many quarter turns counter-clockwise, seen from above. */
  quarterTurns?: number;
  /** Swap textures by name: old name → new name (lightmaps too). */
  textures?: Record<string, string>;
}

/** Whether `name` can name a game resource. */
export function isResRef(name: string): boolean {
  return /^[a-z0-9_]{1,16}$/i.test(String(name ?? ""));
}

/** Read a room model's files, edit it, and write it out again. */
export function editRoomModelFiles(files: RoomModelFiles, edit: RoomModelEdit): RoomModelFiles {
  const model = OdysseyModel.FromBuffers(files.mdl, files.mdx, { preserveSourceBinary: false });
  if(edit.name) renameModel(model, edit.name);
  if(edit.quarterTurns) turnModel(model, edit.quarterTurns);
  if(edit.textures) retextureModel(model, edit.textures);
  const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false });
  return { mdl, mdx };
}

/** The model's name, as its header gives it. */
export function modelName(model: OdysseyModel): string {
  return String(model.geometryHeader?.modelName ?? "").toLowerCase();
}

/**
 * Give the model a new name. The root node takes it, as do the names of
 * its nodes and animations that start with the old name (a room's
 * lightmapped mesh is often named after it), so they stay unique to it.
 * Textures keep their names: the copy draws with the same images.
 */
export function renameModel(model: OdysseyModel, name: string): void {
  const next = String(name ?? "").toLowerCase();
  if(!isResRef(next)) throw new Error(`"${name}" isn't a valid model name (up to ${RESREF_MAX_LENGTH} letters, digits or underscores).`);
  const old = modelName(model);
  model.geometryHeader.modelName = next;
  const rename = (value: string) => {
    const lower = String(value ?? "").toLowerCase();
    return old && lower.startsWith(old) ? next + lower.slice(old.length) : value;
  };
  // The rest of a name keeps the file's spelling.
  const renameWritten = (value: string) => rename(value) === value ? value : next + value.slice(old.length);
  if(model.names?.length){
    model.writtenNames = model.names.map((n, i) => renameWritten(asWritten(n, model.writtenNames?.[i])));
    model.names = model.names.map((n) => rename(n));
  }
  const renameNode = (node: OdysseyModelNode) => {
    if(node.name) node.name = rename(node.name);
    node.children?.forEach(renameNode);
  };
  if(model.rootNode) renameNode(model.rootNode);
  // A text model is written from these, by name.
  model.nodes = new Map([...model.nodes].map(([key, node]) => [rename(key), node]));
  for(const animation of model.animations ?? []){
    if(animation.animRoot){
      const written = renameWritten(writtenName(animation, 'animRoot'));
      animation.animRoot = rename(animation.animRoot);
      keepWritten(animation, 'animRoot', written);
    }
    if(animation.modelName) animation.modelName = rename(animation.modelName);
    if(animation.rootNode) renameNode(animation.rootNode);
  }
}

/** The textures the model's meshes draw with, by name, lightmaps apart. */
export function modelTextures(model: OdysseyModel): { textures: string[]; lightmaps: string[] } {
  const textures = new Set<string>(), lightmaps = new Set<string>();
  const usable = (name: unknown) => {
    const value = String(name ?? "").trim().toLowerCase();
    return value && value !== "null" ? value : "";
  };
  const visit = (node: OdysseyModelNode) => {
    if(node instanceof OdysseyModelNodeMesh){
      for(const name of [node.textureMap1, node.textureMap3, node.textureMap4].map(usable)) if(name) textures.add(name);
      const lightmap = usable(node.textureMap2);
      if(lightmap) lightmaps.add(lightmap);
    }
    node.children?.forEach(visit);
  };
  if(model.rootNode) visit(model.rootNode);
  return { textures: [...textures].sort(), lightmaps: [...lightmaps].sort() };
}

/** Swap the model's textures by name (old → new); names not in `swap` stay. */
export function retextureModel(model: OdysseyModel, swap: Record<string, string>): void {
  const map = new Map(Object.entries(swap).map(([from, to]) => [from.toLowerCase(), String(to ?? "").toLowerCase()]));
  const next = (name: string) => {
    const to = map.get(String(name ?? "").toLowerCase());
    return to === undefined ? name : to;
  };
  const visit = (node: OdysseyModelNode) => {
    if(node instanceof OdysseyModelNodeMesh){
      for(const which of ["textureMap1", "textureMap2", "textureMap3", "textureMap4"] as const){
        const name = node[which];
        if(name) node[which] = next(name);
      }
    }
    node.children?.forEach(visit);
  };
  if(model.rootNode) visit(model.rootNode);
}

interface Turn {
  cos: number;
  sin: number;
  /** The turn as a quaternion about Z: (0, 0, qz, qw). */
  qz: number;
  qw: number;
}

/**
 * Turn the model a number of quarter turns counter-clockwise seen from
 * above. Each node is placed by its parent, so turning the nodes directly
 * under the root (and their keys in every animation) turns the whole model;
 * the geometry in each node's own space is left as it is. The model's
 * bounding box turns to match. The root must sit at the origin unturned, as
 * room models do: throws ModelTurnError when it doesn't.
 */
export function turnModel(model: OdysseyModel, quarterTurns: number): void {
  const turns = ((Math.round(quarterTurns) % 4) + 4) % 4;
  if(!turns) return;
  const half = (turns * Math.PI) / 4;
  const turn: Turn = {
    cos: [1, 0, -1, 0][turns],
    sin: [0, 1, 0, -1][turns],
    qz: Math.sin(half),
    qw: Math.cos(half),
  };
  if(!model.rootNode) throw new ModelTurnError("The model has no nodes.");
  checkRootUnturned(model.rootNode);
  model.rootNode.children.forEach((child) => turnNode(child, turn));
  for(const animation of model.animations ?? []){
    animation.rootNode?.children?.forEach((child) => turnNode(child, turn));
  }
  turnBounds(model, turn);
}

function checkRootUnturned(root: OdysseyModelNode): void {
  const p = root.position, q = root.quaternion;
  if(Math.abs(p.x) > 1e-4 || Math.abs(p.y) > 1e-4 || Math.abs(p.z) > 1e-4) throw new ModelTurnError("The model's root node is moved.");
  if(Math.abs(Math.abs(q.w) - 1) > 1e-4) throw new ModelTurnError("The model's root node is turned.");
  for(const frame of root.controllers.get(OdysseyModelControllerType.Position)?.data ?? []){
    if(Math.abs(frame.x) > 1e-4 || Math.abs(frame.y) > 1e-4 || Math.abs(frame.z) > 1e-4) throw new ModelTurnError("The model's root node is moved.");
  }
  for(const frame of root.controllers.get(OdysseyModelControllerType.Orientation)?.data ?? []){
    if(Math.abs(Math.abs(frame.w) - 1) > 1e-4) throw new ModelTurnError("The model's root node is turned.");
  }
}

function turnPoint(point: { x: number; y: number }, turn: Turn): void {
  const { x, y } = point;
  point.x = turn.cos * x - turn.sin * y;
  point.y = turn.sin * x + turn.cos * y;
}

/** (0, 0, qz, qw) · q, in place. */
function turnQuaternion(q: { x: number; y: number; z: number; w: number }, turn: Turn): void {
  const { x, y, z, w } = q;
  q.x = turn.qw * x - turn.qz * y;
  q.y = turn.qw * y + turn.qz * x;
  q.z = turn.qw * z + turn.qz * w;
  q.w = turn.qw * w - turn.qz * z;
}

function turnNode(node: OdysseyModelNode, turn: Turn): void {
  turnPoint(node.position, turn);
  turnQuaternion(node.quaternion, turn);
  const position = node.controllers.get(OdysseyModelControllerType.Position);
  if(position){
    // Bezier keys carry handles beside the point; each point turns once.
    const points = new Set<{ x: number; y: number }>();
    for(const frame of position.data){
      points.add(frame);
      for(const handle of [frame.a, frame.b, frame.c]) if(handle) points.add(handle);
    }
    points.forEach((point) => turnPoint(point, turn));
  }
  const orientation = node.controllers.get(OdysseyModelControllerType.Orientation);
  for(const frame of orientation?.data ?? []) turnQuaternion(frame, turn);
}

function turnBounds(model: OdysseyModel, turn: Turn): void {
  const mh = model.modelHeader;
  if(!mh || !(mh.boundingMinX <= mh.boundingMaxX && mh.boundingMinY <= mh.boundingMaxY)) return;
  const xs: number[] = [], ys: number[] = [];
  for(const x of [mh.boundingMinX, mh.boundingMaxX]){
    for(const y of [mh.boundingMinY, mh.boundingMaxY]){
      xs.push(turn.cos * x - turn.sin * y);
      ys.push(turn.sin * x + turn.cos * y);
    }
  }
  mh.boundingMinX = Math.min(...xs);
  mh.boundingMinY = Math.min(...ys);
  mh.boundingMaxX = Math.max(...xs);
  mh.boundingMaxY = Math.max(...ys);
}
