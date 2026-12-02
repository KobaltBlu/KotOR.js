import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GUIButton, GUIControl, GUILabel } from "@engine/gui";
import { guiTextPalette, rgbArgs, type GuiRGB } from "@engine/gui/guiTextPalette";
import { GameState } from "@engine/runtime/GameState";

/** One numbered step on the Quick or Custom character panel. */
export interface CharGenStepSlot {
  btn?: GUIButton;
  lbl?: GUIControl;
  num?: GUILabel;
}

/** TSL's dimmed grey: the border of steps not reached yet, and a disabled Back. */
const TSL_GREY: GuiRGB = Object.freeze({ r: 0.4, g: 0.4, b: 0.3 });

function setButtonText(btn: GUIButton | undefined, c: GuiRGB) {
  if(!btn) return;
  const rgb = rgbArgs(c);
  btn.defaultColor?.setRGB(...rgb);
  btn.setTextColor?.(...rgb);
}

/**
 * Every step stays on the panel; only the current one can be clicked. Its
 * circle pulses and its name and number are highlighted. In TSL the steps
 * already taken read in the normal colour and the ones still ahead are
 * dimmed, each with a matching border.
 */
export function styleCharGenSteps(slots: CharGenStepSlot[], current: number) {
  const palette = guiTextPalette();
  const tsl = GameState.GameKey === GameEngineType.TSL;
  slots.forEach(({ btn, lbl, num }, i) => {
    btn?.show();
    lbl?.show();
    num?.show();
    const isCurrent = i === current;
    if(btn) btn.disableSelection = !isCurrent;
    let text = palette.standard;
    let border: GuiRGB | undefined;
    if(isCurrent){
      text = palette.highlight;
      border = tsl ? palette.highlight : undefined;
    }else if(tsl){
      text = i < current ? palette.standard : palette.selectBorder;
      border = i < current ? palette.selectBorder : TSL_GREY;
    }
    setButtonText(btn, text);
    num?.setTextColor?.(...rgbArgs(text));
    if(border) btn?.setBorderColor?.(...rgbArgs(border));
    if(isCurrent){
      lbl?.showHighlight?.();
      lbl?.setPulsingAlpha?.(true, false, true);
    }else{
      lbl?.hideHighlight?.();
      lbl?.setPulsingAlpha?.(false);
    }
  });
}

/**
 * Back is disabled on the first step and drawn in the disabled colour: dark
 * blue in KotOR; in TSL grey on the Quick panel and dimmed teal on the Custom
 * panel (`dimmedTeal`).
 */
export function styleCharGenBack(btn: GUIButton | undefined, current: number, dimmedTeal = false) {
  if(!btn) return;
  const enabled = current > 0;
  btn.disableSelection = !enabled;
  const palette = guiTextPalette();
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const off = !tsl ? K1_DISABLED_TEXT : (dimmedTeal ? palette.selectBorder : TSL_GREY);
  setButtonText(btn, enabled ? palette.standard : off);
}

/** KotOR's dark blue for disabled text. */
const K1_DISABLED_TEXT: GuiRGB = Object.freeze({ r: 0, g: 0.33, b: 0.49 });
