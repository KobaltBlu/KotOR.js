import type { GUILabel, GUIButton, GUIListBox, GUIControl } from "@engine/gui";
import { CharGenSkills as K1_CharGenSkills } from "@engine/games/kotor/menu/CharGenSkills";
import { GameState } from "@engine/runtime/GameState";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { getSkillPointCost, isSkillBlockedForCreature } from "@engine/rules/skill-points";
import { TSL_TEXT_PALETTE, rgbArgs } from "@engine/gui/guiTextPalette";

/** Class skills (one point a rank) are picked out in orange. */
const CLASS_SKILL_COLOR: [number, number, number] = [0.95, 0.66, 0.3];
/** Skills the character cannot train (a droid's Stealth, Persuade, Treat Injury). */
const BLOCKED_SKILL_COLOR: [number, number, number] = [0.4, 0.4, 0.3];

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

  /** Colour each skill's name and rank: class skills orange, others teal, untrainable ones dimmed. */
  updateButtonStates() {
    super.updateButtonStates();
    const creature = this.levelUpMode && GameState.LevelUpManager?.creature
      ? GameState.LevelUpManager.creature
      : GameState.CharGenManager.selectedCreature;
    if(!creature) return;
    const rows: [GUIControl | undefined, GUIControl | undefined][] = [
      [this.COMPUTER_USE_LBL, this.COMPUTER_USE_POINTS_BTN],
      [this.DEMOLITIONS_LBL, this.DEMOLITIONS_POINTS_BTN],
      [this.STEALTH_LBL, this.STEALTH_POINTS_BTN],
      [this.AWARENESS_LBL, this.AWARENESS_POINTS_BTN],
      [this.PERSUADE_LBL, this.PERSUADE_POINTS_BTN],
      [this.REPAIR_LBL, this.REPAIR_POINTS_BTN],
      [this.SECURITY_LBL, this.SECURITY_POINTS_BTN],
      [this.TREAT_INJURY_LBL, this.TREAT_INJURY_POINTS_BTN],
    ];
    for(let i = 0; i < SkillType.MAX_SKILLS; i++){
      const color = isSkillBlockedForCreature(creature, i)
        ? BLOCKED_SKILL_COLOR
        : getSkillPointCost(creature, i, true) === 1
          ? CLASS_SKILL_COLOR
          : rgbArgs(TSL_TEXT_PALETTE.standard);
      for(const control of rows[i]){
        control?.defaultColor?.setRGB(...color);
        control?.setTextColor?.(...color);
      }
    }
  }

}
