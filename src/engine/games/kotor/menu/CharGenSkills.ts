import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import {
  canDecreaseSkillRank,
  canIncreaseSkillRank,
  getMaxSkillRank,
  getSkillPointCost,
  isClassSkill,
  isSkillBlockedForCreature,
  STRREF_CLASS_SKILL,
  STRREF_CROSS_CLASS_SKILL,
} from "@engine/rules/skillPoints";
import { formatTlkWithCustoms } from "@engine/world/tlkTokens";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { applyLevelUpTitle } from "@engine/games/kotor/menu/levelUpTitle";
import { guiTextPalette, rgbArgs, type GUIRGB } from "@engine/gui/guiTextPalette";

/** "You have not spent all of your skill points. ... Do you wish to continue?" */
const TLK_UNSPENT_SKILL_POINTS = 41815;
/** "You do not have enough skill points to increase that skill." */
const TLK_NOT_ENOUGH_SKILL_POINTS = 42464;
/** "Class skills can have a maximum skill rank of <CUSTOM0> (current level + 3)." */
const TLK_CLASS_SKILL_CAP = 42178;
/** "Cross-class skills can have a maximum skill rank of <CUSTOM0> ((current level + 3) / 2)." */
const TLK_CROSS_CLASS_SKILL_CAP = 42179;
/** "Only the main character can pick the persuade skill." */
const TLK_PERSUADE_MAIN_CHARACTER_ONLY = 42469;
/** "Droids cannot allocate points to this skill." */
const TLK_DROID_SKILL_BLOCKED = 42471;
/** KotOR's dark blue for skills the character cannot train. */
const K1_BLOCKED_SKILL: GUIRGB = Object.freeze({ r: 0, g: 0.33, b: 0.49 });

/**
 * CharGenSkills class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenSkills.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenSkills extends GameMenu {

  MAIN_TITLE_LBL: GUILabel;
  SUB_TITLE_LBL: GUILabel;
  REMAINING_SELECTIONS_LBL: GUILabel;
  SELECTIONS_REMAINING_LBL: GUILabel;
  COMPUTER_USE_POINTS_BTN: GUIButton;
  COMPUTER_USE_LBL: GUILabel;
  COM_MINUS_BTN: GUIButton;
  COM_PLUS_BTN: GUIButton;
  DEMOLITIONS_POINTS_BTN: GUIButton;
  DEMOLITIONS_LBL: GUILabel;
  DEM_MINUS_BTN: GUIButton;
  DEM_PLUS_BTN: GUIButton;
  STEALTH_POINTS_BTN: GUIButton;
  STEALTH_LBL: GUILabel;
  STE_MINUS_BTN: GUIButton;
  STE_PLUS_BTN: GUIButton;
  AWARENESS_POINTS_BTN: GUIButton;
  AWARENESS_LBL: GUILabel;
  AWA_MINUS_BTN: GUIButton;
  AWA_PLUS_BTN: GUIButton;
  PERSUADE_POINTS_BTN: GUIButton;
  PER_PLUS_BTN: GUIButton;
  PERSUADE_LBL: GUILabel;
  PER_MINUS_BTN: GUIButton;
  REPAIR_POINTS_BTN: GUIButton;
  REPAIR_LBL: GUILabel;
  REP_MINUS_BTN: GUIButton;
  REP_PLUS_BTN: GUIButton;
  DESC_LBL: GUILabel;
  COST_LBL: GUILabel;
  COST_POINTS_LBL: GUILabel;
  SECURITY_POINTS_BTN: GUIButton;
  SEC_PLUS_BTN: GUIButton;
  SEC_MINUS_BTN: GUIButton;
  SECURITY_LBL: GUILabel;
  TREAT_INJURY_POINTS_BTN: GUIButton;
  TRE_MINUS_BTN: GUIButton;
  TREAT_INJURY_LBL: GUILabel;
  LB_DESC: GUIListBox;
  CLASSSKL_LBL: GUILabel;
  BTN_RECOMMENDED: GUIButton;
  BTN_ACCEPT: GUIButton;
  BTN_BACK: GUIButton;
  TRE_PLUS_BTN: GUIButton;

  selectedSkillIndex: number = SkillType.COMPUTER_USE;
  levelUpMode: boolean = false;
  levelUpAcceptCallback?: () => void;

  constructor(){
    super();
    this.gui_resref = 'skchrgen';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.levelUpMode){
          this.levelUpMode = false;
          this.levelUpAcceptCallback = undefined;
          this.close();
          this.manager.MenuLevelUp?.stepCancelled?.();
          return;
        }
        this.clearSkillRanks();
        this.close();
      });

      this.BTN_ACCEPT.addEventListener('click', (e) => {
        e.stopPropagation();
        // Points left over are kept for the next level, once confirmed.
        if(GameState.CharGenManager.availSkillPoints > 0){
          this.manager.InGameConfirm.showConfirmDialog(TLK_UNSPENT_SKILL_POINTS, () => this.acceptSkills());
          return;
        }
        this.acceptSkills();
      });

      this.BTN_RECOMMENDED.addEventListener('click', (e) => {
        e.stopPropagation();
        this.applyRecommendedSkills();
        this.updateButtonStates();
        this.selectSkill(this.selectedSkillIndex);
      });

      this.bindSkillControls();
      resolve();
    });
  }

  acceptSkills() {
    if(this.levelUpMode){
      this.levelUpAcceptCallback?.();
      this.levelUpAcceptCallback = undefined;
      this.levelUpMode = false;
      this.close();
      return;
    }
    const mgr = GameState.CharGenManager;
    mgr.applyTempSkillsToCreature();
    if(mgr.selectedCreature) mgr.selectedCreature.skillPoints = mgr.availSkillPoints;
    this.manager.CharGenCustomPanel?.skillCreationCompleted?.();
    this.manager.CharGenMain?.updateAttributes?.();
    this.close();
  }

  /** Back in character creation takes away every rank. */
  clearSkillRanks() {
    const mgr = GameState.CharGenManager;
    mgr.resetSkillPoints();
    const creature = mgr.selectedCreature;
    if(creature?.skills){
      for(let i = 0; i < SkillType.MAX_SKILLS; i++){
        if(creature.skills[i]) creature.skills[i].rank = 0;
      }
    }
  }

  private bindSkillControls() {
    const plusButtons = [
      this.COM_PLUS_BTN, this.DEM_PLUS_BTN, this.STE_PLUS_BTN, this.AWA_PLUS_BTN,
      this.PER_PLUS_BTN, this.REP_PLUS_BTN, this.SEC_PLUS_BTN, this.TRE_PLUS_BTN,
    ];
    const minusButtons = [
      this.COM_MINUS_BTN, this.DEM_MINUS_BTN, this.STE_MINUS_BTN, this.AWA_MINUS_BTN,
      this.PER_MINUS_BTN, this.REP_MINUS_BTN, this.SEC_MINUS_BTN, this.TRE_MINUS_BTN,
    ];
    const pointButtons = [
      this.COMPUTER_USE_POINTS_BTN, this.DEMOLITIONS_POINTS_BTN, this.STEALTH_POINTS_BTN,
      this.AWARENESS_POINTS_BTN, this.PERSUADE_POINTS_BTN, this.REPAIR_POINTS_BTN,
      this.SECURITY_POINTS_BTN, this.TREAT_INJURY_POINTS_BTN,
    ];
    const labels = [
      this.COMPUTER_USE_LBL, this.DEMOLITIONS_LBL, this.STEALTH_LBL, this.AWARENESS_LBL,
      this.PERSUADE_LBL, this.REPAIR_LBL, this.SECURITY_LBL, this.TREAT_INJURY_LBL,
    ];

    for(let i = 0; i < SkillType.MAX_SKILLS; i++){
      const skillId = i;
      plusButtons[i]?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectSkill(skillId);
        this.tryIncreaseSkill(skillId);
      });
      minusButtons[i]?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectSkill(skillId);
        this.tryDecreaseSkill(skillId);
      });

      const select = () => this.selectSkill(skillId);
      pointButtons[i]?.addEventListener('click', (e) => {
        e.stopPropagation();
        select();
      });
      labels[i]?.addEventListener('click', (e) => {
        e.stopPropagation();
        select();
      });

      if(pointButtons[i]){
        pointButtons[i].onHover = () => select();
      }
      if(labels[i]){
        labels[i].onHover = () => select();
      }
    }
  }

  /** Skill ranks are capped by the character level being taken when levelling up. */
  protected skillLevel(): number | undefined {
    if(!this.levelUpMode) return undefined;
    return GameState.LevelUpManager?.draft?.newTotalLevel;
  }

  private getCreature() {
    if(this.levelUpMode && GameState.LevelUpManager?.creature){
      return GameState.LevelUpManager.creature;
    }
    return GameState.CharGenManager.selectedCreature;
  }

  tryIncreaseSkill(skillId: number) {
    const creature = this.getCreature();
    if(!creature) return;

    const mgr = GameState.CharGenManager;
    const rank = mgr.getTempSkillRank(skillId);
    if(skillId === SkillType.PERSUADE && this.levelUpMode && (creature as { npcId?: number }).npcId >= 0){
      this.manager.InGameConfirm.fromStringRef(TLK_PERSUADE_MAIN_CHARACTER_ONLY);
      return;
    }
    if(isSkillBlockedForCreature(creature, skillId)){
      this.manager.InGameConfirm.fromStringRef(TLK_DROID_SKILL_BLOCKED);
      return;
    }

    const cost = getSkillPointCost(creature, skillId, true);
    if(cost <= 0) return;
    if(mgr.availSkillPoints < cost){
      this.manager.InGameConfirm.fromStringRef(TLK_NOT_ENOUGH_SKILL_POINTS);
      return;
    }
    const cap = getMaxSkillRank(creature, skillId, this.skillLevel());
    if(rank >= cap){
      const strRef = isClassSkill(creature, skillId) ? TLK_CLASS_SKILL_CAP : TLK_CROSS_CLASS_SKILL_CAP;
      this.manager.InGameConfirm.fromString(formatTlkWithCustoms(strRef, [String(cap)]));
      return;
    }
    mgr.setTempSkillRank(skillId, rank + 1);
    mgr.availSkillPoints -= cost;
    this.updateButtonStates();
    this.selectSkill(skillId);
  }

  tryDecreaseSkill(skillId: number) {
    const creature = this.getCreature();
    if(!creature) return;

    const mgr = GameState.CharGenManager;
    const rank = mgr.getTempSkillRank(skillId);
    const baseline = mgr.skillRankBaseline[skillId] | 0;
    if(!canDecreaseSkillRank(rank, baseline)){
      return;
    }

    const cost = getSkillPointCost(creature, skillId, true);
    mgr.setTempSkillRank(skillId, rank - 1);
    mgr.availSkillPoints += cost;
    this.updateButtonStates();
    this.selectSkill(skillId);
  }

  applyRecommendedSkills() {
    const creature = this.getCreature();
    if(!creature) return;

    const mgr = GameState.CharGenManager;
    // Character creation starts from no ranks and the full points; level-up
    // starts from the ranks already held and this level's points.
    if(this.levelUpMode){
      const draft = GameState.LevelUpManager?.draft;
      for(let i = 0; i < SkillType.MAX_SKILLS; i++){
        mgr.setTempSkillRank(i, mgr.skillRankBaseline[i] | 0);
      }
      mgr.availSkillPoints = draft?.skillPointsBudget ?? draft?.skillPointsRemaining ?? 0;
    }else{
      mgr.resetSkillPoints();
      mgr.availSkillPoints = mgr.getMaxSkillPoints();
    }
    const skillOrder = mgr.getRecommendedOrder(creature);

    let guard = 0;
    const maxIterations = mgr.availSkillPoints * SkillType.MAX_SKILLS + 8;
    let spent = true;
    while(mgr.availSkillPoints > 0 && spent && guard < maxIterations){
      spent = false;
      guard++;
      for(let i = 0; i < SkillType.MAX_SKILLS; i++){
        const skillIndex = skillOrder[i];
        if(skillIndex < 0) continue;
        if(mgr.availSkillPoints <= 0) break;
        if(isSkillBlockedForCreature(creature, skillIndex)) continue;

        const rank = mgr.getTempSkillRank(skillIndex);
        if(!canIncreaseSkillRank(creature, skillIndex, rank, mgr.availSkillPoints, this.skillLevel())){
          continue;
        }
        const cost = getSkillPointCost(creature, skillIndex, true);
        mgr.setTempSkillRank(skillIndex, rank + 1);
        mgr.availSkillPoints -= cost;
        spent = true;
      }
    }
  }

  selectSkill(skillId: number) {
    this.selectedSkillIndex = skillId;
    const creature = this.getCreature();
    if(!creature) return;

    const skill = creature.skills[skillId];
    const classSkill = isClassSkill(creature, skillId);
    const cost = getSkillPointCost(creature, skillId, true);

    this.COST_POINTS_LBL?.setText(String(cost > 0 ? cost : 0));

    const classStrRef = classSkill ? STRREF_CLASS_SKILL : STRREF_CROSS_CLASS_SKILL;
    const classText = GameState.TLKManager.GetStringById(classStrRef)?.Value
      ?? GameState.TLKManager.TLKStrings?.[classStrRef]?.Value
      ?? '';
    this.CLASSSKL_LBL?.setText(classText);

    const description = skill?.getDescription?.() || '';
    this.LB_DESC?.setItem?.(description);
    this.colourSkillRows();
  }

  private skillRows(): [GUIControl | undefined, GUIControl | undefined][] {
    return [
      [this.COMPUTER_USE_LBL, this.COMPUTER_USE_POINTS_BTN],
      [this.DEMOLITIONS_LBL, this.DEMOLITIONS_POINTS_BTN],
      [this.STEALTH_LBL, this.STEALTH_POINTS_BTN],
      [this.AWARENESS_LBL, this.AWARENESS_POINTS_BTN],
      [this.PERSUADE_LBL, this.PERSUADE_POINTS_BTN],
      [this.REPAIR_LBL, this.REPAIR_POINTS_BTN],
      [this.SECURITY_LBL, this.SECURITY_POINTS_BTN],
      [this.TREAT_INJURY_LBL, this.TREAT_INJURY_POINTS_BTN],
    ];
  }

  /** The colour of a skill's name and rank. */
  protected skillRowColour(focused: boolean, blocked: boolean, _classSkill: boolean): GUIRGB {
    if(blocked) return K1_BLOCKED_SKILL;
    const palette = guiTextPalette();
    return focused ? palette.highlight : palette.standard;
  }

  /** Highlight the picked skill and dim the ones this character cannot train. */
  colourSkillRows() {
    const creature = this.getCreature();
    if(!creature) return;
    this.skillRows().forEach((row, i) => {
      const colour = rgbArgs(this.skillRowColour(
        i === this.selectedSkillIndex,
        isSkillBlockedForCreature(creature, i),
        isClassSkill(creature, i),
      ));
      for(const control of row){
        control?.defaultColor?.setRGB(...colour);
        control?.setTextColor?.(...colour);
      }
    });
  }

  show() {
    super.show();
    const mgr = GameState.CharGenManager;
    const creature = this.getCreature();
    applyLevelUpTitle(this.MAIN_TITLE_LBL, this.levelUpMode);

    if(this.levelUpMode){
      // MenuLevelUp.openSkillsStep seeds baseline, temps, and point budget.
      this.selectedSkillIndex = SkillType.COMPUTER_USE;
      this.updateButtonStates();
      this.selectSkill(this.selectedSkillIndex);
      return;
    }

    // CharGen baseline is always 0; reload any previously accepted ranks into temps.
    mgr.skillRankBaseline = [0, 0, 0, 0, 0, 0, 0, 0];
    if(creature?.skills){
      for(let i = 0; i < SkillType.MAX_SKILLS; i++){
        mgr.setTempSkillRank(i, creature.skills[i]?.rank | 0);
      }
    }else{
      mgr.resetSkillPoints();
    }

    const maxPoints = mgr.getMaxSkillPoints();
    let spent = 0;
    if(creature){
      for(let i = 0; i < SkillType.MAX_SKILLS; i++){
        const rank = mgr.getTempSkillRank(i);
        const cost = getSkillPointCost(creature, i, true);
        if(cost > 0){
          spent += cost * rank;
        }
      }
    }
    mgr.availSkillPoints = Math.max(0, maxPoints - spent);
    this.selectedSkillIndex = SkillType.COMPUTER_USE;
    this.updateButtonStates();
    this.selectSkill(this.selectedSkillIndex);
  }

  updateButtonStates() {
    const mgr = GameState.CharGenManager;
    const creature = this.getCreature();

    this.COMPUTER_USE_POINTS_BTN?.setText(mgr.computerUse);
    this.DEMOLITIONS_POINTS_BTN?.setText(mgr.demolitions);
    this.STEALTH_POINTS_BTN?.setText(mgr.stealth);
    this.AWARENESS_POINTS_BTN?.setText(mgr.awareness);
    this.PERSUADE_POINTS_BTN?.setText(mgr.persuade);
    this.REPAIR_POINTS_BTN?.setText(mgr.repair);
    this.SECURITY_POINTS_BTN?.setText(mgr.security);
    this.TREAT_INJURY_POINTS_BTN?.setText(mgr.treatInjury);
    this.REMAINING_SELECTIONS_LBL?.setText(mgr.availSkillPoints);

    if(!creature) return;

    const plusButtons: (GUIControl | undefined)[] = [
      this.COM_PLUS_BTN, this.DEM_PLUS_BTN, this.STE_PLUS_BTN, this.AWA_PLUS_BTN,
      this.PER_PLUS_BTN, this.REP_PLUS_BTN, this.SEC_PLUS_BTN, this.TRE_PLUS_BTN,
    ];
    const minusButtons: (GUIControl | undefined)[] = [
      this.COM_MINUS_BTN, this.DEM_MINUS_BTN, this.STE_MINUS_BTN, this.AWA_MINUS_BTN,
      this.PER_MINUS_BTN, this.REP_MINUS_BTN, this.SEC_MINUS_BTN, this.TRE_MINUS_BTN,
    ];

    for(let i = 0; i < SkillType.MAX_SKILLS; i++){
      const rank = mgr.getTempSkillRank(i);
      const baseline = mgr.skillRankBaseline[i] | 0;
      // Plus stays usable while the skill is below its cap, even with no points
      // left or a skill the character can't train; pressing it then says why.
      plusButtons[i]?.show();
      minusButtons[i]?.show();
      if(plusButtons[i]) plusButtons[i].disableSelection = rank >= getMaxSkillRank(creature, i, this.skillLevel());
      if(minusButtons[i]) minusButtons[i].disableSelection = !canDecreaseSkillRank(rank, baseline);
    }
    this.colourSkillRows();
  }

  reset() {
    const mgr = GameState.CharGenManager;
    mgr.resetSkillPoints();
    mgr.skillRankBaseline = [0, 0, 0, 0, 0, 0, 0, 0];
    mgr.availSkillPoints = mgr.getMaxSkillPoints();
  }
  

  /** Y takes the recommended picks. */
  triggerControllerYPress() {
    this.BTN_RECOMMENDED?.click();
  }

  /** A and Start accept. */
  triggerControllerAPress() {
    this.pressControl(this.BTN_ACCEPT);
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  /** Up and down go from rank to rank; left and right lower and raise the picked skill. */
  triggerControllerDUpPress() {
    this.focusPickedRank();
    super.triggerControllerDUpPress();
  }

  triggerControllerDDownPress() {
    this.focusPickedRank();
    super.triggerControllerDDownPress();
  }

  triggerControllerDLeftPress() {
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.tryDecreaseSkill(this.selectedSkillIndex);
  }

  triggerControllerDRightPress() {
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.tryIncreaseSkill(this.selectedSkillIndex);
  }

  private focusPickedRank() {
    this.setActiveControl(this.skillRows()[this.selectedSkillIndex]?.[1], false);
  }

  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'y', this.BTN_RECOMMENDED);
    this.addPadGlyph(glyphs, 'a', this.BTN_ACCEPT);
    return glyphs;
  }

}
