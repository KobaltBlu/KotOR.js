import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { TSL_TEXT_PALETTE, rgbArgs } from "@engine/gui/guiTextPalette";
import { GameOverManager } from "@engine/managers/GameOverManager";

/**
 * MenuGameOver class.
 *
 * TSL's game over box: Last Save, Load Game and Quit.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGameOver.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGameOver extends GameMenu {

  declare BTN_LASTSAVE: GUIButton;
  declare BTN_LOADGAME: GUIButton;
  declare BTN_QUIT: GUIButton;
  declare LBL_MESSAGE: GUILabel;

  /** The buttons ignore presses for half a second after the box opens. */
  buttonEnableDelay = 0;

  constructor(){
    super();
    this.gui_resref = 'gameover_p';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {

      this.BTN_LASTSAVE?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.buttonEnableDelay > 0) return;
        // With no saves the button does nothing.
        if(!GameOverManager.HasSaves()) return;
        void GameOverManager.LoadMostRecentSave();
      });

      this.BTN_LOADGAME?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.buttonEnableDelay > 0) return;
        // With no saves the button does nothing.
        if(!GameOverManager.HasSaves()) return;
        GameOverManager.OpenLoadGameFromDeath();
      });

      this.BTN_QUIT?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.buttonEnableDelay > 0) return;
        GameOverManager.QuitToMainMenu();
      });

      this._button_a = this.BTN_LASTSAVE;
      this._button_b = this.BTN_QUIT;

      resolve();
    });
  }

  /** Show the box and lock its buttons briefly. */
  openDeath(){
    this.buttonEnableDelay = GameOverManager.BUTTON_ENABLE_DELAY;
    this.colourButtons(true);
    this.open();
  }

  /** Locked buttons are drab until they answer. */
  private colourButtons(locked: boolean){
    const { disabled, selectBorder, standard } = TSL_TEXT_PALETTE;
    for(const button of [this.BTN_LASTSAVE, this.BTN_LOADGAME, this.BTN_QUIT]){
      button?.setBorderColor(...rgbArgs(locked ? disabled : selectBorder));
      button?.setTextColor(...rgbArgs(locked ? selectBorder : standard));
    }
  }

  updateDeathButtons(delta: number = 0){
    if(!this.bVisible) return;
    if(this.buttonEnableDelay > 0){
      this.buttonEnableDelay = Math.max(0, this.buttonEnableDelay - delta);
      if(this.buttonEnableDelay === 0) this.colourButtons(false);
    }
  }

  update(delta: number = 0){
    super.update(delta);
    this.updateDeathButtons(delta);
  }

  show(){
    super.show();
    // Keep follower camera view behind the modal during death
    if(GameState.PartyManager.getCurrentPlayer()){
      GameState.currentCamera = GameState.camera;
    }
  }

  /** Escape does nothing here; only the pad's B quits. */
  triggerEscapePress() {}

  /** X opens the load screen. */
  triggerControllerXPress() {
    this.BTN_LOADGAME?.click();
  }

  /** Start loads the last save, like A. */
  triggerControllerStartPress() {
    this.BTN_LASTSAVE?.click();
  }


  /** Pad button symbols: A Last Save, X Load Game, B Quit. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'a', this.BTN_LASTSAVE);
    this.addPadGlyph(glyphs, 'x', this.BTN_LOADGAME);
    return glyphs;
  }

}
