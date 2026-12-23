import type { Clip, ImageClip, MachinimaSequence, New, OverlayTrack, PicturePlace, TitleClip, Vec3Tuple } from "@engine/machinima/MachinimaSequence";
import { NEW_CLIP_SECONDS } from "@engine/machinima/clips";
import { LOGO_IMAGE, TITLE_FONTS, pictureImage, titleFontReady } from "@engine/machinima/pictureImages";
import { addLayerTrack, clipTracks, coverWhole, newId } from "@engine/machinima/tracks";
import { overlayMotion } from "@engine/machinima/titleMotion";
import type { PictureLayer, Sprite, SpriteLine } from "@engine/render/gpu/GpuPictureLayers";

/**
 * Titles and images on the picture: the ready-made titles, the watermark, and
 * how each is drawn. They are drawn at the size of the picture itself, so
 * letters are as sharp in a 4K take as on screen.
 *
 * @file titles.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const DEFAULT_MARGIN = 0.05;

// --- ready-made ------------------------------------------------------------------

export type TitleStyle = 'title' | 'lowerThird' | 'subtitle' | 'endCard';
export const TITLE_STYLES: ReadonlyArray<{ id: TitleStyle; label: string; hint: string }> = [
  { id: 'title', label: 'Title', hint: 'Large, in the middle' },
  { id: 'lowerThird', label: 'Lower third', hint: 'A name with a line under it, at the bottom left' },
  { id: 'subtitle', label: 'Subtitle', hint: 'Plain words at the bottom' },
  { id: 'endCard', label: 'End card', hint: 'A title over black' },
];

/** The clips of a ready-made title from `t`, up to `end` when that is sooner than usual. */
export function titleClips(style: TitleStyle, t: number, end: number = Infinity): New<Clip>[] {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const start = round(Math.max(0, t));
  const room = end - start;
  const length = room >= 0.5 ? round(Math.min(NEW_CLIP_SECONDS, room)) : NEW_CLIP_SECONDS;
  const span = { t: start, length, type: 'title' as const };
  switch (style) {
    case 'title': return [{ ...span, text: 'Title', size: 0.09, fadeIn: 0.5, fadeOut: 0.5 }];
    case 'lowerThird': return [{ ...span, text: 'Name', second: 'Who they are', size: 0.05, place: 'bottomLeft', align: 'left', margin: 0.1, insideBars: true, fadeIn: 0.4, fadeOut: 0.4 }];
    case 'subtitle': return [{ ...span, text: 'Subtitle', size: 0.04, font: 'clean', place: 'bottom', margin: 0.07 }];
    case 'endCard': return [
      { t: start, length, type: 'solid', fadeIn: Math.min(0.5, length) },
      // After the black starts, so it is drawn over it.
      { ...span, t: round(start + Math.min(0.5, length / 4)), length: round(length - Math.min(0.5, length / 4)), text: 'The end', size: 0.09, fadeIn: 0.5 },
    ];
  }
}

export interface Watermark { track: OverlayTrack; clip: ImageClip }

/** The image that shows the whole way through, if there is one. */
export function findWatermark(sequence: Pick<MachinimaSequence, 'tracks'> | null | undefined): Watermark | undefined {
  for (const track of clipTracks(sequence)) {
    if (track.kind !== 'overlay') continue;
    const clip = track.clips.find((c): c is ImageClip => c.type === 'image' && !!c.whole);
    if (clip) return { track, clip };
  }
  return undefined;
}

/** Put the logo at the bottom right at half opacity for the whole sequence, on a track of its own above the rest. Returns its clip. */
export function addWatermark(sequence: MachinimaSequence, image: string = LOGO_IMAGE): ImageClip {
  const there = findWatermark(sequence);
  if (there) return there.clip;
  const track = addLayerTrack(sequence, 'overlay') as OverlayTrack;
  track.name = 'Watermark';
  track.follow = false;
  const clip: ImageClip = {
    id: newId(), type: 'image', t: 0, length: NEW_CLIP_SECONDS, whole: true,
    image, size: 0.12, place: 'bottomRight', margin: 0.04, opacity: 0.5, insideBars: true,
  };
  track.clips.push(clip);
  coverWhole(sequence);
  return clip;
}

/** Take the watermark off, with its track when nothing else is on it. */
export function removeWatermark(sequence: MachinimaSequence): void {
  const there = findWatermark(sequence);
  if (!there) return;
  there.track.clips = there.track.clips.filter((clip) => clip !== there.clip);
  if (!there.track.clips.length) sequence.tracks = sequence.tracks.filter((track) => track !== there.track);
}

// --- drawing ---------------------------------------------------------------------

/** Break text into lines no wider than `max`, at spaces. A word wider than that has a line to itself. */
export function wrapText(text: string, max: number, measure: (line: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && measure(longer) > max) { lines.push(line); line = word; } else line = longer;
    }
    return [...lines, line];
  });
}

/** Text goes no wider than this part of the picture. */
const TEXT_WIDTH = 0.85;
const LINE_HEIGHT = 1.2;
/** The second line's letters, against the first's. */
const SECOND_SIZE = 0.55;
/** The largest side a sprite is drawn at. */
const MAX_SPRITE = 8192;

type Ctx = OffscreenCanvasRenderingContext2D;

function paper(width: number, height: number): { canvas: OffscreenCanvas; ctx: Ctx } {
  const canvas = new OffscreenCanvas(Math.max(1, Math.min(MAX_SPRITE, Math.ceil(width))), Math.max(1, Math.min(MAX_SPRITE, Math.ceil(height))));
  return { canvas, ctx: canvas.getContext('2d')! };
}

function drawTitle(clip: Omit<TitleClip, 'id' | 't' | 'length'>, width: number, height: number, density: number): Sprite | null {
  const font = TITLE_FONTS[clip.font ?? 'trajan'];
  if (!titleFontReady(clip.font ?? 'trajan')) return null;
  const { ctx: ruler } = paper(1, 1);
  const px = Math.max(1, clip.size * height * density);
  const lines: Array<{ text: string; font: string; width: number; height: number }> = [];
  const add = (text: string | undefined, size: number) => {
    if (!text?.trim()) return;
    ruler.font = `${font.weight} ${size}px ${font.family}`;
    const measure = (line: string) => ruler.measureText(line).width;
    for (const line of wrapText(text.trim(), width * density * TEXT_WIDTH, measure)) lines.push({ text: line, font: ruler.font, width: measure(line), height: size * LINE_HEIGHT });
  };
  add(clip.text, px);
  add(clip.second, px * SECOND_SIZE);
  if (!lines.length) return null;
  const inner = Math.ceil(Math.max(...lines.map((line) => line.width)));
  // Room for the shadow and for letters that lean out of their line.
  const pad = Math.ceil(px * 0.4);
  const { canvas, ctx } = paper(inner + pad * 2, lines.reduce((sum, line) => sum + line.height, 0) + pad * 2);
  const place = clip.place ?? 'center';
  const align = clip.align ?? (/left$/i.test(place) ? 'left' : /right$/i.test(place) ? 'right' : 'center');
  ctx.textBaseline = 'middle';
  ctx.fillStyle = css(clip.color ?? [1, 1, 1]);
  if (clip.shadow !== false) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = px * 0.14;
    ctx.shadowOffsetY = px * 0.03;
  }
  let y = pad;
  const typed: SpriteLine[] = [];
  for (const line of lines) {
    ctx.font = line.font;
    const x = pad + (align === 'left' ? 0 : align === 'right' ? inner - line.width : (inner - line.width) / 2);
    ctx.fillText(line.text, x, y + line.height / 2);
    const letters = [...line.text];
    typed.push({ top: y, bottom: y + line.height, ends: letters.map((_, i) => x + ctx.measureText(letters.slice(0, i + 1).join('')).width) });
    y += line.height;
  }
  return { canvas, pad, lines: typed };
}

const css = (color: Vec3Tuple) => `rgb(${color.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(', ')})`;

function drawImage(name: string, size: number, width: number): Sprite | null {
  const image = pictureImage(name);
  if (!image) return null;
  const wide = Math.max(1, Math.round(size * width));
  const { canvas, ctx } = paper(wide, wide * ((image.naturalHeight || 1) / (image.naturalWidth || 1)));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, pad: 0 };
}

/** Where a place is, from the left and the top (0 to 1). */
export function placeAnchor(place: PicturePlace = 'center'): [number, number] {
  return [/left$/i.test(place) ? 0 : /right$/i.test(place) ? 1 : 0.5, /^top/.test(place) ? 0 : /^bottom/.test(place) ? 1 : 0.5];
}

/** A title or image as the renderer draws it. `weight` is how far it has faded in, `bars` the shape black bars leave. */
export function spriteLayer(clip: TitleClip | ImageClip, weight: number, bars?: number, t: number = clip.t): PictureLayer {
  const { text, second, font, size, color, align, shadow, place } = clip as TitleClip;
  const motion = overlayMotion(clip, t);
  const density = motion?.density ?? 1;
  return {
    kind: 'sprite',
    // Only what changes the drawing, so a fade or a move does not draw it again.
    key: clip.type === 'image' ? `image:${clip.image}:${size}:${density}` : `title:${JSON.stringify([text, second, font, size, color, align, shadow, place, density])}`,
    draw: clip.type === 'image' ? (width) => drawImage(clip.image, size * density, width) : (width, height) => drawTitle(clip, width, height, density),
    anchor: placeAnchor(place),
    margin: clip.margin ?? DEFAULT_MARGIN,
    offset: clip.offset ?? [0, 0],
    opacity: (clip.opacity ?? 1) * weight,
    ...(motion ? { motion } : {}),
    ...(clip.insideBars && bars !== undefined ? { frame: bars } : {}),
  };
}
