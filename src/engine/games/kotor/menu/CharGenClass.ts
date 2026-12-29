import { asksBeforeLeaving } from "@engine/multiplayer/multiplayerRole";
import { GameMenu } from "@engine/gui";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GUIControl, GUILabel, GUIButton } from "@engine/gui";
import { truncDiv } from "@engine/gui/GUICoord";
import { TextureLoader } from "@engine/loaders";
import { charGenClasses } from "@engine/games/CharGenClasses";
import { GameState } from "@engine/runtime/GameState";
import { chargenPauseCycle } from "@engine/module/creature/chargenPauseCycle";

/** Escape and B are ignored this long after the screen opens. */
const BACK_DELAY_MS = 500;

/** Seconds a class pane takes to grow or shrink all the way. */
const PANE_GROW_SECONDS = 0.25;

/**
 * CharGenClass class.
 * Character generation "CHOOSE YOUR CLASS" screen; displays six class portrait slots
 * (_3D_MODEL1–6) with hover animation. Corresponds to layout from ClassSel / classsel.gui.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenClass.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenClass extends GameMenu {

  _3D_MODEL2: GUILabel;
  LBL_CHAR_GEN: GUILabel;
  LBL_CLASS: GUILabel;
  LBL_INSTRUCTION: GUILabel;
  _3D_MODEL1: GUILabel;
  LBL_DESC: GUILabel;
  BTN_BACK: GUIButton;
  _3D_MODEL3: GUILabel;
  _3D_MODEL4: GUILabel;
  _3D_MODEL5: GUILabel;
  _3D_MODEL6: GUILabel;
  BTN_SEL1: GUIButton;
  BTN_SEL2: GUIButton;
  BTN_SEL3: GUIButton;
  BTN_SEL4: GUIButton;
  BTN_SEL6: GUIButton;
  BTN_SEL5: GUIButton;

  selecting: boolean = false;

  /** When the screen opened; Escape and B wait a moment after that. */
  private openedAt: number = 0;

  /** Base extent sizes from the layout (classsel.gui) for model and button; used so hover animation does not shrink below layout size. */
  private _baseModelExtent: { width: number; height: number } = { width: 0, height: 0 };
  private _baseBtnExtent: { width: number; height: number } = { width: 0, height: 0 };
  /** Hovered (larger) target sizes; non-hovered slots animate toward base, hovered toward hover. */
  private _hoverModelExtent: { width: number; height: number } = { width: 0, height: 0 };
  private _hoverBtnExtent: { width: number; height: number } = { width: 0, height: 0 };
  /**
   * Fixed layout centers per slot (from classsel.gui extents before anim).
   * Slot 1 is authored at hover size; 2–6 at base — growing/shrinking must
   * re-anchor left/top on these centers or pane 1 sits offset after reset.
   */
  private _modelCenters: { x: number; y: number }[] = [];
  private _btnCenters: { x: number; y: number }[] = [];
  private _baseExtentsCaptured: boolean = false;
  /** How far each pane has grown: 0 at its base size, 1 at the active class's size. */
  private _paneGrowth: number[] = [0, 0, 0, 0, 0, 0];
  /** Back has the focus: no class is large, though the text stays. */
  private _backActive: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'classsel';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        const goBack = (): void => { void this.manager.MainMenu.Start(); };
        if(!asksBeforeLeaving(goBack)) goBack();
      });

      this.BTN_SEL1.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(0);
      });

      this.BTN_SEL2.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(1);
      });

      this.BTN_SEL3.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(2);
      });

      this.BTN_SEL4.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(3);
      });

      this.BTN_SEL5.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(4);
      });

      this.BTN_SEL6.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectClassSlot(5);
      });

      for(let i = 0; i < 6; i++){
        let control = this.getControlByName('_3D_MODEL'+(i+1));
        let _3dView = GameState.CharGenManager.lbl_3d_views.get(i);
        _3dView.visible = true;
        _3dView.setControl(control);
        _3dView.setViewAngle();
        control.setFillOpaque(false);
        control.setChromeBlending(1);
      }

      this.captureBaseExtents();

      resolve();
    });
  }

  selectClassSlot(slot: number) {
    if(this.selecting) return;
    this.selecting = true;
    GameState.CharGenManager.selectedClass = slot;
    const template = GameState.CharGenManager.templates.get(slot);
    GameState.CharGenManager.selectedCreature = new GameState.Module.Area.PlayerCharacter(template);
    GameState.CharGenManager.selectedCreature.load();
    GameState.CharGenManager.selectedCreature.loadModel().then(() => {
      TextureLoader.LoadQueue().then(() => {
        GameState.CharGenManager.resetChargenProgress();
        this.selecting = false;
        this.manager.CharGenMain.childMenu = this.manager.CharGenQuickOrCustom;
        this.manager.CharGenMain.open();
      }).catch(() => { this.selecting = false; });
    }).catch(() => { this.selecting = false; });
  }

  async load3D() {
    await this.initCharacter3D(this._3D_MODEL1, 0);
    await this.initCharacter3D(this._3D_MODEL2, 1);
    await this.initCharacter3D(this._3D_MODEL3, 2);
    await this.initCharacter3D(this._3D_MODEL4, 3);
    await this.initCharacter3D(this._3D_MODEL5, 4);
    await this.initCharacter3D(this._3D_MODEL6, 5);
  }

  initCharacter3D(control: GUIControl, nth = 0) {
    return new Promise<void>( (resolve, reject) => {
      let _3dView = GameState.CharGenManager.lbl_3d_views.get(nth);
      let _3dViewModel = GameState.CharGenManager.models.get(nth);
      let creature = GameState.CharGenManager.creatures.get(nth);
      _3dView.setControl(control);
      _3dView.visible = true;
      control.setFillOpaque(false);
      control.setChromeBlending(1);

      if(_3dViewModel) _3dViewModel.removeFromParent();

      GameModels.create(GameState.CharGenManager.cgbody_light, {
        context: _3dView
      }).then((background_model: GpuOdysseyModel) => {
          GameState.CharGenManager.models.set(nth, background_model);
          _3dViewModel = background_model;
          _3dView.addModel(_3dViewModel);
          // ClassSel: AttachToObject(camerahook, behavior 0) + SetViewAngle 22.726
          // — no forced camera.z override.
          _3dView.attachCameraToHook(_3dViewModel.camerahook);
          _3dView.setViewAngle();
          creature.load();
          creature.setContext(_3dView);
          creature.loadModel().then((creature_model: GpuOdysseyModel) => {
            creature.model.position.set(0, 0, 0);
            creature.model.rotation.z = -Math.PI / 2;
            _3dView.addModel(creature.model);
            TextureLoader.LoadQueue().then(() => {
              this.manager.LoadScreen.setProgress((nth + 1) / 6 * 100);
              _3dViewModel.playAnimation(0, true);
              _3dViewModel.update(1.0);
              try {
                chargenPauseCycle(creature, 0, true);
                creature.model?.update?.(1.0);
              } catch (e) {}
              resolve();
            });
          });
      }).catch(() => resolve());
    });
  }

  /**
   * Capture base/hover sizes and per-slot layout centers from classsel.gui.
   * MODEL1/BTN_SEL1 are authored at hover size; MODEL2+/BTN_SEL2+ at base.
   */
  protected captureBaseExtents(): void {
    if (this._baseExtentsCaptured && this._modelCenters.length === 6) return;

    // Sizes already captured but centers missing (e.g. HMR after field add):
    // rebuild centers from current left/top + authored sizes. Slot 0 still
    // carries hover-authored offsets when only width/height were snapped.
    if(this._baseExtentsCaptured){
      this._modelCenters = [];
      this._btnCenters = [];
      for(let i = 0; i < 6; i++){
        const modelControl = this.getControlByName('_3D_MODEL' + (i + 1));
        const btnControl = this.getControlByName('BTN_SEL' + (i + 1));
        if(!modelControl || !btnControl) return;
        const mw = i === 0 ? this._hoverModelExtent.width : this._baseModelExtent.width;
        const mh = i === 0 ? this._hoverModelExtent.height : this._baseModelExtent.height;
        const bw = i === 0 ? this._hoverBtnExtent.width : this._baseBtnExtent.width;
        const bh = i === 0 ? this._hoverBtnExtent.height : this._baseBtnExtent.height;
        this._modelCenters.push({
          x: modelControl.extent.left + truncDiv(mw, 2),
          y: modelControl.extent.top + truncDiv(mh, 2),
        });
        this._btnCenters.push({
          x: btnControl.extent.left + truncDiv(bw, 2),
          y: btnControl.extent.top + truncDiv(bh, 2),
        });
      }
      return;
    }

    this._modelCenters = [];
    this._btnCenters = [];
    for(let i = 0; i < 6; i++){
      const modelControl = this.getControlByName('_3D_MODEL' + (i + 1));
      const btnControl = this.getControlByName('BTN_SEL' + (i + 1));
      if(!modelControl || !btnControl) return;
      this._modelCenters.push({
        x: modelControl.extent.left + truncDiv(modelControl.extent.width, 2),
        y: modelControl.extent.top + truncDiv(modelControl.extent.height, 2),
      });
      this._btnCenters.push({
        x: btnControl.extent.left + truncDiv(btnControl.extent.width, 2),
        y: btnControl.extent.top + truncDiv(btnControl.extent.height, 2),
      });
    }

    const modelHover = this.getControlByName('_3D_MODEL1');
    const btnHover = this.getControlByName('BTN_SEL1');
    this._hoverModelExtent.width = modelHover.extent.width;
    this._hoverModelExtent.height = modelHover.extent.height;
    this._hoverBtnExtent.width = btnHover.extent.width;
    this._hoverBtnExtent.height = btnHover.extent.height;

    const modelBase = this.getControlByName('_3D_MODEL2');
    const btnBase = this.getControlByName('BTN_SEL2');
    if(!modelBase || !btnBase || modelBase.extent.width <= 0 || modelBase.extent.height <= 0) return;
    this._baseModelExtent.width = modelBase.extent.width;
    this._baseModelExtent.height = modelBase.extent.height;
    this._baseBtnExtent.width = btnBase.extent.width;
    this._baseBtnExtent.height = btnBase.extent.height;
    this._baseExtentsCaptured = true;
  }

  /** Set size and re-anchor left/top on the slot's fixed layout center. */
  protected applyCenteredExtent(
    control: GUIControl,
    center: { x: number; y: number },
    width: number,
    height: number,
  ): void {
    control.extent.width = width;
    control.extent.height = height;
    control.extent.left = center.x - truncDiv(width, 2);
    control.extent.top = center.y - truncDiv(height, 2);
    control.resizeControl();
    control.recalculate();
  }

  /** Size a class's pane and button between base (0) and active (1), on the slot's center. */
  protected applyPaneGrowth(slot: number, growth: number): void {
    this._paneGrowth[slot] = growth;
    const modelControl = this.getControlByName('_3D_MODEL' + (slot + 1));
    const btnControl = this.getControlByName('BTN_SEL' + (slot + 1));
    const sized = (base: number, active: number) => base + Math.trunc((active - base) * growth);
    if(modelControl && this._modelCenters[slot]){
      this.applyCenteredExtent(
        modelControl, this._modelCenters[slot],
        sized(this._baseModelExtent.width, this._hoverModelExtent.width),
        sized(this._baseModelExtent.height, this._hoverModelExtent.height),
      );
    }
    if(btnControl && this._btnCenters[slot]){
      this.applyCenteredExtent(
        btnControl, this._btnCenters[slot],
        sized(this._baseBtnExtent.width, this._hoverBtnExtent.width),
        sized(this._baseBtnExtent.height, this._hoverBtnExtent.height),
      );
    }
  }

  /** The class last pointed at stays active when the pointer moves off it. */
  isFocusHeld(): boolean {
    return true;
  }

  private setActiveClass(slot: number): void {
    this._backActive = false;
    if(GameState.CharGenManager.hoveredClass === slot) return;
    GameState.CharGenManager.hoveredClass = slot;
    this.selectedControl = this.getControlByName('BTN_SEL' + (slot + 1));
    this.textNeedsUpdate = true;
  }

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;
    try {
      if(this.BTN_BACK?.hover) this._backActive = true;
      for (let i = 0; i < 6; i++) {
        if(this.getControlByName('BTN_SEL' + (i + 1))?.hover) this.setActiveClass(i);
      }
      for (let i = 0; i < 6; i++) {
        const modelControl = this.getControlByName('_3D_MODEL' + (i + 1));
        const _3dView = GameState.CharGenManager.lbl_3d_views.get(i);
        const creature = GameState.CharGenManager.creatures.get(i);
        if (creature) {
          chargenPauseCycle(creature, delta);
          creature.update(delta);
        }
        const step = delta / PANE_GROW_SECONDS;
        const growth = !this._backActive && GameState.CharGenManager.hoveredClass === i
          ? Math.min(1, this._paneGrowth[i] + step)
          : Math.max(0, this._paneGrowth[i] - step);
        if(growth !== this._paneGrowth[i]) this.applyPaneGrowth(i, growth);
        _3dView.setSize(modelControl.extent.width * 2, modelControl.extent.height * 2);
        _3dView.render(delta);
        modelControl.markChromeNeedsUpdate();
      }
      if (this.textNeedsUpdate) {
        this.LBL_DESC.setText(GameState.TLKManager.TLKStrings[charGenClasses()[GameState.CharGenManager.hoveredClass].strings.description].Value);
        this.LBL_CLASS.setText(GameState.TLKManager.TLKStrings[charGenClasses()[GameState.CharGenManager.hoveredClass].strings.gender].Value + ' ' + GameState.TLKManager.TLKStrings[charGenClasses()[GameState.CharGenManager.hoveredClass].strings.name].Value);
        this.textNeedsUpdate = false;
      }
    } catch (e: any) {
      console.error(e);
    }
  }

  /**
   * Snap every class pane back to layout base size (centered) and clear hover.
   * Hover anim mutates extent in place; leaving while enlarged (then
   * returning via CharGenMain.close → MenuManager.Remove → show) left
   * panes stuck at the hover size / hover-authored offset.
   */
  protected resetClassPaneExtents(): void {
    if(!this._baseExtentsCaptured){
      this.captureBaseExtents();
    }
    if(!this._baseExtentsCaptured) return;

    for(let i = 0; i < 6; i++){
      this.applyPaneGrowth(i, 0);
      const btnControl = this.getControlByName('BTN_SEL' + (i + 1));
      if(btnControl?.hover) btnControl.onHoverOut();
      const view = GameState.CharGenManager.lbl_3d_views.get(i);
      if(view){
        view.setSize(this._baseModelExtent.width * 2, this._baseModelExtent.height * 2);
      }
    }
    this.activeControls.length = 0;
  }

  hide() {
    this.resetClassPaneExtents();
    for(const creature of GameState.CharGenManager.creatures.values()){
      creature?.setContext?.(GameState);
    }
    super.hide();
  }

  show() {
    super.show();
    this.openedAt = performance.now();
    this.resetClassPaneExtents();
    // The first class starts out active, already at its full size.
    GameState.CharGenManager.hoveredClass = 0;
    this._backActive = false;
    this.textNeedsUpdate = true;
    if(this._baseExtentsCaptured) this.applyPaneGrowth(0, 1);
    this.openOnControl(this.BTN_SEL1);
  }

  triggerControllerBPress() {
    if(this.selecting || performance.now() - this.openedAt < BACK_DELAY_MS) return;
    super.triggerControllerBPress();
  }

  async Init() {
    this.manager.LoadScreen.setProgress(0);
    await this.load3D();
  }


}
