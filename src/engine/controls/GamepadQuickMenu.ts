import type { PadButton, PadFamily } from "@engine/controls/gamepadGlyphs";
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from "@engine/controls/PadOverlayLayer";
import { PadWord, padWord } from "@engine/controls/localWords";
import { TLKManager } from "@core/managers/TLKManager";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { RADIAL_ART_SIZE, RADIAL_INNER, radialIconTexture, radialRingTexture, radialWedgeTexture, type RadialIcon } from "@engine/controls/radialMenuArt";

/** Shortcuts on the pad quick menu (Y in play), clockwise around the ring. */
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

/** "Close". */
const TLK_CLOSE = 1582;

/** Label shown for an entry: the game's own word for it, in its language, or English without one. */
export function quickMenuLabel(entry: QuickMenuEntry, availability: QuickMenuAvailability): string {
  switch(entry){
    case 'freelook': return padWord(PadWord.FREE_LOOK) ?? 'Free Look';
    case 'close': return TLKManager.TLKStrings?.[TLK_CLOSE]?.Value || 'Close';
    case 'solo': return padWord(PadWord.SOLO_PARTY) ?? (availability.soloMode ? 'Party Mode' : 'Solo Mode');
    case 'stealth': return padWord(PadWord.STEALTH) ?? 'Stealth';
    case 'quicksave': return padWord(PadWord.QUICK_SAVE) ?? 'Quick Save';
    case 'menu': return padWord(PadWord.MENUS) ?? 'Menu';
    case 'switchweapons': return padWord(PadWord.SWITCH_WEAPONS) ?? 'Switch Weapons';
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

/** Ring slot at the top of the radial menu. */
const TOP_ENTRY = QUICK_MENU_ENTRIES.indexOf('close');

/** Ring position (0 at the top, clockwise) of entry `index`. */
export function radialSlot(index: number): number {
  const n = QUICK_MENU_ENTRIES.length;
  return ((index - TOP_ENTRY) % n + n) % n;
}

/** Angle of entry `index`, in radians clockwise from straight up. */
export function radialAngle(index: number): number {
  return radialSlot(index) * (Math.PI * 2) / QUICK_MENU_ENTRIES.length;
}

/** How far the stick must lean before it picks a slot. */
export const RADIAL_STICK_DEADZONE = 0.5;

/**
 * The entry a stick at (`x`, `y`) points at (y positive is down), or -1
 * while it rests inside the dead zone or points at an entry that can't be
 * used.
 */
export function radialEntryAt(x: number, y: number, availability: QuickMenuAvailability, deadzone = RADIAL_STICK_DEADZONE): number {
  if(Math.hypot(x, y) < deadzone) return -1;
  const n = QUICK_MENU_ENTRIES.length;
  const step = (Math.PI * 2) / n;
  // Clockwise from up.
  let angle = Math.atan2(x, -y);
  if(angle < 0) angle += Math.PI * 2;
  const slot = Math.round(angle / step) % n;
  const index = (slot + TOP_ENTRY) % n;
  return quickMenuEntryEnabled(QUICK_MENU_ENTRIES[index], availability) ? index : -1;
}

/** Icon shown in an entry's slot. */
export function quickMenuIcon(entry: QuickMenuEntry, availability: QuickMenuAvailability): RadialIcon {
  switch(entry){
    case 'freelook': return 'eye';
    case 'close': return 'close';
    case 'solo': return availability.soloMode ? 'party' : 'solo';
    case 'stealth': return 'stealth';
    case 'quicksave': return 'save';
    case 'menu': return 'menu';
    case 'switchweapons': return 'swap';
  }
}

/** Size of the radial menu, in GUI pixels. */
export const RADIAL_MENU = {
  /** Outer radius at a 1080-pixel-high view; it scales with the view. */
  radius: 190,
  minRadius: 120,
  icon: 44,
  hintGlyph: 18,
  hintLabelGap: 5,
  hintGap: 14,
  hintGapBelow: 22,
} as const;

export interface RadialMenuLayout {
  centerX: number;
  centerY: number;
  radius: number;
  /** Radius of the ring's middle, where the icons sit. */
  iconRadius: number;
  /** Each entry's icon centre. */
  icons: { x: number; y: number }[];
}

/** The ring centred in a `viewWidth` × `viewHeight` view. */
export function layoutRadialMenu(viewWidth: number, viewHeight: number): RadialMenuLayout {
  const R = RADIAL_MENU;
  const radius = Math.max(R.minRadius, Math.round(R.radius * Math.min(viewHeight / 1080, viewWidth / 1920 * 1.4)));
  const centerX = viewWidth / 2, centerY = viewHeight / 2;
  // The ring art's outer edge sits a few pixels inside its square.
  const outer = radius * (RADIAL_ART_SIZE / 2 - 6) / (RADIAL_ART_SIZE / 2);
  const iconRadius = outer * (1 + RADIAL_INNER) / 2;
  const icons = QUICK_MENU_ENTRIES.map((_, i) => {
    const a = radialAngle(i);
    return { x: centerX + Math.sin(a) * iconRadius, y: centerY - Math.cos(a) * iconRadius };
  });
  return { centerX, centerY, radius, iconRadius, icons };
}

const HINTS: { button: PadButton; label: string }[] = [
  { button: 'ls', label: 'Choose' },
  { button: 'dpad_vertical', label: 'Party' },
  { button: 'a', label: 'Select' },
  { button: 'b', label: 'Close' },
];

const BLACK = { r: 0, g: 0, b: 0 };

/**
 * Pad quick menu: a ring of shortcuts in the middle of the view. The left
 * stick points at a slot (left / right step around the ring) and A uses
 * it; up / down change the party leader without closing it.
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

  /** Point at the entry the stick leans toward, if any. True when the choice changed. */
  pointAt(x: number, y: number, availability: QuickMenuAvailability): boolean {
    const index = radialEntryAt(x, y, availability);
    if(index < 0 || index === this.index) return false;
    this.index = index;
    return true;
  }

  /** Draw the menu in the game canvas, or hide it when closed. */
  render(availability: QuickMenuAvailability, family: PadFamily){
    if(!this.isOpen){
      this.hide();
      return;
    }
    const layer = this.layer;
    const palette = guiTextPalette();
    const tint = palette.standard;
    const n = QUICK_MENU_ENTRIES.length;
    const layout = layoutRadialMenu(layer.viewWidth, layer.viewHeight);
    const { centerX: cx, centerY: cy, radius } = layout;
    layer.begin();
    // Dim the world behind the ring.
    layer.rect(0, 0, layer.viewWidth, layer.viewHeight, BLACK, 0.35);
    const ring = radialRingTexture(n, tint);
    if(ring) layer.sprite(ring, cx - radius, cy - radius, radius * 2, radius * 2);
    const wedge = radialWedgeTexture(n, radialSlot(this.index), tint);
    if(wedge) layer.sprite(wedge, cx - radius, cy - radius, radius * 2, radius * 2);
    const iconSize = Math.round(RADIAL_MENU.icon * radius / RADIAL_MENU.radius);
    QUICK_MENU_ENTRIES.forEach((entry, i) => {
      const icon = radialIconTexture(quickMenuIcon(entry, availability));
      if(!icon) return;
      const on = i === this.index;
      const enabled = quickMenuEntryEnabled(entry, availability);
      const size = on ? Math.round(iconSize * 1.15) : iconSize;
      const p = layout.icons[i];
      layer.sprite(icon, p.x - size / 2, p.y - size / 2, size, size, on ? palette.highlight : tint, enabled ? 1 : 0.3);
    });
    // The chosen entry's name in the hub.
    layer.textCentered(quickMenuLabel(this.entry, availability), cx, cy, palette.highlight);
    // Button hints under the ring.
    const R = RADIAL_MENU;
    const widths = HINTS.map((h) => layer.measure(h.label).width);
    const total = widths.reduce((sum, w, i) => sum + (i ? R.hintGap : 0) + R.hintGlyph + R.hintLabelGap + w, 0);
    let x = cx - total / 2;
    const top = cy + radius + R.hintGapBelow;
    HINTS.forEach((hint, i) => {
      layer.glyph(hint.button, family, x, top, R.hintGlyph);
      layer.text(hint.label, x + R.hintGlyph + R.hintLabelGap, top + R.hintGlyph / 2, tint, 0.9);
      x += R.hintGlyph + R.hintLabelGap + widths[i] + R.hintGap;
    });
    layer.end();
  }

  hide(){
    this.layer.hide();
  }
}
