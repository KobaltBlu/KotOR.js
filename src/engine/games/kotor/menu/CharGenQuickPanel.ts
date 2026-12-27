import { CharGenQuickStep } from "@engine/managers/CharGenManager";
import { cancelCharacter, clearCharacterAbilities } from "@engine/games/kotor/menu/charGenCancel";
import { styleCharGenBack, styleCharGenSteps } from "@engine/games/kotor/menu/charGenSteps";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIControl, GUILabel, GUIButton } from "@engine/gui";

/**
 * CharGenQuickPanel class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenQuickPanel.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenQuickPanel extends GameMenu {

  LBL_DECORATION: GUILabel;
  BTN_BACK: GUIButton;
  BTN_CANCEL: GUIButton;
  LBL_3: GUIControl;
  LBL_2: GUIControl;
  LBL_1: GUIControl;
  BTN_STEPNAME1: GUIButton;
  LBL_NUM1: GUILabel;
  BTN_STEPNAME2: GUIButton;
  LBL_NUM2: GUILabel;
  BTN_STEPNAME3: GUIButton;
  LBL_NUM3: GUILabel;

  /** The "your settings will be lost" warning Cancel asks once a step is done. */
  protected cancelWarning: number | undefined = 48541;

  constructor(){
    super();
    this.gui_resref = 'quickpnl';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_STEPNAME1.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.quickStep !== CharGenQuickStep.PORTRAIT) return;
        GameState.CharGenManager.selectedCreature?.model?.playAnimation?.('pause2', true);
        this.manager.CharGenPortCust.open();
      });

      this.BTN_STEPNAME2.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.quickStep !== CharGenQuickStep.NAME) return;
        this.manager.CharGenName.open();
      });

      this.BTN_STEPNAME3.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.CharGenManager.quickStep !== CharGenQuickStep.PLAY) return;
        GameState.CharGenManager.finalizeAndStartGame();
      });

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepBack();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_CANCEL?.addEventListener('click', (e) => {
        e.stopPropagation();
        cancelCharacter(GameState.CharGenManager.quickStep > CharGenQuickStep.PORTRAIT, this.cancelWarning);
      });

      this.BTN_BACK.reattach(this.tGuiPanel);

      this.tGuiPanel.offset.x = -180;
      this.tGuiPanel.offset.y = 85;
      this.recalculatePosition();
      resolve();
    });
  }

  /** Make `step` the current step. */
  setState(step: number) {
    GameState.CharGenManager.quickStep = step;
    this.applyStepVisibility();
  }

  portraitCreationCompleted() {
    GameState.CharGenManager.advanceQuickStep(CharGenQuickStep.PORTRAIT);
    this.applyStepVisibility();
  }

  nameCreationCompleted() {
    GameState.CharGenManager.advanceQuickStep(CharGenQuickStep.NAME);
    this.applyStepVisibility();
  }

  /** Back: return to the step before; from the first step, to the Quick or Custom choice. */
  stepBack() {
    const mgr = GameState.CharGenManager;
    if(mgr.quickStep <= CharGenQuickStep.PORTRAIT){
      clearCharacterAbilities();
      this.manager.CharGenMain.close();
      this.manager.CharGenMain.childMenu = this.manager.CharGenQuickOrCustom;
      this.manager.CharGenMain.open();
      return;
    }
    mgr.quickStep--;
    this.applyStepVisibility();
  }

  applyStepVisibility() {
    const step = GameState.CharGenManager.quickStep;
    styleCharGenSteps([
      { btn: this.BTN_STEPNAME1, lbl: this.LBL_1, num: this.LBL_NUM1 },
      { btn: this.BTN_STEPNAME2, lbl: this.LBL_2, num: this.LBL_NUM2 },
      { btn: this.BTN_STEPNAME3, lbl: this.LBL_3, num: this.LBL_NUM3 },
    ], step);
    styleCharGenBack(this.BTN_BACK, step);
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
