import type { GUIButton } from "@engine/gui";
import { SkillFlowStatus } from "@engine/gui/proto-item/protoItemVisuals";
import { DISABLED_BORDER, guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { LevelUpDraft } from "@engine/rules/levelUp";
import type { TalentSpell } from "@engine/talents/TalentSpell";

/** "Add" and "Remove", followed on the button by TLK_FEAT or TLK_POWER. */
const TLK_ADD = 38455;
const TLK_REMOVE = 38456;
export const TLK_FEAT = 42487;
export const TLK_POWER = 42488;
/** "You have been granted the following Force powers:" */
const TLK_GRANTED_POWERS = 111635;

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
  const text = GameState.GameKey === GameEngineType.TSL ? palette.selectBorder : palette.disabled;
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

/** The powers the level being taken grants that the character doesn't know yet. */
export function newlyGrantedPowers(draft: LevelUpDraft, creature: Creature): TalentSpell[] {
  return (draft.grantedSpells || [])
    .filter((id) => !creature.getHasSpell?.(id))
    .map((id) => GameState.SWRuleSet.spells[id])
    .filter((spell) => !!spell);
}

/** TSL's box of the powers a level grants; nothing when there are none. */
export async function showGrantedPowers(powers: TalentSpell[]): Promise<void> {
  if(!powers.length) return;
  await showSkillInfo(TLK_GRANTED_POWERS, powers.map((spell) => ({
    getName: () => tlk(spell.name), getIcon: () => spell.iconresref,
  })));
}
