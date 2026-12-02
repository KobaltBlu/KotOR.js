import type { GUILabel, GUIButton, GUIListBox } from "@engine/gui";
import { CharGenSkills as K1_CharGenSkills } from "@engine/games/kotor/menu/CharGenSkills";
import { GameState } from "@engine/runtime/GameState";
import { isClassSkill } from "@engine/rules/skill-points";
import { TSL_TEXT_PALETTE, rgbArgs, type GuiRGB } from "@engine/gui/guiTextPalette";

/** Class skills (one point a rank) are picked out in orange. */
const CLASS_SKILL_COLOR: GuiRGB = Object.freeze({ r: 0.95, g: 0.66, b: 0.3 });
/** Skills the character cannot train (a droid's Stealth, Persuade, Treat Injury). */
const BLOCKED_SKILL_COLOR: GuiRGB = Object.freeze({ r: 0.4, g: 0.4, b: 0.3 });

/**
 * CharGenSkills class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenSkills.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenSkills extends K1_CharGenSkills {

  declare MAIN_TITLE_LBL: GUILabel;
  declare SUB_TITLE_LBL: GUILabel;
  declare SELECTIONS_REMAINING_LBL: GUILabel;
  declare COMPUTER_USE_POINTS_BTN: GUIButton;
  declare COMPUTER_USE_LBL: GUILabel;
  declare COM_MINUS_BTN: GUIButton;
  declare COM_PLUS_BTN: GUIButton;
  declare DEMOLITIONS_POINTS_BTN: GUIButton;
  declare DEMOLITIONS_LBL: GUILabel;
  declare DEM_PLUS_BTN: GUIButton;
  declare DEM_MINUS_BTN: GUIButton;
  declare STEALTH_POINTS_BTN: GUIButton;
  declare STEALTH_LBL: GUILabel;
  declare STE_MINUS_BTN: GUIButton;
  declare STE_PLUS_BTN: GUIButton;
  declare AWARENESS_POINTS_BTN: GUIButton;
  declare AWARENESS_LBL: GUILabel;
  declare AWA_MINUS_BTN: GUIButton;
  declare AWA_PLUS_BTN: GUIButton;
  declare PERSUADE_POINTS_BTN: GUIButton;
  declare PERSUADE_LBL: GUILabel;
  declare PER_MINUS_BTN: GUIButton;
  declare PER_PLUS_BTN: GUIButton;
  declare REPAIR_POINTS_BTN: GUIButton;
  declare REPAIR_LBL: GUILabel;
  declare REP_MINUS_BTN: GUIButton;
  declare REP_PLUS_BTN: GUIButton;
  declare COST_LBL: GUILabel;
  declare COST_POINTS_LBL: GUILabel;
  declare SECURITY_POINTS_BTN: GUIButton;
  declare SECURITY_LBL: GUILabel;
  declare SEC_MINUS_BTN: GUIButton;
  declare SEC_PLUS_BTN: GUIButton;
  declare TREAT_INJURY_POINTS_BTN: GUIButton;
  declare TREAT_INJURY_LBL: GUILabel;
  declare TRE_PLUS_BTN: GUIButton;
  declare TRE_MINUS_BTN: GUIButton;
  declare LB_DESC: GUIListBox;
  declare CLASSSKL_LBL: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare REMAINING_SELECTIONS_LBL: GUILabel;
  declare BTN_BACK: GUIButton;
  declare BTN_ACCEPT: GUIButton;
  declare BTN_RECOMMENDED: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'skchrgen_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    // Attach K1 handlers — skchrgen_p shares the same control names.
    await super.menuControlInitializer(skipInit);
  }

  /**
   * Class skills are orange, the others teal, untrainable ones dimmed; the
   * picked skill is highlighted unless it is a class or untrainable skill.
   */
  protected skillRowColour(focused: boolean, blocked: boolean, classSkill: boolean): GuiRGB {
    if(blocked) return BLOCKED_SKILL_COLOR;
    if(classSkill) return CLASS_SKILL_COLOR;
    return focused ? TSL_TEXT_PALETTE.highlight : TSL_TEXT_PALETTE.standard;
  }

  selectSkill(skillId: number) {
    super.selectSkill(skillId);
    const creature = this.levelUpMode && GameState.LevelUpManager?.creature
      ? GameState.LevelUpManager.creature
      : GameState.CharGenManager.selectedCreature;
    if(!creature) return;
    // "Class Skill" in orange, "Cross-Class Skill" in teal.
    const colour = isClassSkill(creature, skillId) ? CLASS_SKILL_COLOR : TSL_TEXT_PALETTE.standard;
    this.CLASSSKL_LBL?.defaultColor?.setRGB(...rgbArgs(colour));
    this.CLASSSKL_LBL?.setTextColor?.(...rgbArgs(colour));
  }

}
