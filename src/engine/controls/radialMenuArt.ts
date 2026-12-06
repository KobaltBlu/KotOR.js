import type { GuiRgb } from "@engine/gui/GuiDrawState";
import { GUI_IMAGES } from "@engine/gui/GuiDrawState";

/**
 * Art for the pad's radial menu: the ring, the lit wedge for each slot and
 * the slot icons. Each piece is painted once into an offscreen 2D canvas and
 * stored in {@link GUI_IMAGES}, so the GUI pass in the game canvas draws it.
 *
 * Angles run clockwise from straight up, matching the menu's slot order.
 *
 * @file radialMenuArt.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Ring texture size in pixels. */
export const RADIAL_ART_SIZE = 512;
/** Inner radius of the ring as a share of its outer radius. */
export const RADIAL_INNER = 0.46;

/** Icons the radial menu can show. */
export type RadialIcon = 'eye' | 'close' | 'solo' | 'party' | 'stealth' | 'save' | 'menu' | 'swap';

const css = (c: GuiRgb, a = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
const key = (c: GuiRgb) => `${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)}`;

/** Canvas angle (radians, 0 = +x, clockwise on screen) of a clockwise-from-up angle. */
const toCanvas = (a: number) => a - Math.PI / 2;

function paint(name: string, size: number, draw: (ctx: CanvasRenderingContext2D) => void): string | undefined {
  if(GUI_IMAGES.has(name)) return name;
  if(typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if(!ctx) return undefined;
  draw(ctx);
  GUI_IMAGES.set(name, { pixels: ctx.getImageData(0, 0, size, size).data, width: size, height: size });
  return name;
}

/** Annular sector from `a0` to `a1` (clockwise from up) between radii `r0` and `r1`. */
function sector(ctx: CanvasRenderingContext2D, c: number, r0: number, r1: number, a0: number, a1: number){
  ctx.beginPath();
  ctx.arc(c, c, r1, toCanvas(a0), toCanvas(a1));
  ctx.arc(c, c, r0, toCanvas(a1), toCanvas(a0), true);
  ctx.closePath();
}

/** The ring with `count` slots, rimmed and divided in `tint`. */
export function radialRingTexture(count: number, tint: GuiRgb): string | undefined {
  return paint(`radial_ring_${count}_${key(tint)}`, RADIAL_ART_SIZE, (ctx) => {
    const s = RADIAL_ART_SIZE, c = s / 2, r1 = c - 6, r0 = r1 * RADIAL_INNER;
    const step = (Math.PI * 2) / count;
    // Dark glass body, a touch lighter toward the rim.
    const body = ctx.createRadialGradient(c, c, r0, c, c, r1);
    body.addColorStop(0, 'rgba(6,10,16,0.88)');
    body.addColorStop(1, 'rgba(14,22,34,0.92)');
    ctx.fillStyle = body;
    sector(ctx, c, r0, r1, 0, Math.PI * 2);
    ctx.fill();
    // Rims.
    ctx.strokeStyle = css(tint, 0.9);
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(c, c, r1, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(c, c, r0, 0, Math.PI * 2); ctx.stroke();
    // Slot dividers, halfway between slot centres.
    ctx.strokeStyle = css(tint, 0.45);
    ctx.lineWidth = 2;
    for(let i = 0; i < count; i++){
      const a = toCanvas(step * i + step / 2);
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * (r0 + 4), c + Math.sin(a) * (r0 + 4));
      ctx.lineTo(c + Math.cos(a) * (r1 - 4), c + Math.sin(a) * (r1 - 4));
      ctx.stroke();
    }
    // The centre disc the selected name sits on.
    const hub = ctx.createRadialGradient(c, c, 0, c, c, r0 - 8);
    hub.addColorStop(0, 'rgba(10,16,26,0.9)');
    hub.addColorStop(1, 'rgba(4,8,14,0.82)');
    ctx.fillStyle = hub;
    ctx.beginPath(); ctx.arc(c, c, r0 - 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css(tint, 0.35);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
}

/** The lit wedge of slot `index` of `count`, in the ring's square. */
export function radialWedgeTexture(count: number, index: number, tint: GuiRgb): string | undefined {
  return paint(`radial_wedge_${count}_${index}_${key(tint)}`, RADIAL_ART_SIZE, (ctx) => {
    const s = RADIAL_ART_SIZE, c = s / 2, r1 = c - 6, r0 = r1 * RADIAL_INNER;
    const step = (Math.PI * 2) / count;
    const a0 = step * index - step / 2 + 0.012, a1 = step * index + step / 2 - 0.012;
    const glow = ctx.createRadialGradient(c, c, r0, c, c, r1);
    glow.addColorStop(0, css(tint, 0.18));
    glow.addColorStop(1, css(tint, 0.55));
    ctx.fillStyle = glow;
    sector(ctx, c, r0 + 2, r1 - 2, a0, a1);
    ctx.fill();
    ctx.strokeStyle = css(tint, 1);
    ctx.lineWidth = 3;
    ctx.shadowColor = css(tint, 1);
    ctx.shadowBlur = 10;
    ctx.stroke();
  });
}

/** A white slot icon (tinted when drawn). */
export function radialIconTexture(icon: RadialIcon): string | undefined {
  return paint(`radial_icon_${icon}`, 128, (ctx) => {
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawIcon(ctx, icon);
  });
}

function person(ctx: CanvasRenderingContext2D, x: number, y: number, k: number){
  ctx.beginPath(); ctx.arc(x, y - 18 * k, 13 * k, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 24 * k, y + 32 * k);
  ctx.quadraticCurveTo(x - 24 * k, y + 2 * k, x, y + 2 * k);
  ctx.quadraticCurveTo(x + 24 * k, y + 2 * k, x + 24 * k, y + 32 * k);
  ctx.closePath();
  ctx.fill();
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: RadialIcon){
  switch(icon){
    case 'eye':
      ctx.beginPath();
      ctx.moveTo(18, 64);
      ctx.quadraticCurveTo(64, 18, 110, 64);
      ctx.quadraticCurveTo(64, 110, 18, 64);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.arc(64, 64, 14, 0, Math.PI * 2); ctx.fill();
      break;
    case 'close':
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(38, 38); ctx.lineTo(90, 90);
      ctx.moveTo(90, 38); ctx.lineTo(38, 90);
      ctx.stroke();
      break;
    case 'solo':
      person(ctx, 64, 62, 1.15);
      break;
    case 'party':
      ctx.globalAlpha = 0.6;
      person(ctx, 38, 66, 0.85);
      person(ctx, 90, 66, 0.85);
      ctx.globalAlpha = 1;
      person(ctx, 64, 60, 1);
      break;
    case 'stealth':
      // A hooded figure fading out.
      ctx.globalAlpha = 0.35;
      person(ctx, 76, 62, 1.05);
      ctx.globalAlpha = 1;
      ctx.setLineDash([8, 7]);
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(56, 44, 15, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(28, 98); ctx.quadraticCurveTo(28, 64, 56, 64); ctx.quadraticCurveTo(84, 64, 84, 98);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    case 'save':
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(26, 22); ctx.lineTo(90, 22); ctx.lineTo(106, 38); ctx.lineTo(106, 106); ctx.lineTo(22, 106); ctx.lineTo(22, 26);
      ctx.closePath();
      ctx.stroke();
      ctx.fillRect(40, 30, 40, 22);
      ctx.strokeRect(38, 70, 52, 28);
      break;
    case 'menu':
      ctx.lineWidth = 9;
      for(const y of [38, 64, 90]){
        ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(98, y); ctx.stroke();
      }
      break;
    case 'swap':
      ctx.lineWidth = 7;
      // Two arrows chasing each other.
      ctx.beginPath(); ctx.moveTo(28, 48); ctx.lineTo(96, 48); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(80, 30); ctx.lineTo(98, 48); ctx.lineTo(80, 66); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(100, 82); ctx.lineTo(32, 82); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(48, 64); ctx.lineTo(30, 82); ctx.lineTo(48, 100); ctx.stroke();
      break;
  }
}
