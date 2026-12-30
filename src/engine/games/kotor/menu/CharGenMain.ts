import { GameMenu, LBL_3DView } from "@engine/gui";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GUILabel } from "@engine/gui";
import { applyLevelUpTitle } from "@engine/games/kotor/menu/levelUpTitle";
import { TextureLoader } from "@engine/loaders";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { charGenClasses } from "@engine/games/CharGenClasses";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import { LevelUpManager } from "@engine/managers/LevelUpManager";
import { chargenSaves } from "@engine/rules/chargenSaves";
import { chargenPauseCycle } from "@engine/module/creature/chargenPauseCycle";
import { CharGenCustomStep } from "@engine/managers/CharGenManager";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

/** MAIN_TITLE_LBL SetStrRef */
/** "Level: " */
const TLK_LEVEL_PREFIX_TSL = 74696;

/**
 * CharGenMain class.
 *
 * — gui3D_room + charrec_light (not
 * cgbody_light), Setup3DScene camera on camerahook with AttachTranslate
 * world Z = getCameraHeight, SetViewAngle 22.726.
 *
 * Also hosts in-game level-up as (same MAINCG
 * layout) with MenuLevelUp (LEVELUPPNL) as childMenu.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenMain.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenMain extends GameMenu {

  LBL_VIT: GUILabel;
  LBL_DEF: GUILabel;
  OLD_FORT_LBL: GUILabel;
  OLD_REFL_LBL: GUILabel;
  NEW_WILL_LBL: GUILabel;
  MODEL_LBL: GUILabel;
  FORT_ARROW_LBL: GUILabel;
  WILL_ARROW_LBL: GUILabel;
  NEW_REFL_LBL: GUILabel;
  OLD_WILL_LBL: GUILabel;
  NEW_FORT_LBL: GUILabel;
  LBL_FORTITUDE: GUILabel;
  PORTRAIT_LBL: GUILabel;
  MAIN_TITLE_LBL: GUILabel;
  STR_LBL: GUILabel;
  LBL_NAME: GUILabel;
  DEX_LBL: GUILabel;
  CON_LBL: GUILabel;
  INT_LBL: GUILabel;
  WIS_LBL: GUILabel;
  CHA_LBL: GUILabel;
  STR_AB_LBL: GUILabel;
  DEX_AB_LBL: GUILabel;
  CON_AB_LBL: GUILabel;
  INT_AB_LBL: GUILabel;
  WIS_AB_LBL: GUILabel;
  CHA_AB_LBL: GUILabel;
  OLD_VIT_LBL: GUILabel;
  OLD_DEF_LBL: GUILabel;
  NEW_VIT_LBL: GUILabel;
  NEW_DEF_LBL: GUILabel;
  OLD_LBL: GUILabel;
  NEW_LBL: GUILabel;
  VIT_ARROW_LBL: GUILabel;
  DEF_ARROW_LBL: GUILabel;
  LBL_WILL: GUILabel;
  LBL_REFLEX: GUILabel;
  LBL_BEVEL_L: GUILabel;
  LBL_BEVEL_R: GUILabel;
  LBL_BEVEL_M: GUILabel;
  REFL_ARROW_LBL: GUILabel;
  LBL_LEVEL_VAL: GUILabel;
  LBL_LEVEL: GUILabel;
  LBL_CLASS: GUILabel;
  _3dView: LBL_3DView;
  _3dViewModel: GpuOdysseyModel;

  /** True while hosting in-game level-up (GUI). */
  levelUpMode: boolean = false;
  /** Portrait clone for level-up — never the live party model (uses a copy). */
  portraitModel: GpuOdysseyModel;
  portraitGen: number = 0;

  constructor(){
    super();
    this.gui_resref = 'maincg';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {

      this._3dView = new LBL_3DView();
      this._3dView.visible = true;
      this._3dView.setControl(this.MODEL_LBL);
      this._3dView.setViewAngle();
      this.MODEL_LBL.setFillOpaque(false);
      this.MODEL_LBL.setChromeBlending(1);

      void this.Init3D().then(() => resolve()).catch((e) => {
        console.error('CharGenMain.Init3D', e);
        resolve();
      });
    });
  }

  /**
   * MAINCG / LevelUpCharGen uses charrec_light. Chargen Init loads it;
   * in-game level-up (EnsureLevelUpMenus) must load it lazily.
   */
  async Init3D() {
    const CG = GameState.CharGenManager;
    if(!CG.charrec_light){
      try{ await CG.LoadCharRecLight?.(); }catch(e){ console.error(e); }
    }
    if(!CG.cgbody_light){
      try{ await CG.LoadCGBodyLight?.(); }catch(e){ console.error(e); }
    }
    const lightMdl = CG.charrec_light ?? CG.cgbody_light;
    if(!lightMdl){
      console.error('CharGenMain.Init3D: missing charrec_light / cgbody_light');
      return;
    }
    await new Promise<void>((resolve) => {
      GameModels.create(lightMdl, {
        context: this._3dView
      }).then((model: GpuOdysseyModel) => {
          if(!model){
            resolve();
            return;
          }
          this._3dViewModel = model;
          this._3dView.addModel(this._3dViewModel);
          this.updateCamera();
          // Setup3DScene plays alignment anim on charrec_light; chargen starts neutral.
          this._3dViewModel.playAnimation?.('align10', true);
          this._3dViewModel.update?.(1.0);
          resolve();
      }).catch(() => resolve());
    });
  }

  /**
   * Setup3DScene AttachTranslate
   * camerahook pose + world-space (0, 0, getCameraHeight).
   */
  updateCamera() {
    if(!this._3dViewModel?.camerahook) return;
    const creature = this.getDisplayCreature();
    const headHeight = creature?.getCameraHeight?.() ?? 1.5;
    this._3dView.attachCameraToHook(
      this._3dViewModel.camerahook,
      { x: 0, y: 0, z: headHeight },
      true,
    );
  }

  getDisplayCreature(): Creature | undefined {
    if(this.levelUpMode){
      return LevelUpManager.creature ?? undefined;
    }
    return GameState.CharGenManager.selectedCreature;
  }

  /**
   * ShowLevelUpGUI
   * opens MAINCG with LEVELUPPNL attached (our childMenu).
   */
  openForLevelUp(creature: Creature) {
    if(!creature) return;
    this.levelUpMode = true;
    this.childMenu = this.manager.MenuLevelUp;
    this.open();
  }

  /** Exit level-up host and clear child panel (CancelLevelUp pops both modals). */
  closeLevelUp() {
    this.clearLevelUpPortrait();
    this.levelUpMode = false;
    this.childMenu = undefined;
    this.close();
  }

  clearLevelUpPortrait() {
    this.portraitGen++;
    if(this.portraitModel){
      try{ this.portraitModel.removeFromParent(); }catch(e){}
      try{ this.portraitModel.dispose?.(); }catch(e){}
      this.portraitModel = undefined;
    }
  }

  /** The new character in the view. */
  private shownModel?: GpuOdysseyModel;

  /**
   * Build a disposable appearance clone for level-up 3D (SetAppearance on
   * a dedicated — never reparent the live party model).
   */
  attachLevelUpPortrait(source: Creature) {
    if(!source || !this._3dView) return;
    this.clearLevelUpPortrait();
    const gen = this.portraitGen;

    const clone = new GameState.Module.Area.Creature();
    clone.setAppearance(source.appearance);
    clone.goodEvil = source.goodEvil | 0;
    clone.setContext(this._3dView);
    if(source.equipment?.ARMOR){
      clone.equipment.ARMOR = new GameState.Module.Area.Item(source.equipment.ARMOR.template);
    }
    void clone.loadModel().then((model: GpuOdysseyModel) => {
      if(gen !== this.portraitGen || !this.levelUpMode){
        try{ model?.dispose?.(); }catch(e){}
        return;
      }
      model.position.set(0, 0, 0);
      model.rotation.set(0, 0, -Math.PI / 2);
      this.portraitModel = model;
      this._3dView.addModel(model);
      this.updateCamera();
      TextureLoader.LoadQueue();
    });
  }

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;
    try {
      let modelControl = this.MODEL_LBL;
      if(this.levelUpMode){
        this.portraitModel?.update?.(delta);
      }else{
        const creature = this.getDisplayCreature();
        if(creature) chargenPauseCycle(creature, delta);
        creature?.update?.(delta);
      }
      this._3dView.render(delta);
      modelControl.markChromeNeedsUpdate();
    } catch (e: any) {
      console.error(e);
    }
  }

  hide() {
    if(this.levelUpMode){
      this.clearLevelUpPortrait();
    }else{
      const creature = this.getDisplayCreature();
      creature?.setContext?.(GameState);
    }
    super.hide();
  }

  /** The before/after save, vitality and defense labels are in the layout but never used. */
  private hideUnusedLabels() {
    for(const lbl of [
      this.OLD_FORT_LBL, this.OLD_REFL_LBL, this.OLD_WILL_LBL, this.OLD_VIT_LBL, this.OLD_DEF_LBL,
      this.FORT_ARROW_LBL, this.REFL_ARROW_LBL, this.WILL_ARROW_LBL, this.VIT_ARROW_LBL, this.DEF_ARROW_LBL,
    ]){
      lbl?.hide();
    }
  }

  show() {
    super.show();
    // A character built anew has the view to themselves.
    if(LevelUpManager.rebuild && this.shownModel) this._3dView.removeModel(this.shownModel);
    applyLevelUpTitle(this.MAIN_TITLE_LBL, this.levelUpMode);
    this.hideUnusedLabels();
    if(this.levelUpMode){
      this.LBL_LEVEL?.show();
      this.LBL_LEVEL_VAL?.show();
      this.OLD_LBL?.hide();
      this.NEW_LBL?.hide();
      this.attachLevelUpPortrait(this.getDisplayCreature());
      this.updateCamera();
      this.updateAttributes();
      return;
    }

    this.LBL_LEVEL?.hide();
    this.LBL_LEVEL_VAL?.hide();
    this.OLD_LBL?.hide();
    this.NEW_LBL?.hide();
    const creature = this.getDisplayCreature();
    if(!creature?.model){
      this.updateAttributes();
      return;
    }
    try {
      creature.model.removeFromParent();
    } catch (e: any) {
    }
    creature.setContext(this._3dView);
    this._3dView.addModel(creature.model);
    this.shownModel = creature.model;
    creature.model.rotation.z = -Math.PI / 2;
    this.updateCamera();
    this.updateAttributes();
  }

  private updateNumbers(creature: Creature) {
    this.STR_AB_LBL?.setText(String(creature.str | 0));
    this.DEX_AB_LBL?.setText(String(creature.dex | 0));
    this.CON_AB_LBL?.setText(String(creature.con | 0));
    this.INT_AB_LBL?.setText(String(creature.int | 0));
    this.WIS_AB_LBL?.setText(String(creature.wis | 0));
    this.CHA_AB_LBL?.setText(String(creature.cha | 0));

    this.LBL_VIT?.setText(String(creature.getMaxHP()));
    this.LBL_DEF?.setText(String(creature.getDisplayedAC?.() ?? 10));

    const { fort, refl, will } = chargenSaves(creature);
    this.NEW_FORT_LBL?.setText(String(fort));
    this.NEW_REFL_LBL?.setText(String(refl));
    this.NEW_WILL_LBL?.setText(String(will));
  }

  /** A new character has no numbers to show until its abilities are settled. */
  private abilitiesSettled(): boolean {
    if(this.levelUpMode) return true;
    if(!this.childMenu) return false;
    if(this.childMenu === this.manager.CharGenQuickPanel) return true;
    return this.childMenu === this.manager.CharGenCustomPanel &&
      GameState.CharGenManager.customStep > CharGenCustomStep.ABILITIES;
  }

  private clearNumbers() {
    for(const label of [
      this.STR_AB_LBL, this.DEX_AB_LBL, this.CON_AB_LBL, this.INT_AB_LBL, this.WIS_AB_LBL, this.CHA_AB_LBL,
      this.LBL_VIT, this.LBL_DEF, this.NEW_FORT_LBL, this.NEW_REFL_LBL, this.NEW_WILL_LBL,
    ]){
      label?.setText('');
    }
  }

  updateAttributes() {
    const creature = this.getDisplayCreature();
    if(!creature) return;

    // While levelling up the numbers are those of the new level.
    if(this.levelUpMode) LevelUpManager.withDraftApplied(creature, () => this.updateNumbers(creature));
    else if(this.abilitiesSettled()) this.updateNumbers(creature);
    else this.clearNumbers();

    // A new character's random name stays hidden until the name step is done.
    const named = this.levelUpMode || GameState.CharGenManager.nameChosen;
    this.LBL_NAME?.setText(named ? creature.getName() || '' : '');

    if(this.levelUpMode){
      const draft = LevelUpManager.draft;
      const cls = (draft
        ? creature.classes?.find((c) => c.id === draft.classId)
        : undefined) ?? creature.classes?.[creature.classes.length - 1];
      this.LBL_CLASS?.setText(cls?.getName?.() || '');
      // The character's level, whatever class it is taken in.
      const levelVal = draft?.newTotalLevel ?? (creature.getTotalClassLevel() + 1);
      const prefix = GameState.GameKey === GameEngineType.TSL
        ? GameState.TLKManager.GetStringById(TLK_LEVEL_PREFIX_TSL)?.Value ?? '' : '';
      this.LBL_LEVEL_VAL?.setText(prefix + levelVal);
    }else{
      this.LBL_CLASS?.setText(
        GameState.TLKManager.TLKStrings[charGenClasses()[GameState.CharGenManager.selectedClass].strings.name].Value
      );
    }

    const portraitResRef = creature.getPortraitResRef?.();
    if(portraitResRef && this.PORTRAIT_LBL){
      this.PORTRAIT_LBL.show();
      if(this.PORTRAIT_LBL.getFillTextureName() != portraitResRef){
        void this.PORTRAIT_LBL.setFillTextureName(portraitResRef);
      }
    }
  }

}
