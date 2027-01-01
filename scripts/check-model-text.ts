/**
 * Write every model a game ships as text, read the text back, save that as a
 * binary model and list what differs from the original. Text may put vertices
 * in another order, so meshes are compared by what each face's corners hold.
 * The game's folder is only read.
 *
 *   node scripts/run-ts.mjs scripts/check-model-text.ts <k1|tsl> <game folder> <output folder> [part] [parts] [every]
 */
import * as fs from 'fs';
import * as path from 'path';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';
import { OdysseyModelBinaryWriter } from '@engine/odyssey/binary/OdysseyModelBinaryWriter';
import { exportOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAscii';
import { parseOdysseyModelAscii } from '@engine/odyssey/export/odysseyModelAsciiParser';
import { hasSupermodel, numberNodes } from '@engine/odyssey/edit/numberNodes';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { load, mainModels, openGame } from './lib/stockModels';
import { FieldValue, ModelFile, readModelFile, showValue } from './lib/modelFileFields';

interface Difference { models: number; times: number; worst: number; example: string }
type Plain = Map<string, string | Float32Array>;

const INTEGERS = /\/mesh\.(faceMaterials|faceNeighbors)$|\/unknown$|^model\/unknown$|drawBytes$/;
/** Fields that only say how the file is laid out. */
const LAYOUT = /\/(mesh\.(vertexCount|indices|indexLists|invertedCount|rowLayout|faceCorners|vertexCopy|drawBytes)|saber\.\w+|row\.\w+)$/;

/** The fields with each mesh's rows spread over its faces' corners. */
function plain(file: ModelFile): Plain {
  const out: Plain = new Map();
  for (const [key, value] of file.fields) {
    if (LAYOUT.test(key)) continue;
    if (!(value instanceof Uint8Array)) { out.set(key, String(value)); continue; }
    if (INTEGERS.test(key)) { out.set(key, Buffer.from(value).toString('hex')); continue; }
    out.set(key, unpacked(file.fields, key, value));
  }
  for (const key of file.fields.keys()) {
    if (!key.endsWith('/mesh.faceCorners')) continue;
    const prefix = key.slice(0, -'mesh.faceCorners'.length), corners = file.fields.get(key) as Uint8Array, c = new DataView(corners.buffer, corners.byteOffset, corners.length);
    for (const name of ['position', 'normal', 'color', 'uv1', 'uv2', 'uv3', 'uv4', 'weights', 'bones', 'tangent1', 'tangent2']) {
      const row = file.fields.get(`${prefix}row.${name}`) as Uint8Array | undefined, count = Number(file.fields.get(`${prefix}mesh.vertexCount`));
      if (!row?.length) continue;
      const width = row.length / count / 4, values = new Float32Array(row.slice().buffer), spread = new Float32Array((corners.length / 2) * width);
      for (let i = 0; i < corners.length / 2; i++) for (let k = 0; k < width; k++) spread[i * width + k] = values[c.getUint16(i * 2, true) * width + k];
      if (name === 'bones') {
        // Text may give a skin's bones other slots, so name each corner's bones by their place in the tree, heaviest first.
        const slots = String(file.fields.get(`${prefix}skin.slots`)).split(' ').map(Number), weights = out.get(`${prefix}corner.weights`) as Float32Array;
        const bones = spread.slice(), heavy = weights.slice();
        for (let i = 0; i < spread.length; i += 4) [0, 1, 2, 3].map((k) => [weights[i + k] > 0 ? slots[spread[i + k]] : -1, weights[i + k] > 0 ? weights[i + k] : 0]).sort((x, y) => y[1] - x[1] || x[0] - y[0]).forEach(([bone, weight], k) => { bones[i + k] = bone; heavy[i + k] = weight; });
        out.set(`${prefix}corner.bones`, bones); out.set(`${prefix}corner.weights`, heavy);
        continue;
      }
      out.set(`${prefix}corner.${name}`, spread);
    }
  }
  return out;
}

/** An array of floats, with packed turns as four numbers. */
function unpacked(fields: Map<string, FieldValue>, key: string, value: Uint8Array): Float32Array {
  const words = new Uint32Array(value.slice(0, value.length & ~3).buffer);
  if (!/\/key\.20(#\d+)?\.values$/.test(key) || String(fields.get(key.replace(/values$/, 'how'))).split(' ')[2] !== '2') return new Float32Array(words.buffer);
  return Float32Array.from([...words].flatMap((w) => {
    const x = (w & 2047) / 1023 - 1, y = ((w >>> 11) & 2047) / 1023 - 1, z = (w >>> 22) / 511 - 1, s = x * x + y * y + z * z, l = Math.sqrt(Math.max(1, s));
    return [x / l, y / l, z / l, Math.sqrt(Math.max(0, 1 - s))];
  }));
}

const NUMERIC = /^-?[\d.e+-]+( -?[\d.e+-]+)*$/i;
/** How far two values are apart, next to their size; Infinity when they aren't the same kind of thing. */
function apart(key: string, a: string | Float32Array | undefined, b: string | Float32Array | undefined): number {
  if (a === undefined || b === undefined) return Infinity;
  const list = (v: string | Float32Array) => typeof v !== 'string' ? v : NUMERIC.test(v) ? v.split(' ').map(Number) : undefined;
  if (typeof a === 'string' && a === b) return 0;
  if (key.includes('/skin.row:')) {
    // Slot, turn, place and the index of a constant; a turn and its negative are the same turn.
    const [p, q] = [a, b].map((v) => String(v).split(' / ')), slotless = (v: string) => v === '-1';
    return slotless(p[0]) !== slotless(q[0]) || p[3] !== q[3] || p.length !== q.length ? Infinity : Math.max(apart('/orientation', p[1], q[1]), apart('', p[2], q[2]));
  }
  if (/\/(name|childNodes|parent|texture\d|walkmesh|keys|how|slots|events|unknown|faceMaterials|faceNeighbors|words)$|^model\/(names|clips|words|unknown|tail)/.test(key)) return Infinity;
  const x = list(a), y = list(b);
  if (!x || !y || x.length !== y.length) return Infinity;
  let worst = 0;
  const turn = /\/(orientation|key\.20(#\d+)?\.values)$/.test(key);
  for (let i = 0; i < x.length; i += turn ? 4 : 1) {
    if (turn) {
      // A turn and its negative are the same turn.
      let plus = 0, minus = 0;
      for (let k = i; k < i + 4; k++) { plus = Math.max(plus, Math.abs(x[k] - y[k])); minus = Math.max(minus, Math.abs(x[k] + y[k])); }
      worst = Math.max(worst, Math.min(plus, minus));
    } else if (!(Object.is(x[i], y[i]) || (Number.isNaN(x[i]) && Number.isNaN(y[i])))) worst = Math.max(worst, Math.abs(x[i] - y[i]) / Math.max(1, Math.abs(x[i])) || 0);
  }
  return worst;
}

/** What differs for each thing a text model has no place for, or that is worked out again from the text. */
type Rule = { fits: RegExp; why: string; when?: (key: string, a: any, b: any, before: Plain, after: Plain) => boolean };
const beside = (fields: Plain, key: string, name: string) => fields.get(key.slice(0, key.lastIndexOf('/') + 1) + name);
const sorted = (names: unknown) => String(names).match(/<.*?>(?= <|$)/g)?.sort().join();
const hasParentModel = (fields: Plain) => !/^(null)?$/i.test(String(fields.get('model/supermodel')));
const RULES: Rule[] = [
  { fits: /\/key\.20\.how$/, why: 'turns in one packed word, written as four numbers', when: (_k, a, b) => String(a).split(' ')[2] === '2' && String(a).split(' ').slice(0, 2).join() === String(b).split(' ').slice(0, 2).join() && String(b).split(' ')[2] === '4' },
  { fits: /\/key\.\d+\.how$/, why: 'leftover bytes at the end of a key', when: (_k, a, b) => String(a).replace(/ [^ ]*$/, '') === String(b).replace(/ [^ ]*$/, '') },
  { fits: /^(model|a:\{.*\})\/unknown$/, why: 'leftover bytes after the kind of model', when: (_k, a, b) => String(a).slice(0, 58) === String(b).slice(0, 58) },
  { fits: /\/(mesh\.unknown|mesh\.dirtPadding|emitter\.padding|skin\.unknown)$|^model\/supermodelPointer$/, why: 'leftover bytes' },
  { fits: /\/mesh\.uv(X|Y|Jitter|JitterSpeed)$/, why: 'UV movement of a mesh that does not move its UVs', when: (k, _a, _b, before) => before.get(`${k.slice(0, k.lastIndexOf('/'))}/mesh.animateUV`) === '0' },
  { fits: /\/corner\.(normal|tangent1)$/, why: 'worked out again: normals and bump directions', when: (_k, a, b) => a && b && a.length === b.length },
  { fits: /\/mesh\.(faceNeighbors|facePlanes|average|radius|area|bounds)$/, why: 'worked out again: mesh sizes, planes and neighbors', when: (_k, a, b) => a !== undefined && b !== undefined && a.length > 0 && b.length > 0 },
  { fits: /(\/number|\/nodeCount)$/, why: 'node numbers a supermodel does not settle', when: (_k, _a, _b, before) => hasParentModel(before) },
  { fits: /^a:\{.*\}\/n:<.*>\/number$/, why: 'the number of a bone the model has no node for', when: (k, _a, _b, before) => !before.has(k.replace(/^a:\{.*?\}\//, '').replace(/number$/, 'name')) },
  { fits: /^a:\{.*\}\/nodeCount$/, why: "a clip's own node count" },
  { fits: /\/childNodes$/, why: 'the order of a node\'s children', when: (_k, a, b) => sorted(a) === sorted(b) },
  { fits: /\/key\.\d+#\d+\.\w+$|\/keys$/, why: 'a second track of a kind the node already has', when: (k, a, b, before) => k.endsWith('/keys') ? [...new Set(String(a).split(' ').map((t) => t.split('#')[0]))].sort().join() === String(b).split(' ').sort().join() : b === undefined && before.has(k) },
  { fits: /\/key\.(8|20)\.\w+$|\/keys$/, why: 'a resting key that moves nothing', when: (k, _a, _b, before, after) => {
    const own = k.replace(/[^/]*$/, ''), still = (fields: Plain) => { const p = fields.get(`${own}key.8.values`) ?? new Float32Array(3), q = fields.get(`${own}key.20.values`) ?? Float32Array.of(0, 0, 0, 1); return apart('', p, new Float32Array(3)) < 1e-4 && apart('/orientation', q, Float32Array.of(0, 0, 0, 1)) < 1e-4; };
    return !k.startsWith('a:') && still(before) && still(after) && [before, after].some((fields) => !fields.has(`${own}key.8.values`)) && (!k.endsWith('/keys') || _a === '8 20' || _b === '8 20' || _b === '');
  } },
  { fits: /\/key\.\d+\.values$/, why: 'a second track of a kind the node already has', when: (k, _a, b, before) => b !== undefined && Array.from({ length: 8 }, (_, i) => before.get(k.replace('.values', `#${i + 2}.values`))).some((v) => v !== undefined && apart(k, v, b) < 1e-4) },
  { fits: /^a:.*\/(key\.132\.\w+|keys)$/, why: 'an opacity track on a bone that draws nothing', when: (k, a, b, before) => before.get(k.replace(/[^/]*$/, 'type')) === '1' && (k.endsWith('/keys') ? String(a).replace(/ ?\b132\b/, '') === String(b) : b === undefined) },
  { fits: /^a:.*\/key\.8\.values$/, why: 'rounding of a place written next to the resting one', when: (k, a, b) => apart(k, a, b) < 2e-4 },
  { fits: /\/corner\.weights$/, why: "a skin whose bones aren't in the model", when: (k, _a, _b, before) => String(before.get(k.replace('corner.weights', 'skin.slots'))).split(' ').some((slot) => Number(slot) > 20000 && Number(slot) < 65535) },
  { fits: /\/skin\.row:<.*>$/, why: 'which of several nodes sharing a name is listed first', when: (k, _a, _b, before) => before.has(`n:<${k.match(/skin\.row:<(.*?)(#\d+)?>$/)![1]}#2>/name`) },
  { fits: /^n:<.*>\/parent$/, why: 'which of several nodes sharing a name is listed first', when: (_k, a, b) => String(a).replace(/#\d+/, '') === String(b).replace(/#\d+/, '') },
  // Nodes can share a name. Listed in another order, one's values turn up under the other's.
  { fits: /n:<.*>/, why: 'which of several nodes sharing a name is listed first', when: (k, a, _b, before, after) => {
    const [, head, name, tail] = k.match(/^(.*?)n:<(.*?)(?:#\d+)?>(\/.*)$/) ?? [];
    if (!name || !before.has(`n:<${name}#2>/name`)) return false;
    const twins = (fields: Plain) => [name, ...Array.from({ length: 40 }, (_, i) => `${name}#${i + 2}`)].map((each) => `${head}n:<${each}>${tail}`).filter((each) => fields.has(each)).map((each) => fields.get(each));
    const was = twins(before), now = twins(after);
    return was.length === now.length && (a === undefined || now.some((v) => apart(k, a, v) < 1e-4) || was.every((v) => v !== undefined) && /\/(number|name|corner\.\w+|childNodes|parent|key\.\d+\.how|mesh\.\w+)$/.test(tail));
  } },
];

const supermodels = new Map<string, OdysseyModel | undefined>();
async function supermodel(name: string): Promise<OdysseyModel | undefined> {
  const key = name.toLowerCase();
  if (!supermodels.has(key)) {
    const [mdl, mdx] = [await load(key, ResourceTypes.mdl), await load(key, ResourceTypes.mdx)];
    supermodels.set(key, mdl.length ? OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false }) : undefined);
  }
  return supermodels.get(key);
}

async function main(): Promise<void> {
  const [game, directory, output, part = '0', parts = '1', every = '1'] = process.argv.slice(2);
  if (!['k1', 'tsl'].includes(game) || !directory || !output) throw new Error('Usage: check-model-text.ts <k1|tsl> <game folder> <output folder> [part] [parts] [every]');
  await openGame(directory);
  const found: Record<string, Difference> = {};
  const known: Record<string, number> = {};
  let models = 0, close = 0;
  const note = (seen: Set<string>, what: string, worst: number, example: string) => {
    const entry = found[what] ??= { models: 0, times: 0, worst: 0, example };
    if (!seen.has(what)) { seen.add(what); entry.models++; }
    entry.times++;
    if (Number.isFinite(worst) && worst > entry.worst) { entry.worst = worst; entry.example = example; }
  };
  for await (const stock of mainModels(Number(part), Number(parts) * Number(every))) {
    models++;
    const seen = new Set<string>();
    try {
      const text = exportOdysseyModelAscii(OdysseyModel.FromBuffers(stock.mdl.slice(), stock.mdx.slice(), { preserveSourceBinary: false }));
      const model = parseOdysseyModelAscii(text), above = hasSupermodel(model) ? await supermodel(model.modelHeader.superModelName) : undefined;
      // Forge numbers the nodes of a text model it opens the same way.
      numberNodes(model, above);
      const original = readModelFile(stock.mdl, stock.mdx);
      const saved = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: game === 'tsl' ? 2 : 1 } as any);
      const before = plain(original), after = plain(readModelFile(saved.mdl, saved.mdx));
      for (const key of new Set([...before.keys(), ...after.keys()])) {
        const a = before.get(key), b = after.get(key), worst = apart(key, a, b);
        if (worst < 1e-4) continue;
        const rule = RULES.find((each) => each.fits.test(key) && (!each.when || each.when(key, a, b, before, after)));
        if (rule) { known[rule.why] = (known[rule.why] ?? 0) + 1; continue; }
        const kind = key.replace(/<[^>]*>/g, '<>').replace(/\{[^}]*\}/g, '{}').replace(/#\d+/g, '#'), size = a === undefined ? ' added' : b === undefined ? ' missing' : Number.isFinite(worst) ? worst < 1e-3 ? ' (under 0.001)' : worst < 1e-2 ? ' (under 0.01)' : ' (more)' : ' differs';
        const show = (v: typeof a) => v === undefined || typeof v === 'string' ? showValue(v) : `${v.length} numbers ${[...v.subarray(0, 6)].join(' ')}`;
        note(seen, kind + size, worst, `${stock.name} ${key}: ${show(a)} -> ${show(b)}`);
      }
    } catch (error) { note(seen, `error: ${(error as Error).message}`.slice(0, 120), Infinity, `${stock.name} ${(error as Error).stack?.split('\n').slice(1, 3).join(' | ')}`); }
    if (!seen.size) close++;
  }
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, `text-${game}-${part}.json`), JSON.stringify({ models, close, known, found }, null, 1));
  process.exitCode = close === models ? 0 : 1;
  console.log(`${game} part ${part}: ${models} models, ${close} hold all that text can`);
}
main().catch((error) => { console.error(error); process.exitCode = 2; });
