import { leaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import { rememberTitleScreen } from "@engine/games/tsl/titleScreen";
import { EngineState } from "@engine/enums/engine/EngineState";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GameState } from "@engine/runtime/GameState";
import type { GUIButton, GUILabel, GUIListBox } from "@engine/gui";
import { Module } from "@engine/module/Module";
import { NWScript } from "@engine/nwscript/NWScript";
import { MenuOptions as K1_MenuOptions } from "@engine/games/kotor/menu/MenuOptions";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';

/** The description shown for each options button. */
const TLK_DESC_LOADGAME = 42300;
const TLK_DESC_SAVEGAME = 42301;
const TLK_DESC_GAMEPLAY = 42273;
const TLK_DESC_FEEDBACK = 136314;
const TLK_DESC_AUTOPAUSE = 42275;
const TLK_DESC_GRAPHICS = 48687;
const TLK_DESC_SOUND = 48688;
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
export class MenuOptions extends K1_MenuOptions {

  declare BTN_SAVEGAME: GUIButton;
  declare BTN_GAMEPLAY: GUIButton;
  declare BTN_QUIT: GUIButton;
  declare LBL_TITLE: GUILabel;
  declare BTN_FEEDBACK: GUIButton;
  declare BTN_AUTOPAUSE: GUIButton;
  declare BTN_GRAPHICS: GUIButton;
  declare BTN_SOUND: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare BTN_EXIT: GUIButton;
  declare BTN_LOADGAME: GUIButton;
  declare LB_DESC: GUIListBox;

  constructor(){
    super();
    this.gui_resref = 'optionsingame_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });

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

      this.BTN_GAMEPLAY.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuGameplay.open();
      });

      this.BTN_FEEDBACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuFeedback.open();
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

      this.BTN_QUIT.addEventListener('click', () => {
        GameState.MenuManager.InGameConfirm.showConfirmDialog(42348, () => {
          leaveMultiplayer();
          rememberTitleScreen();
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

      // Only the first time it opens; from then on it is Load Game.
      this.selectedControl = this.BTN_SAVEGAME;
      resolve();
    });
  }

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

  show() {
    super.show();
    const focused = this.buttonDescriptions().find(([btn]) => btn && btn === this.selectedControl);
    this.setDescription(focused ? focused[1] : TLK_DESC_LOADGAME);
  }
  
}
