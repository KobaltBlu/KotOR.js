import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { GameState } from "@engine/runtime/GameState";

/** Fonts K1 has in two sizes, "a" the smaller and "b" the larger. */
const SIZED_FONTS: Record<string, { small: string; large: string }> = {
  'fnt_d16x16': { small: 'fnt_d16x16a', large: 'fnt_d16x16b' },
  'dialogfont16x16': { small: 'dialogfont16x16a', large: 'dialogfont16x16' },
  'dialogfont10x10': { small: 'dialogfont10x10a', large: 'dialogfont10x10' },
};

const isOn = (option: FeedbackOption): boolean | undefined =>
  GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled?.(option);

export function tooltipsEnabled(): boolean {
  return isOn(FeedbackOption.EnableToolTips) !== false;
}

export function menuButtonsHidden(): boolean {
  return isOn(FeedbackOption.HideQuickMenuButtons) === true;
}

/** The picture of a font at the size the player picked. Only K1 has the option. */
export function fontForSize(font: string): string {
  const base = String(font ?? '').toLowerCase().replace(/(?<=x\d\d)[ab]$/, '');
  const sizes = SIZED_FONTS[base];
  if(!sizes) return font;
  const small = GameState.GameKey === GameEngineType.KOTOR && isOn(FeedbackOption.UseSmallFonts) === true;
  if(small) return sizes.small;
  return font === base || font === sizes.small ? sizes.large : font;
}
