import { askHostToTravel } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameMenu, LBL_3DView } from "@engine/gui";
import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import { NWScript } from "@engine/nwscript/NWScript";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { Planet, Planetary } from "@engine/world/Planetary";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";

/**
 * MenuGalaxyMap class.
 *
 * The galaxy map: pick a planet the party can travel to, see it spin, and go.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGalaxyMap.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGalaxyMap extends GameMenu {

  _3D_PlanetDisplay: GUILabel;
  LBL_Planet_Taris: GUIButton;
  LBL_Planet_Dantooine: GUIButton;
  LBL_Planet_Tatooine: GUIButton;
  LBL_Planet_Kashyyyk: GUIButton;
  LBL_Planet_Manaan: GUIButton;
  LBL_Planet_Korriban: GUIButton;
  LBL_Planet_UnknownWorld: GUIButton;
  LBL_Planet_EndarSpire: GUIButton;
  LBL_Planet_Leviathan: GUIButton;
  LBL_Planet_StarForge: GUIButton;
  _3D_PlanetModel: GUILabel;
  LBL_PLANETNAME: GUILabel;
  LBL_DESC: GUILabel;
  BTN_ACCEPT: GUIButton;
  BTN_BACK: GUIButton;
  LBL_Live01: GUIButton;
  LBL_Live02: GUIButton;
  LBL_Live03: GUIButton;
  LBL_Live04: GUIButton;
  LBL_Live05: GUIButton;
  script: NWScriptInstance;
  _3dView: LBL_3DView;
  _3dViewModel: GpuOdysseyModel;

  _3dViewPlanet: LBL_3DView;
  _3dViewPlanetModel: GpuOdysseyModel;

  /** The planet whose model is on show (-1 = none). */
  currentPlanet: number = -1;

  /**
   * The planet selected when the map opened. TSL uses it to tell the player
   * they're already there; KotOR doesn't.
   */
  planetAtOpen: number = -1;

  /** The selected planet's button, held lit. */
  private activePlanetControl: GUIControl | undefined;

  constructor(){
    super();
    this.gui_resref = 'galaxymap';
    this.background = '1600x1200map';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;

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

    this.script = NWScript.Load('k_sup_galaxymap');
    NWScript.SetGlobalScript('k_sup_galaxymap', true);

    GameState.PerformanceMonitor.start('MenuGalaxyMap.loadGalaxyModel');
    const mdl = await MDLLoader.loader.load('galaxy');
    GameState.PerformanceMonitor.stop('MenuGalaxyMap.loadGalaxyModel');
    this.tGuiPanel.hideFill();

    this._3dView = new LBL_3DView();
    this._3dView.visible = true;
    this._3dView.setControl(this._3D_PlanetDisplay);

    GameState.PerformanceMonitor.start('MenuGalaxyMap.loadGalaxyModel.FromMDL');
    const model = await GameModels.create(mdl, {
      context: this._3dView
    });
    GameState.PerformanceMonitor.stop('MenuGalaxyMap.loadGalaxyModel.FromMDL');

    this._3dViewModel = model;
    this._3dView.camera.position.copy(model.camerahook.position);
    this._3dView.camera.quaternion.copy(model.camerahook.quaternion);
    this._3dView.addModel(this._3dViewModel);
    // The galaxy keeps turning.
    this._3dViewModel.playAnimation('default', true);
    this._3dViewModel.update(1.0);

    this.bindPlanetButtons();

    GameState.PerformanceMonitor.start('MenuGalaxyMap.loadGalaxyModel.TextureLoader.LoadQueue');
    TextureLoader.LoadQueue().then(() => {
      GameState.PerformanceMonitor.stop('MenuGalaxyMap.loadGalaxyModel.TextureLoader.LoadQueue');
    });
  }

  /**
   * Each planet's button is the control named by planetary.2da's GUITag, filled
   * with the planet's icon; clicking it selects the planet.
   */
  protected bindPlanetButtons(){
    const planets = Planetary.planets;
    if(!planets){ return; }

    for(let i = 0; i < 16 && i < planets.length; i++){
      const planet = planets[i];
      if(!planet?.guitag){ continue; }

      const control = this.getControlByName(planet.guitag) as GUIButton;
      if(!control){ continue; }

      if(planet.icon && planet.icon !== '****'){
        control.setFillTextureName(planet.icon);
      }

      control.disableBorder();
      control.removeEventListener('click');
      control.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPlanetClicked(planet);
      });
    }
  }

  protected hasMenuSounds(): boolean {
    return true;
  }

  /**
   * Accept plays the click, runs k_sup_galaxymap and closes the map. TSL first
   * checks whether the party is already there or locked out.
   */
  onAccept(){
    if(!askHostToTravel(Planetary.selectedIndex)) this.travel();
    this.close();
  }

  /** Take the party to the selected planet. */
  travel(){
    if(this.script instanceof NWScriptInstance){
      this.script.run(undefined);
    }
  }

  /** Select the clicked planet and show it. */
  onPlanetClicked(planet: Planet){
    if(!planet){ return; }
    if(planet.id === Planetary.selectedIndex){ return; }

    const previous = Planetary.selectedIndex;
    Planetary.SetSelectedPlanet(planet.id);
    if(Planetary.selectedIndex === previous){
      // The planet can't be picked, so the selection didn't change.
      return;
    }

    this.setPlanetButtonActive(previous, false);
    this.setPlanetButtonActive(Planetary.selectedIndex, true);
    this.displayPlanet(Planetary.selectedIndex, true);
  }

  /** Show a planet's name, description and model; a new pick zooms in, then rotates. */
  displayPlanet(planetIndex: number, animate: boolean){
    if(planetIndex === -1 || planetIndex === this.currentPlanet){
      return;
    }

    const planet = Planetary.GetPlanetByIndex(planetIndex);
    if(!planet){ return; }

    this.LBL_PLANETNAME.setText(planet.getName());
    this.LBL_DESC.setText(planet.getDescription());

    this.currentPlanet = planetIndex;

    // The planet before goes even when the new one has no model of its own.
    if(this._3dViewPlanetModel){
      this._3dViewPlanet.removeModel(this._3dViewPlanetModel);
      this._3dViewPlanetModel.dispose();
      this._3dViewPlanetModel = undefined;
    }
    if(!planet.model){ return; }

    Planetary.getModel(planet.model).then((mdl) => {
      // Still showing this planet once the model is ready?
      if(!mdl || this.currentPlanet !== planetIndex){ return; }
      GameModels.create(mdl, {
        context: this._3dViewPlanet
      }).then((model: GpuOdysseyModel) => {
        if(this.currentPlanet !== planetIndex || this._3dViewPlanetModel){
          model?.dispose();
          return;
        }
        this._3dViewPlanetModel = model;
        this._3dViewPlanet.camera.position.copy(model.camerahook.position);
        this._3dViewPlanet.camera.quaternion.copy(model.camerahook.quaternion);
        this._3dViewPlanet.addModel(this._3dViewPlanetModel);

        if(animate){
          // Zoom in once, then keep rotating once the zoom finishes.
          const zoomin = model.odysseyAnimationMap.get('zoomin');
          const rotate = model.odysseyAnimationMap.get('rotate');
          if(zoomin){
            model.animationManager.playAnimation(
              zoomin,
              AuroraAnimationFlag.FIRE_FORGET,
              { loop: false }
            );
            if(rotate){
              model.animationManager.playAnimation(
                rotate,
                AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.LOOPING,
                { loop: true }
              );
            }
          }else if(rotate){
            model.animationManager.playAnimation(
              rotate,
              AuroraAnimationFlag.LOOPING,
              { loop: true }
            );
          }
        }

        TextureLoader.LoadQueue();
      });
    });
  }

  /** Light or unlight a planet's button. */
  setPlanetButtonActive(planetIndex: number, active: boolean){
    if(planetIndex < 0){ return; }
    const planet = Planetary.GetPlanetByIndex(planetIndex);
    if(!planet?.guitag){ return; }
    const control = this.getControlByName(planet.guitag);
    if(!control){ return; }

    if(active){
      if(this.activePlanetControl && this.activePlanetControl !== control){
        this.activePlanetControl.hideHighlight();
        this.activePlanetControl.showBorder();
        this.activePlanetControl.hover = false;
      }
      this.activePlanetControl = control;
      control.showHighlight();
      if(control.highlight?.edge){
        control.hideBorder();
      }
      control.hover = true;
    }else if(this.activePlanetControl === control){
      control.hideHighlight();
      control.showBorder();
      control.hover = false;
      this.activePlanetControl = undefined;
    }
  }

  update(delta = 0) {
    super.update(delta);
    // The selected planet's button stays lit.
    if(Planetary.selectedIndex !== -1){
      this.setPlanetButtonActive(Planetary.selectedIndex, true);
    }
    this.updateGalaxyMapView(delta);
    this.updatePlanetView(delta);
  }

  updateGalaxyMapView(delta: number = 0){
    try {
      // LBL_3DView.render ticks the galaxy model (emitters + anim). Do not
      // call model.update here or particles age/birth twice per frame.
      this._3dView?.render(delta);
      this._3D_PlanetDisplay?.markChromeNeedsUpdate();
    } catch (e: any) {
      console.error(e);
    }
  }

  updatePlanetView(delta: number = 0){
    try {
      const planetModel = this._3dViewPlanetModel;
      const _3dView = this._3dViewPlanet;
      if(planetModel){
        // Update once for zoomin/rotate, then sync camerahook before RTT.
        planetModel.update(delta);
        if(planetModel.camerahook){
          _3dView.camera.position.copy(planetModel.camerahook.position);
          _3dView.camera.quaternion.copy(planetModel.camerahook.quaternion);
        }
      }

      _3dView?.render(delta, { skipModelUpdate: true });
      this._3D_PlanetModel?.markChromeNeedsUpdate();
    } catch (e: any) {
      console.error(e);
    }
  }

  /** Step to the next planet that can be picked, wrapping round. */
  nextPlanet(){
    const start = Planetary.selectedIndex;
    if(start === -1){ return; }

    this.setPlanetButtonActive(start, false);
    let planetId = start + 1;
    do {
      if(planetId > 15){ planetId = 0; }
      const planet = Planetary.GetPlanetByIndex(planetId);
      if(Planetary.CanPick(planet)){
        Planetary.SetSelectedPlanet(planetId);
        break;
      }
      planetId++;
    } while(planetId !== start);

    this.setPlanetButtonActive(Planetary.selectedIndex, true);
    this.displayPlanet(Planetary.selectedIndex, true);
  }

  /** Step to the previous planet that can be picked, wrapping round. */
  prevPlanet(){
    const start = Planetary.selectedIndex;
    if(start === -1){ return; }

    this.setPlanetButtonActive(start, false);
    let planetId = start - 1;
    do {
      if(planetId < 0){ planetId = 15; }
      const planet = Planetary.GetPlanetByIndex(planetId);
      if(Planetary.CanPick(planet)){
        Planetary.SetSelectedPlanet(planetId);
        break;
      }
      planetId--;
    } while(planetId !== start);

    this.setPlanetButtonActive(Planetary.selectedIndex, true);
    this.displayPlanet(Planetary.selectedIndex, true);
  }

  /** Show the planets the party knows of and the selected one. */
  show() {
    GameState.MenuManager.InGameBark?.close();
    super.show();

    // TSL compares against this on Accept.
    this.planetAtOpen = Planetary.selectedIndex;

    if(Planetary.selectedIndex === -1){
      for(let i = 0; i < 16; i++){
        const planet = Planetary.GetPlanetByIndex(i);
        if(planet?.enabled && planet?.selectable){
          Planetary.SetSelectedPlanet(i);
          break;
        }
      }
    }

    const planets = Planetary.planets;
    for(let i = 0; i < 16 && i < (planets?.length ?? 0); i++){
      const planet = planets[i];
      if(!planet?.guitag){ continue; }
      const control = this.getControlByName(planet.guitag);
      if(!control){ continue; }

      // A planet shows once it's available, whether or not it can be picked.
      if(planet.enabled){
        control.show();
      }else{
        control.hide();
      }
    }

    if(Planetary.selectedIndex !== -1){
      this.setPlanetButtonActive(Planetary.selectedIndex, true);
    }
    this.displayPlanet(Planetary.selectedIndex, true);
  }

  hide() {
    // Unlight the buttons and forget the model on show.
    for(let i = 0; i < 16; i++){
      this.setPlanetButtonActive(i, false);
    }
    this.currentPlanet = -1;
    this.activePlanetControl = undefined;
    super.hide();
  }

  private stepPlanet(forward: boolean) {
    this.playGuiSound('gui_scroll');
    if(forward) this.nextPlanet();
    else this.prevPlanet();
  }

  triggerControllerDLeftPress() {
    this.stepPlanet(false);
  }

  triggerControllerDRightPress() {
    this.stepPlanet(true);
  }

  triggerControllerDUpPress() {
    this.stepPlanet(false);
  }

  triggerControllerDDownPress() {
    this.stepPlanet(true);
  }

  triggerControllerLStickXPress(positive = false) {
    this.stepPlanet(positive);
  }

}
