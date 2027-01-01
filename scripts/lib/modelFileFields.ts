/**
 * Reads an MDL and its MDX straight from their bytes, for checking what the
 * engine writes. It shares no code with the engine's own reader, so a mistake
 * in that reader and the writer together still shows here.
 *
 * It gives two views: a label for every byte, for comparing files laid out
 * alike, and every field by name without any offsets, for comparing files
 * whose data has moved. Nodes are named by `<name>`, or `<name#2>` for the
 * second with that name.
 */

export type FieldValue = string | number | Uint8Array;
export interface ModelText { at: number; size: number; label: string }
export interface MeshRows { at: number; count: number; stride: number; channels: [string, number, number][] }
export interface ModelFile {
  tsl: boolean;
  fields: Map<string, FieldValue>;
  /** What a byte of the MDL (after its file header) belongs to, and its place there. */
  labelAt(at: number): string;
  /** Where a label first stands, or -1. */
  find(label: string): number;
  texts: ModelText[];
  meshes: MeshRows[];
  kinds: Set<string>;
}

const TSL_MODEL = 4285200;
const KINDS: [number, string][] = [[2, 'light'], [4, 'emitter'], [8, 'camera'], [16, 'reference'], [32, 'mesh'], [64, 'skin'], [128, 'animmesh'], [256, 'dangly'], [512, 'aabb'], [2048, 'saber']];
/** Name, flag bit, place of its offset in the mesh header, and size. */
const CHANNELS: [string, number, number, number][] = [
  ['position', 1, 260, 12], ['normal', 32, 264, 12], ['color', 64, 268, 4], ['uv1', 2, 272, 8], ['uv2', 4, 276, 8], ['uv3', 8, 280, 8], ['uv4', 16, 284, 8],
  ['tangent1', 128, 288, 36], ['tangent2', 256, 292, 36], ['tangent3', 512, 296, 36], ['tangent4', 1024, 300, 36],
];

export function readModelFile(mdl: Uint8Array, mdx: Uint8Array): ModelFile {
  const body = mdl.subarray(12);
  const v = new DataView(body.buffer, body.byteOffset, body.length);
  const u32 = (at: number) => v.getUint32(at, true), i32 = (at: number) => v.getInt32(at, true);
  const u16 = (at: number) => v.getUint16(at, true), f32 = (at: number) => v.getFloat32(at, true);
  const fields = new Map<string, FieldValue>(), owner = new Uint32Array(body.length), parts: { at: number; label: string; row: number }[] = [{ at: 0, label: 'unlabeled', row: 1 }], texts: ModelText[] = [], meshes: MeshRows[] = [], kinds = new Set<string>();
  const tsl = u32(0) === TSL_MODEL;

  const mark = (at: number, size: number, label: string) => {
    if (size && (at < 0 || at + size > body.length)) throw new Error(`${label} is outside the file`);
    if (size) { owner.fill(parts.length, at, at + size); parts.push({ at, label, row: size }); }
  };
  const markRows = (at: number, size: number, label: string, row: number) => {
    if (size && at + size > body.length) throw new Error(`${label} is outside the file`);
    if (size) { owner.fill(parts.length, at, at + size); parts.push({ at, label, row }); }
  };
  const text = (at: number, size: number, label: string): string => {
    texts.push({ at, size, label });
    let s = '';
    for (let i = 0; i < size && body[at + i]; i++) s += String.fromCharCode(body[at + i]);
    return s;
  };
  const looseText = (at: number, label: string): string => {
    let end = at;
    while (body[end]) end++;
    markRows(at, end + 1 - at, label, 1e9);
    return text(at, end + 1 - at, label);
  };
  const bytes = (at: number, size: number): Uint8Array => body.subarray(at, at + size);
  const floats = (at: number, count: number) => Array.from({ length: count }, (_, i) => f32(at + i * 4)).join(' ');
  /** An array's contents, and the room made for it when that isn't its count. */
  const list = (def: number, width: number, key: string, label: string): void => {
    const at = u32(def), count = u32(def + 4), room = u32(def + 8);
    markRows(at, count * width, label, width);
    fields.set(key, bytes(at, count * width).slice());
    if (room !== count) fields.set(`${key}.room`, room - count);
  };

  mark(0, 0x50, 'geometry header');
  mark(0x50, 0x74, 'model header');
  fields.set('model/words', `${u32(0)} ${u32(4)}`);
  fields.set('model/name', text(8, 32, 'model name'));
  fields.set('model/nodeCount', u32(0x2c));
  fields.set('model/unknown', bytes(0x30, 0x20).slice());
  fields.set('model/class', body[0x50]);
  fields.set('model/subclass', body[0x51]);
  fields.set('model/smoothing', body[0x52]);
  fields.set('model/fog', body[0x53]);
  fields.set('model/children', u32(0x54));
  fields.set('model/supermodelPointer', u32(0x64));
  fields.set('model/bounds', floats(0x68, 6));
  fields.set('model/radius', f32(0x80));
  fields.set('model/scale', f32(0x84));
  fields.set('model/supermodel', text(0x88, 32, 'supermodel'));
  fields.set('model/tail', `${u32(0xac)} ${u32(0xb4)}`);
  if (u32(0xb0) !== mdx.length || new DataView(mdl.buffer, mdl.byteOffset).getUint32(8, true) !== mdx.length) fields.set('model/wrongMdxSize', u32(0xb0));
  if (new DataView(mdl.buffer, mdl.byteOffset).getUint32(4, true) !== body.length) fields.set('model/wrongMdlSize', body.length);

  const names: string[] = [];
  const nameTable = u32(0xb8);
  mark(nameTable, u32(0xbc) * 4, 'name offsets');
  for (let i = 0; i < u32(0xbc); i++) names.push(looseText(u32(nameTable + i * 4), 'node name'));
  fields.set('model/names', names.join('|'));

  const meshSize = tsl ? 0x154 : 0x14c;
  const geometryIds = new Map<number, string>();
  /** Nodes in walk order, which is how skins count them. */
  const walk: string[] = [];
  const later: (() => void)[] = [];

  const readNode = (at: number, prefix: string, parent: string, parentAt: number, rootAt: number, used: Map<string, number>): string => {
    const inClip = prefix !== '';
    const type = u16(at);
    mark(at, 0x50, inClip ? 'clip node' : 'node');
    const spelled = names[u16(at + 4)] ?? `?${u16(at + 4)}`;
    const lower = spelled.toLowerCase(), seen = (used.get(lower) ?? 0) + 1;
    used.set(lower, seen);
    const id = seen > 1 ? `<${lower}#${seen}>` : `<${lower}>`;
    const key = `${prefix}n:${id}/`;
    if (!inClip) { geometryIds.set(at, id); walk.push(id); }
    const set = (name: string, value: FieldValue) => fields.set(key + name, value);
    set('name', spelled);
    set('type', type);
    set('number', u16(at + 2));
    set('padding', u16(at + 6));
    set('parent', parent);
    if (u32(at + 8) !== rootAt) set('wrongRoot', u32(at + 8));
    if (u32(at + 12) !== parentAt) set('wrongParent', u32(at + 12));
    set('position', floats(at + 0x10, 3));
    set('orientation', floats(at + 0x1c, 4));
    for (const [bit, kind] of KINDS) if (type & bit) kinds.add(kind);

    let s = at + 0x50;
    if (type & 2) {
      mark(s, 0x5c, 'light');
      set('light.flareRadius', f32(s));
      list(s + 4, 4, `${key}light.unknown`, 'light unknown');
      list(s + 16, 4, `${key}light.flareSizes`, 'flare sizes');
      list(s + 28, 4, `${key}light.flarePositions`, 'flare positions');
      list(s + 40, 12, `${key}light.flareColors`, 'flare colors');
      const flares: string[] = [], table = u32(s + 52);
      mark(table, u32(s + 56) * 4, 'flare texture offsets');
      for (let i = 0; i < u32(s + 56); i++) flares.push(looseText(u32(table + i * 4), 'flare texture'));
      set('light.flareTextures', flares.join('|'));
      ['priority', 'ambient', 'dynamic', 'affectDynamic', 'shadow', 'flare', 'fading'].forEach((name, i) => set(`light.${name}`, u32(s + 64 + i * 4)));
      s += 0x5c;
    }
    if (type & 4) {
      mark(s, 0xe0, 'emitter');
      ['deadSpace', 'blastRadius', 'blastLength'].forEach((name, i) => set(`emitter.${name}`, f32(s + i * 4)));
      ['branches', 'smoothing', 'gridX', 'gridY', 'spawn'].forEach((name, i) => set(`emitter.${name}`, u32(s + 12 + i * 4)));
      ['update', 'render', 'blend', 'texture'].forEach((name, i) => set(`emitter.${name}`, text(s + 32 + i * 32, 32, `emitter ${name}`)));
      set('emitter.chunk', text(s + 160, 16, 'emitter chunk'));
      set('emitter.twoSided', u32(s + 176));
      set('emitter.loop', u32(s + 180));
      set('emitter.order', u16(s + 184));
      set('emitter.frameBlending', body[s + 186]);
      set('emitter.depthTexture', text(s + 187, 32, 'emitter depth texture'));
      set('emitter.padding', body[s + 219]);
      set('emitter.flags', u32(s + 220));
      s += 0xe0;
    }
    if (type & 16) {
      mark(s, 0x24, 'reference');
      set('reference.model', text(s, 32, 'reference model'));
      set('reference.reattachable', i32(s + 32));
      s += 0x24;
    }
    if (type & 32) s = readMesh(s, type, key, set);

    const order: string[] = [], keysAt = u32(at + 0x38), dataAt = u32(at + 0x44), dataCount = u32(at + 0x48);
    markRows(keysAt, u32(at + 0x3c) * 16, inClip ? 'clip key' : 'key', 16);
    markRows(dataAt, dataCount * 4, inClip ? 'clip key data' : 'key data', 1e9);
    if (u32(at + 0x40) !== u32(at + 0x3c)) set('keys.room', u32(at + 0x40));
    for (let i = 0; i < u32(at + 0x3c); i++) {
      const k = keysAt + i * 16, kind = i32(k), rows = u16(k + 6), columns = body[k + 12];
      const again = order.filter((each) => each.split('#')[0] === String(kind)).length;
      const name = again ? `${kind}#${again + 1}` : String(kind);
      order.push(name);
      // A packed turn is one word; a curve has its value and two handles.
      const width = kind === 20 && columns === 2 ? 1 : columns & 16 ? (columns & 15) * 3 : columns;
      const times = u16(k + 8), values = u16(k + 10);
      if (rows && (times + rows > dataCount || values + rows * width > dataCount)) throw new Error(`${key} key ${name} is outside its data`);
      set(`key.${name}.how`, `${v.getInt16(k + 4, true)} ${rows} ${columns} ${body[k + 13]},${body[k + 14]},${body[k + 15]}`);
      set(`key.${name}.times`, bytes(dataAt + times * 4, rows * 4).slice());
      set(`key.${name}.values`, bytes(dataAt + values * 4, rows * width * 4).slice());
    }
    set('keys', order.join(' '));

    const childrenAt = u32(at + 0x2c), children: string[] = [];
    mark(childrenAt, u32(at + 0x30) * 4, 'child offsets');
    for (let i = 0; i < u32(at + 0x30); i++) children.push(readNode(u32(childrenAt + i * 4), prefix, id, at, rootAt, used));
    set('childNodes', children.join(' '));
    return id;
  };

  const readMesh = (m: number, type: number, key: string, set: (name: string, value: FieldValue) => void): number => {
    mark(m, meshSize, 'mesh');
    set('mesh.words', `${u32(m)} ${u32(m + 4)}`);
    set('mesh.bounds', floats(m + 20, 6));
    set('mesh.radius', f32(m + 44));
    set('mesh.average', floats(m + 48, 3));
    set('mesh.diffuse', floats(m + 60, 3));
    set('mesh.ambient', floats(m + 72, 3));
    set('mesh.transparency', u32(m + 84));
    ([[88, 32], [120, 32], [152, 12], [164, 12]] as const).forEach(([at, size], i) => set(`mesh.texture${i + 1}`, text(m + at, size, `mesh texture ${i + 1}`)));
    const faces = u32(m + 8), count = u32(m + 12);
    markRows(faces, count * 32, 'face', 32);
    const planes = new Uint8Array(count * 16), materials = new Uint8Array(count * 4), beside = new Uint8Array(count * 6), corners = new Uint8Array(count * 6);
    for (let i = 0; i < count; i++) {
      const f = faces + i * 32;
      planes.set(bytes(f, 16), i * 16); materials.set(bytes(f + 16, 4), i * 4); beside.set(bytes(f + 20, 6), i * 6); corners.set(bytes(f + 26, 6), i * 6);
    }
    set('mesh.faceCount', count);
    set('mesh.facePlanes', planes); set('mesh.faceMaterials', materials); set('mesh.faceNeighbors', beside); set('mesh.faceCorners', corners);
    const lists = u32(m + 180);
    set('mesh.indexLists', `${lists} ${u32(m + 192)} ${u32(m + 204)} ${i32(m + 216)} ${i32(m + 212)}`);
    if (lists && !(type & 2048)) {
      const size = u32(u32(m + 176)), indices = u32(u32(m + 188));
      mark(u32(m + 176), 4, 'index count'); mark(u32(m + 188), 4, 'index offset'); mark(u32(m + 200), 4, 'inverted count');
      markRows(indices, size * 2, 'index', 2);
      set('mesh.indices', bytes(indices, size * 2).slice());
      set('mesh.invertedCount', u32(u32(m + 200)));
    }
    set('mesh.drawBytes', bytes(m + 224, 8).slice());
    set('mesh.animateUV', u32(m + 232));
    ['uvX', 'uvY', 'uvJitter', 'uvJitterSpeed'].forEach((name, i) => set(`mesh.${name}`, f32(m + 236 + i * 4)));
    const stride = u32(m + 252), flags = u32(m + 256), vertices = u16(m + 304);
    set('mesh.rowLayout', `${stride} ${flags} ${Array.from({ length: 11 }, (_, i) => i32(m + 260 + i * 4)).join(' ')}`);
    set('mesh.vertexCount', vertices);
    set('mesh.textureCount', u16(m + 306));
    ['hasLightmap', 'rotateTexture', 'background', 'shadow', 'beaming', 'render'].forEach((name, i) => set(`mesh.${name}`, body[m + 308 + i]));
    let t = m + 314;
    if (tsl) {
      set('mesh.dirt', body[t]); set('mesh.dirtPadding', `${body[t + 1]} ${body[t + 7]}`); set('mesh.dirtTexture', u16(t + 2)); set('mesh.dirtSpace', u16(t + 4)); set('mesh.hideInHolograms', body[t + 6]);
      t += 8;
    }
    set('mesh.unknown', `${u16(t)} ${u32(t + 6)}`);
    set('mesh.area', f32(t + 2));
    const copy = u32(m + meshSize - 4);
    if (copy) { markRows(copy, vertices * 12, 'vertex copy', 12); set('mesh.vertexCopy', bytes(copy, vertices * 12).slice()); }

    let s = m + meshSize;
    const channels: [string, number, number][] = [];
    for (const [name, bit, where, size] of CHANNELS) { const at = i32(m + where); if (at >= 0 && (flags & bit || name === 'color')) channels.push([name, at, size]); }
    if (type & 64) {
      mark(s, 0x64, 'skin');
      const k = s, mapAt = u32(k + 20), mapCount = u32(k + 24);
      channels.push(['weights', u32(k + 12), 16], ['bones', u32(k + 16), 16]);
      set('skin.unknown', `${u32(k)} ${u32(k + 4)} ${u32(k + 8)} ${u16(k + 98)}`);
      set('skin.rows', `${mapCount} ${u32(k + 32)} ${u32(k + 44)} ${u32(k + 56)}`);
      markRows(mapAt, mapCount * 4, 'skin map', 4);
      markRows(u32(k + 28), u32(k + 32) * 16, 'skin turn', 16); markRows(u32(k + 40), u32(k + 44) * 12, 'skin place', 12); markRows(u32(k + 52), u32(k + 56) * 4, 'skin constant', 4);
      // Rows stand for nodes in walk order, known once the whole tree is read.
      later.push(() => {
        const rows = Math.max(mapCount, u32(k + 32), u32(k + 44), u32(k + 56));
        for (let i = 0; i < rows; i++) {
          const row = [
            i < mapCount ? f32(mapAt + i * 4) : '-', i < u32(k + 32) ? floats(u32(k + 28) + i * 16, 4) : '-',
            i < u32(k + 44) ? floats(u32(k + 40) + i * 12, 3) : '-', i < u32(k + 56) ? u32(u32(k + 52) + i * 4) : '-',
          ].join(' / ');
          fields.set(`${key}skin.row:${walk[i] ?? i}`, row);
        }
        // Slots no row points at hold leftovers.
        const slots = Array.from({ length: 17 }, (_, slot) => {
          const place = u16(k + 64 + slot * 2);
          return place < mapCount && f32(mapAt + place * 4) === slot ? walk[place] : mapCount === walk.length ? 'unused' : String(place);
        });
        set('skin.slots', slots.join(' '));
      });
      s += 0x64;
    }
    if (type & 128) {
      mark(s, 0x38, 'animmesh');
      set('samples.period', f32(s));
      list(s + 4, 12, `${key}samples.positions`, 'sample position'); list(s + 16, 12, `${key}samples.uvs`, 'sample uv'); list(s + 28, 12, `${key}samples.normals`, 'sample normal');
      const a = u32(s + 48), b = u32(s + 52);
      markRows(u32(s + 40), a * vertices * 12, 'sample track', 4); markRows(u32(s + 44), b * vertices * 8, 'sample uv track', 4);
      set('samples.frames', `${a} ${b}`);
      set('samples.track', bytes(u32(s + 40), a * vertices * 12).slice()); set('samples.uvTrack', bytes(u32(s + 44), b * vertices * 8).slice());
      s += 0x38;
    }
    if (type & 256) {
      mark(s, 0x1c, 'dangly');
      list(s, 4, `${key}dangly.constraints`, 'dangly constraint');
      ['displacement', 'tightness', 'period'].forEach((name, i) => set(`dangly.${name}`, f32(s + 12 + i * 4)));
      markRows(u32(s + 24), u32(s + 24) ? u32(s + 4) * 12 : 0, 'dangly vertex', 12);
      if (u32(s + 24)) set('dangly.vertices', bytes(u32(s + 24), u32(s + 4) * 12).slice());
      s += 0x1c;
    }
    if (type & 512) {
      mark(s, 4, 'walkmesh tree');
      const boxes: string[] = [];
      const box = (at: number): void => {
        if (at <= 0) { boxes.push('.'); return; }
        mark(at, 40, 'walkmesh box');
        boxes.push(`${floats(at, 6)} ${i32(at + 32)} ${i32(at + 36)}`);
        if (boxes.length > 1e6) throw new Error('The walkmesh tree never ends');
        box(i32(at + 24)); box(i32(at + 28));
      };
      box(i32(s));
      set('walkmesh', boxes.join('\n'));
      s += 4;
    }
    if (type & 2048) {
      mark(s, 0x14, 'saber');
      [['vertices', 12], ['uvs', 8], ['normals', 12]].forEach(([name, size], i) => {
        const at = u32(s + i * 4), length = at ? vertices * (size as number) : 0;
        markRows(at, length, `saber ${name}`, size as number);
        set(`saber.${name}`, bytes(at, length).slice());
      });
      set('saber.counts', `${u32(s + 12)} ${u32(s + 16)}`);
      s += 0x14;
    }

    const rowsAt = u32(m + meshSize - 8);
    if (stride && vertices) {
      if (rowsAt + vertices * stride > mdx.length) throw new Error(`${key} rows are outside the MDX`);
      meshes.push({ at: rowsAt, count: vertices, stride, channels });
      for (const [name, at, size] of channels) {
        if (at + size > stride) throw new Error(`${key} ${name} is outside its row`);
        const out = new Uint8Array(vertices * size);
        for (let i = 0; i < vertices; i++) { const from = rowsAt + i * stride + at; for (let b = 0; b < size; b++) out[i * size + b] = mdx[from + b]; }
        set(`row.${name}`, out);
      }
    }
    return s;
  };

  const root = u32(0x28);
  readNode(root, '', '', 0, 0, new Map());
  later.forEach((each) => each());
  fields.set('model/animRoot', geometryIds.get(u32(0xa8)) ?? `?${u32(0xa8)}`);

  const clips = u32(0x58), clipNames: string[] = [], usedClips = new Map<string, number>();
  mark(clips, u32(0x5c) * 4, 'clip offsets');
  for (let i = 0; i < u32(0x5c); i++) {
    const a = u32(clips + i * 4);
    mark(a, 0x88, 'clip');
    const name = text(a + 8, 32, 'clip name'), seen = (usedClips.get(name.toLowerCase()) ?? 0) + 1;
    usedClips.set(name.toLowerCase(), seen);
    const id = seen > 1 ? `{${name.toLowerCase()}#${seen}}` : `{${name.toLowerCase()}}`, key = `a:${id}/`;
    clipNames.push(id);
    fields.set(`${key}name`, name);
    fields.set(`${key}words`, `${u32(a)} ${u32(a + 4)}`);
    fields.set(`${key}nodeCount`, u32(a + 0x2c));
    fields.set(`${key}unknown`, bytes(a + 0x30, 0x20).slice());
    fields.set(`${key}length`, f32(a + 0x50));
    fields.set(`${key}transition`, f32(a + 0x54));
    fields.set(`${key}animRoot`, text(a + 0x58, 32, 'clip root'));
    const events: string[] = [], at = u32(a + 0x78);
    for (let e = 0; e < u32(a + 0x7c); e++) { markRows(at + e * 36, 36, 'event', 36); events.push(`${f32(at + e * 36)} ${text(at + e * 36 + 4, 32, 'event name')}`); }
    fields.set(`${key}events`, events.join('|'));
    readNode(u32(a + 0x28), key, '', 0, a, new Map());
  }
  fields.set('model/clips', clipNames.join(' '));
  const labelAt = (at: number) => { const part = parts[owner[at]]; return `${part.label}+${(at - part.at) % part.row}`; };
  const find = (label: string) => {
    const split = label.lastIndexOf('+'), part = parts.find((each) => each.label === label.slice(0, split));
    return part ? part.at + Number(label.slice(split + 1)) : -1;
  };
  return { tsl, fields, labelAt, find, texts, meshes, kinds };
}

export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (a instanceof Uint8Array && b instanceof Uint8Array) return Buffer.compare(a, b) === 0;
  return Object.is(a, b);
}

/** A value short enough to print. */
export function showValue(value: FieldValue | undefined): string {
  if (value === undefined) return '(none)';
  const text = value instanceof Uint8Array ? `${value.length} bytes ${Buffer.from(value.subarray(0, 24)).toString('hex')}` : String(value);
  return text.length > 90 ? `${text.slice(0, 90)}...` : text;
}

/** The fields that differ, by name. */
export function changedFields(before: Map<string, FieldValue>, after: Map<string, FieldValue>): string[] {
  const changed: string[] = [];
  for (const [key, value] of before) if (!after.has(key) || !sameValue(value, after.get(key))) changed.push(key);
  for (const key of after.keys()) if (!before.has(key)) changed.push(key);
  return changed;
}

/** Differences that lose nothing. Anything else between a file and its copy is a failure. */
export const HARMLESS = {
  leftovers: 'leftover bytes after the end of a name',
  gaps: 'MDX bytes between meshes',
} as const;
export type Harmless = keyof typeof HARMLESS;

/** Compare a file with a copy laid out alike, byte by byte. */
export function compareBytes(mdl: Uint8Array, mdx: Uint8Array, mdlCopy: Uint8Array, mdxCopy: Uint8Array, file: ModelFile): { harmless: Set<Harmless>; failures: string[] } {
  const harmless = new Set<Harmless>(), failures = new Map<string, string>();
  const fail = (what: string, detail: string) => { if (!failures.has(what)) failures.set(what, detail); };
  if (mdl.length !== mdlCopy.length) fail('MDL size', `${mdl.length} -> ${mdlCopy.length}`);
  if (mdx.length !== mdxCopy.length) fail('MDX size', `${mdx.length} -> ${mdxCopy.length}`);
  if (failures.size) return { harmless, failures: [...failures].map((each) => each.join(': ')) };
  const a = mdl.subarray(12), b = mdlCopy.subarray(12), inText = new Uint8Array(a.length);
  for (let i = 0; i < 12; i++) if (mdl[i] !== mdlCopy[i]) fail('file header', `byte ${i}`);
  for (const { at, size, label } of file.texts) {
    let ended = false;
    for (let i = 0; i < size; i++) {
      inText[at + i] = 1;
      if (a[at + i] !== b[at + i]) { if (ended) harmless.add('leftovers'); else fail(label, `"${String.fromCharCode(a[at + i])}" -> "${String.fromCharCode(b[at + i])}" at ${i}`); }
      if (!a[at + i]) ended = true;
    }
  }
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !inText[i]) fail(file.labelAt(i), `${a[i]} -> ${b[i]} at ${i}`);
  if (Buffer.compare(mdx, mdxCopy)) {
    const place = new Uint8Array(mdx.length);
    // The row after a mesh's last vertex closes it, so it must match too.
    for (const mesh of file.meshes) place.fill(1, mesh.at, Math.min(mdx.length, mesh.at + (mesh.count + 1) * mesh.stride));
    for (let i = 0; i < mdx.length; i++) {
      if (mdx[i] === mdxCopy[i]) continue;
      if (place[i] === 0) harmless.add('gaps'); else fail('vertex row', `byte ${i}`);
    }
  }
  return { harmless, failures: [...failures].map((each) => each.join(': ')) };
}
