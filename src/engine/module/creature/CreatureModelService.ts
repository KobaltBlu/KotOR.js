import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { MDLLoader, TextureLoader } from '@engine/loaders';
import type { Item } from '@engine/module/Item';
import { OdysseyModel } from '@engine/odyssey';
import { GameModels } from '@engine/render/gpu/GameModels';
import {
  APPEARANCE_EVIL_BODY_ALIGN_MAX,
  SWCreatureAppearance,
} from '@engine/rules/SWCreatureAppearance';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import { GameObject } from '@engine/module/game-object/GameObject';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** The saved head number that means a creature wears its own head. */
const NO_COPIED_HEAD = 0xFF;

export class CreatureModelService {
  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /** Effect models taken off the old body, to hang on the new one. */
  private effectModels: GpuOdysseyModel[] = [];

  private takeEffectModels(){
    const body = this.host.model;
    if(!(body instanceof GpuOdysseyModel)) return;
    for(const model of [...body.riders, ...body.attachments]){
      if(!model.userData?.remount) continue;
      model.unmount();
      model.removeFromParent();
      this.effectModels.push(model);
    }
  }

  private returnEffectModels(){
    for(const model of this.effectModels.splice(0)){
      // Its effect may have ended while the body was loading.
      const remount = model.userData.remount;
      if(remount && !remount()) model.dispose();
    }
  }

  async loadModel (): Promise<GpuOdysseyModel> {
    const generation = ++this.host.modelLoadGeneration;
    this.host.isReady = false;
    // Hide while rebuilding so bind/rest pose cannot flash if the container
    // is already in the scene (player path, equip / appearance reload).
    if(this.host.model instanceof GpuOdysseyModel){
      this.host.model.visible = false;
    }
    await this.host.loadEquipmentModels();
    if(generation !== this.host.modelLoadGeneration){
      return this.host.model;
    }
    await this.host.loadBody(generation);
    if(generation !== this.host.modelLoadGeneration){
      return this.host.model;
    }
    if(this.host.model instanceof GpuOdysseyModel){
      this.host.model.visible = false;
    }
    await this.host.loadHead(generation);
    if(generation !== this.host.modelLoadGeneration){
      return this.host.model;
    }
    this.returnEffectModels();
    this.host.isReady = true;
    this.host.settleWalkableAttachment();
    this.host.primeAnimationPose();
    this.host.update(0.0000000000000000000001);
    // updateModelVisibility is Mode-gated (INGAME); force visible after prime so a
    // stale room from the prior module cannot leave the mesh hidden under LOADING.
    if(this.host.model instanceof GpuOdysseyModel && this.host.enableRendering){
      this.host.model.visible = true;
    }
    return this.host.model;
  }

  private detachEquippedModelsFromBody(){
    const body = this.host.model;
    for(const item of [this.host.equipment.RIGHTHAND, this.host.equipment.LEFTHAND, this.host.equipment.HEAD]){
      try{
        const model = item?.model;
        if(!model) continue;
        if(body instanceof GpuOdysseyModel) body.detachFromHook(model);
        else model.removeFromParent();
      }catch(e){}
    }
    try{
      if(this.host.head?.parent) this.host.head.parent.remove(this.host.head);
    }catch(e){}
  }


  async loadBody(generation?: number) {
    let appearance = this.host.creatureAppearance;
    let bodyVariation: string = this.host.equipment.ARMOR?.getBodyVariation() || '';
    let textureVariation: number = this.host.equipment.ARMOR?.getTextureVariation() || 1;
    const hasBodyVariation = !!(bodyVariation && bodyVariation.length);
    const maxBodyIndex = SWCreatureAppearance.maxBodyVariationIndex(
      GameState.GameKey === GameEngineType.TSL
    );
    const bodyInfo = appearance.getBodyModelInfo(
      bodyVariation,
      textureVariation,
      maxBodyIndex,
      this.host.getGoodEvil(),
      hasBodyVariation,
    );
    const bodyModel = bodyInfo.model;
    const bodyTexture = await SWCreatureAppearance.resolveBodyTexture(
      bodyInfo,
      async (resRef) => !!(await TextureLoader.Load(resRef)),
    );
    this.host.bodyModel = bodyModel;
    this.host.bodyTexture = bodyTexture;

    if(!this.host.bodyModel || this.host.bodyModel.length === 0){
      if(generation !== undefined && generation !== this.host.modelLoadGeneration){
        return this.host.model;
      }
      this.detachEquippedModelsFromBody();
      if(this.host.model){
        this.takeEffectModels();
        this.host.model.removeFromParent();
        try{ this.host.model.dispose(); }catch(e){}
      }
      this.host.model = GameModels.empty();
      return this.host.model;
    }
    
    try{
      const mdl = await MDLLoader.loader.load(this.host.bodyModel);
      const model = await GameModels.create(mdl, {
        castShadow: true,
        textureVar: this.host.bodyTexture,
        hologram: !!this.host.isHologram,
        envMapOverride: appearance.envmap,
        context: this.host.context,
      });

      if(generation !== undefined && generation !== this.host.modelLoadGeneration){
        try{ model.dispose(); }catch(e){}
        return this.host.model;
      }

      this.detachEquippedModelsFromBody();
      if(this.host.model){
        this.takeEffectModels();
        this.host.model.removeFromParent();
        try{ this.host.model.dispose(); }catch(e){}
      }
      
      model.addEventListener('playEvent' as any, this.host.playEvent.bind(this.host));

      this.host.model = model;
      this.host.model.userData.gameObject = this.host;
      this.host.container.add(this.host.model);
      this.host.markCollisionBoundsDirty('model');
      this.host.computeBoundingBox();

      for(const [hook, item] of [['lhand', this.host.equipment.LEFTHAND], ['rhand', this.host.equipment.RIGHTHAND]] as const){
        try{
          if(item?.model instanceof GpuOdysseyModel){
            this.host.equipmentService.attachWeapon(hook, item.model);
          }
        }catch(e){
          console.error('Creature.LoadBody', e);
        }
      }
      if(this.host.dialogHiddenItems || this.host.animationHideEquippedItemsActive){
        this.host.equipmentService.applyDialogItemVisibility();
      }

      this.host.model.disableMatrixUpdate();
      const sizeCat = appearance.sizecategory ?? 3;
      void this.host.applyShadowBlob(GameObject.shadowBlobResRefFromSizeCategory(sizeCat));
      return this.host.model;
    }catch(e){
      console.error(e);
      this.host.model = GameModels.empty();
      return this.host.model;
    }
  }

  resolveAppearanceHeadId(): number {
    const appearance = this.host.creatureAppearance;
    if(!appearance) return -1;
    if(this.host.duplicatingHead >= 0 && this.host.duplicatingHead < NO_COPIED_HEAD){
      return this.host.duplicatingHead;
    }
    return this.host.useBackupHead ? appearance.backuphead : appearance.normalhead;
  }

  /** Wear another creature's head on this body. The body and everything else stay as they are. */
  copyHeadFrom(source: Creature): void {
    const appearance = source.creatureAppearance;
    if(!appearance) return;
    const head = source.useBackupHead ? appearance.backuphead : appearance.normalhead;
    const copied = head & 0xFF;
    if(copied === this.host.duplicatingHead) return;
    this.host.duplicatingHead = copied;
    if(this.host.model) void this.host.loadModel();
  }

  playAppearanceDeathVFX(){
    const appearance = this.host.creatureAppearance;
    const vfxId = appearance?.deathvfx;
    if(!(typeof vfxId === 'number' && vfxId >= 0)) return;

    const vfx = new GameState.GameEffectFactory.EffectVisualEffect();
    vfx.setInt(0, vfxId);
    vfx.setDurationType(GameEffectDurationType.INSTANT);
    vfx.setCreator(this.host);
    const nodeName = (appearance.deathvfxnode || 'impact').replace(/\0[\s\S]*$/g, '').trim();
    if(nodeName){
      vfx.setString(0, nodeName);
    }
    this.host.addEffect(vfx);
  }

  async loadHead(generation?: number): Promise<GpuOdysseyModel> {
    let appearance = this.host.creatureAppearance;
    let headId = this.host.resolveAppearanceHeadId();
    this.host.headModel = undefined;
    this.host.headTexture = undefined;
    if(!( headId >= 0 && appearance.modeltype == 'B' )){
      return;
    }

    const headDetails = this.runtime.getSWRuleSet?.().heads[headId];
    if(!headDetails){
      return;
    }

    const headTexture = headDetails.getTextureGoodEvil(this.host.getGoodEvil());
    this.host.headModel = headDetails.head;
    this.host.headTexture = headTexture;
    const mdl = await MDLLoader.loader.load(this.host.headModel);
 
    const head = await GameModels.create(mdl, {
      context: this.host.context,
      castShadow: true,
      hologram: !!this.host.isHologram,
      textureVar: headTexture,
      envMapOverride: appearance.envmap,
    });

    try
    {
      if(generation !== undefined && generation !== this.host.modelLoadGeneration){
        try{ head.dispose(); }catch(e){}
        return this.host.head;
      }

      try{
        const helm = this.host.equipment.HEAD?.model;
        if(helm) this.host.model.detachFromHook(helm);
      }catch(e){}

      if(this.host.head instanceof GpuOdysseyModel){
        try{ this.host.head.parent?.remove(this.host.head); }catch(e){}
        try{ this.host.head.dispose(); }catch(e){}
      }

      this.host.head = head;
      this.host.head.userData.gameObject = this.host;
      this.host.model.attachHead(head);

      try{
        if(this.host.equipment.HEAD?.model instanceof GpuOdysseyModel && !this.host.equipmentService.hidesHeadgear()){
          this.host.model.attachToHook('gogglehook', this.host.equipment.HEAD.model, head);
        }
        if(this.host.dialogHiddenItems?.head){
          this.host.equipmentService.applyDialogItemVisibility();
        }
      }catch(e){
        console.error('Creature', e);
      }

      
      this.host.head.disableMatrixUpdate();
      return this.host.head;
    }
    catch(e)
    {
      console.error(e);
    }
  }

  setAppearance(appearance: number){
    this.host.appearance = appearance;
    this.host.creatureAppearance = GameState.AppearanceManager.GetCreatureAppearanceById(this.host.appearance);
    if(!this.host.creatureAppearance) return;

    this.host.headTrackingEnabled = this.host.creatureAppearance.headtrack !== 0;
    this.host.headMaxHorizontalAngle = (this.host.creatureAppearance.head_arc_h * Math.PI) / 180;
    this.host.headMaxVerticalAngle = (this.host.creatureAppearance.head_arc_v * Math.PI) / 180;
  }

  async loadEquipmentModels(): Promise<void> {
    const array =  Object.keys(this.host.equipment);
    for(let i = 0; i < array.length; i++){
      const slot_key = array[i];
      let slot: Item = (this.host.equipment as any)[slot_key];
      if(!slot){
        continue;
      }
      const model = await slot.loadModel();
      if(slot_key == 'RIGHTHAND' || slot_key == 'LEFTHAND'){
        model.playAnimation('off', true);
      }
    }
  }
}
