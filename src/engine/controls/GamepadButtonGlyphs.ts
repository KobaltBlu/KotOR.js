import type { PadButton, PadFamily } from "@engine/controls/gamepad-glyphs";
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from "@engine/controls/PadOverlayLayer";

/** Control bounds in centered, y-up GUI space (the space of `GUIControl.box`). */
export interface GlyphControlBox {
  min: { x: number; y: number };
  max: { x: number; y: number };
}

export interface GlyphTarget {
  button: PadButton;
  control: { box: GlyphControlBox };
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
/** Smallest symbol drawn inside a thin row. */
const SHORT_MIN_SIZE = 14;

/**
 * Where to draw each control's button symbols. A control with room gets its
 * symbols inside its left edge (smaller, for a wide but thin row); a small one
 * (arrow, icon) gets them just above it, centered. Several buttons bound to one control share a group.
 */
export function placeButtonGlyphs(targets: GlyphTarget[], viewport: GlyphViewport): GlyphPlacement[] {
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
  groups.forEach((buttons, control) => {
    const box = control.box;
    const w = (box.max.x - box.min.x) * viewport.scaleX;
    const h = (box.max.y - box.min.y) * viewport.scaleY;
    if(!(w > 0) || !(h > 0)) return;
    // GUI space is centered and y-up; the overlay is top-left and y-down.
    const left = (box.min.x + viewport.width / 2) * viewport.scaleX + viewport.offsetX;
    const top = (viewport.height / 2 - box.max.y) * viewport.scaleY + viewport.offsetY;
    const size = Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, h * 0.8)));
    const groupW = buttons.length * size + (buttons.length - 1) * GAP;
    if(inside.has(control)){
      // A badge on the top-right corner, clear of a centred label.
      const small = Math.round(Math.max(12, h * 0.6));
      const smallW = buttons.length * small + (buttons.length - 1) * GAP;
      placements.push({ buttons, size: small, left: Math.round(left + w - smallW * 0.75), top: Math.round(top - small * 0.25) });
    }else if(w >= groupW + size * 2 && h >= size){
      placements.push({ buttons, size, left: Math.round(left + Math.max(4, (h - size) / 2)), top: Math.round(top + (h - size) / 2) });
    }else if(w >= groupW + size * 4){
      // A wide but thin row (stacked buttons): a smaller symbol inside its left
      // edge, so rows stacked on top of each other don't share one spot above.
      const thin = Math.round(Math.max(SHORT_MIN_SIZE, Math.min(size, h)));
      placements.push({ buttons, size: thin, left: Math.round(left + 4), top: Math.round(top + (h - thin) / 2) });
    }else{
      placements.push({ buttons, size, left: Math.round(left + (w - groupW) / 2), top: Math.round(top - size - 2) });
    }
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
