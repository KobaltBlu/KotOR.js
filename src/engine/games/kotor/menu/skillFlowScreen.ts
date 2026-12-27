import type { GUIButton } from "@engine/gui";
import { SkillFlowStatus } from "@engine/gui/proto-item/protoItemVisuals";
import { DISABLED_BORDER, guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/** "Add" and "Remove", followed on the button by TLK_FEAT or TLK_POWER. */
const TLK_ADD = 38455;
const TLK_REMOVE = 38456;
export const TLK_FEAT = 42487;
export const TLK_POWER = 42488;

const tlk = (strRef: number): string => GameState.TLKManager.GetStringById?.(strRef)?.Value ?? '';

/**
 * The Add / Remove button of the feat and power charts. It can always be
 * pressed; when the highlighted entry can't be added or removed it is dimmed,
 * and pressing it says why.
 */
export function styleSelectButton(btn: GUIButton | undefined, status: SkillFlowStatus, nounRef: number): void {
  if(!btn) return;
  const palette = guiTextPalette();
  const adds = status === SkillFlowStatus.Available || status === SkillFlowStatus.Locked;
  btn.setText?.(`${tlk(adds ? TLK_ADD : TLK_REMOVE)} ${tlk(nounRef)}`);
  if(status === SkillFlowStatus.Available || status === SkillFlowStatus.Chosen){
    btn.setBorderColor?.(...rgbArgs(palette.selectBorder));
    btn.setTextColor?.(...rgbArgs(palette.standard));
    return;
  }
  // TSL keeps the text of entries already owned in the normal colour.
  const tsl = GameState.GameKey === GameEngineType.TSL;
  const text = !tsl ? palette.disabled : (status === SkillFlowStatus.Locked ? palette.selectBorder : palette.standard);
  btn.setBorderColor?.(...rgbArgs(DISABLED_BORDER));
  btn.setTextColor?.(...rgbArgs(text));
}

/** The box that lists feats or powers under a message; resolves when it closes. */
export async function showSkillInfo(messageRef: number, items: { getName: () => string; getIcon: () => string }[]): Promise<void> {
  await GameState.MenuManager.EnsureSkillInfoMenu?.();
  const skillInfo = GameState.MenuManager.MenuSkillInfo;
  if(!skillInfo?.openWithContent) return;
  await new Promise<void>((resolve) => {
    skillInfo.openWithContent(tlk(messageRef), items, () => resolve());
  });
}
