/**
 * The edits a model can be given, each with what it should change. The
 * expected values are worked out from the original file's own fields, and a
 * change that isn't expected is a failure.
 */
import { OdysseyModelControllerType as Key } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelEmitterFlag } from '@core/enums/odyssey/OdysseyModelEmitterFlag';
import type { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import type { OdysseyModelNode } from '@engine/odyssey/OdysseyModelNode';
import { OdysseyModelNodeMesh } from '@engine/odyssey/OdysseyModelNodeMesh';
import { addTrack, copyAnimation, deleteAnimation, deleteAnimationEvent, deleteTrack, newAnimation, renameAnimation, setAnimationEvent, setAnimationTiming, trackTypesFor } from '@engine/odyssey/edit/editModelAnimation';
import { centerMeshPivot, flipFaces, GeometryEditError, hasGeometry, rebuildAabbTree, recalculateNormals, scaleMesh } from '@engine/odyssey/edit/editModelGeometry';
import { renameNode, restKeys, setEmitterFlag, setNodeRestOrientation, setNodeRestPosition, setRestKey } from '@engine/odyssey/edit/editModelNode';
import { addGlowingMesh, addNode, copyNodeTree, deleteNode, duplicateNode, nodesDepthFirst, pasteNodeTree, reparentNode } from '@engine/odyssey/edit/editModelTree';
import { ModelTurnError, modelTextures, renameModel, retextureModel, turnModel } from '@engine/odyssey/edit/editRoomModel';
import { cutModelAtPlane, isCuttableMesh } from '@engine/odyssey/edit/cutModel';
import { changedFields, FieldValue, ModelFile, sameValue, showValue } from './modelFileFields';

type Fields = Map<string, FieldValue>;
export interface EditContext {
  file: ModelFile;
  /** A number of the model's own, for picking differently in each. */
  pick: number;
  /** Another model to paste from, and its fields. */
  donor?: { model: OdysseyModel; file: ModelFile };
  /** The supermodel, where the game has it. */
  parent?: { model: OdysseyModel; file: ModelFile };
}

export class Expected {
  readonly want = new Map<string, FieldValue | undefined>();
  private readonly may: ((key: string) => boolean)[] = [];
  private readonly checks: ((after: Fields) => string[])[] = [];
  set(key: string, value: FieldValue | undefined): this { this.want.set(key, value); return this; }
  allow(...keys: (string | ((key: string) => boolean))[]): this { for (const key of keys) this.may.push(typeof key === 'string' ? (k) => k === key : key); return this; }
  check(test: (after: Fields) => string[]): this { this.checks.push(test); return this; }
  near(key: string, values: number[], tolerance: number): this {
    return this.allow(key).check((after) => {
      const got = numbers(after, key);
      const off = got.length !== values.length ? Infinity : Math.max(0, ...values.map((v, i) => Math.abs(v - got[i])));
      return off <= tolerance ? [] : [`${key}: off by ${off}: wanted ${values.slice(0, 8).join(' ')}, got ${got.slice(0, 8).join(' ')}`];
    });
  }
  problems(before: Fields, after: Fields): string[] {
    const out: string[] = [];
    for (const key of changedFields(before, after)) {
      if (this.want.has(key) || this.may.some((test) => test(key))) continue;
      out.push(`unasked change ${key}: ${showValue(before.get(key))} -> ${showValue(after.get(key))}`);
    }
    for (const [key, value] of this.want) {
      if (value === undefined ? after.has(key) : !sameValue(value, after.get(key))) out.push(`wrong ${key}: wanted ${showValue(value)}, got ${showValue(after.get(key))}`);
    }
    for (const test of this.checks) out.push(...test(after));
    return out;
  }
}

export interface EditCase {
  name: string;
  /** Make the edit; nothing back means the model has nothing it applies to. */
  run(model: OdysseyModel, context: EditContext): Expected | undefined;
}

// ---- small tools ----------------------------------------------------------

const f = Math.fround;
const join = (...values: number[]) => values.map(f).join(' ');
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
const asBytes = (values: number[]): Uint8Array => new Uint8Array(new Float32Array(values).buffer);

/** A field as numbers: text lists, or an array of floats (packed turns unpacked). */
function numbers(fields: Fields, key: string): number[] {
  const value = fields.get(key);
  if (value === undefined) return [];
  if (!(value instanceof Uint8Array)) return String(value).split(' ').map(Number);
  const v = view(value), out: number[] = [];
  const how = key.endsWith('.values') ? String(fields.get(key.replace(/values$/, 'how'))).split(' ') : undefined;
  if (how && /\/key\.20(#\d+)?\.values$/.test(key) && how[2] === '2') {
    for (let i = 0; i < value.length; i += 4) {
      const word = v.getUint32(i, true), x = (word & 2047) / 1023 - 1, y = ((word >>> 11) & 2047) / 1023 - 1, z = (word >>> 22) / 511 - 1, s = x * x + y * y + z * z;
      if (s <= 1) out.push(x, y, z, Math.sqrt(1 - s)); else out.push(x / Math.sqrt(s), y / Math.sqrt(s), z / Math.sqrt(s), 0);
    }
    return out;
  }
  for (let i = 0; i + 3 < value.length; i += 4) out.push(v.getFloat32(i, true));
  return out;
}

/** Each node with the name it has in the fields. */
function nodeIds(nodes: OdysseyModelNode[]): Map<OdysseyModelNode, string> {
  const used = new Map<string, number>(), ids = new Map<OdysseyModelNode, string>();
  for (const node of nodes) {
    const name = String(node.name).toLowerCase(), seen = (used.get(name) ?? 0) + 1;
    used.set(name, seen);
    ids.set(node, seen > 1 ? `<${name}#${seen}>` : `<${name}>`);
  }
  return ids;
}
const subtree = (node: OdysseyModelNode): OdysseyModelNode[] => [node, ...(node.children ?? []).flatMap(subtree)];
const clipIds = (model: OdysseyModel) => {
  const used = new Map<string, number>();
  return model.animations.map((clip) => { const name = String(clip.name).toLowerCase(), seen = (used.get(name) ?? 0) + 1; used.set(name, seen); return seen > 1 ? `{${name}#${seen}}` : `{${name}}`; });
};
/** The key of a type the game ends up with: the last, where a node has two. */
const lastKey = (fields: Fields, prefix: string, type: number): string | undefined =>
  String(fields.get(`${prefix}keys`) ?? '').split(' ').filter((name) => name.split('#')[0] === String(type)).pop();

/** Nodes an edit can name without doubt: no other has the name. */
function loneNodes(model: OdysseyModel): OdysseyModelNode[] {
  const nodes = nodesDepthFirst(model), count = new Map<string, number>();
  for (const node of nodes) count.set(String(node.name).toLowerCase(), (count.get(String(node.name).toLowerCase()) ?? 0) + 1);
  const listed = new Map<string, number>();
  for (const name of model.names) listed.set(String(name).toLowerCase(), (listed.get(String(name).toLowerCase()) ?? 0) + 1);
  return nodes.filter((node) => count.get(String(node.name).toLowerCase()) === 1 && listed.get(String(node.name).toLowerCase()) === 1);
}
const middleOf = (model: OdysseyModel) => loneNodes(model).find((node) => node.parent && node.children?.length);
const tipOf = (model: OdysseyModel) => loneNodes(model).reverse().find((node) => node.parent && !node.children?.length);
const bones = (file: ModelFile) => new Set([...file.fields].filter(([key]) => key.endsWith('/skin.slots')).flatMap(([, value]) => String(value).split(' ')));
const meshes = (model: OdysseyModel) => nodesDepthFirst(model).filter((node): node is OdysseyModelNodeMesh => node instanceof OdysseyModelNodeMesh);

/** The fields with nodes under new names: everything that names a node follows. */
function renamed(before: Fields, names: Map<string, string>, whole: (name: string) => string): Fields {
  const swap = (text: string) => text.replace(/<([^>#]*)(#\d+)?>/g, (all, name, again) => names.has(name) ? `<${names.get(name)!.toLowerCase()}${again ?? ''}>` : all);
  const out: Fields = new Map();
  for (const [key, value] of before) {
    let next = value;
    if (typeof value === 'string') {
      if (/(^|\/)n:<[^>]*>\/name$/.test(key)) next = whole(value);
      else if (key === 'model/names') next = value.split('|').map(whole).join('|');
      else if (/^a:.*\}\/animRoot$/.test(key)) next = whole(value);
      else next = swap(value);
    }
    out.set(swap(key), next);
  }
  return out;
}
function expectAll(before: Fields, wanted: Fields): Expected {
  const expected = new Expected();
  for (const [key, value] of wanted) if (!sameValue(value, before.get(key))) expected.set(key, value);
  for (const key of before.keys()) if (!wanted.has(key)) expected.set(key, undefined);
  return expected;
}

/** What is wrong with a mesh's own numbers: faces off their planes, stale copies and bounds, a walkmesh tree that misses faces. */
export function meshFaults(fields: Fields, prefix: string): string[] {
  const out: string[] = [], count = Number(fields.get(`${prefix}mesh.vertexCount`)), faces = Number(fields.get(`${prefix}mesh.faceCount`));
  const at = numbers(fields, `${prefix}row.position`), corners = fields.get(`${prefix}mesh.faceCorners`) as Uint8Array, beside = fields.get(`${prefix}mesh.faceNeighbors`) as Uint8Array;
  if (!at.length || !faces) return out;
  const copy = fields.get(`${prefix}mesh.vertexCopy`);
  if (copy && !sameValue(copy, fields.get(`${prefix}row.position`))) out.push('stale vertex copy');
  const c = view(corners), n = view(beside), plane = view(fields.get(`${prefix}mesh.facePlanes`) as Uint8Array);
  const size = Math.max(1, ...at.map(Math.abs));
  let offPlane = 0, badCorner = 0, badNeighbor = 0;
  for (let i = 0; i < faces; i++) for (let k = 0; k < 3; k++) {
    const v = c.getUint16(i * 6 + k * 2, true), b = n.getUint16(i * 6 + k * 2, true);
    if (v >= count) { badCorner++; continue; }
    if (b !== 65535 && b >= faces) badNeighbor++;
    const d = plane.getFloat32(i * 16, true) * at[v * 3] + plane.getFloat32(i * 16 + 4, true) * at[v * 3 + 1] + plane.getFloat32(i * 16 + 8, true) * at[v * 3 + 2] + plane.getFloat32(i * 16 + 12, true);
    if (Math.abs(d) > size * 1e-3) offPlane++;
  }
  if (badCorner) out.push('corner past the last vertex');
  if (badNeighbor) out.push('neighbor past the last face');
  if (offPlane) out.push('corner off its face plane');
  const box = numbers(fields, `${prefix}mesh.bounds`), slack = size * 1e-4;
  if (at.some((v, i) => v < box[i % 3] - slack || v > box[3 + i % 3] + slack)) out.push('vertex outside the bounds');
  const indices = fields.get(`${prefix}mesh.indices`);
  if (indices && !sameValue(indices, corners)) out.push('index list differs from the faces');
  const tree = fields.get(`${prefix}walkmesh`);
  if (tree !== undefined) {
    const leaves = String(tree).split('\n').filter((line) => line !== '.').map((line) => Number(line.split(' ')[6])).filter((face) => face >= 0).sort((a, b) => a - b);
    if (leaves.length !== faces || leaves.some((face, i) => face !== i)) out.push('walkmesh tree misses or repeats faces');
  }
  return out;
}
/** Fields a change of shape may touch. */
const SHAPE = /\/(mesh\.(facePlanes|faceCorners|faceNeighbors|bounds|average|radius|area|indices|vertexCopy)|row\.(position|normal|tangent\d)|saber\.(vertices|normals)|walkmesh)$/;
/** A shape edit's fields may change on its meshes, and a mesh that was sound stays so. */
function shaped(expected: Expected, before: Fields, prefixes: string[], more?: RegExp): Expected {
  const touched = new Set(prefixes);
  expected.allow((key) => (SHAPE.test(key) || !!more?.test(key)) && touched.has(key.slice(0, key.lastIndexOf('/') + 1)));
  return expected.check((after) => prefixes.flatMap((prefix) => {
    const old = new Set(meshFaults(before, prefix));
    return meshFaults(after, prefix).filter((fault) => !old.has(fault)).map((fault) => `${prefix} ${fault}`);
  }));
}

// ---- single fields --------------------------------------------------------

interface FieldEdit { kind: string; apply: () => void; key: string; value: FieldValue }

/** Every field Forge's panels can change, on every node that has it. */
export function fieldEdits(model: OdysseyModel, before: Fields, tsl: boolean): FieldEdit[] {
  const edits: FieldEdit[] = [], ids = nodeIds(nodesDepthFirst(model)), header = model.modelHeader as any;
  const add = (kind: string, key: string, value: FieldValue, apply: () => void) => edits.push({ kind, key, value, apply });
  const toggled = (key: string) => (before.get(key) ? 0 : 1);
  add('model supermodel', 'model/supermodel', 'zz_super', () => { header.superModelName = 'zz_super'; });
  add('model class', 'model/class', before.get('model/class') === 4 ? 32 : 4, () => { header.classification = header.classification === 4 ? 32 : 4; });
  add('model scale', 'model/scale', f(1.35), () => { header.scale = 1.35; });
  add('model fog', 'model/fog', toggled('model/fog'), () => { header.fogged = !header.fogged; });
  for (const [node, id] of ids) {
    const n = node as any, p = `n:${id}/`;
    const has = (key: string) => before.has(p + key);
    const number = (kind: string, key: string, field: string, value: number) => add(`${kind} ${field}`, p + key, f(value), () => { n[field] = value; });
    const flag = (kind: string, key: string, field: string, truth = false) => { const value = toggled(p + key); add(`${kind} ${field}`, p + key, value, () => { n[field] = truth ? !!value : value; }); };
    if (has('mesh.render')) {
      for (const color of ['diffuse', 'ambient']) add(`mesh ${color}`, `${p}mesh.${color}`, join(0.25, 0.5, 0.1), () => Object.assign(n[color], { r: 0.25, g: 0.5, b: 0.1 }));
      add('mesh transparency', `${p}mesh.transparency`, 3, () => { n.transparencyHintValue = 3; n.transparencyHint = true; });
      for (const [key, field] of [['render', 'flagRender'], ['shadow', 'flagShadow'], ['beaming', 'beaming'], ['background', 'backgroundGeometry'], ['rotateTexture', 'rotateTexture'], ['animateUV', 'nAnimateUV']]) flag('mesh', `mesh.${key}`, field, true);
      for (const [key, field] of [['uvX', 'fUVDirectionX'], ['uvY', 'fUVDirectionY'], ['uvJitter', 'fUVJitter'], ['uvJitterSpeed', 'fUVJitterSpeed']]) number('mesh', `mesh.${key}`, field, 0.3);
      add('mesh texture', `${p}mesh.texture1`, 'zz_texture', () => { n.textureMap1 = 'zz_texture'; });
      if (before.get(`${p}mesh.texture2`) && before.get(`${p}mesh.texture2`) !== 'NULL') add('mesh lightmap', `${p}mesh.texture2`, 'zz_lightmap', () => { n.textureMap2 = 'zz_lightmap'; });
      if (tsl) { flag('mesh', 'mesh.dirt', 'dirtEnabled'); number('mesh', 'mesh.dirtTexture', 'dirtTexture', 2); number('mesh', 'mesh.dirtSpace', 'dirtCoordSpace', 3); flag('mesh', 'mesh.hideInHolograms', 'hideInHolograms'); }
    }
    if (has('light.priority')) {
      number('light', 'light.priority', 'lightPriority', 4);
      for (const [key, field] of [['ambient', 'ambientFlag'], ['dynamic', 'dynamicFlag'], ['affectDynamic', 'affectDynamicFlag'], ['shadow', 'shadowFlag'], ['flare', 'generateFlareFlag'], ['fading', 'fadingLightFlag']]) flag('light', `light.${key}`, field);
    }
    if (has('emitter.flags')) {
      for (const [key, field, value] of [['deadSpace', 'deadSpace', 0.4], ['blastRadius', 'blastRadius', 1.1], ['blastLength', 'blastLength', 2.2], ['branches', 'branchCount', 3], ['gridX', 'gridX', 4], ['gridY', 'gridY', 5], ['spawn', 'spaceType', 1], ['order', 'renderOrder', 2], ['frameBlending', 'frameBlending', 1]] as const) number('emitter', `emitter.${key}`, field, value);
      for (const [key, field, value] of [['update', 'updateMode', 'Lightning'], ['render', 'renderMode', 'Linked'], ['blend', 'blendMode', 'Lighten'], ['texture', 'textureResRef', 'zz_particle'], ['chunk', 'chunkResRef', 'zz_chunk'], ['depthTexture', 'depthTextureName', 'zz_depth']]) add(`emitter ${field}`, `${p}emitter.${key}`, value, () => { n[field] = value; });
      flag('emitter', 'emitter.loop', 'loop'); flag('emitter', 'emitter.twoSided', 'twoSidedTex');
      const flags = Object.values(OdysseyModelEmitterFlag).filter((v): v is OdysseyModelEmitterFlag => typeof v === 'number'), old = Number(before.get(`${p}emitter.flags`));
      add('emitter flags', `${p}emitter.flags`, flags.reduce((all, each) => all ^ each, old) >>> 0, () => { for (const each of flags) setEmitterFlag(n, each, (old & each) !== each); });
    }
    if (has('reference.model')) { add('reference model', `${p}reference.model`, 'zz_reference', () => { n.modelName = 'zz_reference'; }); flag('reference', 'reference.reattachable', 'reattachable'); }
    if (has('dangly.period')) for (const [key, field] of [['displacement', 'danglyDisplacement'], ['tightness', 'danglyTightness'], ['period', 'danglyPeriod']]) number('dangly', `dangly.${key}`, field, 1.7);
    for (const rest of restKeys(node)) {
      const key = `${p}key.${lastKey(before, p, rest.type)}.values`, old = before.get(key) as Uint8Array;
      const next = rest.values.map((v) => v + 0.75), bytes = old.slice();
      bytes.set(asBytes(next));
      add(`rest key ${rest.label}`, key, bytes, () => setRestKey(node, rest.type, next));
    }
  }
  return edits;
}

// ---- the edits ------------------------------------------------------------

const TURN = { x: 0.5, y: -0.5, z: 0.5, w: 0.5 };
function placed(expected: Expected, before: Fields, prefix: string, position: number[], orientation: number[]): void {
  expected.set(`${prefix}position`, join(...position)).set(`${prefix}orientation`, join(orientation[3], orientation[0], orientation[1], orientation[2]));
  for (const [type, values] of [[8, position], [20, orientation]] as const) {
    const name = lastKey(before, prefix, type);
    if (name === undefined) continue;
    const key = `${prefix}key.${name}.values`, bytes = (before.get(key) as Uint8Array).slice();
    bytes.set(asBytes([...values]));
    expected.set(key, bytes);
  }
}
/** The counts and tables that follow the number of nodes. */
function treeChanged(expected: Expected, before: Fields, more: number): void {
  const count = Number(before.get('model/nodeCount'));
  expected.set('model/nodeCount', count + more).allow('model/names');
  if (more > 0) expected.check((after) => {
    // A clip moves the node with its bone's number, so a new node's must be its own, and not one of the supermodel's.
    const all = (fields: Fields) => [...fields].filter(([key]) => /^n:.*>\/number$/.test(key)).map(([, value]) => Number(value));
    const old = new Set(all(before)), fresh = all(after).filter((number) => !old.has(number)), shared = !/^(null)?$/i.test(String(before.get('model/supermodel')));
    return new Set(fresh).size !== more ? [`${more} new nodes have ${new Set(fresh).size} new numbers`] : shared && fresh.some((number) => number < count) ? ['a new node has a number of the supermodel'] : [];
  });
  for (const [key, value] of before) if (/^a:.*\}\/nodeCount$/.test(key)) expected.set(key, Number(value) + more); else if (key.endsWith('/skin.rows')) expected.set(key, String(value).split(' ').map((each) => Number(each) ? Number(each) + more : 0).join(' '));
}
const inNodes = (ids: string[]) => { const starts = ids.map((id) => `n:${id}/`), rows = ids.map((id) => `/skin.row:${id}`); return (key: string) => starts.some((start) => key.startsWith(start)) || rows.some((row) => key.endsWith(row)); };
/** Nodes copied elsewhere hold what the first ones do, apart from who they are and where they hang. */
function copied(expected: Expected, from: Fields, pairs: [string, string][]): void {
  const now = new Map(pairs);
  expected.allow(inNodes(pairs.map(([, id]) => id))).check((after) => {
    const out: string[] = [];
    for (const [old, id] of pairs) {
      const take = (fields: Fields, prefix: string) => new Map([...fields].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value] as [string, FieldValue]));
      const was = take(from, `n:${old}/`), is = take(after, `n:${id}/`);
      for (const key of changedFields(was, is)) {
        if (/^(name|number)$|^skin\./.test(key) || (key === 'parent' && !now.has(String(was.get('parent'))))) continue;
        const wanted = key === 'parent' || key === 'childNodes' ? String(was.get(key)).split(' ').map((each) => now.get(each) ?? each).join(' ') : was.get(key);
        if (!sameValue(wanted, is.get(key))) out.push(`copy of ${old} differs in ${key}: ${showValue(wanted)} -> ${showValue(is.get(key))}`);
      }
    }
    return out;
  });
}
const addChild = (list: FieldValue | undefined, id: string, after?: string) => { const all = String(list ?? '').split(' ').filter(Boolean); all.splice(after ? all.indexOf(after) + 1 : all.length, 0, id); return all.join(' '); };
const dropChild = (list: FieldValue | undefined, id: string) => String(list ?? '').split(' ').filter((each) => each && each !== id).join(' ');

/** Each track of each clip, with its fields' prefix. */
function tracks(model: OdysseyModel, before: Fields): { clip: any; prefix: string; type: number; data: any[]; controller: any }[] {
  const out: { clip: any; prefix: string; type: number; data: any[]; controller: any }[] = [], clips = clipIds(model);
  model.animations.forEach((clip, i) => {
    if (!clip.rootNode) return;
    for (const [node, id] of nodeIds(subtree(clip.rootNode))) for (const [type, controller] of node.controllers) {
      if (!controller.data?.length) continue;
      const prefix = `a:${clips[i]}/n:${id}/`;
      out.push({ clip, prefix: `${prefix}key.${lastKey(before, prefix, type)}.`, type, data: controller.data, controller });
    }
  });
  return out;
}
const rowWords = (fields: Fields, prefix: string) => { const rows = Number(String(fields.get(`${prefix}how`)).split(' ')[1]); return rows ? (fields.get(`${prefix}values`) as Uint8Array).length / rows : 0; };
/** Put one key's words among a track's, or take them out. */
function rowsWith(bytes: Uint8Array, width: number, at: number, row: Uint8Array | undefined, replace: boolean): Uint8Array {
  const before = bytes.subarray(0, at * width), rest = bytes.subarray((at + (replace ? 1 : 0)) * width);
  return new Uint8Array(Buffer.concat([before, row ?? new Uint8Array(0), rest]));
}
const howWith = (how: FieldValue | undefined, rows: number) => { const parts = String(how).split(' '); parts[1] = String(Number(parts[1]) + rows); return parts.join(' '); };

/** A key as Forge's timeline adds one: every kind of value filled in, whatever the track holds. */
const forgeKey = (from: any, time: number) => ({
  ...from, time, x: from.x ?? 0, y: from.y ?? 0, z: from.z ?? 0, w: from.w ?? 1, value: from.value ?? 0,
  a: from.a ?? { x: 0, y: 0, z: 0 }, b: from.b ?? { x: 0, y: 0, z: 0 }, c: from.c ?? { x: 0, y: 0, z: 0 }, isBezier: from.isBezier ?? false, lastFrame: false,
});

function shapeCase(name: string, edit: (mesh: OdysseyModelNodeMesh, model: OdysseyModel) => void, fits: (mesh: OdysseyModelNodeMesh) => boolean, after?: (expected: Expected, before: Fields, prefix: string) => void): EditCase {
  return { name, run(model, { file }) {
    const ids = nodeIds(nodesDepthFirst(model)), chosen = meshes(model).filter((mesh) => hasGeometry(mesh) && fits(mesh));
    if (!chosen.length) return undefined;
    const expected = new Expected(), prefixes = chosen.map((mesh) => `n:${ids.get(mesh)}/`);
    for (const mesh of chosen) edit(mesh, model);
    expected.allow((key) => /^a:.*\/samples\./.test(key));
    for (const prefix of prefixes) after?.(expected, file.fields, prefix);
    return shaped(expected, file.fields, prefixes);
  } };
}
const notSkin = (mesh: OdysseyModelNodeMesh) => !(mesh.nodeType & 64);

/** How far (1 minus the dot product) the closest packed form of the worst of these turns is from it. */
function closestPacked(turns: number[]): number {
  let worst = 0;
  for (let i = 0; i < turns.length; i += 4) {
    const q = turns.slice(i, i + 4), near = (v: number, half: number) => [-2, -1, 0, 1, 2].map((d) => (Math.round((v + 1) * half) + d) / half - 1);
    let best = Infinity;
    for (const x of near(q[0], 1023)) for (const y of near(q[1], 1023)) for (const z of near(q[2], 511)) {
      const s = x * x + y * y + z * z, l = Math.sqrt(Math.max(1, s));
      best = Math.min(best, 1 - Math.abs((x * q[0] + y * q[1] + z * q[2]) / l + Math.sqrt(Math.max(0, 1 - s)) * q[3]));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

export const EDIT_CASES: EditCase[] = [
  { name: 'every field', run(model, { file }) {
    const expected = new Expected();
    for (const edit of fieldEdits(model, file.fields, file.tsl)) { edit.apply(); expected.set(edit.key, edit.value); }
    return expected;
  } },
  { name: 'one field', run(model, { file, pick }) {
    const edits = fieldEdits(model, file.fields, file.tsl), edit = edits[(pick * 7919) % edits.length];
    edit.apply();
    return new Expected().set(edit.key, edit.value);
  } },
  { name: 'move and turn', run(model, { file }) {
    const expected = new Expected(), ids = nodeIds(nodesDepthFirst(model));
    for (const node of new Set([model.rootNode, middleOf(model), tipOf(model)])) {
      if (!node) continue;
      setNodeRestPosition(node, { x: 1.5, y: -2.3, z: 3.1 });
      setNodeRestOrientation(node, TURN);
      placed(expected, file.fields, `n:${ids.get(node)}/`, [1.5, -2.3, 3.1], [TURN.x, TURN.y, TURN.z, TURN.w]);
    }
    return expected;
  } },
  { name: 'move and put back', run(model, { file }) {
    // The file holds a resting place twice, a hair apart in some nodes: putting a node back gives both the first.
    const expected = new Expected(), ids = nodeIds(nodesDepthFirst(model));
    for (const node of nodesDepthFirst(model)) {
      const { x, y, z } = node.position, q = { x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w };
      setNodeRestPosition(node, { x: x + 1, y, z }); setNodeRestOrientation(node, TURN);
      setNodeRestPosition(node, { x, y, z }); setNodeRestOrientation(node, q);
      placed(expected, file.fields, `n:${ids.get(node)}/`, [x, y, z], [q.x, q.y, q.z, q.w]);
    }
    return expected;
  } },
  { name: 'rename nodes', run(model, { file }) {
    const names = new Map<string, string>(), chosen = [middleOf(model), tipOf(model)].filter((node): node is OdysseyModelNode => !!node);
    if (!chosen.length) return undefined;
    chosen.forEach((node, i) => { const next = ['Zz_Middle', 'Zz_Tip'][i]; names.set(String(node.name).toLowerCase(), next); renameNode(model, node, next); });
    const wanted = renamed(file.fields, names, (name) => names.get(name.toLowerCase()) ?? name);
    for (const [key, value] of wanted) if (/^a:.*\}\/animRoot$/.test(key) && !sameValue(value, file.fields.get(key))) wanted.set(key, String(value).toLowerCase());
    return expectAll(file.fields, wanted);
  } },
  { name: 'rename model', run(model, { file }) {
    const old = String(file.fields.get('model/name')).toLowerCase(), names = new Map<string, string>();
    const whole = (name: string) => old && name.toLowerCase().startsWith(old) ? `zz_renamed${name.slice(old.length)}` : name;
    for (const name of String(file.fields.get('model/names')).split('|')) if (whole(name) !== name) names.set(name.toLowerCase(), whole(name));
    renameModel(model, 'zz_renamed');
    const wanted = renamed(file.fields, names, whole);
    wanted.set('model/name', 'zz_renamed');
    return expectAll(file.fields, wanted);
  } },
  { name: 'swap textures', run(model, { file }) {
    const { textures, lightmaps } = modelTextures(model), swap = Object.fromEntries([...textures, ...lightmaps].map((name, i) => [name, `zz_${i}`]));
    if (!Object.keys(swap).length) return undefined;
    retextureModel(model, swap);
    const expected = new Expected();
    for (const [key, value] of file.fields) if (/^n:.*\/mesh\.texture\d$/.test(key) && swap[String(value).toLowerCase()]) expected.set(key, swap[String(value).toLowerCase()]);
    return expected;
  } },
  { name: 'turn a quarter', run(model, { file }) {
    try { turnModel(model, 1); } catch (error) { if (error instanceof ModelTurnError) return undefined; throw error; }
    const expected = new Expected(), h = Math.SQRT1_2;
    const spin = (xyz: number[]) => xyz.map((_, i) => i % 3 === 0 ? -xyz[i + 1] : i % 3 === 1 ? xyz[i - 1] : xyz[i]);
    const spinTurn = (q: number[]) => q.map((_, i) => { const r = i - i % 4; return [h * q[r] - h * q[r + 1], h * q[r + 1] + h * q[r], h * q[r + 2] + h * q[r + 3], h * q[r + 3] - h * q[r + 2]][i % 4]; });
    const box = numbers(file.fields, 'model/bounds');
    if (box[0] <= box[3] && box[1] <= box[4]) expected.near('model/bounds', [-box[4], box[0], box[2], -box[1], box[3], box[5]], 1e-3);
    for (const [key, value] of file.fields) {
      const own = key.match(/^((?:a:\{.*\}\/)?)n:<.*>\/parent$/);
      if (!own || !value || file.fields.get(`${own[1]}n:${value}/parent`) !== '') continue;
      const p = key.slice(0, -6);
      if (!own[1] || numbers(file.fields, `${p}position`).some(Boolean)) expected.near(`${p}position`, spin(numbers(file.fields, `${p}position`)), 1e-3);
      const [w, x, y, z] = numbers(file.fields, `${p}orientation`), [a, b, c, d] = spinTurn([x, y, z, w]);
      expected.near(`${p}orientation`, [d, a, b, c], 1e-5);
      for (const type of [8, 20]) {
        const name = lastKey(file.fields, p, type);
        if (name === undefined) continue;
        const k = `${p}key.${name}.values`, packed = type === 20 && String(file.fields.get(k.replace('values', 'how'))).split(' ')[2] === '2';
        const turned = (type === 8 ? spin : spinTurn)(numbers(file.fields, k));
        // A packed turn can't hold which of its two signs it had, and near a half turn the closest one can be 2.8 degrees off, or more for a few.
        if (packed) for (let i = 0; i < turned.length; i += 4) if (turned[i + 3] < 0) for (let j = 0; j < 4; j++) turned[i + j] *= -1;
        if (packed) expected.allow(k).check((after) => { const got = numbers(after, k); let worst = 0; for (let i = 0; i < turned.length; i += 4) worst = Math.max(worst, 1 - Math.abs(turned[i] * got[i] + turned[i + 1] * got[i + 1] + turned[i + 2] * got[i + 2] + turned[i + 3] * got[i + 3])); return worst < 4e-4 || worst < 1.25 * closestPacked(turned) ? [] : [`${k} turned wrong by ${worst}`]; });
        else expected.near(k, turned, 1e-3);
      }
    }
    return expected;
  } },
  shapeCase('scale meshes', (mesh, model) => scaleMesh(mesh, { x: 2, y: -1.5, z: 0.5 }, model), notSkin, (expected, before, prefix) => {
    if (before.has(`${prefix}row.position`)) expected.set(`${prefix}row.position`, asBytes(numbers(before, `${prefix}row.position`).map((v, i) => v * [2, -1.5, 0.5][i % 3])));
  }),
  shapeCase('flip faces', (mesh) => flipFaces(mesh), () => true, (expected, before, prefix) => {
    expected.set(`${prefix}mesh.faceCorners`, (() => { const was = view(before.get(`${prefix}mesh.faceCorners`) as Uint8Array), out = new Uint8Array(was.byteLength), v = view(out); for (let i = 0; i < out.length; i += 6) { v.setUint16(i, was.getUint16(i, true), true); v.setUint16(i + 2, was.getUint16(i + 4, true), true); v.setUint16(i + 4, was.getUint16(i + 2, true), true); } return out; })());
    if (before.has(`${prefix}row.position`)) expected.set(`${prefix}row.position`, before.get(`${prefix}row.position`));
  }),
  shapeCase('recalculate normals', (mesh) => recalculateNormals(mesh), () => true, (expected, before, prefix) => {
    for (const key of ['row.position', 'mesh.faceCorners']) if (before.has(prefix + key)) expected.set(prefix + key, before.get(prefix + key));
  }),
  shapeCase('rebuild walkmesh', (mesh) => rebuildAabbTree(mesh as any), (mesh) => !!(mesh.nodeType & 512), (expected, before, prefix) => {
    for (const key of ['row.position', 'mesh.faceCorners', 'mesh.facePlanes', 'mesh.bounds']) if (before.has(prefix + key)) expected.set(prefix + key, before.get(prefix + key));
  }),
  { name: 'center pivots', run(model, { file }) {
    const ids = nodeIds(nodesDepthFirst(model)), chosen = meshes(model).filter((mesh) => hasGeometry(mesh) && notSkin(mesh));
    if (!chosen.length) return undefined;
    const expected = new Expected(), moved = new Set<string>();
    for (const mesh of chosen) { centerMeshPivot(mesh, model); for (const node of [mesh, ...mesh.children]) moved.add(`n:${ids.get(node)}/`); }
    expected.allow((key) => /^a:.*\/samples\./.test(key) || (moved.has(key.slice(0, key.lastIndexOf('/') + 1)) && /\/(position|key\.8(#\d+)?\.values)$/.test(key)));
    // Nothing moves in the model: every vertex stays where it was.
    return shaped(expected, file.fields, chosen.map((mesh) => `n:${ids.get(mesh)}/`)).check((after) => chosen.flatMap((mesh) => {
      const p = `n:${ids.get(mesh)}/`, was = inModel(file.fields, p), is = inModel(after, p), size = Math.max(1, ...was.map(Math.abs));
      const off = Math.max(0, ...was.map((v, i) => Math.abs(v - is[i])));
      return off < size * 2e-4 ? [] : [`${p} moved by ${off}`];
    }));
  } },
  { name: 'cut', run(model, { file }) {
    const box = numbers(file.fields, 'model/bounds'), position = (box[0] + box[3]) / 2, nodes = nodesDepthFirst(model), ids = nodeIds(nodes);
    const was = new Map(meshes(model).map((mesh) => [mesh, mesh.faceCount]));
    let result;
    try { result = cutModelAtPlane(model, { axis: 'x', position, keep: 'below' }); } catch (error) { if (error instanceof GeometryEditError) return undefined; throw error; }
    const named = new Set([...result.cut, ...result.emptied]), chosen = meshes(model).filter((mesh) => named.has(mesh.name) && isCuttableMesh(mesh) && was.get(mesh)).map((mesh) => `n:${ids.get(mesh)}/`);
    return shaped(new Expected().allow('model/bounds'), file.fields, chosen, /\/(mesh\.(faceCount|faceMaterials|vertexCount|invertedCount|indexLists|rowLayout|hasLightmap|textureCount)|row\.\w+)$/).check((after) => chosen.flatMap((p) => {
      const at = inModel(after, p), size = Math.max(1, Math.abs(position), ...at.map(Math.abs));
      return at.some((v, i) => i % 3 === 0 && v > position + size * 1e-3) ? [`${p} still has a vertex past the cut`] : [];
    }));
  } },
  { name: 'add nodes', run(model, { file }) {
    const parent = middleOf(model) ?? model.rootNode, under = nodeIds(nodesDepthFirst(model)).get(parent)!, expected = new Expected(), added: string[] = [];
    for (const kind of ['dummy', 'light', 'emitter', 'reference'] as const) added.push(`<${addNode(model, parent, kind, `zz_${kind}`).name}>`);
    added.push(`<${addGlowingMesh(model, parent, 'zz_mesh', { texture: 'zz_glow', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], uvs: [[0, 0], [1, 0], [0, 1]], faces: [[0, 1, 2]] }).name}>`);
    treeChanged(expected, file.fields, added.length);
    expected.set(`n:${under}/childNodes`, added.reduce((list, id) => addChild(list, id), String(file.fields.get(`n:${under}/childNodes`) ?? ''))).allow(inNodes(added));
    [1, 3, 5, 17, 33].forEach((type, i) => expected.set(`n:${added[i]}/type`, type).set(`n:${added[i]}/parent`, under).set(`n:${added[i]}/position`, '0 0 0').set(`n:${added[i]}/orientation`, '1 0 0 0'));
    return expected.set(`n:${added[4]}/mesh.texture1`, 'zz_glow').set(`n:${added[4]}/mesh.faceCount`, 1).check((after) => meshFaults(after, `n:${added[4]}/`));
  } },
  { name: 'add and delete', run(model) {
    deleteNode(model, addNode(model, model.rootNode, 'light', 'zz_gone'));
    return new Expected().allow('model/names');
  } },
  { name: 'duplicate', run(model, { file }) {
    const ids = nodeIds(nodesDepthFirst(model)), expected = new Expected(), lone = new Set(loneNodes(model));
    const node = [middleOf(model), tipOf(model)].find((each) => each && subtree(each).every((below) => lone.has(below)));
    if (!node) return undefined;
    const copy = duplicateNode(model, node), from = subtree(node), to = subtree(copy), parent = `n:${ids.get(node.parent)}/childNodes`;
    treeChanged(expected, file.fields, from.length);
    copied(expected, file.fields, from.map((each, i) => [ids.get(each)!, `<${to[i].name}>`]));
    return expected.set(parent, addChild(file.fields.get(parent), `<${copy.name}>`, ids.get(node)));
  } },
  { name: 'paste', run(model, { file, donor }) {
    const source = donor && loneNodes(donor.model).find((node) => node.parent && subtree(node).every((each) => !(each.nodeType & 64)) && subtree(node).every((each) => loneNodes(donor.model).includes(each)));
    if (!donor || !source) return undefined;
    const ids = nodeIds(nodesDepthFirst(donor.model)), from = subtree(source).map((node) => ids.get(node)!), expected = new Expected();
    const root = nodeIds(nodesDepthFirst(model)).get(model.rootNode)!, top = pasteNodeTree(model, model.rootNode, copyNodeTree(donor.model, source), source.name);
    treeChanged(expected, file.fields, from.length);
    copied(expected, donor.file.fields, subtree(top).map((node, i) => [from[i], `<${node.name}>`]));
    return expected.set(`n:${root}/childNodes`, addChild(file.fields.get(`n:${root}/childNodes`), `<${top.name}>`));
  } },
  { name: 'delete', run(model, { file }) {
    const used = bones(file), ids = nodeIds(nodesDepthFirst(model)), node = loneNodes(model).reverse().find((each) => each.parent && !each.children?.length && !used.has(ids.get(each)!));
    if (!node) return undefined;
    const id = ids.get(node)!, parent = `n:${ids.get(node.parent)}/childNodes`, expected = new Expected();
    deleteNode(model, node);
    treeChanged(expected, file.fields, -1);
    const gone = inNodes([id]);
    for (const [key, value] of file.fields) {
      if (gone(key) || (key.startsWith('a:') && key.includes(`/n:${id}/`))) expected.set(key, undefined);
      else if (key.startsWith('a:') && key.endsWith('/childNodes') && String(value).split(' ').includes(id)) {
        const below = String(file.fields.get(key.replace(/n:<.*$/, `n:${id}/childNodes`)) ?? '').split(' ').filter(Boolean);
        expected.set(key, String(value).split(' ').flatMap((each) => each === id ? below : [each]).join(' '));
      } else if (key.startsWith('a:') && key.endsWith('/parent') && value === id) expected.set(key, file.fields.get(key.replace(/n:<.*$/, `n:${id}/parent`)));
    }
    return expected.set(parent, dropChild(file.fields.get(parent), id));
  } },
  { name: 'reparent', run(model, { file }) {
    const ids = nodeIds(nodesDepthFirst(model)), node = loneNodes(model).reverse().find((each) => each.parent && each.parent !== model.rootNode), root = ids.get(model.rootNode)!;
    if (!node) return undefined;
    const id = ids.get(node)!, p = `n:${id}/`, from = `n:${ids.get(node.parent)}/childNodes`, before = origin(file.fields, p);
    reparentNode(model, node, model.rootNode);
    const expected = new Expected().set(`${p}parent`, root).set(from, dropChild(file.fields.get(from), id)).set(`n:${root}/childNodes`, addChild(file.fields.get(`n:${root}/childNodes`), id));
    return expected.allow((key) => key.startsWith(p) && /\/(position|orientation|key\.(8|20)(#\d+)?\.values)$/.test(key), (key) => /^a:.*\/(childNodes|parent)$/.test(key))
      .check((after) => { const now = origin(after, p), size = Math.max(1, ...before.map(Math.abs)), off = Math.max(...before.map((v, i) => Math.abs(v - now[i]))); return off < size * 1e-3 ? [] : [`${p} moved by ${off}`]; });
  } },
  { name: 'new animation', run(model, { file }) {
    newAnimation(model, 'zz_new', 2, 0.5);
    setAnimationEvent(model.animations[model.animations.length - 1], undefined, { time: 1, name: 'Zz_Event' });
    const key = 'a:{zz_new}/', nodes = nodesDepthFirst(model).length;
    return new Expected().allow((each) => each.startsWith(key)).set(`${key}name`, 'zz_new').set(`${key}length`, 2).set(`${key}transition`, 0.5).set(`${key}events`, '1 Zz_Event')
      .set('model/clips', addChild(file.fields.get('model/clips'), '{zz_new}'))
      .check((after) => { const got = [...after.keys()].filter((each) => each.startsWith(key) && each.endsWith('/type')).length; return got === nodes ? [] : [`the new animation has ${got} nodes of ${nodes}`]; });
  } },
  { name: 'every track', run(model, { file }) {
    const clip = newAnimation(model, 'zz_new', 2, 0.5), expected = new Expected().allow((each) => each.startsWith('a:{zz_new}/')).set('model/clips', addChild(file.fields.get('model/clips'), '{zz_new}'));
    const seen = new Set<number>();
    for (const node of loneNodes(model)) {
      if (seen.has(node.nodeType)) continue;
      seen.add(node.nodeType);
      const types = trackTypesFor(node.nodeType), columns = types.map(({ type }) => { addTrack(model, clip, node.name, type, 1); const frame = clip.nodes.find((each) => String(each.name).toLowerCase() === String(node.name).toLowerCase())!.controllers.get(type)!.data[0] as any; if (frame.value !== undefined) frame.value = 0.6; else if (type !== Key.Orientation) frame.y = 0.6; clip.nodes.find((each) => String(each.name).toLowerCase() === String(node.name).toLowerCase())!.controllers.get(type)!.data.unshift(forgeKey(frame, 0.5) as any); return frame.value !== undefined ? 1 : type === Key.Orientation ? 4 : 3; });
      const dropped = types[types.length - 1];
      deleteTrack(clip, node.name, dropped.type);
      const p = `a:{zz_new}/n:<${String(node.name).toLowerCase()}>/`;
      expected.set(`${p}keys`, types.slice(0, -1).map(({ type }) => type).join(' ')).set(`${p}key.${dropped.type}.how`, undefined);
      types.slice(0, -1).forEach(({ type }, i) => expected.set(`${p}key.${type}.how`, `${type === 8 ? 16 : type === 20 ? 28 : -1} 2 ${columns[i]} 0,0,0`).set(`${p}key.${type}.times`, asBytes([0.5, 1])).check((after) => {
        const rows = numbers(after, `${p}key.${type}.values`), half = rows.length / 2;
        return rows.slice(0, half).some((v, n) => v !== rows[half + n]) || (columns[i] === 1 ? rows[0] !== f(0.6) : columns[i] === 3 && rows[1] !== f(0.6)) ? [`track ${type} holds ${rows.join(' ')}`] : [];
      }));
    }
    return seen.size ? expected : undefined;
  } },
  { name: 'rename, time and events', run(model, { file }) {
    if (!model.animations.length) return undefined;
    const ids = clipIds(model), i = ids.findIndex((id) => !id.includes('#') && !ids.includes(id.replace('}', '#2}'))), clip = model.animations[i];
    if (!clip) return undefined;
    const old = `a:${ids[i]}/`, expected = new Expected(), wanted: Fields = new Map([...file.fields].map(([key, value]) => [key.startsWith(old) ? `a:{zz_named}/${key.slice(old.length)}` : key, value]));
    renameAnimation(model, clip, 'zz_named');
    setAnimationTiming(clip, { transition: 0.35, animRoot: 'zz_root' });
    const events = String(file.fields.get(`${old}events`)).split('|').filter(Boolean);
    if (events.length) { deleteAnimationEvent(clip, 0); events.shift(); }
    setAnimationEvent(clip, undefined, { time: clip.length, name: 'zz_end' });
    events.push(`${f(clip.length)} zz_end`);
    wanted.set('a:{zz_named}/name', 'zz_named').set('a:{zz_named}/transition', f(0.35)).set('a:{zz_named}/animRoot', 'zz_root').set('a:{zz_named}/events', events.join('|'));
    wanted.set('model/clips', String(file.fields.get('model/clips')).split(' ').map((id) => id === ids[i] ? '{zz_named}' : id).join(' '));
    for (const [key, value] of expectAll(file.fields, wanted).want) expected.set(key, value);
    // Events out of time order in the file are put in order.
    expected.want.delete('a:{zz_named}/events');
    return expected.allow('a:{zz_named}/events').check((after) => { const sort = (list: string[]) => [...list].sort().join('|'), got = String(after.get('a:{zz_named}/events')).split('|'); return sort(got) === sort(events) ? [] : [`events ${got.join('|')}, wanted ${events.join('|')}`]; });
  } },
  { name: 'shorten animation', run(model, { file }) {
    const ids = clipIds(model), i = model.animations.findIndex((clip) => clip.length > 0);
    if (i < 0) return undefined;
    const clip = model.animations[i], half = clip.length / 2, p = `a:${ids[i]}/`, expected = new Expected().set(`${p}length`, f(half));
    setAnimationTiming(clip, { length: half });
    for (const [key, value] of file.fields) {
      if (!key.startsWith(p)) continue;
      if (key === `${p}events`) expected.set(key, String(value).split('|').filter((event) => event && Number(event.split(' ')[0]) <= half + 1e-6).join('|'));
      if (!key.endsWith('.times')) continue;
      const k = key.slice(0, -5), prefix = k.slice(0, k.lastIndexOf('/key.') + 1), name = k.slice(k.lastIndexOf('/key.') + 5, -1);
      if (name !== lastKey(file.fields, prefix, Number(name.split('#')[0]))) continue;
      const times = numbers(file.fields, key), keep = times.map((time, n) => time <= half + 1e-6 ? n : -1).filter((n) => n >= 0), width = rowWords(file.fields, k);
      if (keep.length === times.length) continue;
      const values = file.fields.get(`${k}values`) as Uint8Array;
      expected.set(key, asBytes(keep.map((n) => times[n]))).set(`${k}values`, new Uint8Array(Buffer.concat(keep.map((n) => values.subarray(n * width, (n + 1) * width))))).set(`${k}how`, howWith(file.fields.get(`${k}how`), keep.length - times.length));
    }
    return expected;
  } },
  { name: 'copy animation', run(model, { file }) {
    if (!model.animations.length) return undefined;
    const id = clipIds(model)[0], from = `a:${id}/`, to = 'a:{zz_copy}/';
    copyAnimation(model, model, model.animations[0].name, 'zz_copy');
    const expected = new Expected().set('model/clips', addChild(file.fields.get('model/clips'), '{zz_copy}'));
    for (const [key, value] of file.fields) if (key.startsWith(from)) { const next = to + key.slice(from.length); if (key.endsWith('/number')) expected.allow(next); else expected.set(next, value); }
    return expected.set(`${to}name`, 'zz_copy');
  } },
  { name: 'copy from supermodel', run(model, { file, parent }) {
    const clip = parent?.model.animations[0];
    if (!parent || !clip) return undefined;
    const from = `a:${clipIds(parent.model)[0]}/`, to = 'a:{zz_copy}/';
    copyAnimation(model, parent.model, clip.name, 'zz_copy');
    const expected = new Expected().allow('model/names').set('model/clips', addChild(file.fields.get('model/clips'), '{zz_copy}'));
    for (const [key, value] of parent.file.fields) if (key.startsWith(from)) { const next = to + key.slice(from.length); if (/\/(number|name)$/.test(key)) expected.allow(next); else expected.set(next, value); }
    return expected.set(`${to}name`, 'zz_copy');
  } },
  { name: 'delete animation', run(model, { file }) {
    const last = model.animations.length - 1;
    if (last < 0) return undefined;
    const id = clipIds(model)[last], expected = new Expected().set('model/clips', dropChild(file.fields.get('model/clips'), id));
    deleteAnimation(model, model.animations[last]);
    for (const key of file.fields.keys()) if (key.startsWith(`a:${id}/`)) expected.set(key, undefined);
    return expected;
  } },
  { name: 'change keys', run(model, { file }) {
    const all = tracks(model, file.fields), expected = new Expected();
    if (!all.length) return undefined;
    for (const { prefix, type, data } of all) {
      const at = data.length >> 1, key = data[at], width = rowWords(file.fields, prefix), values = file.fields.get(`${prefix}values`) as Uint8Array, row = values.slice(at * width, (at + 1) * width);
      if (type === Key.Orientation) {
        Object.assign(key, TURN);
        if (width === 4) { expected.allow(`${prefix}values`).check((after) => packedRows(values, after.get(`${prefix}values`), at, [TURN.x, TURN.y, TURN.z, TURN.w], prefix)); continue; }
        row.set(asBytes([TURN.x, TURN.y, TURN.z, TURN.w]));
      } else if (key.value !== undefined && key.x === undefined) { key.value += 0.4; row.set(asBytes([key.value])); } else { key.y += 0.4; view(row).setFloat32(4, key.y, true); }
      expected.set(`${prefix}values`, rowsWith(values, width, at, row, true));
    }
    return expected;
  } },
  { name: 'add keys in front', run: (model, context) => addKeys(model, context.file, 'front') },
  { name: 'add keys at the end', run: (model, context) => addKeys(model, context.file, 'end') },
  { name: 'retime and delete keys', run(model, { file }) {
    const all = tracks(model, file.fields).filter(({ data }) => data.length > 2), expected = new Expected();
    if (!all.length) return undefined;
    for (const { prefix, data, controller } of all) {
      const width = rowWords(file.fields, prefix), values = file.fields.get(`${prefix}values`) as Uint8Array, times = numbers(file.fields, `${prefix}times`);
      data.splice(1, 1); controller.frameCount = data.length;
      times.splice(1, 1); times[1] = (times[0] + times[1]) / 2; data[1].time = times[1];
      expected.set(`${prefix}times`, asBytes(times)).set(`${prefix}values`, rowsWith(values, width, 1, undefined, true)).set(`${prefix}how`, howWith(file.fields.get(`${prefix}how`), -1));
    }
    return expected;
  } },
];

function addKeys(model: OdysseyModel, file: ModelFile, where: 'front' | 'end'): Expected | undefined {
  const all = tracks(model, file.fields), expected = new Expected();
  if (!all.length) return undefined;
  for (const { prefix, data } of all) {
    const width = rowWords(file.fields, prefix), values = file.fields.get(`${prefix}values`) as Uint8Array, times = numbers(file.fields, `${prefix}times`), last = data.length - 1;
    const time = where === 'front' ? times[0] - 1 : times[last] + 1, copy = values.slice(last * width, (last + 1) * width);
    data.push(forgeKey(data[last], time));
    data.sort((a, b) => a.time - b.time);
    const at = data.findIndex((key) => key.time === time);
    times.splice(at, 0, time);
    expected.set(`${prefix}times`, asBytes(times)).set(`${prefix}values`, rowsWith(values, width, at, copy, false)).set(`${prefix}how`, howWith(file.fields.get(`${prefix}how`), 1));
  }
  return expected;
}

/** One packed turn changed to `wanted`, and no other. */
function packedRows(before: Uint8Array, after: FieldValue | undefined, at: number, wanted: number[], prefix: string): string[] {
  if (!(after instanceof Uint8Array) || after.length !== before.length) return [`${prefix} has another number of keys`];
  const out: string[] = [];
  for (let i = 0; i < before.length; i += 4) {
    const word = view(after).getUint32(i, true);
    if (i / 4 !== at) { if (word !== view(before).getUint32(i, true)) { out.push(`${prefix} packed key ${i / 4} changed unasked`); break; } continue; }
    const x = (word & 2047) / 1023 - 1, y = ((word >>> 11) & 2047) / 1023 - 1, z = (word >>> 22) / 511 - 1, w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
    if (Math.abs(x * wanted[0] + y * wanted[1] + z * wanted[2] + w * wanted[3]) < 0.9999) out.push(`${prefix} packed key ${at} is ${x} ${y} ${z} ${w}`);
  }
  return out;
}

/** Points of a node taken to the model's own space, by the placements in the file. */
function toModel(fields: Fields, prefix: string, points: number[]): number[] {
  let out = [...points];
  for (let p = prefix; ;) {
    const [w, x, y, z] = numbers(fields, `${p}orientation`), at = numbers(fields, `${p}position`);
    for (let i = 0; i < out.length; i += 3) {
      const a = out[i], b = out[i + 1], c = out[i + 2], tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
      out[i] = a + w * tx + y * tz - z * ty + at[0]; out[i + 1] = b + w * ty + z * tx - x * tz + at[1]; out[i + 2] = c + w * tz + x * ty - y * tx + at[2];
    }
    const parent = fields.get(`${p}parent`);
    if (!parent) return out;
    p = `n:${parent}/`;
  }
}
const inModel = (fields: Fields, prefix: string) => toModel(fields, prefix, numbers(fields, `${prefix}row.position`));
/** Where a node's origin and axes are in the model. */
const origin = (fields: Fields, prefix: string) => toModel(fields, prefix, [0, 0, 0, 1, 0, 0, 0, 1, 0]);
