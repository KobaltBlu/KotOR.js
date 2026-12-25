import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GameState } from "@engine/runtime/GameState";
import { LBL_3DView } from "@engine/gui";
import type { GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import { OdysseyModel } from "@engine/odyssey";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { WebAppWindow } from "@core/utility/WebAppWindow";
import { MainMenu as K1_MainMenu } from "@engine/games/kotor/menu/MainMenu";

/** Band, as a fraction of the 3D view, over which its edges fade out. */
const MAIN_MENU_EDGE_FADE = 0.12;

/**
 * MainMenu class.
 *
 * TSL's title screen, which adds Music between Movies and Options.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MainMenu.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MainMenu extends K1_MainMenu {

  declare LBL_3DVIEW: GUILabel;
  declare LB_MODULES: GUIListBox;
  declare LBL_GAMELOGO: GUILabel;
  declare LBL_BW: GUILabel;
  declare LBL_LUCAS: GUILabel;
  declare BTN_LOADGAME: GUIButton;
  declare BTN_NEWGAME: GUIButton;
  declare BTN_MOVIES: GUIButton;
  declare BTN_MUSIC: GUIButton;
  declare BTN_OPTIONS: GUIButton;
  declare LBL_NEWCONTENT: GUILabel;
  declare BTN_WARP: GUIButton;
  declare BTN_EXIT: GUIButton;

  bgMusicResRef: string = 'mus_sion';

  constructor(){
    super();
    this.gui_resref = 'mainmenu8x6_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  /** TSL: New → Load → Movies → Music → Options → Exit. */
  protected getNavButtons(): GUIButton[] {
    return [
      this.BTN_NEWGAME,
      this.BTN_LOADGAME,
      this.BTN_MOVIES,
      this.BTN_MUSIC,
      this.BTN_OPTIONS,
      this.BTN_EXIT,
      this.BTN_WARP,
    ].filter((b): b is GUIButton => !!b);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.selectedControl = this.BTN_NEWGAME;
      this._button_a = this.BTN_NEWGAME;
      this._button_b = this.BTN_EXIT;

      this.LB_MODULES.hide();
      this.LBL_NEWCONTENT.hide();
      this.BTN_WARP.setText('Multiplayer');
      this.BTN_WARP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMultiplayer.open();
      });

      this.BTN_NEWGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.CharGenManager.Start();
      });

      this.BTN_LOADGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSaveLoad.mode = MenuSaveLoadMode.LOADGAME;
        this.manager.MenuSaveLoad.open();
      });

      this.BTN_MOVIES.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MainMovies.open();
      });

      this.BTN_MUSIC.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MainMusic.open();
      });

      this.BTN_OPTIONS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MainOptions.open();
      });

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        if (ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON) {
          window.close();
        }else{
          if(WebAppWindow.exit()) return;
          alert('To exit the game in your browser, close this tab or window. For the best experience, open the game from the KotOR.js launcher so Exit Game works from the menu.');
        }
      });

      this.tGuiPanel.hideFill();

      this._3dView = new LBL_3DView();
      this._3dView.visible = true;
      this._3dView.setControl(this.LBL_3DVIEW);
      this.LBL_3DVIEW.setFillTarget(this._3dView.textureName);
      this.LBL_3DVIEW.setFillOpaque(true);
      // The figure's scene is 4:3: fade its sides into the mist.
      this.fadeEdgesOverVoid(this.LBL_3DVIEW, MAIN_MENU_EDGE_FADE);

      MDLLoader.loader.load('mainmenu01')
      .then((mdl: OdysseyModel) => {
        GameModels.create(mdl, {
          context: this._3dView
        }).then((model: GpuOdysseyModel) => {
          this._3dViewModel = model;

          this._3dView.camera.position.copy(model.camerahook.position);
          this._3dView.camera.quaternion.copy(model.camerahook.quaternion);

          this._3dView.addModel(this._3dViewModel);
          TextureLoader.LoadQueue().then(() => {
            this._3dViewModel.playAnimation(0, true);
            this._3dViewModel.update(1.0);
            resolve();
          }).catch(() => resolve());
        }).catch(() => resolve());
      }).catch(() => resolve());
    });
  }

  update(delta = 0) {
    super.update(delta);
  }

  show() {
    super.show();
    GameState.AlphaTest = 0.5;
  }

}
