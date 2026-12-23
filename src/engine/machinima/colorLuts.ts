import { get as idbGet, update as idbUpdate } from "idb-keyval";
import type { MachinimaSequence } from "@engine/machinima/MachinimaSequence";
import { filterLuts } from "@engine/machinima/filters";
import type { ColorLut } from "@engine/render/gpu/GpuPictureFilter";

/**
 * Colour files (.cube) from other video editors, for filters. They are kept in
 * the browser under their file name, and a filter names the one it uses, as
 * image clips do with images.
 *
 * @file colorLuts.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const STORE_KEY = 'machinima_luts';
const MAX_SIZE = 129;
/** Points a side that a file of three curves is turned into a cube with. */
const CURVE_CUBE = 64;

/**
 * Read a .cube file. A file of curves (one for each of red, green and blue)
 * becomes a cube, and one for colours outside 0 to 1 is cut down to those.
 */
export function parseCube(text: string): ColorLut {
  let size = 0, curves = false;
  const low = [0, 0, 0], high = [1, 1, 1];
  const values: number[] = [];
  text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const words = line.split(/\s+/);
    const name = words[0].toUpperCase();
    const numbers = () => {
      const n = words.slice(1).map(Number);
      if (!n.length || !n.every(Number.isFinite)) throw new Error(`Line ${i + 1} is not something a colour file has`);
      return n;
    };
    switch (name) {
      case 'TITLE': return;
      case 'LUT_1D_SIZE': case 'LUT_3D_SIZE':
        if (size) throw new Error('It has both curves and a cube, which is not supported. Export it as a cube only');
        size = numbers()[0];
        curves = name === 'LUT_1D_SIZE';
        if (!Number.isInteger(size) || size < 2 || size > (curves ? 65536 : MAX_SIZE)) throw new Error(`Its size (${words[1]}) is not supported`);
        return;
      case 'DOMAIN_MIN': case 'DOMAIN_MAX': {
        const n = numbers();
        if (n.length < 3) throw new Error(`${name} needs three numbers`);
        n.slice(0, 3).forEach((v, c) => { (name === 'DOMAIN_MIN' ? low : high)[c] = v; });
        return;
      }
      case 'LUT_1D_INPUT_RANGE': case 'LUT_3D_INPUT_RANGE': {
        const [from, to] = numbers();
        if (to === undefined) throw new Error(`${name} needs two numbers`);
        low.fill(from);
        high.fill(to);
        return;
      }
    }
    const rgb = words.map(Number);
    if (rgb.length !== 3 || !rgb.every(Number.isFinite)) throw new Error(`Line ${i + 1} is not something a colour file has`);
    values.push(rgb[0], rgb[1], rgb[2]);
  });
  if (!size) throw new Error('It does not say how big it is, so it is not a .cube file');
  const expected = (curves ? size : size ** 3) * 3;
  if (values.length !== expected) throw new Error(`It should have ${expected / 3} colours and has ${values.length / 3}`);
  if (low.some((v, c) => !(v < high[c]))) throw new Error('The range of colours it is for is empty');

  const data = Float32Array.from(values);
  if (!curves && low.every((v) => v === 0) && high.every((v) => v === 1)) return { size, data };
  const out = curves ? CURVE_CUBE : size;
  const read = curves ? readCurves : readCube;
  const cube = new Float32Array(out ** 3 * 3);
  const place = (at: number, c: number) => Math.max(0, Math.min(1, (at / (out - 1) - low[c]) / (high[c] - low[c]))) * (size - 1);
  for (let b = 0, o = 0; b < out; b++) for (let g = 0; g < out; g++) for (let r = 0; r < out; r++, o += 3) read(data, size, place(r, 0), place(g, 1), place(b, 2), cube, o);
  return { size: out, data: cube };
}

type Read = (data: Float32Array, size: number, r: number, g: number, b: number, out: Float32Array, o: number) => void;

const readCurves: Read = (data, size, r, g, b, out, o) => {
  [r, g, b].forEach((at, c) => {
    const i = Math.min(size - 2, Math.floor(at));
    out[o + c] = data[i * 3 + c] + (data[(i + 1) * 3 + c] - data[i * 3 + c]) * (at - i);
  });
};

const readCube: Read = (data, size, r, g, b, out, o) => {
  const [ri, gi, bi] = [r, g, b].map((at) => Math.min(size - 2, Math.floor(at)));
  for (let corner = 0; corner < 8; corner++) {
    const [x, y, z] = [corner & 1, (corner >> 1) & 1, corner >> 2];
    const weight = (x ? r - ri : 1 - r + ri) * (y ? g - gi : 1 - g + gi) * (z ? b - bi : 1 - b + bi);
    const at = (ri + x + (gi + y) * size + (bi + z) * size * size) * 3;
    for (let c = 0; c < 3; c++) out[o + c] += data[at + c] * weight;
  }
};

// --- the ones kept in the browser --------------------------------------------------

interface Loading { lut: ColorLut | null; done: boolean; ready: Promise<boolean> }

const luts = new Map<string, Loading>();

async function stored(): Promise<Record<string, Blob>> {
  return ((await idbGet(STORE_KEY)) as Record<string, Blob> | undefined) ?? {};
}

/** Every colour file added to this browser. */
export async function lutNames(): Promise<string[]> {
  return Object.keys(await stored()).sort((a, b) => a.localeCompare(b));
}

/** What to call a colour file in the studio. */
export function lutLabel(name: string): string {
  return name.replace(/\.cube$/i, '');
}

function load(name: string): Loading {
  let entry = luts.get(name);
  if (!entry) {
    const loading: Loading = { lut: null, done: false, ready: Promise.resolve(false) };
    loading.ready = stored().then(async (files) => {
      if (!files[name]) throw new Error('this browser does not have it');
      loading.lut = parseCube(await files[name].text());
    }).catch((error) => { console.warn(`Machinima: could not load the colour file "${name}"`, error); })
      .then(() => { loading.done = true; return !!loading.lut; });
    luts.set(name, entry = loading);
  }
  return entry;
}

/** A colour file's colours, or null while it loads or when there is none by that name. */
export function colorLut(name: string): ColorLut | null {
  return load(name).lut;
}

/** Load a colour file; resolves with whether there is one. */
export function loadLut(name: string): Promise<boolean> {
  return load(name).ready;
}

/** Keep a .cube file for filters to use. Returns its name. One with the same name takes its place. */
export async function addLut(file: File): Promise<string> {
  const text = await file.text();
  let lut: ColorLut;
  try { lut = parseCube(text); } catch (error) {
    throw new Error(`${file.name} could not be used. ${(error as Error).message}`);
  }
  await idbUpdate<Record<string, Blob>>(STORE_KEY, (files) => ({ ...files, [file.name]: new Blob([text], { type: 'text/plain' }) }));
  luts.set(file.name, { lut, done: true, ready: Promise.resolve(true) });
  return file.name;
}

/** Load the colour files a sequence uses, or null when they are all there, so a take has them from its first frame. */
export function loadLuts(sequence: Pick<MachinimaSequence, 'filter' | 'tracks'>): Promise<void> | null {
  const waiting = filterLuts(sequence).map(load).filter((entry) => !entry.done).map((entry) => entry.ready);
  return waiting.length ? Promise.all(waiting).then((): void => { /* loaded */ }) : null;
}
