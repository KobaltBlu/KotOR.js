import type { PadButton, PadFamily } from "@engine/controls/gamepad-glyphs";
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from "@engine/controls/PadOverlayLayer";

/** Control bounds in centered, y-up GUI space (the space of `GUIControl.box`). */
export interface GlyphControlBox {
  min: { x: number; y: number };
  max: { x: number; y: number };
}

export interface GlyphTarget {
  button: PadButton;
  control: {
    box: GlyphControlBox;
    /** Left and right of the control's drawn text in `box` space, when it shows text. */
    getTextSpanX?(): { min: number; max: number } | undefined;
  };
  /** Draw the symbol as a badge on the control's top-right corner, where above it would cover a neighbour. */
  inside?: boolean;
}

/** How GUI space maps onto the overlay's pixels (top-left origin, y down). */
export interface GlyphViewport {
  /** GUI viewport size. */
  width: number;
  height: number;
  /** Overlay pixels per GUI unit. */
  scaleX: number;
  scaleY: number;
  /** Offset of the GUI view inside the overlay, in overlay pixels. */
  offsetX: number;
  offsetY: number;
}

export interface GlyphPlacement {
  buttons: PadButton[];
  /** Top-left of the glyph group, overlay pixels. */
  left: number;
  top: number;
  /** Glyph size in overlay pixels. */
  size: number;
}

const MIN_SIZE = 18;
const MAX_SIZE = 28;
const GAP = 3;
/** Clear space kept between a symbol and the control's text. */
const TEXT_GAP = 6;
/** Smallest symbol drawn inside a thin row. */
const SHORT_MIN_SIZE = 14;

/**
 * Where to draw each control's button symbols. They go inside the control's
 * left edge when they fit there clear of its text, smaller if that is what
 * fits (thin rows, tight labels); otherwise just above it, centered. Several
 * buttons bound to one control share a group.
 */
export function placeButtonGlyphs(targets: GlyphTarget[], viewport: GlyphViewport, obstacles: GlyphControlBox[] = []): GlyphPlacement[] {
  const groups = new Map<GlyphTarget['control'], PadButton[]>();
  const inside = new Set<GlyphTarget['control']>();
  for(const t of targets){
    if(!t?.control?.box) continue;
    if(t.inside) inside.add(t.control);
    const list = groups.get(t.control);
    if(list){
      if(!list.includes(t.button)) list.push(t.button);
    }else{
      groups.set(t.control, [t.button]);
    }
  }

  const placements: GlyphPlacement[] = [];
  // Text on screen, in overlay pixels: an outside symbol must not cover any of it.
  const toPx = (b: GlyphControlBox) => ({
    l: (b.min.x + viewport.width / 2) * viewport.scaleX + viewport.offsetX,
    r: (b.max.x + viewport.width / 2) * viewport.scaleX + viewport.offsetX,
    t: (viewport.height / 2 - b.max.y) * viewport.scaleY + viewport.offsetY,
    b: (viewport.height / 2 - b.min.y) * viewport.scaleY + viewport.offsetY,
  });
  const blocked = obstacles.map(toPx);
  const taken: { l: number; r: number; t: number; b: number }[] = [];
  const overlaps = (a: { l: number; r: number; t: number; b: number }, b: { l: number; r: number; t: number; b: number }) =>
    a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const push = (p: GlyphPlacement) => {
    placements.push(p);
    taken.push({ l: p.left, t: p.top, r: p.left + p.buttons.length * p.size + (p.buttons.length - 1) * GAP, b: p.top + p.size });
  };
  groups.forEach((buttons, control) => {
    const box = control.box;
    const w = (box.max.x - box.min.x) * viewport.scaleX;
    const h = (box.max.y - box.min.y) * viewport.scaleY;
    if(!(w > 0) || !(h > 0)) return;
    // GUI space is centered and y-up; the overlay is top-left and y-down.
    const left = (box.min.x + viewport.width / 2) * viewport.scaleX + viewport.offsetX;
    const top = (viewport.height / 2 - box.max.y) * viewport.scaleY + viewport.offsetY;
    const size = Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, h * 0.8)));
    const widthFor = (s: number) => buttons.length * s + (buttons.length - 1) * GAP;
    if(inside.has(control)){
      // A badge on the top-right corner, clear of a centred label.
      const small = Math.round(Math.max(12, Math.min(20, h * 0.6)));
      push({ buttons, size: small, left: Math.round(left + w - widthFor(small) * 0.75), top: Math.round(top - small * 0.25) });
      return;
    }
    // Inside the left edge only where the symbols stay clear of the text.
    const span = control.getTextSpanX?.();
    const textLeft = span ? (span.min + viewport.width / 2) * viewport.scaleX + viewport.offsetX : left + w;
    const textRight = span ? (span.max + viewport.width / 2) * viewport.scaleX + viewport.offsetX : left;
    const roomRight = Math.min(left + w, span ? textLeft - TEXT_GAP : left + w - GAP);
    const insideSize = (s: number, pad: number) => s <= h && left + pad + widthFor(s) <= roomRight;
    const pad = Math.max(4, (h - size) / 2);
    if(w >= widthFor(size) + size * 2 && insideSize(size, pad)){
      push({ buttons, size, left: Math.round(left + pad), top: Math.round(top + (h - size) / 2) });
      return;
    }
    // A thin row or a tight label: a smaller symbol, if one fits.
    const room = roomRight - (left + 4);
    const fit = Math.floor(Math.min(size, h, (room - (buttons.length - 1) * GAP) / buttons.length));
    if(fit >= SHORT_MIN_SIZE && w >= widthFor(fit) * 3){
      push({ buttons, size: fit, left: Math.round(left + 4), top: Math.round(top + (h - fit) / 2) });
      return;
    }
    // Outside: above, below, then beside the control, at the first spot clear of
    // text and of the other symbols.
    const gw = widthFor(size);
    const own = { l: left, r: left + w, t: top, b: top + h };
    // Over or under the text when there is some, so it reads as that label's button.
    const midX = span ? (textLeft + textRight) / 2 : left + w / 2;
    const candidates = [
      { left: midX - gw / 2, top: top - size - 2 },
      { left: midX - gw / 2, top: top + h + 2 },
      { left: left - gw - 2, top: top + (h - size) / 2 },
      { left: left + w + 2, top: top + (h - size) / 2 },
    ].map((c) => ({ left: Math.round(c.left), top: Math.round(c.top) }));
    const clear = candidates.find((c) => {
      const r = { l: c.left, r: c.left + gw, t: c.top, b: c.top + size };
      return !blocked.some((o) => overlaps(r, o) && !overlaps(o, own)) && !taken.some((o) => overlaps(r, o));
    }) ?? candidates[0];
    push({ buttons, size, ...clear });
  });
  return placements;
}

/**
 * Draws pad button symbols on the menu controls they press, in the game
 * canvas, so a screen reads like a console menu: the close button carries B,
 * defaults carries Y.
 */
export class GamepadButtonGlyphs {
  readonly layer = new PadOverlayLayer(PAD_OVERLAY_RENDER_ORDER);

  update(placements: GlyphPlacement[], family: PadFamily){
    if(!placements.length){
      this.hide();
      return;
    }
    const layer = this.layer;
    layer.begin();
    for(const p of placements){
      let x = p.left;
      for(const button of p.buttons){
        layer.glyph(button, family, x, p.top, p.size);
        x += p.size + GAP;
      }
    }
    layer.end();
  }

  hide(){
    this.layer.hide();
  }
}
