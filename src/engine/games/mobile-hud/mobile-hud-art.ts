import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { GUI_IMAGES } from "@engine/gui/GuiDrawState";

/**
 * Textures for touch HUD pieces the game files have no art for: buttons,
 * action slots and the action list panel, in a holographic cut-corner
 * style tinted for the game. Each is drawn
 * once into a 2D canvas and handed to GUI controls as a fill texture, so it
 * renders through the normal GUI pass in the game canvas.
 *
 * @file mobile-hud-art.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type HudArtKind =
  | 'gear'
  | 'save'
  | 'help'
  | 'close'
  | 'button'
  | 'backing'
  | 'panel'
  | 'row'
  | 'ring'
  | 'slot'
  | 'arrow';

export type HudTint = { r: number; g: number; b: number };

const SIZES: Record<HudArtKind, [number, number]> = {
  'gear': [128, 128],
  'save': [128, 128],
  'help': [128, 128],
  'close': [128, 128],
  'button': [256, 64],
  'backing': [128, 180],
  'panel': [256, 256],
  'row': [256, 64],
  'ring': [128, 128],
  'slot': [128, 200],
  'arrow': [128, 64],
};

/** Share of the slot art's height taken by each arrow band; matches the layout's HUD_SLOT_BAND. */
const SLOT_BAND = 0.2;

const cache = new Map<string, OdysseyTexture>();

const css = (t: HudTint, a = 1) => `rgba(${Math.round(t.r * 255)},${Math.round(t.g * 255)},${Math.round(t.b * 255)},${a})`;

/** The tint lifted toward white, for highlights and glowing icons. */
const bright = (t: HudTint, k = 0.55): HudTint => ({ r: t.r + (1 - t.r) * k, g: t.g + (1 - t.g) * k, b: t.b + (1 - t.b) * k });

/**
 * Cut-corner outline: the top-left and bottom-right corners take the long
 * cut `big`, the other two the short cut `small`.
 */
function chamfer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, big: number, small = big * 0.4){
  ctx.beginPath();
  ctx.moveTo(x + big, y);
  ctx.lineTo(x + w - small, y);
  ctx.lineTo(x + w, y + small);
  ctx.lineTo(x + w, y + h - big);
  ctx.lineTo(x + w - big, y + h);
  ctx.lineTo(x + small, y + h);
  ctx.lineTo(x, y + h - small);
  ctx.lineTo(x, y + big);
  ctx.closePath();
}

/** Regular octagon filling a w×h box, inset by `pad`. */
function octagon(ctx: CanvasRenderingContext2D, w: number, h: number, pad: number){
  const size = Math.min(w, h) - pad * 2;
  const x = (w - size) / 2, y = (h - size) / 2;
  const c = size * 0.2929;
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + size - c, y);
  ctx.lineTo(x + size, y + c);
  ctx.lineTo(x + size, y + size - c);
  ctx.lineTo(x + size - c, y + size);
  ctx.lineTo(x + c, y + size);
  ctx.lineTo(x, y + size - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/** Faint horizontal scan lines inside the current path. */
function scanlines(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, alpha: number){
  ctx.save();
  ctx.clip();
  ctx.fillStyle = css(bright(tint, 0.3), alpha);
  for(let y = 1; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  ctx.restore();
}

/**
 * The shared panel look for the current path: a translucent tinted
 * gradient, scan lines and a glowing edge.
 */
function holoFill(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, lit: boolean, opts: { top?: number; bottom?: number; edge?: number; glow?: number } = {}){
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, css(tint, opts.top ?? (lit ? 0.42 : 0.22)));
  g.addColorStop(0.55, `rgba(2,8,14,${lit ? 0.72 : 0.66})`);
  g.addColorStop(1, `rgba(0,0,0,${opts.bottom ?? 0.82})`);
  ctx.fillStyle = g;
  ctx.fill();
  scanlines(ctx, w, h, tint, lit ? 0.1 : 0.06);
  ctx.save();
  ctx.shadowColor = css(tint, lit ? 1 : 0.8);
  ctx.shadowBlur = opts.glow ?? (lit ? 14 : 8);
  ctx.lineWidth = opts.edge ?? 3;
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = css(lit ? bright(tint, 0.35) : tint, lit ? 1 : 0.9);
  ctx.stroke();
  ctx.restore();
}

/** Bright L-shaped brackets on the top-right and bottom-left corners of a box. */
function brackets(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, len: number, tint: HudTint, alpha = 1){
  ctx.save();
  ctx.strokeStyle = css(bright(tint, 0.6), alpha);
  ctx.shadowColor = css(tint, 1);
  ctx.shadowBlur = 6;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
  ctx.moveTo(x + len, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - len);
  ctx.stroke();
  ctx.restore();
}

/** Inset hairline following a cut-corner box. */
function hairline(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, big: number, tint: HudTint, alpha: number){
  chamfer(ctx, x, y, w, h, big);
  ctx.lineWidth = 1;
  ctx.strokeStyle = css(tint, alpha);
  ctx.stroke();
}

/** Octagonal button face with a tick at each side; `filled` false leaves the middle clear for game art. */
function octButton(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, lit: boolean, filled = true){
  octagon(ctx, w, h, 9);
  if(filled){
    holoFill(ctx, w, h, tint, lit);
  }else{
    ctx.fillStyle = lit ? css(tint, 0.22) : 'rgba(0,0,0,0)';
    ctx.fill();
    ctx.save();
    ctx.shadowColor = css(tint, 1);
    ctx.shadowBlur = lit ? 14 : 8;
    ctx.lineWidth = 3;
    ctx.strokeStyle = css(lit ? bright(tint, 0.35) : tint, lit ? 1 : 0.9);
    ctx.stroke();
    ctx.restore();
  }
  octagon(ctx, w, h, 16);
  ctx.lineWidth = 1;
  ctx.strokeStyle = css(tint, 0.35);
  ctx.stroke();
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - 9;
  ctx.save();
  ctx.strokeStyle = css(bright(tint, 0.6), 0.9);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for(const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]){
    ctx.moveTo(cx + dx * (r - 6), cy + dy * (r - 6));
    ctx.lineTo(cx + dx * (r + 1), cy + dy * (r + 1));
  }
  ctx.stroke();
  ctx.restore();
}

/** Draw `body` as a glowing icon in the tint's bright shade. */
function glowIcon(ctx: CanvasRenderingContext2D, tint: HudTint, body: (fill: string) => void){
  ctx.save();
  ctx.shadowColor = css(tint, 1);
  ctx.shadowBlur = 10;
  body(css(bright(tint, 0.45)));
  ctx.restore();
}

function drawGear(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint){
  const cx = w / 2, cy = h / 2;
  const teeth = 8, outer = 32, inner = 24, hole = 10;
  glowIcon(ctx, tint, (fill) => {
    ctx.beginPath();
    for(let i = 0; i < teeth * 2; i++){
      const a0 = (i / (teeth * 2)) * Math.PI * 2;
      const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
      const rad = i % 2 === 0 ? outer : inner;
      ctx.lineTo(cx + Math.cos(a0) * rad, cy + Math.sin(a0) * rad);
      ctx.lineTo(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad);
    }
    ctx.closePath();
    ctx.moveTo(cx + hole, cy);
    ctx.arc(cx, cy, hole, 0, Math.PI * 2, true);
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
  });
}

function drawSave(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint){
  const s = 46, x = (w - s) / 2, y = (h - s) / 2;
  glowIcon(ctx, tint, (fill) => {
    ctx.fillStyle = fill;
    chamfer(ctx, x, y, s, s, 9, 3);
    ctx.fill();
  });
  ctx.fillStyle = 'rgba(0,8,14,0.85)';
  ctx.fillRect(x + 11, y + 5, s - 22, 13);
  ctx.fillRect(x + 8, y + 25, s - 16, s - 30);
  ctx.fillStyle = css(bright(tint, 0.45));
  ctx.fillRect(x + s - 20, y + 7, 5, 9);
  ctx.fillStyle = css(tint, 0.6);
  for(let i = 0; i < 3; i++) ctx.fillRect(x + 13, y + 30 + i * 5, s - 26, 2);
}

function drawHelp(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint){
  glowIcon(ctx, tint, (fill) => {
    ctx.fillStyle = fill;
    ctx.font = 'bold 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', w / 2, h / 2 + 3);
  });
}

function drawClose(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint){
  const cx = w / 2, cy = h / 2, d = 18;
  glowIcon(ctx, tint, (fill) => {
    ctx.strokeStyle = fill;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d);
    ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d);
    ctx.stroke();
  });
}

/** Tall action slot: a cut-corner frame with its arrow bands ruled off. */
function drawSlot(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, lit: boolean){
  const pad = 7;
  chamfer(ctx, pad, pad, w - pad * 2, h - pad * 2, 18, 7);
  holoFill(ctx, w, h, tint, lit, { top: lit ? 0.3 : 0.14, bottom: 0.78 });
  const band = h * SLOT_BAND;
  ctx.save();
  ctx.strokeStyle = css(tint, 0.55);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad + 10, band); ctx.lineTo(w - pad - 10, band);
  ctx.moveTo(pad + 10, h - band); ctx.lineTo(w - pad - 10, h - band);
  ctx.stroke();
  ctx.restore();
  hairline(ctx, pad + 6, pad + 6, w - pad * 2 - 12, h - pad * 2 - 12, 13, tint, 0.3);
  brackets(ctx, pad + 2, pad + 2, w - pad * 2 - 4, h - pad * 2 - 4, 14, tint, lit ? 1 : 0.8);
}

/** Expand tab chevron, pointing up (flipped for the target slots). */
function drawArrow(ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, lit: boolean){
  const cx = w / 2;
  glowIcon(ctx, tint, (fill) => {
    ctx.fillStyle = lit ? css(bright(tint, 0.8)) : fill;
    ctx.beginPath();
    ctx.moveTo(cx, 10);
    ctx.lineTo(cx + 34, h - 12);
    ctx.lineTo(cx + 18, h - 12);
    ctx.lineTo(cx, 28);
    ctx.lineTo(cx - 18, h - 12);
    ctx.lineTo(cx - 34, h - 12);
    ctx.closePath();
    ctx.fill();
  });
}

function paint(kind: HudArtKind, ctx: CanvasRenderingContext2D, w: number, h: number, tint: HudTint, lit: boolean){
  ctx.clearRect(0, 0, w, h);
  switch(kind){
    case 'gear':
      octButton(ctx, w, h, tint, lit);
      drawGear(ctx, w, h, tint);
      break;
    case 'save':
      octButton(ctx, w, h, tint, lit);
      drawSave(ctx, w, h, tint);
      break;
    case 'help':
      octButton(ctx, w, h, tint, lit);
      drawHelp(ctx, w, h, tint);
      break;
    case 'close':
      drawClose(ctx, w, h, tint);
      break;
    case 'button':
      chamfer(ctx, 6, 6, w - 12, h - 12, 16, 6);
      holoFill(ctx, w, h, tint, lit);
      brackets(ctx, 6, 6, w - 12, h - 12, 12, tint, lit ? 1 : 0.8);
      break;
    case 'backing':
      chamfer(ctx, 6, 6, w - 12, h - 12, 22, 8);
      holoFill(ctx, w, h, tint, false, { top: 0.16, bottom: 0.7, edge: 2.5 });
      hairline(ctx, 12, 12, w - 24, h - 24, 17, tint, 0.3);
      brackets(ctx, 8, 8, w - 16, h - 16, 16, tint, 0.85);
      break;
    case 'panel': {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, css(tint, 0.16));
      g.addColorStop(0.08, 'rgba(2,8,14,0.92)');
      g.addColorStop(1, 'rgba(0,0,0,0.96)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      scanlines(ctx, w, h, tint, 0.05);
      ctx.save();
      ctx.shadowColor = css(tint, 1);
      ctx.shadowBlur = 8;
      ctx.fillStyle = css(bright(tint, 0.3), 0.95);
      ctx.fillRect(0, 0, 3, h);
      ctx.restore();
      // Tick marks down the lit edge.
      ctx.fillStyle = css(tint, 0.7);
      for(let y = 8; y < h; y += 16) ctx.fillRect(5, y, y % 64 === 8 ? 10 : 5, 1.5);
      break;
    }
    case 'ring':
      octButton(ctx, w, h, tint, lit, false);
      break;
    case 'row': {
      chamfer(ctx, 3, 4, w - 6, h - 8, 12, 4);
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, css(tint, lit ? 0.42 : 0.16));
      g.addColorStop(1, lit ? css(tint, 0.12) : 'rgba(255,255,255,0.02)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = css(tint, lit ? 0.95 : 0.4);
      ctx.stroke();
      ctx.save();
      ctx.shadowColor = css(tint, 1);
      ctx.shadowBlur = 6;
      ctx.fillStyle = css(bright(tint, 0.4), lit ? 1 : 0.8);
      ctx.fillRect(5, 14, 3, h - 28);
      ctx.restore();
      break;
    }
    case 'slot':
      drawSlot(ctx, w, h, tint, lit);
      break;
    case 'arrow':
      drawArrow(ctx, w, h, tint, lit);
      break;
  }
}

/**
 * Texture for one HUD piece. `lit` is the pressed / hover look. Returns
 * undefined where there is no 2D canvas (tests, workers).
 */
export function hudArt(kind: HudArtKind, tint: HudTint, lit = false): OdysseyTexture | undefined {
  const key = `${kind}:${tint.r.toFixed(3)},${tint.g.toFixed(3)},${tint.b.toFixed(3)}:${lit ? 1 : 0}`;
  const hit = cache.get(key);
  if(hit) return hit;
  if(typeof document === 'undefined') return undefined;
  const [w, h] = SIZES[kind];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if(!ctx) return undefined;
  paint(kind, ctx, w, h, tint, lit);
  const tex = new OdysseyTexture(canvas);
  tex.name = `hudart_${key}`;
  tex.needsUpdate = true;
  // The GPU GUI resolves textures by name, so it reads the painted pixels from here.
  GUI_IMAGES.set(tex.name.toLowerCase(), { pixels: ctx.getImageData(0, 0, w, h).data, width: w, height: h });
  cache.set(key, tex);
  return tex;
}
