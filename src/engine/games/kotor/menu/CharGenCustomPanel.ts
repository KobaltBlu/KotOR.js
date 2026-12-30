import { CharGenCustomStep } from "@engine/managers/CharGenManager";
import { cancelCharacter, clearCharacterAbilities, clearCharacterFeats } from "@engine/games/kotor/menu/charGenCancel";
import { styleCharGenBack, styleCharGenSteps, type CharGenStepSlot } from "@engine/games/kotor/menu/charGenSteps";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIControl, GUILabel, GUIButton } from "@engine/gui";

/**
 * CharGenCustomPanel class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenCustomPanel.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenCustomPanel extends GameMenu {

  LBL_BG: GUILabel;
  LBL_6: GUIControl;
  LBL_5: GUIControl;
  LBL_4: GUIControl;
  LBL_3: GUIControl;
  LBL_2: GUIControl;
  LBL_1: GUIControl;
  BTN_STEPNAME1: GUIButton;
  LBL_NUM1: GUILabel;
  BTN_STEPNAME2: GUIButton;
  LBL_NUM2: GUILabel;
  BTN_STEPNAME3: GUIButton;
  LBL_NUM3: GUILabel;
  BTN_STEPNAME4: GUIButton;
  LBL_NUM4: GUILabel;
  BTN_STEPNAME5: GUIButton;
  LBL_NUM5: GUILabel;
  BTN_STEPNAME6: GUIButton;
  LBL_NUM6: GUILabel;
  BTN_BACK: GUIButton;
  BTN_CANCEL: GUIButton;

  /** The "your settings will be lost" warning Cancel asks once a step is done. */
  protected cancelWarning: number | undefined = 48541;

  /** What the last step says for a new character. */
  private playText?: string;

  constructor(){
    super();
    this.gui_resref = 'custpnl';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepBack();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_CANCEL?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.rebuild) return GameState.CharGenManager.rebuild.left();
        cancelCharacter(GameState.CharGenManager.customStep > CharGenCustomStep.PORTRAIT, this.cancelWarning);
      });

      this.BTN_STEPNAME1.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.PORTRAIT) return;
        GameState.CharGenManager.selectedCreature?.model?.playAnimation?.('pause2', true);
        this.manager.CharGenPortCust.open();
      });

      this.BTN_STEPNAME2.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.ABILITIES) return;
        this.manager.CharGenAbilities.setCreature(GameState.CharGenManager.selectedCreature);
        this.manager.CharGenAbilities.open();
      });

      this.BTN_STEPNAME3.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.SKILLS) return;
        this.manager.CharGenSkills.open();
      });

      this.BTN_STEPNAME4.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.FEATS) return;
        this.manager.CharGenFeats.setCreature(GameState.CharGenManager.selectedCreature);
        this.manager.CharGenFeats.open();
      });

      this.BTN_STEPNAME5.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.NAME) return;
        this.manager.CharGenName.open();
      });

      this.BTN_STEPNAME6.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.customStep !== CharGenCustomStep.PLAY) return;
        GameState.CharGenManager.finalizeAndStartGame();
      });

      this.tGuiPanel.offset.x = -180;
      this.tGuiPanel.offset.y = 85;
      this.recalculatePosition();
      resolve();
    });
  }

  /** Make `step` the current step. */
  setState(step: number) {
    GameState.CharGenManager.customStep = step;
    this.applyStepVisibility();
  }

  portraitCreationCompleted() {
    GameState.CharGenManager.advanceCustomStep(CharGenCustomStep.PORTRAIT);
    this.applyStepVisibility();
  }

  abilityCreationCompleted() {
    GameState.CharGenManager.advanceCustomStep(CharGenCustomStep.ABILITIES);
    this.applyStepVisibility();
  }

  skillCreationCompleted() {
    GameState.CharGenManager.advanceCustomStep(CharGenCustomStep.SKILLS);
    this.applyStepVisibility();
  }

  featCreationCompleted() {
    GameState.CharGenManager.advanceCustomStep(CharGenCustomStep.FEATS);
    this.applyStepVisibility();
  }

  nameCreationCompleted() {
    GameState.CharGenManager.advanceCustomStep(CharGenCustomStep.NAME);
    this.applyStepVisibility();
  }

  /**
   * Back: return to the step before, undoing what it leads into. Back to
   * abilities clears the abilities and everything after them; in TSL back to
   * skills also clears the feats. From the first step it returns to the Quick
   * or Custom choice.
   */
  stepBack() {
    const mgr = GameState.CharGenManager;
    if(mgr.rebuild){
      if(mgr.customStep <= CharGenCustomStep.ABILITIES) return mgr.rebuild.left();
      if(mgr.customStep === CharGenCustomStep.PLAY) mgr.customStep = CharGenCustomStep.NAME;
    }
    if(mgr.customStep <= CharGenCustomStep.PORTRAIT){
      clearCharacterAbilities();
      this.manager.CharGenMain.close();
      this.manager.CharGenMain.childMenu = this.manager.CharGenQuickOrCustom;
      this.manager.CharGenMain.open();
      return;
    }
    mgr.customStep--;
    if(mgr.customStep === CharGenCustomStep.ABILITIES){
      clearCharacterAbilities();
    }else if(mgr.customStep === CharGenCustomStep.SKILLS && GameState.GameKey === GameEngineType.TSL){
      clearCharacterFeats();
    }
    this.manager.CharGenMain?.updateAttributes?.();
    this.applyStepVisibility();
  }

  private stepSlots(): CharGenStepSlot[] {
    return [
      { btn: this.BTN_STEPNAME1, lbl: this.LBL_1, num: this.LBL_NUM1 },
      { btn: this.BTN_STEPNAME2, lbl: this.LBL_2, num: this.LBL_NUM2 },
      { btn: this.BTN_STEPNAME3, lbl: this.LBL_3, num: this.LBL_NUM3 },
      { btn: this.BTN_STEPNAME4, lbl: this.LBL_4, num: this.LBL_NUM4 },
      { btn: this.BTN_STEPNAME5, lbl: this.LBL_5, num: this.LBL_NUM5 },
      { btn: this.BTN_STEPNAME6, lbl: this.LBL_6, num: this.LBL_NUM6 },
    ];
  }

  applyStepVisibility() {
    const step = GameState.CharGenManager.customStep;
    styleCharGenSteps(this.stepSlots(), step);
    styleCharGenBack(this.BTN_BACK, step, true);
    const { rebuild } = GameState.CharGenManager;
    if(rebuild || this.playText !== undefined){
      this.playText ??= this.BTN_STEPNAME6.text.text;
      this.BTN_STEPNAME6.setText(rebuild ? 'Continue' : this.playText);
    }
  }

  /** B steps back, like the Back button. */
  triggerControllerBPress() {
    this.playBackSound();
    this.stepBack();
  }

  show() {
    super.show();
    this.applyStepVisibility();
  }
  
}
