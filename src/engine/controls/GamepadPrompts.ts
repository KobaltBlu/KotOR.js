import type { PadButton, PadFamily } from "@engine/controls/gamepadGlyphs";
import { PAD_OVERLAY_RENDER_ORDER, PadOverlayLayer } from "@engine/controls/PadOverlayLayer";
import { guiTextPalette } from "@engine/gui/guiTextPalette";

export interface GamepadPrompt {
  button: PadButton;
  label: string;
}

/** What the pad currently controls, reduced to what the prompt bar needs. */
export interface GamepadPromptContext {
  screen: 'none' | 'ingame' | 'actionPanel' | 'menu' | 'dialog' | 'movie' | 'minigame';
  /** Menu has a cancel / back button bound to B. */
  menuHasBack?: boolean;
  /** Menu handles LB / RB tab switching. */
  menuHasTabs?: boolean;
  /** Dialog is showing a reply list. */
  dialogHasReplies?: boolean;
  /** The line being spoken can't be skipped. */
  dialogUnskippable?: boolean;
}

/** Button hints for the current screen. Only lists buttons that do something there. */
export function computePrompts(ctx: GamepadPromptContext): GamepadPrompt[] {
  switch(ctx.screen){
    case 'ingame':
      return [
        { button: 'a', label: 'Use' },
        { button: 'x', label: 'Switch Leader' },
        { button: 'y', label: 'Quick Menu' },
        { button: 'lb', label: 'Prev Target' },
        { button: 'rb', label: 'Next Target' },
        { button: 'dpad_horizontal', label: 'Actions' },
        { button: 'start', label: 'Pause' },
        { button: 'back', label: 'Options' },
      ];
    case 'actionPanel':
      return [
        { button: 'a', label: 'Use' },
        { button: 'b', label: 'Cancel' },
        { button: 'dpad_vertical', label: 'Choose' },
        { button: 'dpad_horizontal', label: 'Actions' },
      ];
    case 'menu': {
      const prompts: GamepadPrompt[] = [{ button: 'a', label: 'Select' }];
      if(ctx.menuHasBack) prompts.push({ button: 'b', label: 'Back' });
      if(ctx.menuHasTabs){
        prompts.push({ button: 'lb', label: 'Prev Tab' });
        prompts.push({ button: 'rb', label: 'Next Tab' });
      }
      return prompts;
    }
    case 'dialog':
      if(ctx.dialogHasReplies){
        return [
          { button: 'dpad_vertical', label: 'Choose' },
          { button: 'a', label: 'Reply' },
        ];
      }
      return ctx.dialogUnskippable ? [] : [{ button: 'a', label: 'Skip' }];
    case 'movie':
      return [{ button: 'y', label: 'Skip' }];
    case 'minigame':
      return [
        { button: 'a', label: 'Fire' },
        { button: 'start', label: 'Pause' },
      ];
    default:
      return [];
  }
}

/** A prompt as the bar lays it out: its label's width in GUI pixels. */
export interface MeasuredPrompt extends GamepadPrompt {
  labelWidth: number;
}

/** Where a prompt goes: its symbol's top-left and its label's left edge, GUI pixels from the view's top-left. */
export interface PromptPlacement {
  prompt: GamepadPrompt;
  glyphX: number;
  glyphY: number;
  labelX: number;
  /** Vertical centre of the row. */
  centerY: number;
}

export interface PromptBarLayout {
  /** The bar's backing, GUI pixels from the view's top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
  items: PromptPlacement[];
}

/** Symbol size, spacing and margins of the prompt bar, in GUI pixels. */
export const PROMPT_BAR = {
  glyph: 22,
  labelGap: 6,
  itemGap: 14,
  rowGap: 6,
  padX: 12,
  padY: 6,
  right: 16,
  bottom: 14,
} as const;

/**
 * Lay the prompts out right-aligned in the bottom-right corner of a
 * `viewWidth` × `viewHeight` view, wrapping onto more rows (upward) when
 * they don't fit across it.
 */
export function layoutPromptBar(prompts: MeasuredPrompt[], viewWidth: number, viewHeight: number): PromptBarLayout | undefined {
  if(!prompts.length || !(viewWidth > 0) || !(viewHeight > 0)) return undefined;
  const B = PROMPT_BAR;
  const maxRow = Math.max(B.glyph, viewWidth - B.right * 2 - B.padX * 2);
  const widthOf = (p: MeasuredPrompt) => B.glyph + (p.labelWidth > 0 ? B.labelGap + p.labelWidth : 0);
  const rows: MeasuredPrompt[][] = [];
  let row: MeasuredPrompt[] = [];
  let rowWidth = 0;
  for(const p of prompts){
    const w = widthOf(p);
    const next = row.length ? rowWidth + B.itemGap + w : w;
    if(row.length && next > maxRow){
      rows.push(row);
      row = [p];
      rowWidth = w;
    }else{
      row.push(p);
      rowWidth = next;
    }
  }
  if(row.length) rows.push(row);
  const rowWidths = rows.map((r) => r.reduce((sum, p, i) => sum + (i ? B.itemGap : 0) + widthOf(p), 0));
  const contentWidth = Math.max(...rowWidths);
  const width = contentWidth + B.padX * 2;
  const height = rows.length * B.glyph + (rows.length - 1) * B.rowGap + B.padY * 2;
  const x = viewWidth - B.right - width;
  const y = viewHeight - B.bottom - height;
  const items: PromptPlacement[] = [];
  rows.forEach((r, ri) => {
    // Each row is right-aligned inside the bar.
    let cx = x + B.padX + (contentWidth - rowWidths[ri]);
    const top = y + B.padY + ri * (B.glyph + B.rowGap);
    for(const p of r){
      items.push({ prompt: { button: p.button, label: p.label }, glyphX: cx, glyphY: top, labelX: cx + B.glyph + B.labelGap, centerY: top + B.glyph / 2 });
      cx += widthOf(p) + B.itemGap;
    }
  });
  return { x, y, width, height, items };
}

/**
 * The corner bar of the game view that shows the buttons for the current
 * screen, drawn for the connected pad's family in the game canvas. Shown
 * only while the pad is the active input.
 */
export class GamepadPromptBar {
  readonly layer = new PadOverlayLayer(PAD_OVERLAY_RENDER_ORDER + 1);

  /** Show `prompts` for `family`, or hide the bar when `prompts` is empty. */
  update(prompts: GamepadPrompt[], family: PadFamily){
    if(!prompts.length){
      this.hide();
      return;
    }
    const layer = this.layer;
    const measured = prompts.map((p) => ({ ...p, labelWidth: layer.measure(p.label).width }));
    const layout = layoutPromptBar(measured, layer.viewWidth, layer.viewHeight);
    layer.begin();
    if(layout){
      const palette = guiTextPalette();
      layer.rect(layout.x, layout.y, layout.width, layout.height, BACKING, 0.55);
      for(const item of layout.items){
        layer.glyph(item.prompt.button, family, item.glyphX, item.glyphY, PROMPT_BAR.glyph);
        layer.text(item.prompt.label, item.labelX, item.centerY, palette.standard);
      }
    }
    layer.end();
  }

  hide(){
    this.layer.hide();
  }
}

const BACKING = { r: 0, g: 0, b: 0 };
