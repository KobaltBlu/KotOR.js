import type { GFFObject } from "@core/resource/GFFObject";
import { addMultiplayerButton } from "@engine/gui/multiplayerButton";
import { leaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { EngineState } from "@engine/enums/engine/EngineState";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { Module } from "@engine/module/Module";
import { NWScript } from "@engine/nwscript/NWScript";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';

/** The description shown for each options button. */
const TLK_DESC_LOADGAME = 42300;
const TLK_DESC_SAVEGAME = 42301;
const TLK_DESC_GAMEPLAY = 48006;
const TLK_DESC_FEEDBACK = 48537;
const TLK_DESC_AUTOPAUSE = 48572;
const TLK_DESC_GRAPHICS = 48010;
const TLK_DESC_SOUND = 48012;
const TLK_DESC_QUIT = 42302;

/**
 * MenuOptions class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuOptions.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuOptions extends GameMenu {

  BTN_LOADGAME: GUIButton;
  BTN_SAVEGAME: GUIButton;
  BTN_GAMEPLAY: GUIButton;
  BTN_QUIT: GUIButton;
  LBL_TITLE: GUILabel;
  BTN_FEEDBACK: GUIButton;
  BTN_AUTOPAUSE: GUIButton;
  BTN_GRAPHICS: GUIButton;
  BTN_SOUND: GUIButton;
  LB_DESC: GUIListBox;
  BTN_EXIT: GUIButton;
  BTN_MULTIPLAYER?: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optionsingame';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    addMultiplayerButton(gff);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve, reject) => {
      
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.BTN_MULTIPLAYER?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMultiplayer.open();
      });

      this.BTN_LOADGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSaveLoad.mode = MenuSaveLoadMode.LOADGAME;
        this.manager.MenuSaveLoad.open();
      });

      this.BTN_SAVEGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSaveLoad.mode = MenuSaveLoadMode.SAVEGAME;
        this.manager.MenuSaveLoad.open();
      });

      this.BTN_AUTOPAUSE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuAutoPause.open();
      });

      this.BTN_GAMEPLAY.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuGameplay.open();
      });

      this.BTN_FEEDBACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuFeedback.open();
      });

      this.BTN_GRAPHICS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuGraphics.open();
      });

      this.BTN_SOUND.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSound.open();
      });

      this.BTN_LOADGAME.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_LOADGAME);
      });
      this.BTN_SAVEGAME.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_SAVEGAME);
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
      this.BTN_QUIT.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_QUIT);
      });

      this.BTN_QUIT.addEventListener('click', () => {
        GameState.MenuManager.InGameConfirm.showConfirmDialog(42348, () => {
          leaveMultiplayer();
          ModuleLoadCoordinator.UnloadModule();
          GameState.State = EngineState.RUNNING;
                
          if(GameState.module instanceof Module){
            GameState.module.dispose();
            GameState.module = undefined;
          }
          GameState.PartyManager.ResetForNewGame();
  
          //Remove all cached scripts and kill all running instances
          NWScript.Reload();
  
          //Resets all keys to their default state
          GameState.controls.initKeys();
          this.manager.MainMenu.Start();
        });
      });

      this.selectedControl = this.BTN_LOADGAME;
      resolve();
    });
  }

  protected setDescription(strRef: number) {
    this.LB_DESC?.setItem(
      GameState.TLKManager.GetStringById(strRef)?.Value
        || GameState.TLKManager.TLKStrings?.[strRef]?.Value
        || ''
    );
  }

  /** Each button's description, shown while it has focus. */
  protected buttonDescriptions(): [GUIButton, number][] {
    return [
      [this.BTN_LOADGAME, TLK_DESC_LOADGAME],
      [this.BTN_SAVEGAME, TLK_DESC_SAVEGAME],
      [this.BTN_GAMEPLAY, TLK_DESC_GAMEPLAY],
      [this.BTN_FEEDBACK, TLK_DESC_FEEDBACK],
      [this.BTN_AUTOPAUSE, TLK_DESC_AUTOPAUSE],
      [this.BTN_GRAPHICS, TLK_DESC_GRAPHICS],
      [this.BTN_SOUND, TLK_DESC_SOUND],
      [this.BTN_QUIT, TLK_DESC_QUIT],
    ];
  }

  /** The button under the mouse has the focus on opening, or else Load Game. */
  open() {
    if(!this.manager.activeMenus?.includes(this)){
      const focused = this.buttonDescriptions().map(([btn]) => btn).find((btn) => this.isCursorOver(btn))
        ?? this.selectedControl ?? this.BTN_LOADGAME;
      this.selectedControl = undefined;
      this.setActiveControl(focused, false);
    }
    super.open();
  }

  close() {
    this.setActiveControl(undefined, false);
    super.close();
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_OPT.onHoverIn();
    // Coming back from one of the options pages, the button used still has the focus.
    const focused = this.buttonDescriptions().find(([btn]) => btn && btn === this.selectedControl);
    this.setDescription(focused ? focused[1] : TLK_DESC_LOADGAME);
  }

  triggerControllerDUpPress() {
    if (!this.selectedControl) {
      this.selectedControl = this.BTN_LOADGAME;
    }
    this.BTN_LOADGAME.onHoverOut();
    this.BTN_SAVEGAME.onHoverOut();
    this.BTN_FEEDBACK.onHoverOut();
    this.BTN_GRAPHICS.onHoverOut();
    this.BTN_GAMEPLAY.onHoverOut();
    this.BTN_SOUND.onHoverOut();
    this.BTN_AUTOPAUSE.onHoverOut();
    if (this.selectedControl == this.BTN_QUIT) {
      this.selectedControl = this.BTN_SOUND;
    } else if (this.selectedControl == this.BTN_SOUND) {
      this.selectedControl = this.BTN_GRAPHICS;
    } else if (this.selectedControl == this.BTN_GRAPHICS) {
      this.selectedControl = this.BTN_AUTOPAUSE;
    } else if (this.selectedControl == this.BTN_AUTOPAUSE) {
      this.selectedControl = this.BTN_FEEDBACK;
    } else if (this.selectedControl == this.BTN_FEEDBACK) {
      this.selectedControl = this.BTN_GAMEPLAY;
    } else if (this.selectedControl == this.BTN_GAMEPLAY) {
      this.selectedControl = this.BTN_SAVEGAME;
    } else if (this.selectedControl == this.BTN_SAVEGAME) {
      this.selectedControl = this.BTN_LOADGAME;
    } else if (this.selectedControl == this.BTN_LOADGAME) {
      this.selectedControl = this.BTN_QUIT;
    }
    this.selectedControl.onHoverIn();
  }

  triggerControllerDDownPress() {
    if (!this.selectedControl) {
      this.selectedControl = this.BTN_LOADGAME;
    }
    this.BTN_LOADGAME.onHoverOut();
    this.BTN_SAVEGAME.onHoverOut();
    this.BTN_FEEDBACK.onHoverOut();
    this.BTN_GRAPHICS.onHoverOut();
    this.BTN_GAMEPLAY.onHoverOut();
    this.BTN_SOUND.onHoverOut();
    this.BTN_AUTOPAUSE.onHoverOut();
    if (this.selectedControl == this.BTN_LOADGAME) {
      this.selectedControl = this.BTN_SAVEGAME;
    } else if (this.selectedControl == this.BTN_SAVEGAME) {
      this.selectedControl = this.BTN_GAMEPLAY;
    } else if (this.selectedControl == this.BTN_GAMEPLAY) {
      this.selectedControl = this.BTN_FEEDBACK;
    } else if (this.selectedControl == this.BTN_FEEDBACK) {
      this.selectedControl = this.BTN_AUTOPAUSE;
    } else if (this.selectedControl == this.BTN_AUTOPAUSE) {
      this.selectedControl = this.BTN_GRAPHICS;
    } else if (this.selectedControl == this.BTN_GRAPHICS) {
      this.selectedControl = this.BTN_SOUND;
    } else if (this.selectedControl == this.BTN_SOUND) {
      this.selectedControl = this.BTN_QUIT;
    } else if (this.selectedControl == this.BTN_QUIT) {
      this.selectedControl = this.BTN_LOADGAME;
    }
    this.selectedControl.onHoverIn();
  }

  triggerControllerAPress() {
    this.pressControl(this.selectedControl);
  }

  triggerControllerRStickYPress(positive = false) {
    if (positive) {
      this.LB_DESC.scrollUp();
    } else {
      this.LB_DESC.scrollDown();
    }
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_MAP.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_EQU.click();
  }
  
}
