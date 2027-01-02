/**
 * Edits to a model's node tree: adding, removing, copying and moving nodes.
 *
 * A node is known to the game by the entry its name index points at in the
 * model's name list, and its node number matches that index, or in a model
 * with a supermodel one past every number in use. A new node takes the next
 * free entry; a removed node's name stays in the list
 * (shipped models carry names no node uses), so no other node's index moves.
 *
 * A skin names its bones by their place in a depth-first walk of the node
 * tree, and keeps one inverse rest pose per node in that order. Any change
 * to the tree moves those places, so each edit here maps every skin's bones
 * from the old walk to the new one.
 *
 * @file editModelTree.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { parseOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAsciiParser";
import { animationNodeFor } from "@engine/odyssey/edit/editModelAnimation";
import { isNodeName, setNodeRestOrientation, setNodeRestPosition } from "@engine/odyssey/edit/editModelNode";
import { hasSupermodel } from "@engine/odyssey/edit/numberNodes";
import { writtenName } from "@engine/odyssey/writtenNames";
import { Matrix4, Quaternion, Vector3 } from "@math";

/** Kinds of node that can be added empty. Meshes come from copies or imports. */
export type NewNodeKind = 'dummy' | 'light' | 'emitter' | 'reference';

/** The model's geometry nodes, depth first: the order a skin's bones are counted in. */
export function nodesDepthFirst(model: OdysseyModel): OdysseyModelNode[] {
  const list: OdysseyModelNode[] = [];
  const walk = (node: OdysseyModelNode) => {
    list.push(node);
    node.children?.forEach(walk);
  };
  if(model.rootNode) walk(model.rootNode);
  return list;
}

function isSkin(node: OdysseyModelNode): node is OdysseyModelNodeSkin {
  return !!((node.nodeType ?? 0) & OdysseyModelNodeType.Skin) && Array.isArray((node as OdysseyModelNodeSkin).bone_parts);
}

/** The bone slots a skin's vertices use: those its node map points back to. */
function usedSlots(skin: OdysseyModelNodeSkin): Map<number, number> {
  const slots = new Map<number, number>();
  (skin.bone_mapping ?? []).forEach((slot, place) => {
    if(slot >= 0 && skin.bone_parts?.[slot] === place) slots.set(slot, place);
  });
  return slots;
}

/**
 * Change the tree, then put each skin's bones back on the same nodes.
 * Throws, leaving the model as it was, if the change would take away a
 * bone a remaining skin uses.
 */
export function changeNodeTree(model: OdysseyModel, change: () => void): void {
  const before = nodesDepthFirst(model);
  const placeBefore = new Map(before.map((node, i) => [node, i]));
  const skinBones = new Map<OdysseyModelNodeSkin, Map<number, OdysseyModelNode>>();
  for(const node of before){
    if(!isSkin(node)) continue;
    // A skin's tables follow the walk only when they have a row per node.
    if((node.bone_mapping?.length ?? 0) !== before.length) continue;
    const bones = new Map<number, OdysseyModelNode>();
    for(const [slot, place] of usedSlots(node)) bones.set(slot, before[place]);
    skinBones.set(node, bones);
  }

  change();

  const after = nodesDepthFirst(model);
  const placeAfter = new Map(after.map((node, i) => [node, i]));
  for(const node of after){
    if(!isSkin(node) || skinBones.has(node)) continue;
    // A copy of a skin in this model was made against the old walk.
    if((node.bone_mapping?.length ?? 0) !== before.length) continue;
    const bones = new Map<number, OdysseyModelNode>();
    for(const [slot, place] of usedSlots(node)) bones.set(slot, before[place]);
    skinBones.set(node, bones);
  }

  for(const [skin, bones] of skinBones){
    if(!placeAfter.has(skin)) continue;
    for(const bone of bones.values()){
      if(!placeAfter.has(bone)) throw new Error(`"${skin.name}" uses "${bone.name}" as a bone.`);
    }
  }

  for(const [skin, bones] of skinBones){
    if(!placeAfter.has(skin)) continue;
    function reorder<T>(rows: T[] | undefined, blank: () => T): T[] {
      return after.map((node) => {
        const was = placeBefore.get(node);
        return was !== undefined && rows && was < rows.length ? rows[was] : blank();
      });
    }
    skin.bone_mapping = reorder(skin.bone_mapping, () => -1);
    skin.bone_quaternions = reorder(skin.bone_quaternions, () => new Quaternion(0, 0, 0, 1));
    skin.bone_translations = reorder(skin.bone_translations, () => new Vector3(0, 0, 0));
    if(skin.bone_constants?.length === before.length) skin.bone_constants = reorder(skin.bone_constants, () => 0);
    skin.bone_inverse_matrix = skin.bone_translations.map((t, i) =>
      new Matrix4().compose(t, skin.bone_quaternions[i], new Vector3(1, 1, 1)));
    for(const [slot, bone] of bones) skin.bone_parts[slot] = placeAfter.get(bone)!;
  }

  // A model with a supermodel counts its nodes too, and an animation counts
  // its model's, so each count moves by what was added or taken away.
  const more = after.length - before.length;
  const header = model.geometryHeader;
  if(header) header.nodeCount = header.nodeCount ? header.nodeCount + more : after.length;
  for(const animation of model.animations ?? []) if(animation.nodeCount) animation.nodeCount += more;
}

/** Give a node a place in the model's name list: its name's unused entry, else a new one. */
function claimName(model: OdysseyModel, node: OdysseyModelNode, taken: Set<number>, added: OdysseyModelNode[]): void {
  model.names ??= [];
  let index = model.names.findIndex((name, i) => String(name).toLowerCase() === node.name && !taken.has(i));
  if(index < 0){
    index = model.names.length;
    model.names.push(node.name);
    (model.writtenNames ??= [])[index] = writtenName(node, 'name');
  }
  taken.add(index);
  node.nameIndex = index;
  node.nodeNumber = index;
  if(hasSupermodel(model)){
    // A number the supermodel has for another node would let its clips move this one.
    let last = (model.geometryHeader?.nodeCount ?? 0) - 1;
    for(const other of model.nodes.values()) if(other !== node && typeof other.nodeNumber === 'number' && other.nodeNumber !== 0xffff) last = Math.max(last, other.nodeNumber);
    for(const other of added) last = Math.max(last, other.nodeNumber);
    node.nodeNumber = last + 1;
  }
  node.uuid = '';
}

/** Name indices held by the model's nodes. */
function namesInUse(model: OdysseyModel): Set<number> {
  const used = new Set<number>();
  for(const node of model.nodes.values()) if(typeof node.nameIndex === 'number') used.add(node.nameIndex);
  return used;
}

/** A free node name: the one asked for, else it with the lowest number on the end that's free. */
export function freeNodeName(model: OdysseyModel, wanted: string, also: Set<string> = new Set()): string {
  const base = String(wanted ?? '').trim().toLowerCase().replace(/\s+/g, '_') || 'node';
  const free = (name: string) => !model.nodes.has(name) && !also.has(name);
  if(free(base) && isNodeName(base)) return base;
  const stem = base.replace(/\d+$/, '').slice(0, 28) || 'node';
  for(let i = 1; i < 10000; i++){
    const name = `${stem}${i}`;
    if(free(name)) return name;
  }
  throw new Error(`No free name like "${wanted}".`);
}

/**
 * Put a tree of nodes from another model under `parent`. The nodes are
 * renamed where their names are taken and join this model's name list.
 * Returns the top node.
 */
function graft(model: OdysseyModel, parent: OdysseyModelNode, top: OdysseyModelNode, index?: number): OdysseyModelNode {
  const taken = namesInUse(model);
  const added = new Set<string>();
  const nodes: OdysseyModelNode[] = [];
  const collect = (node: OdysseyModelNode) => { nodes.push(node); node.children?.forEach(collect); };
  collect(top);
  for(const node of nodes){
    node.name = freeNodeName(model, node.name, added);
    added.add(node.name);
    node.odysseyModel = model;
    // Where it sat in the file it came from means nothing in this one.
    (node as { nodePosition?: number }).nodePosition = -1;
    claimName(model, node, taken, nodes.slice(0, nodes.indexOf(node)));
  }
  top.parent = parent;
  if(index === undefined || index < 0 || index > parent.children.length) parent.children.push(top);
  else parent.children.splice(index, 0, top);
  for(const node of nodes) model.nodes.set(node.name, node);
  return top;
}

/** The game the model was read for, for writing a copy of it the same way. */
function copyOf(model: OdysseyModel): OdysseyModel {
  const written = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return OdysseyModel.FromBuffers(written.mdl, written.mdx, { preserveSourceBinary: false });
}

/** A node of the copy that stands for `node` in `model`. */
function counterpart(copy: OdysseyModel, node: OdysseyModelNode): OdysseyModelNode {
  const found = copy.nodes.get(String(node.name).toLowerCase());
  if(!found) throw new Error(`"${node.name}" wasn't found in the copy.`);
  return found;
}

function detach(node: OdysseyModelNode): void {
  const siblings = node.parent?.children;
  if(siblings){
    const i = siblings.indexOf(node);
    if(i >= 0) siblings.splice(i, 1);
  }
}

/** Whether `node` is `ancestor` or below it. */
export function isWithin(node: OdysseyModelNode | undefined, ancestor: OdysseyModelNode): boolean {
  for(let at = node; at; at = at.parent) if(at === ancestor) return true;
  return false;
}

/** A model holding only this node and those below it, ready to be pasted into another. */
export function copyNodeTree(model: OdysseyModel, node: OdysseyModelNode): OdysseyModel {
  if(node === model.rootNode) throw new Error("The model's root can't be copied.");
  return copyOf(model);
}

/** Paste the node named `name` of a copy made by {@link copyNodeTree}, and those below it, under `parent`. */
export function pasteNodeTree(model: OdysseyModel, parent: OdysseyModelNode, copy: OdysseyModel, name: string): OdysseyModelNode {
  const source = copy.nodes.get(String(name).toLowerCase());
  if(!source) throw new Error(`The copied node "${name}" is gone.`);
  const skins: string[] = [];
  const check = (node: OdysseyModelNode) => { if(isSkin(node)) skins.push(node.name); node.children?.forEach(check); };
  check(source);
  const sameModel = copy.names.join('\0') === model.names.join('\0')
    && nodesDepthFirst(copy).length === nodesDepthFirst(model).length;
  if(skins.length && !sameModel){
    throw new Error(`Skins (${skins.join(', ')}) only move between copies of the same model: their bones are its nodes.`);
  }
  detach(source);
  let top!: OdysseyModelNode;
  changeNodeTree(model, () => { top = graft(model, parent, source); });
  return top;
}

/** Copy a node and those below it beside it, under new names. */
export function duplicateNode(model: OdysseyModel, node: OdysseyModelNode): OdysseyModelNode {
  if(!node.parent || node === model.rootNode) throw new Error("The model's root can't be duplicated.");
  const source = counterpart(copyOf(model), node);
  detach(source);
  const parent = node.parent;
  let top!: OdysseyModelNode;
  changeNodeTree(model, () => { top = graft(model, parent, source, parent.children.indexOf(node) + 1); });
  return top;
}

const NEW_NODE_TEXT: Record<NewNodeKind, string[]> = {
  dummy: [],
  light: [
    '  ambientonly 0', '  isdynamic 0', '  affectdynamic 1', '  shadow 1', '  lightpriority 5', '  fadinglight 1',
    '  color 1 1 1', '  radius 5', '  multiplier 1',
  ],
  emitter: [
    '  update fountain', '  render normal', '  blend normal', '  texture fxpa_flare', '  xgrid 1', '  ygrid 1',
    '  spawntype 0', '  twosidedtex 0', '  loop 0', '  renderorder 0',
    '  birthrate 10', '  lifeexp 1', '  velocity 1', '  sizestart 0.2', '  sizeend 0.2',
    '  alphastart 1', '  alphaend 0', '  colorstart 1 1 1', '  colorend 1 1 1', '  xsize 0', '  ysize 0',
  ],
  reference: ['  refmodel NULL', '  reattachable 0'],
};

/** Add an empty node of a kind under `parent`, named `name` or one like it that's free. */
export function addNode(model: OdysseyModel, parent: OdysseyModelNode, kind: NewNodeKind, name: string = kind): OdysseyModelNode {
  return addNodeFromText(model, parent, kind, name, NEW_NODE_TEXT[kind]);
}

/** A mesh's shape: corners with a place on the picture each, and triangles of corners. */
export interface NewMesh {
  texture: string;
  vertices: readonly (readonly [number, number, number])[];
  uvs: readonly (readonly [number, number])[];
  faces: readonly (readonly [number, number, number])[];
}

/** Add a mesh under `parent` that shows a picture. One whose picture is added to the scene shows it in its own colours: its glow colour does nothing. */
export function addGlowingMesh(model: OdysseyModel, parent: OdysseyModelNode, name: string, { texture, vertices, uvs, faces }: NewMesh): OdysseyModelNode {
  if(!/^\w{1,32}$/.test(texture)) throw new Error(`"${texture}" isn't a picture's name.`);
  if(uvs.length !== vertices.length) throw new Error('Each corner needs a place on the picture.');
  if(faces.some((face) => face.some((i) => !vertices[i]))) throw new Error('A triangle uses a corner that is not there.');
  return addNodeFromText(model, parent, 'trimesh', name, [
    '  alpha 1', '  scale 1', '  selfillumcolor 1 1 1', '  diffuse 1 1 1', '  ambient 1 1 1',
    '  transparencyhint 1', '  shadow 0', '  beaming 0', '  render 1', `  bitmap ${texture}`,
    `  verts ${vertices.length}`, ...vertices.map((v) => `    ${v.join(' ')}`),
    `  tverts ${uvs.length}`, ...uvs.map((v) => `    ${v.join(' ')}`),
    `  faces ${faces.length}`, ...faces.map((f) => `    ${f.join(' ')}  1  ${f.join(' ')}  1`),
  ]);
}

function addNodeFromText(model: OdysseyModel, parent: OdysseyModelNode, kind: string, name: string, lines: readonly string[]): OdysseyModelNode {
  const wanted = freeNodeName(model, name);
  const text = [
    'newmodel zz_new', 'setsupermodel zz_new NULL', 'classification other', 'setanimationscale 1',
    'beginmodelgeom zz_new',
    'node dummy zz_new', '  parent NULL', 'endnode',
    `node ${kind} ${wanted}`, '  parent zz_new', '  position 0 0 0', '  orientation 0 0 0 0', ...lines, 'endnode',
    'endmodelgeom zz_new', 'donemodel zz_new', '',
  ].join('\n');
  const made = parseOdysseyModelAscii(text);
  made.engine = model.engine;
  const source = counterpart(copyOf(made), { name: wanted } as OdysseyModelNode);
  detach(source);
  let top!: OdysseyModelNode;
  changeNodeTree(model, () => { top = graft(model, parent, source); });
  return top;
}

/** Remove a node and those below it, and their keys in the animations. */
export function deleteNode(model: OdysseyModel, node: OdysseyModelNode): void {
  if(!node.parent || node === model.rootNode) throw new Error("The model's root can't be deleted.");
  const gone: OdysseyModelNode[] = [];
  const collect = (n: OdysseyModelNode) => { gone.push(n); n.children?.forEach(collect); };
  collect(node);
  const removing = new Set(gone);
  const walk = nodesDepthFirst(model);
  for(const skin of walk){
    if(!isSkin(skin) || removing.has(skin) || (skin.bone_mapping?.length ?? 0) !== walk.length) continue;
    for(const place of usedSlots(skin).values()){
      if(removing.has(walk[place])) throw new Error(`"${skin.name}" uses "${walk[place].name}" as a bone.`);
    }
  }
  const names = new Set(gone.map((n) => String(n.name).toLowerCase()));
  changeNodeTree(model, () => detach(node));
  for(const n of gone) model.nodes.delete(String(n.name).toLowerCase());

  for(const animation of model.animations ?? []){
    animation.nodes = (animation.nodes ?? []).filter((n) => !names.has(String(n.name).toLowerCase()));
    const prune = (n: OdysseyModelNode) => {
      const kept: OdysseyModelNode[] = [];
      for(const child of n.children ?? []){
        prune(child);
        if(names.has(String(child.name).toLowerCase())){
          // Keys for nodes still in the model stay, under the removed node's parent.
          for(const grandchild of child.children ?? []){ grandchild.parent = n; kept.push(grandchild); }
        }else{
          kept.push(child);
        }
      }
      n.children = kept;
    };
    if(animation.rootNode) prune(animation.rootNode);
  }
}

/** A node's rest transform relative to the model. */
function worldMatrix(node: OdysseyModelNode | undefined): Matrix4 {
  const chain: OdysseyModelNode[] = [];
  for(let at = node; at; at = at.parent) chain.unshift(at);
  const m = new Matrix4();
  const one = new Vector3(1, 1, 1);
  for(const n of chain) m.multiplyMatrices(m.clone(), new Matrix4().compose(n.position, n.quaternion, one));
  return m;
}

/**
 * Move a node under another parent, at `index` among its children (the
 * end when left out). It keeps where it is in the model.
 */
export function reparentNode(model: OdysseyModel, node: OdysseyModelNode, parent: OdysseyModelNode, index?: number): void {
  if(node === model.rootNode) throw new Error("The model's root can't be moved.");
  if(isWithin(parent, node)) throw new Error(`"${parent.name}" is below "${node.name}".`);
  const world = worldMatrix(node);
  const local = new Matrix4().multiplyMatrices(worldMatrix(parent).invert(), world);
  const position = new Vector3();
  const quaternion = new Quaternion();
  local.decompose(position, quaternion, new Vector3());
  changeNodeTree(model, () => {
    const sameParent = node.parent === parent;
    const was = parent.children.indexOf(node);
    detach(node);
    let at = index ?? parent.children.length;
    if(index !== undefined && sameParent && was >= 0 && was < at) at--;
    parent.children.splice(Math.max(0, Math.min(at, parent.children.length)), 0, node);
    node.parent = parent;
  });
  moveInAnimations(model, node, parent);
  setNodeRestPosition(node, position);
  setNodeRestOrientation(node, quaternion);
}

/** A clip moves a node only where its own tree has it, so it goes under the new parent there too. */
function moveInAnimations(model: OdysseyModel, node: OdysseyModelNode, parent: OdysseyModelNode): void {
  const name = String(node.name).toLowerCase();
  for(const animation of model.animations ?? []){
    // Some of the games' models move a node twice in one clip, or have two nodes of one name. They go by number then.
    const named = animation.nodes.filter((entry) => String(entry.name).toLowerCase() === name);
    const numbered = named.filter((entry) => entry.nodeNumber === node.nodeNumber);
    for(const bone of named.length > 1 && numbered.length ? numbered : named.slice(0, 1)){
      const to = animationNodeFor(model, animation, parent.name);
      if(bone.parent === to) continue;
      const from = bone.parent ?? animation.nodes.find((entry) => entry.children.includes(bone));
      if(from) from.children = from.children.filter((child) => child !== bone);
      to.children.push(bone);
      bone.parent = to;
    }
  }
}
