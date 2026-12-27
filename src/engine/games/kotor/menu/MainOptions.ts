import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { findGuiControl, getGuiControlExtent, setGuiControlExtent } from "@engine/gui/guiLayoutEdit";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GFFObject } from "@core/resource/GFFObject";

/** The description shown for each options button. */
const TLK_DESC_GAMEPLAY = 48006;
const TLK_DESC_FEEDBACK = 48537;
const TLK_DESC_AUTOPAUSE = 48572;
const TLK_DESC_GRAPHICS = 48010;
const TLK_DESC_SOUND = 48012;

const OPTION_BUTTONS = ['BTN_GAMEPLAY', 'BTN_FEEDBACK', 'BTN_AUTOPAUSE', 'BTN_GRAPHICS', 'BTN_SOUND'];
/** KotOR sets its buttons this far below where the layout has them. */
const BUTTONS_DOWN = 20;

/**
 * MainOptions class.
 *
 * The title screen's options, leading to gameplay, auto-pause, graphics, sound and feedback.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MainOptions.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MainOptions extends GameMenu {

  LB_DESC: GUIListBox;
  BTN_GAMEPLAY: GUIButton;
  BTN_AUTOPAUSE: GUIButton;
  BTN_GRAPHICS: GUIButton;
  BTN_SOUND: GUIButton;
  BTN_FEEDBACK: GUIButton;
  LBL_TITLE: GUILabel;
  BTN_BACK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optionsmain';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    if(GameState.GameKey === GameEngineType.TSL) return;
    for(const tag of OPTION_BUTTONS){
      const button = findGuiControl(gff, tag);
      if(button) setGuiControlExtent(button, { top: getGuiControlExtent(button).top + BUTTONS_DOWN });
    }
  }

  protected setDescription(strRef: number) {
    const text = GameState.TLKManager.GetStringById(strRef)?.Value
      || GameState.TLKManager.TLKStrings?.[strRef]?.Value
      || '';
    this.LB_DESC?.setItem(text);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.selectedControl = this.BTN_GAMEPLAY;
      this._button_b = this.BTN_BACK;

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });

      this.BTN_GAMEPLAY.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuGameplay.open();
      });

      this.BTN_AUTOPAUSE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuAutoPause.open();
      });

      this.BTN_GRAPHICS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuGraphics.open();
      });

      this.BTN_SOUND.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSound.open();
      });

      this.BTN_FEEDBACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuFeedback.open();
      });

      this.BTN_GAMEPLAY.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_GAMEPLAY);
      });
      this.BTN_FEEDBACK.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_FEEDBACK);
      });
      this.BTN_AUTOPAUSE.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_AUTOPAUSE);
      });
      this.BTN_GRAPHICS.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_GRAPHICS);
      });
      this.BTN_SOUND.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_SOUND);
      });

      resolve();
    });
  }

  /** The description of Gameplay, the button focused when the screen opens. */
  protected gameplayDescription(): number {
    return TLK_DESC_GAMEPLAY;
  }

  show() {
    super.show();
    this.selectedControl = this.BTN_GAMEPLAY;
    this.setDescription(this.gameplayDescription());
  }

}
