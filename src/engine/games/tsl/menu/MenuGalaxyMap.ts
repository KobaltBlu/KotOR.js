import { TERMINAL_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { GameState } from "@engine/runtime/GameState";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { LBL_3DView } from "@engine/gui";
import type { GUILabel, GUIButton } from "@engine/gui";
import { MenuGalaxyMap as K1_MenuGalaxyMap } from "@engine/games/kotor/menu/MenuGalaxyMap";
import { Planetary } from "@engine/world/Planetary";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { NWScript } from "@engine/nwscript/NWScript";
import { OdysseyModel } from "@engine/odyssey";
import { MDLLoader, TextureLoader } from "@engine/loaders";

const STR_ALREADY_AT_THAT_LOCATION = 125629;

/**
 * MenuGalaxyMap class.
 *
 * TSL's galaxy map. Accept says so if the party is already there (TLK 125629)
 * or locked out (planetary.2da LockedOutReason) before running k_sup_galaxymap.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGalaxyMap.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGalaxyMap extends K1_MenuGalaxyMap {

  declare LBL_BAR2: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare _3D_PlanetDisplay: GUILabel;
  declare LBL_Planet_MalachorV: GUIButton;
  declare LBL_Planet_Dantooine: GUIButton;
  declare LBL_Planet_NarShaddaa: GUIButton;
  declare LBL_Planet_PeragusII: GUIButton;
  declare LBL_Planet_Dxun: GUIButton;
  declare LBL_Planet_Korriban: GUIButton;
  declare LBL_Planet_Telos: GUIButton;
  declare LBL_Planet_Onderon: GUIButton;
  declare LBL_Planet_M478: GUIButton;
  declare LBL_Tutorial: GUIButton;
  declare _3D_PlanetModel: GUILabel;
  declare LBL_PLANETNAME: GUILabel;
  declare LBL_DESC: GUILabel;
  declare BTN_ACCEPT: GUIButton;
  declare BTN_BACK: GUIButton;
  declare LBL_Planet_Citadel: GUIButton;
  declare LBL_EbonHawk: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'galaxymap_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_ACCEPT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onAccept();
      });
      this._button_a = this.BTN_ACCEPT;

      this._3dViewPlanet = new LBL_3DView();
      this._3dViewPlanet.visible = true;
      this._3dViewPlanet.setControl(this._3D_PlanetModel);
      this._3D_PlanetModel.setText('');

      this.script = NWScript.Load('k_sup_galaxymap');
      NWScript.SetGlobalScript('k_sup_galaxymap', true);

      MDLLoader.loader.load('galaxy')
      .then((mdl: OdysseyModel) => {

        this._3dView = new LBL_3DView();
        this._3dView.visible = true;
        this._3dView.setControl(this._3D_PlanetDisplay);
        this._3D_PlanetDisplay.setText('');

        GameModels.create(mdl, {
          context: this._3dView
        }).then((model: GpuOdysseyModel) => {
          this._3dViewModel = model;

          this._3dView.camera.position.copy(model.camerahook.position);
          this._3dView.camera.quaternion.copy(model.camerahook.quaternion);

          this._3dView.addModel(this._3dViewModel);
          this._3dViewModel.playAnimation('default', true);
          this._3dViewModel.update(1.0);

          this.bindPlanetButtons();

          TextureLoader.LoadQueue().then(() => {
            resolve();
          });
        }).catch(resolve);
      }).catch(resolve);
    });
  }

  /** Accept: say the party is already there or locked out, otherwise travel. */
  onAccept(){
    const selected = Planetary.selectedIndex;

    if(selected === this.planetAtOpen){
      GameState.MenuManager.InGameConfirm.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      GameState.MenuManager.InGameConfirm.fromStringRef(STR_ALREADY_AT_THAT_LOCATION);
      return;
    }

    const planet = Planetary.GetPlanetByIndex(selected);
    if(!planet?.selectable){
      if(planet && planet.lockedOutReason >= 0){
        GameState.MenuManager.InGameConfirm.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
        GameState.MenuManager.InGameConfirm.fromStringRef(planet.lockedOutReason);
      }
      return;
    }

    if(this.script instanceof NWScriptInstance){
      this.script.run(undefined);
    }
    this.close();
  }

}
