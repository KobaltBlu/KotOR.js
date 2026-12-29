import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { GameState } from "@engine/runtime/GameState";
import { guiTextPalette, type GUIRGB } from "@engine/gui/guiTextPalette";
import type { GUIButton } from "@engine/gui/GUIButton";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * Character screen helpers.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file characterMenu.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** KotOR: a stat raised above its base is green, one lowered is red. */
const K1_BONUS: GUIRGB = Object.freeze({ r: 0, g: 1, b: 0 });
const K1_PENALTY: GUIRGB = Object.freeze({ r: 1, g: 0, b: 0 });
/** TSL: raised stats are orange, lowered ones dark red. */
const TSL_BONUS: GUIRGB = Object.freeze({ r: 0.95, g: 0.66, b: 0.3 });
const TSL_PENALTY: GUIRGB = Object.freeze({ r: 0.74, g: 0.11, b: 0 });

/** TLK: "Change Character" */
const STRREF_CHANGE_CHARACTER = 38693;
const STRREF_VITALITY = 1061;
const STRREF_FORCE = 1060;
const STRREF_LEVEL = 32154;
const STRREF_XP_NEEDED = 48459;
const STRREF_XP_NEEDED_TSL = 109865;

/** Effect icons the KotOR character screen has room for (LBL_GOOD1–10); LBL_MORE marks the rest. */
export const CHARACTER_EFFECT_ICON_SLOTS = 10;

/** TLK: the Light Side mastery bonus of each Jedi class, by classes.2da row. */
const LIGHT_MASTERY_STRREF: Record<number, number> = {
  3: 114161, 4: 114163, 5: 114162,
  11: 114161, 12: 114163, 13: 114162,
  14: 114161, 15: 114163, 16: 114162,
};
/** TLK: the Dark Side mastery bonus of each Jedi class, by classes.2da row. */
const DARK_MASTERY_STRREF: Record<number, number> = {
  3: 114164, 4: 114166, 5: 114165,
  11: 114164, 12: 114166, 13: 114165,
  14: 114164, 15: 114166, 16: 114165,
};

/**
 * The colour of a stat by how far a bonus or penalty moves it:
 * above zero is a bonus, below a penalty, zero the screen's normal text colour.
 */
export function statBonusColour(delta: number, gameKey: unknown = GameState.GameKey): GUIRGB {
  const tsl = gameKey === GameEngineType.TSL || gameKey === "TSL";
  if(delta > 0) return tsl ? TSL_BONUS : K1_BONUS;
  if(delta < 0) return tsl ? TSL_PENALTY : K1_PENALTY;
  return guiTextPalette(gameKey).standard;
}

/** An ability modifier as the character screen writes it: "+2", "0", "-1". */
export function formatCharacterModifier(mod: number): string {
  return mod > 0 ? `+${mod}` : String(mod);
}

/**
 * The experience the level after `level` starts at, or -1 at the level cap,
 * where exptable's last row holds 0xFFFFFFFF.
 */
export function nextLevelExperience(level: number, expList: ArrayLike<number> | undefined): number {
  const needed = expList?.[level];
  return typeof needed === 'number' ? needed | 0 : -1;
}

/** The tooltip of a portrait on the main screen: name, vitality, Force points if any, level and experience to go. */
export function portraitToolTip(creature: Creature): string {
  const tlk = (strRef: number) => GameState.TLKManager.GetStringById(strRef)?.Value ?? '';
  const level = creature.getTotalClassLevel();
  const needed = nextLevelExperience(level, GameState.SWRuleSet?.expTable?.expList);
  const lines = [creature.getFullName(), `${tlk(STRREF_VITALITY)}: ${creature.getHP()}/${creature.getMaxHP()}`];
  if(creature.getMaxFP() > 0) lines.push(`${tlk(STRREF_FORCE)}: ${creature.getFP()}/${creature.getMaxFP()}`);
  lines.push(`${tlk(STRREF_LEVEL)}: ${level}`);
  const neededRef = GameState.GameKey === GameEngineType.TSL ? STRREF_XP_NEEDED_TSL : STRREF_XP_NEEDED;
  lines.push(`${tlk(neededRef)}: ${Math.max(0, needed - (creature.experience | 0))}`);
  return lines.join('\n');
}

/** KotOR names the change buttons of its character screens; the first also shows the key for it. */
export function labelChangeButtons(menu: { BTN_CHANGE1?: GUIButton; BTN_CHANGE2?: GUIButton }): void {
  if(GameState.GameKey === GameEngineType.TSL) return;
  const text = GameState.TLKManager.GetStringById(STRREF_CHANGE_CHARACTER)?.Value ?? '';
  menu.BTN_CHANGE1?.setTooltipText(text);
  menu.BTN_CHANGE2?.setTooltipText(text);
  menu.BTN_CHANGE1?.setKeymapAction(KeyMapAction.ChangeChar);
}

/** The TLK entry for a Jedi class's mastery bonus, or undefined for other classes. */
export function forceMasteryStrRef(classId: number, dark: boolean): number | undefined {
  return (dark ? DARK_MASTERY_STRREF : LIGHT_MASTERY_STRREF)[classId];
}
