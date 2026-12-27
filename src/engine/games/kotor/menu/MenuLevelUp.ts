import { GameMenu } from "@engine/gui";
import { isHiddenFeat } from "@engine/rules/grantedFeats";
import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { LevelUpManager } from "@engine/managers/LevelUpManager";
import type { Creature } from "@engine/module/creature/Creature";
import { LevelUpAbilityIndex, LevelUpStep, clearLevelUpStep } from "@engine/rules/levelUp";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";
import { setButtonText } from "@engine/games/kotor/menu/charGenSteps";

/** "Your character has gained enough experience to advance a level." */
const FEEDBACK_LEVEL_GAINED = 0x0b;

/** "You have been granted the following feats:" */
const TLK_GRANTED_FEATS = 42258;
/** "You have been granted the following Force powers:" */
const TLK_GRANTED_POWERS = 111635;

/** The accept step, after abilities / skills / feats / powers. */
const STEP_ACCEPT = 4;
const STEP_COUNT = 5;

/**
 * MenuLevelUp — (LEVELUPPNL).
 *
 * Steps: Abilities / Skills / Feats / Powers / Accept, each shown only when
 * this level has one. They are taken in order: only the current step can be
 * opened, finishing it moves to the next, and Back returns to the previous
 * step and clears it. On the first step Back (and Cancel) leaves the level-up
 * only when it may be cancelled (TSL, opened from the character screen).
 */
export class MenuLevelUp extends GameMenu {

  LBL_BG: GUILabel;
  BTN_BACK: GUIButton;
  LBL_5: GUIControl;
  LBL_4: GUIControl;
  LBL_3: GUIControl;
  LBL_2: GUIControl;
  LBL_1: GUIControl;
  LBL_NUM1: GUILabel;
  LBL_NUM2: GUILabel;
  LBL_NUM3: GUILabel;
  LBL_NUM4: GUILabel;
  LBL_NUM5: GUILabel;
  BTN_STEPNAME4: GUIButton;
  BTN_STEPNAME1: GUIButton;
  BTN_STEPNAME2: GUIButton;
  BTN_STEPNAME3: GUIButton;
  BTN_STEPNAME5: GUIButton;
  BTN_CANCEL: GUIButton;

  /** The step being taken (0 abilities … 4 accept); -1 before the first. */
  currentStep = -1;
  /** The first step this level has; Back cannot go before it. */
  firstStep = -1;
  /** The granted feats / powers notice still to show once the panel is up. */
  private grantedNoticePending = false;

  constructor(){
    super();
    this.gui_resref = 'leveluppnl';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_BACK?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.changeState(true);
      });
      this._button_b = this.BTN_BACK;
      this.BTN_CANCEL?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(LevelUpManager.canCancel){
          this.cancelLevelUp();
        }
      });

      this.BTN_STEPNAME1?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openAbilitiesStep();
      });
      this.BTN_STEPNAME2?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openSkillsStep();
      });
      this.BTN_STEPNAME3?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openFeatsStep();
      });
      this.BTN_STEPNAME4?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openPowersStep();
      });
      this.BTN_STEPNAME5?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.acceptLevelUp();
      });

      for(let i = 0; i < STEP_COUNT; i++){
        this.stepSlot(i).lbl?.setPulsingAlpha?.(true, false, true);
      }

      this.tGuiPanel.offset.x = -180;
      this.tGuiPanel.offset.y = 100;
      this.recalculatePosition();
      resolve();
    });
  }

  /**
   * Prepare LEVELUPPNL as CharGenMain.childMenu.
   * Do not Add this menu to the stack — the MAINCG host owns visibility.
   */
  prepareFor(creature: Creature) {
    if(!LevelUpManager.active || LevelUpManager.creature !== creature){
      if(!LevelUpManager.begin(creature)) return;
    }
    this.currentStep = -1;
    this.changeState(false);
    this.firstStep = this.currentStep;
    this.grantedNoticePending = true;
  }

  /** @deprecated Prefer CharGenMain.openForLevelUp → prepareFor as childMenu. */
  openFor(creature: Creature) {
    this.prepareFor(creature);
    this.manager.CharGenMain?.openForLevelUp?.(creature);
  }

  /** Whether this level has step `i`. */
  stepEnabled(i: number): boolean {
    const d = LevelUpManager.draft;
    if(!d) return false;
    switch(i){
      case LevelUpStep.ABILITIES: return d.hasAbilityStep;
      case LevelUpStep.SKILLS: return d.hasSkillsStep;
      case LevelUpStep.FEATS: return d.hasFeatsStep;
      case LevelUpStep.POWERS: return d.hasPowersStep;
      case STEP_ACCEPT: return true;
      default: return false;
    }
  }

  /**
   * Move to the next step this level has, or (back) to the previous one,
   * clearing what was chosen on the step moved to. Back on the first step
   * cancels the level-up when that is allowed and does nothing otherwise.
   */
  changeState(back: boolean) {
    const d = LevelUpManager.draft;
    if(!d) return;
    let i: number;
    if(back){
      if(this.currentStep === this.firstStep){
        if(LevelUpManager.canCancel){
          this.cancelLevelUp();
        }
        return;
      }
      i = this.currentStep - 1;
    }else{
      i = this.currentStep + 1;
    }
    while(i >= 0 && i < STEP_COUNT && !this.stepEnabled(i)){
      i += back ? -1 : 1;
    }
    if(i >= 0 && i < STEP_COUNT){
      this.clearStep(i);
      this.currentStep = i;
      if(back) this.manager.CharGenMain?.updateAttributes?.();
    }
    this.applyStepVisibility();
  }

  /** Undo the choices on step `i` so it is taken again. */
  private clearStep(i: number) {
    const d = LevelUpManager.draft;
    if(!d || i >= STEP_ACCEPT) return;
    clearLevelUpStep(d, i as LevelUpStep);
    switch(i){
      case LevelUpStep.ABILITIES: LevelUpManager.abilityStepDone = !d.hasAbilityStep; break;
      case LevelUpStep.SKILLS: LevelUpManager.skillsStepDone = !d.hasSkillsStep; break;
      case LevelUpStep.FEATS: LevelUpManager.featsStepDone = !d.hasFeatsStep; break;
      case LevelUpStep.POWERS: LevelUpManager.powersStepDone = !d.hasPowersStep; break;
    }
  }

  /** A step's screen was accepted: move on to the next step. */
  private stepDone() {
    this.changeState(false);
    this.manager.CharGenMain?.show?.();
  }

  /** A step's screen was backed out of: the same step is taken again from the start. */
  stepCancelled() {
    if(this.currentStep >= 0){
      this.clearStep(this.currentStep);
    }
    this.applyStepVisibility();
    this.manager.CharGenMain?.show?.();
  }

  /** The powers step was accepted. */
  powersStepDone() {
    LevelUpManager.powersStepDone = true;
    this.stepDone();
  }

  cancelLevelUp() {
    LevelUpManager.clear();
    this.currentStep = -1;
    this.firstStep = -1;
    this.grantedNoticePending = false;
    if(this.manager.CharGenMain?.levelUpMode){
      this.manager.CharGenMain.closeLevelUp();
    }
    this.close();
  }

  acceptLevelUp() {
    if(this.currentStep !== STEP_ACCEPT) return;
    if(!LevelUpManager.canAccept()) return;
    const creature = LevelUpManager.creature;
    const ok = LevelUpManager.commit();
    this.currentStep = -1;
    this.firstStep = -1;
    if(this.manager.CharGenMain?.levelUpMode){
      this.manager.CharGenMain.closeLevelUp();
    }
    this.close();
    if(ok){
      GameState.MenuManager.MenuCharacter?.updateCharacterStats?.(creature);
    }
    // Another level is waiting; only the controlled character's is logged.
    if(creature?.canLevelUp() && creature === GameState.PartyManager.getCurrentPlayer()){
      GameState.FeedbackMessageManager?.SendFeedbackMessage(FEEDBACK_LEVEL_GAINED);
    }
  }

  openAbilitiesStep() {
    const draft = LevelUpManager.draft;
    if(!draft?.hasAbilityStep || this.currentStep !== LevelUpStep.ABILITIES) return;
    const menu = this.manager.CharGenAbilities;
    if(!menu) return;
    menu.levelUpMode = true;
    menu.setCreature(LevelUpManager.creature as any);
    menu.selectedAttribute = LevelUpManager.levelUpIndexToCharGenAttr(
      draft.attributeIndex >= 0 ? draft.attributeIndex : LevelUpAbilityIndex.STR
    );
    // The point starts unspent; reopening a finished step shows the earlier pick.
    menu.levelUpPick = LevelUpManager.abilityStepDone ? menu.selectedAttribute : -1;
    menu.levelUpRecommended = LevelUpManager.levelUpIndexToCharGenAttr(
      draft.defaultAttributeIndex >= 0 ? draft.defaultAttributeIndex : LevelUpAbilityIndex.STR
    );
    menu.levelUpAcceptCallback = () => {
      draft.attributeIndex = LevelUpManager.charGenAttrToLevelUpIndex(menu.selectedAttribute);
      LevelUpManager.abilityStepDone = true;
      menu.levelUpMode = false;
      this.stepDone();
    };
    menu.open();
  }

  openSkillsStep() {
    const draft = LevelUpManager.draft;
    const creature = LevelUpManager.creature;
    if(!draft?.hasSkillsStep || !creature || this.currentStep !== LevelUpStep.SKILLS) return;
    const menu = this.manager.CharGenSkills;
    if(!menu) return;
    menu.levelUpMode = true;
    // Seed CharGen skill pool from draft budget; baseline = current ranks
    GameState.CharGenManager.availSkillPoints = draft.skillPointsRemaining;
    GameState.CharGenManager.skillRankBaseline = creature.skills.map((s) => s.rank | 0);
    for(let i = 0; i < creature.skills.length; i++){
      GameState.CharGenManager.setTempSkillRank?.(i, creature.skills[i].rank | 0);
    }
    menu.levelUpAcceptCallback = () => {
      // Diff temp ranks into draft
      for(let i = 0; i < creature.skills.length; i++){
        const baseline = creature.skills[i].rank | 0;
        const temp = GameState.CharGenManager.getTempSkillRank?.(i) ?? baseline;
        draft.skillRankChanges[i] = Math.max(0, (temp | 0) - baseline);
      }
      draft.skillPointsRemaining = GameState.CharGenManager.availSkillPoints | 0;
      LevelUpManager.skillsStepDone = true;
      menu.levelUpMode = false;
      this.stepDone();
    };
    menu.open();
  }

  openFeatsStep() {
    const draft = LevelUpManager.draft;
    const creature = LevelUpManager.creature;
    if(!draft?.hasFeatsStep || !creature || this.currentStep !== LevelUpStep.FEATS) return;
    const menu = this.manager.CharGenFeats;
    if(!menu) return;
    menu.levelUpMode = true;
    menu.setCreature(creature as any);
    menu.levelUpAcceptCallback = () => {
      // Feats already added to creature in CharGenFeats — move chosen into draft and revert live adds until commit
      const chosen = [...(menu.chosenFeats || [])];
      menu.revertChosenFeats?.();
      draft.feats = chosen;
      draft.featPicksRemaining = 0;
      LevelUpManager.featsStepDone = true;
      menu.levelUpMode = false;
      this.stepDone();
    };
    menu.open();
  }

  openPowersStep() {
    const draft = LevelUpManager.draft;
    if(!draft?.hasPowersStep || this.currentStep !== LevelUpStep.POWERS) return;
    const menu = this.manager.MenuPowerLevelUp;
    if(!menu) return;
    menu.openForLevelUp?.();
  }

  private stepSlot(i: number): { btn?: GUIButton; lbl?: GUIControl; num?: GUILabel } {
    switch(i){
      case 0: return { btn: this.BTN_STEPNAME1, lbl: this.LBL_1, num: this.LBL_NUM1 };
      case 1: return { btn: this.BTN_STEPNAME2, lbl: this.LBL_2, num: this.LBL_NUM2 };
      case 2: return { btn: this.BTN_STEPNAME3, lbl: this.LBL_3, num: this.LBL_NUM3 };
      case 3: return { btn: this.BTN_STEPNAME4, lbl: this.LBL_4, num: this.LBL_NUM4 };
      case 4: return { btn: this.BTN_STEPNAME5, lbl: this.LBL_5, num: this.LBL_NUM5 };
      default: return {};
    }
  }

  /**
   * Show the steps this level has, numbered in order. The current step is the
   * only one that can be clicked: its circle pulses and its name and number
   * are highlighted. The others, and Back when it can't be used, are switched
   * off.
   */
  applyStepVisibility() {
    const d = LevelUpManager.draft;
    if(!d) return;

    const palette = guiTextPalette();
    let num = 0;
    for(let i = 0; i < STEP_COUNT; i++){
      const { btn, lbl, num: numLbl } = this.stepSlot(i);
      if(!this.stepEnabled(i)){
        btn?.hide();
        lbl?.hide();
        numLbl?.hide();
        if(btn) btn.disableSelection = true;
        continue;
      }
      num++;
      btn?.show();
      lbl?.show();
      numLbl?.show();
      numLbl?.setText?.(String(num));
      const current = i === this.currentStep;
      if(btn) btn.disableSelection = !current;
      const color = current ? palette.highlight : palette.switchedOff;
      setButtonText(btn, color);
      numLbl?.setTextColor?.(...rgbArgs(color));
      if(current){
        lbl?.showHighlight?.();
        lbl?.setPulsingAlpha?.(true, false, true);
      }else{
        lbl?.hideHighlight?.();
        lbl?.setPulsingAlpha?.(false);
      }
    }

    const canGoBack = this.currentStep !== this.firstStep || LevelUpManager.canCancel;
    if(this.BTN_BACK){
      this.BTN_BACK.disableSelection = !canGoBack;
      setButtonText(this.BTN_BACK, canGoBack ? palette.standard : palette.disabled);
    }
    if(this.BTN_CANCEL){
      if(LevelUpManager.canCancel) this.BTN_CANCEL.show();
      else this.BTN_CANCEL.hide();
    }
  }

  show() {
    super.show();
    this.applyStepVisibility();
    if(this.grantedNoticePending){
      this.grantedNoticePending = false;
      void this.showGrantedNotice();
    }
  }

  /**
   * With no feat step, list the feats this level grants; in TSL, with no power
   * step, then list the Force powers it grants.
   */
  private async showGrantedNotice() {
    const d = LevelUpManager.draft;
    const creature = LevelUpManager.creature;
    if(!d || !creature) return;
    await GameState.MenuManager.EnsureSkillInfoMenu?.();
    const info = GameState.MenuManager.MenuSkillInfo;
    if(!info?.openWithContent) return;
    const tlk = (strref: number) => GameState.TLKManager.GetStringById(strref)?.Value ?? '';

    if(!d.hasFeatsStep){
      const feats = LevelUpManager.draftGrantedFeats(creature, d)
        .filter((id) => !isHiddenFeat(id))
        .map((id) => GameState.SWRuleSet.feats[id])
        .filter((f) => !!f);
      if(feats.length){
        await new Promise<void>((resolve) => info.openWithContent(tlk(TLK_GRANTED_FEATS), feats, resolve));
      }
    }
    if(GameState.GameKey === GameEngineType.TSL && !d.hasPowersStep && LevelUpManager.draft === d){
      const powers = (d.grantedSpells || [])
        .filter((id) => !creature.getHasSpell?.(id))
        .map((id) => GameState.SWRuleSet.spells[id])
        .filter((s) => !!s)
        .map((s) => ({ getName: () => tlk(s.name), getIcon: () => s.iconresref }));
      if(powers.length){
        await new Promise<void>((resolve) => info.openWithContent(tlk(TLK_GRANTED_POWERS), powers, resolve));
      }
    }
  }
}
