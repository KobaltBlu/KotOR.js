import { get as idbGet, set as idbSet } from "idb-keyval";
import type { MachinimaSequence, TitleFont } from "@engine/machinima/MachinimaSequence";
import { clipTracks } from "@engine/machinima/tracks";

/**
 * The images and fonts that overlays draw with. The app registers the ones it
 * comes with (the logo, the title fonts); images added in the studio are kept
 * in the browser under their file name, and a sequence names them, so its JSON
 * stays small and readable.
 *
 * @file pictureImages.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const STORE_KEY = 'machinima_images';

/** The logo that a watermark starts with. */
export const LOGO_IMAGE = 'logo';

interface Loading { image: HTMLImageElement | null; failed: boolean; ready: Promise<boolean> }

const builtIn = new Map<string, { url: string; label: string }>();
const images = new Map<string, Loading>();

/** An image the app comes with. */
export function registerImage(name: string, label: string, url: string): void {
  builtIn.set(name, { url, label });
  images.delete(name);
}

/** What to call an image in the studio. */
export function imageLabel(name: string): string {
  return builtIn.get(name)?.label ?? name;
}

async function stored(): Promise<Record<string, Blob>> {
  return ((await idbGet(STORE_KEY)) as Record<string, Blob> | undefined) ?? {};
}

/** Every image a clip can show: those that come with the app, then the ones added. */
export async function imageNames(): Promise<string[]> {
  return [...builtIn.keys(), ...Object.keys(await stored()).sort()];
}

/** An <img> rather than a bitmap, so a vector image stays sharp at any size. */
async function decode(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function read(name: string): Promise<HTMLImageElement | null> {
  const own = builtIn.get(name);
  if (own) return decode(own.url);
  const blob = (await stored())[name];
  return blob ? decode(URL.createObjectURL(blob)) : null;
}

function load(name: string): Loading {
  let entry = images.get(name);
  if (!entry) {
    const loading: Loading = { image: null, failed: false, ready: Promise.resolve(false) };
    loading.ready = read(name).then((image) => { loading.image = image; loading.failed = !image; }, (error) => {
      loading.failed = true;
      console.warn(`Machinima: could not load the image "${name}"`, error);
    }).then(() => !!loading.image);
    images.set(name, entry = loading);
  }
  return entry;
}

/** The image, or null while it loads or when there is none by that name. */
export function pictureImage(name: string): HTMLImageElement | null {
  return load(name).image;
}

/** Load an image; resolves with whether there is one. */
export function loadImage(name: string): Promise<boolean> {
  return load(name).ready;
}

/** `base.png`, or `base 2.png`, `base 3.png`... when that name is taken. */
export function freeImageName(name: string, taken: readonly string[]): string {
  const dot = name.lastIndexOf('.');
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let free = name;
  for (let n = 2; taken.includes(free); n++) free = `${base} ${n}${extension}`;
  return free;
}

/** Keep an image file for clips to show. Returns its name; the same file twice is kept once. */
export async function addImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  let image: HTMLImageElement;
  try { image = await decode(url); } catch {
    URL.revokeObjectURL(url);
    throw new Error(`${file.name} is not an image this browser can show`);
  }
  const store = await stored();
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (const [name, blob] of Object.entries(store)) {
    if (blob.size !== file.size) continue;
    const other = new Uint8Array(await blob.arrayBuffer());
    if (bytes.every((b, i) => b === other[i])) { URL.revokeObjectURL(url); return name; }
  }
  const name = freeImageName(file.name, [...builtIn.keys(), ...Object.keys(store)]);
  store[name] = new Blob([bytes], { type: file.type });
  await idbSet(STORE_KEY, store);
  images.set(name, { image, failed: false, ready: Promise.resolve(true) });
  return name;
}

// --- fonts -----------------------------------------------------------------------

const SANS = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
export const TITLE_FONTS: Record<TitleFont, { label: string; family: string; weight: number }> = {
  trajan: { label: 'Trajan', family: '"Machinima Trajan", Georgia, serif', weight: 400 },
  oldRepublic: { label: 'Old Republic', family: `"Machinima Old Republic", ${SANS}`, weight: 400 },
  clean: { label: 'Clean', family: SANS, weight: 600 },
};

const fontUrls = new Map<TitleFont, string>();
const fonts = new Map<TitleFont, { done: boolean; ready: Promise<void> }>();

/** The file of a title font. */
export function registerTitleFont(font: TitleFont, url: string): void {
  fontUrls.set(font, url);
  fonts.delete(font);
}

function loadFont(font: TitleFont): { done: boolean; ready: Promise<void> } {
  let entry = fonts.get(font);
  if (!entry) {
    const url = fontUrls.get(font);
    const loading = { done: !url, ready: Promise.resolve() };
    if (url) {
      const face = new FontFace(TITLE_FONTS[font].family.split(',')[0].replace(/"/g, ''), `url("${url}")`);
      loading.ready = face.load().then(() => { document.fonts.add(face); }, (error) => {
        console.warn(`Machinima: could not load the title font "${font}"`, error);
      }).then(() => { loading.done = true; });
    }
    fonts.set(font, entry = loading);
  }
  return entry;
}

/** Can titles be drawn with this font yet; starts loading it when not. */
export function titleFontReady(font: TitleFont): boolean {
  return loadFont(font).done;
}

/** Load what a sequence's overlays draw with, or null when it is all there, so a take has it from its first frame. */
export function loadOverlays(sequence: Pick<MachinimaSequence, 'tracks'>): Promise<void> | null {
  const waiting: Promise<unknown>[] = [];
  for (const track of clipTracks(sequence)) {
    if (track.kind !== 'overlay' || track.muted) continue;
    for (const clip of track.clips) {
      if (clip.type === 'title') {
        const font = loadFont(clip.font ?? 'trajan');
        if (!font.done) waiting.push(font.ready);
      } else if (clip.type === 'image') {
        const image = load(clip.image);
        if (!image.image && !image.failed) waiting.push(image.ready);
      }
    }
  }
  return waiting.length ? Promise.all(waiting).then((): void => { /* loaded */ }) : null;
}
