import type { PadButton, PadFamily } from "@engine/controls/gamepad-glyphs";
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from "@engine/controls/PadOverlayLayer";
import { guiTextPalette } from "@engine/gui/guiTextPalette";

/** Shortcuts on the pad quick menu (Y in play), left to right. */
export type QuickMenuEntry = 'freelook' | 'close' | 'solo' | 'stealth' | 'quicksave' | 'menu' | 'switchweapons';

export const QUICK_MENU_ENTRIES: readonly QuickMenuEntry[] = [
  'freelook', 'close', 'solo', 'stealth', 'quicksave', 'menu', 'switchweapons',
];

export interface QuickMenuAvailability {
  /** Current leader can enter stealth. */
  stealth: boolean;
  /** Game has weapon sets to swap between. */
  switchWeapons: boolean;
  /** Party is in solo mode (changes the label of the solo entry). */
  soloMode: boolean;
}

/** Label shown for an entry. */
export function quickMenuLabel(entry: QuickMenuEntry, availability: QuickMenuAvailability): string {
  switch(entry){
    case 'freelook': return 'Free Look';
    case 'close': return 'Close';
    case 'solo': return availability.soloMode ? 'Party Mode' : 'Solo Mode';
    case 'stealth': return 'Stealth';
    case 'quicksave': return 'Quick Save';
    case 'menu': return 'Menu';
    case 'switchweapons': return 'Switch Weapons';
  }
}

/** Entry can be chosen right now. */
export function quickMenuEntryEnabled(entry: QuickMenuEntry, availability: QuickMenuAvailability): boolean {
  if(entry === 'stealth') return availability.stealth;
  if(entry === 'switchweapons') return availability.switchWeapons;
  return true;
}

/**
 * Index of the entry `step` places from `index`, wrapping around and
 * skipping entries that cannot be used.
 */
export function stepQuickMenu(index: number, step: number, availability: QuickMenuAvailability): number {
  const n = QUICK_MENU_ENTRIES.length;
  let i = index;
  for(let tries = 0; tries < n; tries++){
    i = ((i + step) % n + n) % n;
    if(quickMenuEntryEnabled(QUICK_MENU_ENTRIES[i], availability)) return i;
  }
  return index;
}

/** Spacing of the quick menu, in GUI pixels. */
export const QUICK_MENU_BOX = {
  padX: 14,
  padY: 10,
  rowGap: 8,
  itemPadX: 10,
  itemPadY: 6,
  itemGap: 6,
  hintGlyph: 18,
  hintLabelGap: 5,
  hintGap: 14,
  bottom: 64,
} as const;

export interface QuickMenuRect { x: number; y: number; width: number; height: number }

export interface QuickMenuLayout {
  panel: QuickMenuRect;
  /** Each entry's box, left to right. */
  items: QuickMenuRect[];
  /** Each hint's symbol top-left and label left edge. */
  hints: { glyphX: number; glyphY: number; labelX: number }[];
  /** Vertical centre of the hint row. */
  hintCenterY: number;
}

/**
 * Lay out the entries (label widths `itemWidths`) above a row of hints
 * (label widths `hintWidths`), centred at the bottom of the view.
 */
export function layoutQuickMenu(itemWidths: number[], textHeight: number, hintWidths: number[], viewWidth: number, viewHeight: number): QuickMenuLayout {
  const Q = QUICK_MENU_BOX;
  const itemH = textHeight + Q.itemPadY * 2;
  const itemsW = itemWidths.reduce((sum, w, i) => sum + (i ? Q.itemGap : 0) + w + Q.itemPadX * 2, 0);
  const hintW = (w: number) => Q.hintGlyph + Q.hintLabelGap + w;
  const hintsW = hintWidths.reduce((sum, w, i) => sum + (i ? Q.hintGap : 0) + hintW(w), 0);
  const contentW = Math.max(itemsW, hintsW);
  const width = contentW + Q.padX * 2;
  const height = itemH + Q.rowGap + Q.hintGlyph + Q.padY * 2;
  const panel = { x: Math.round((viewWidth - width) / 2), y: viewHeight - Q.bottom - height, width, height };
  const items: QuickMenuRect[] = [];
  let x = panel.x + Q.padX + (contentW - itemsW) / 2;
  const itemY = panel.y + Q.padY;
  for(const w of itemWidths){
    items.push({ x, y: itemY, width: w + Q.itemPadX * 2, height: itemH });
    x += w + Q.itemPadX * 2 + Q.itemGap;
  }
  const hintY = itemY + itemH + Q.rowGap;
  const hints: QuickMenuLayout['hints'] = [];
  x = panel.x + Q.padX + (contentW - hintsW) / 2;
  for(const w of hintWidths){
    hints.push({ glyphX: x, glyphY: hintY, labelX: x + Q.hintGlyph + Q.hintLabelGap });
    x += hintW(w) + Q.hintGap;
  }
  return { panel, items, hints, hintCenterY: hintY + Q.hintGlyph / 2 };
}

const HINTS: { button: PadButton; label: string }[] = [
  { button: 'dpad_horizontal', label: 'Choose' },
  { button: 'dpad_vertical', label: 'Party' },
  { button: 'a', label: 'Select' },
  { button: 'b', label: 'Close' },
];

const BLACK = { r: 0, g: 0, b: 0 };

/**
 * Pad quick menu: a row of shortcuts picked with left / right and A.
 * Up / down change the party leader without closing it.
 */
export class GamepadQuickMenu {
  isOpen: boolean = false;
  index: number = QUICK_MENU_ENTRIES.indexOf('close');
  /** The menu paused the game when it opened, so it unpauses on close. */
  pausedOnOpen: boolean = false;
  readonly layer = new PadOverlayLayer(PAD_OVERLAY_RENDER_ORDER + 2);

  get entry(): QuickMenuEntry {
    return QUICK_MENU_ENTRIES[this.index];
  }

  open(availability: QuickMenuAvailability){
    this.isOpen = true;
    if(!quickMenuEntryEnabled(this.entry, availability)){
      this.index = QUICK_MENU_ENTRIES.indexOf('close');
    }
  }

  close(){
    this.isOpen = false;
    this.hide();
  }

  step(step: number, availability: QuickMenuAvailability){
    this.index = stepQuickMenu(this.index, step, availability);
  }

  /** Draw the menu in the game canvas, or hide it when closed. */
  render(availability: QuickMenuAvailability, family: PadFamily){
    if(!this.isOpen){
      this.hide();
      return;
    }
    const layer = this.layer;
    const labels = QUICK_MENU_ENTRIES.map((entry) => quickMenuLabel(entry, availability));
    const itemWidths = labels.map((label) => layer.measure(label).width);
    const textHeight = layer.measure('Ag').height || 16;
    const hintWidths = HINTS.map((h) => layer.measure(h.label).width);
    const layout = layoutQuickMenu(itemWidths, textHeight, hintWidths, layer.viewWidth, layer.viewHeight);
    const palette = guiTextPalette();
    layer.begin();
    const p = layout.panel;
    layer.rect(p.x, p.y, p.width, p.height, BLACK, 0.72);
    QUICK_MENU_ENTRIES.forEach((entry, i) => {
      const box = layout.items[i];
      const enabled = quickMenuEntryEnabled(entry, availability);
      const on = i === this.index;
      if(on) layer.rect(box.x, box.y, box.width, box.height, palette.standard, 0.35);
      layer.rect(box.x, box.y, box.width, box.height, on ? palette.highlight : palette.standard, on ? 1 : 0.3, 1);
      layer.text(labels[i], box.x + QUICK_MENU_BOX.itemPadX, box.y + box.height / 2, on ? palette.highlight : palette.standard, enabled ? 1 : 0.35);
    });
    HINTS.forEach((hint, i) => {
      const h = layout.hints[i];
      layer.glyph(hint.button, family, h.glyphX, h.glyphY, QUICK_MENU_BOX.hintGlyph);
      layer.text(hint.label, h.labelX, layout.hintCenterY, palette.standard, 0.85);
    });
    layer.end();
  }

  hide(){
    this.layer.hide();
  }
}
