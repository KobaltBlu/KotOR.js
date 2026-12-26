import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameState } from "@engine/runtime/GameState";
import { MDLLoader } from "@engine/loaders";
// import { TwoDAManager } from "@engine/managers";
import type { Creature } from "@engine/module/creature/Creature";
import { OdysseyModel } from "@engine/odyssey";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { BitWise } from "@core/utility/BitWise";
import { Utility } from "@core/utility/Utility";
import { Quaternion, Vector3 } from "@math";
import { GameEffect } from "@engine/effects/GameEffect";
import {
  MOTION_BLUR_PROGFX_ENABLE,
  isMotionBlurProgFX,
} from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { MotionBlurController } from '@engine/render/MotionBlurController';

/** Hard-coded visual: draw the object as a screen distortion. */
const PROGFX_DISTORTION = 1800;

/** Hard-coded visuals that show a model: a Force power that fizzled or was resisted. */
const PROGFX_MODELS: Readonly<Record<number, { model: string; node: string }>> = {
  1200: { model: 'v_fizzle_imp', node: 'headconjure' },
  1201: { model: 'v_fizzle_imp', node: 'handconjure' },
  1202: { model: 'v_fresist_imp', node: 'impact' },
};
const PROGFX_FIZZLE = 1201;
const PROGFX_RESISTED = 1202;

/** How long a finished one-shot model stays, so its last particles can fade. */
const FADE_MS = 3000;
/** How long a one-shot model without an impact animation is shown before it fades. */
const NO_IMPACT_MS = 1000;

type ImpactKey = 'impact_model' | 'impact_root_model' | 'impact_head_model';
const IMPACT_KEYS: readonly ImpactKey[] = ['impact_model', 'impact_root_model', 'impact_head_model'];

/** Where a model is in its life; `left` is unset while it loops until the effect ends. */
interface ImpactClock {
  phase: 'impact' | 'duration' | 'fade';
  left?: number;
}

const _facing = new Quaternion();
const _hostFacing = new Quaternion();
const _up = new Vector3(0, 0, 1);

/**
 * EffectVisualEffect class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectVisualEffect.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectVisualEffect extends GameEffect {
  visualEffect: any;
  model: GpuOdysseyModel;
  impact_model: GpuOdysseyModel;
  impact_root_model: GpuOdysseyModel;
  impact_head_model: GpuOdysseyModel;
  /** The fizzle or resist model of progfx_impact. */
  private progfx_model: GpuOdysseyModel | undefined;
  private readonly impactClocks: Partial<Record<ImpactKey, ImpactClock>> = {};
  /** Set in onRemove — async MDL loads must not attach after dispose. */
  private disposed: boolean = false;
  /** In-flight impact/root/head/progFX model loads. */
  private pendingImpactLoads: number = 0;
  /** ApplyBumpedOutShell — shell lives on creature model, not this.model. */
  private bumpedOutShell: boolean = false;
  /**
   * impact-phase hardcoded VFX timer.
   * Default 1000ms in — then RemoveBumpedOutShell for type_fd 'F'.
   * Undefined = inactive; <0 = already fired.
   */
  private impactProgFXTimerMs: number | undefined = undefined;
  /** ApplyMotionBlur — this effect holds a motionBlurVFXCount ref. */
  private motionBlurActive: boolean = false;
  /** ApplyDistortion — this effect turned its object's distortion on. */
  private distortionActive: boolean = false;

  constructor(){
    super();
    this.type = GameEffectType.EffectVisualEffect;

    //intList[0] : VisualEffect.2da Id

  }

  initialize(){
    super.initialize();

    const visualeffects2DA = GameState.TwoDAManager.datatables.get('visualeffects');
    if(visualeffects2DA){
      this.visualEffect = visualeffects2DA.getByID(this.getInt(0));
    }

    return this;
  }

  update(delta = 0){
    super.update(delta);

    if(this.disposed){
      return;
    }

    if(this.durationEnded && this.getDurationType() == GameEffectDurationType.TEMPORARY){
      return;
    }

    // Update — impact progFX expires after ~1s
    if(this.impactProgFXTimerMs != null && this.impactProgFXTimerMs >= 0){
      this.impactProgFXTimerMs -= 1000 * delta;
      if(this.impactProgFXTimerMs <= 0){
        this.impactProgFXTimerMs = -1;
        this.removeBumpedOutShell();
        this.disposeProgFXModel();
        this.tryFinishFireAndForget();
        if(this.disposed) return;
      }
    }
    if(this.progfx_model){
      this.faceResistedPower();
      this.progfx_model.update(delta);
    }

    for(const key of IMPACT_KEYS){
      this.updateImpactModel(key, delta);
      if(this.disposed) return;
    }

    if(this.model){

      this.model.animationManager.currentAnimation = undefined;

      if(this.object.model && this.model){
        // Copy this tick's pose, not the last drawn frame's.
        this.object.model.flushPose?.();
        const vfxMgr = this.model.animationManager;
        for(let node of this.object.model.nodes){
          let c_node = this.model.nodes.get(node[0]);
          if(!c_node) continue;
          c_node.position.copy(node[1].position);
          c_node.quaternion.copy(node[1].quaternion);
          c_node.scale.copy(node[1].scale);
          if(vfxMgr){
            vfxMgr.markNodeTransformDirty(c_node);
          }else{
            c_node.updateMatrix();
            c_node.matrixWorldNeedsUpdate = true;
          }
        }
        this.model.posedThisFrame = true;
      }

      // Facing lives on the object container (rotation.z), not model.rotation.
      this.model.position.copy(this.object.position);
      this.model.rotation.copy(this.object.rotation);
      this.model.quaternion.copy(this.object.quaternion);

      this.model.update(delta);

    }

  }

  /**
   * A model plays its impact animation once. One that lasts then loops
   * "duration" until the effect ends; a one-shot fades and goes.
   */
  private updateImpactModel(key: ImpactKey, delta: number){
    const model = this[key];
    if(!model) return;
    let clock = this.impactClocks[key];
    if(!clock){
      const impact = model.playAnimation('impact');
      if(!impact && !this.isOneShot()){
        model.playAnimation('duration', true);
        clock = { phase: 'duration' };
      }else{
        clock = { phase: 'impact', left: impact ? impact.length * 1000 : NO_IMPACT_MS };
      }
      this.impactClocks[key] = clock;
    }else if(clock.left != undefined){
      clock.left -= 1000 * delta;
      if(clock.left <= 0){
        if(clock.phase == 'fade'){
          this.disposeImpactModel(key);
          this.tryFinishFireAndForget();
          return;
        }
        if(this.isOneShot()){
          clock.phase = 'fade';
          clock.left += FADE_MS;
        }else{
          model.playAnimation('duration', true);
          clock.phase = 'duration';
          clock.left = undefined;
        }
      }
    }
    model.update(delta);
  }

  private disposeImpactModel(key: ImpactKey){
    const model = this[key];
    if(model instanceof GpuOdysseyModel){
      try{ model.dispose(); }catch(_e){ /* ignore */ }
    }
    this[key] = undefined;
  }

  /**
   * Plays its impact once and goes: a fire-and-forget row, or any row applied
   * as an instant effect (both games only loop a visual that has a duration).
   */
  isOneShot(){
    if(this.visualEffect?.type_fd == 'F') return true;
    if(this.visualEffect?.type_fd == 'B') return false;
    return this.getDurationType() == GameEffectDurationType.INSTANT;
  }

  /** One-shot: remove effect once all impact models / impact progFX finish. */
  private tryFinishFireAndForget(){
    if(this.disposed) return;
    if(!this.isOneShot()) return;
    if(this.pendingImpactLoads > 0) return;
    if(this.impactProgFXTimerMs != null && this.impactProgFXTimerMs >= 0) return;
    if(this.impact_model || this.impact_root_model || this.impact_head_model || this.progfx_model || this.model) return;
    if(this.object && this.object.effects?.includes(this)){
      this.object.removeEffect(this);
    }else{
      // Nothing to show while still applying: never join the effect list.
      this.discardAfterApply = true;
      this.onRemove();
    }
  }

  private beginImpactLoad(){
    this.pendingImpactLoads++;
  }

  private endImpactLoad(){
    this.pendingImpactLoads = Math.max(0, this.pendingImpactLoads - 1);
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    if(!this.visualEffect){
      this.applied = true;
      return;
    }

    this.shakeCamera();

    if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature)){

      const oneShot = this.isOneShot();
      //FireAndForget
      if(oneShot){
        //Handle progfx_Impact
        this.progFX_Impact();
      }

      this.impact();

      //Duration
      if(!oneShot && this.visualEffect.type_fd == 'D'){
        //Handle progfx_Duration
        this.progFX_Duration();
      }

      //Beam
      if(this.visualEffect.type_fd == 'B'){
      }

      // F-type with no impact models / only progFX: finish once impact timer clears.
      this.tryFinishFireAndForget();

    }else if(typeof this.object != 'undefined'){
      this.impact();
      this.tryFinishFireAndForget();
    }

    this.applied = true;
  }

  getImpactRootModel(){
    if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature)){
      const creature = this.object as Creature;
      switch(creature.getAppearance().sizecategory){
        case 1: //TINY
          return this.visualEffect.imp_root_s_node;
        case 2: //SMALL
          return this.visualEffect.imp_root_s_node;
        case 3: //MEDIUM
          return this.visualEffect.imp_root_m_node;
        case 4: //LARGE
          return this.visualEffect.imp_root_l_node;
        case 5: //HUGE
          return this.visualEffect.imp_root_h_node;
      }
      return '****';
    }else{
      return this.visualEffect.imp_root_m_node;
    }
  }

  impact(){
    if(this.visualEffect.imp_impact_node != '****'){
      this.beginImpactLoad();
      MDLLoader.loader.load(this.visualEffect.imp_impact_node)
      .then(
        (mdl: OdysseyModel) => {
          if(this.disposed){
            this.endImpactLoad();
            return;
          }
          GameModels.create(mdl, {
            animatedByOwner: true,
            context: this.object.context
          }).then(
            (model: GpuOdysseyModel) => {
              this.endImpactLoad();
              if(this.disposed){
                model.dispose();
                return;
              }
              this.impact_model = model;
              if(this.object.model){
                const attachNodeName = (this.getString(0) || 'impact').toLowerCase();
                this.mountOn(model, this.object.model.hasNode?.(attachNodeName) ? attachNodeName : 'impact');
              }else{
                this.impact_model.dispose();
                this.impact_model = undefined;
              }
            }
          ).catch(() => { this.endImpactLoad(); });
        }
      ).catch(() => { this.endImpactLoad(); });
    }

    this.impactRoot();
    this.impactHead();

    if(this.visualEffect.soundimpact != '***'){
      if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature) || this.object?.audioEmitter instanceof AudioEmitter){
        this.object.audioEmitter.playSound(this.visualEffect.soundimpact);
      }
    }
  }

  impactRoot(){
    if(this.getImpactRootModel() != '****'){
      this.beginImpactLoad();
      MDLLoader.loader.load(this.getImpactRootModel())
      .then((mdl: OdysseyModel) => {
        if(this.disposed){
          this.endImpactLoad();
          return;
        }
        GameModels.create(mdl, {
            animatedByOwner: true,
          context: this.object.context,
        }).then((model: GpuOdysseyModel) => {
          this.endImpactLoad();
          if(this.disposed){
            model.dispose();
            return;
          }
          this.impact_root_model = model;
          if(this.object.model){
            this.mountOn(model, '');
          }else{
            this.impact_root_model.dispose();
            this.impact_root_model = undefined;
          }
        }).catch(() => { this.endImpactLoad(); });
      }).catch(() => { this.endImpactLoad(); });
    }
  }

  impactHead(){
    if(this.visualEffect.imp_headcon_node != '****'){
      this.beginImpactLoad();
      MDLLoader.loader.load(this.visualEffect.imp_headcon_node).then(
        (mdl: OdysseyModel) => {
          if(this.disposed){
            this.endImpactLoad();
            return;
          }
          GameModels.create(mdl, {
            animatedByOwner: true,
            context: this.object.context,
          }).then((model: GpuOdysseyModel) => {
            this.endImpactLoad();
            if(this.disposed){
              model.dispose();
              return;
            }
            this.impact_head_model = model;
            const host = this.object.model;
            const hook = host?.hasNode?.('headconjure') ? 'headconjure' : host?.hasNode?.('headhook') ? 'headhook' : '';
            if(hook){
              this.mountOn(model, hook);
            }else{
              this.impact_head_model.dispose();
              this.impact_head_model = undefined;
            }
          }).catch(() => { this.endImpactLoad(); });
        }
      ).catch(() => { this.endImpactLoad(); });
    }
  }

  /**
   * Hang an impact model on a node of the object's model (its root for '' or
   * a node it lacks). It rides there and this effect animates it; a location
   * effect's placeholder simply holds it.
   */
  private mountOn(model: GpuOdysseyModel, node: string){
    const host = this.object.model;
    if(host instanceof GpuOdysseyModel){
      host.mount(node, model);
    }else{
      (host as unknown as { add(child: GpuOdysseyModel): void }).add(model);
    }
  }

  getProgFXTexture(progFX = 1400){
    let fxNumber = progFX - 1400;
    switch(fxNumber){
      case 26:
        return 'fx_tex_stealth';
      default:
        //Skips 13 for some reason
        if(fxNumber >= 13)
          fxNumber += 1;

        return 'fx_tex_' + Utility.PadInt(fxNumber, 2);
    }
  }

  /**
   * ApplyBumpedOutShell / EnableBumpedOutShell.
   * ProgFX 1400–1499 attaches a normal-offset shell to the target creature (and head
   * item) so it inherits transform + skinning — not a separate scene-rooted model.
   */
  private applyBumpedOutShell(progFX: number | string){
    if(progFX == '****' || progFX == null)
      return;
    const id = Number(progFX);
    if(!(id > 1400 && id < 1500))
      return;
    if(!BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature))
      return;

    const creature = this.object as Creature;
    const fx_tex = this.getProgFXTexture(id);
    creature.forceShieldTexture = fx_tex;
    // The WebGPU view draws the shell from forceShieldTexture.
    this.bumpedOutShell = true;
  }

  /** RemoveBumpedOutShell */
  private removeBumpedOutShell(){
    if(!this.bumpedOutShell) return;
    this.bumpedOutShell = false;
    if(!BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature))
      return;
    const creature = this.object as Creature;
    creature.forceShieldTexture = '';
  }

  /** The row's own camera shake, felt wherever the effect is. */
  private shakeCamera(){
    if(Number(this.visualEffect.shaketype) !== 2) return;
    GameState.CameraShakeManager?.shake(
      Number(this.visualEffect.shakedelay) || 0,
      Number(this.visualEffect.shakeduration) || 0
    );
  }

  /** Show the model of a fizzled or resisted power on the creature. */
  private loadProgFXModel(progFX: number){
    const visual = PROGFX_MODELS[progFX];
    if(!visual) return;
    this.beginImpactLoad();
    MDLLoader.loader.load(visual.model)
    .then((mdl: OdysseyModel) => GameModels.create(mdl, { animatedByOwner: true, context: this.object.context }))
    .then((model: GpuOdysseyModel) => {
      this.endImpactLoad();
      if(this.disposed || !this.object?.model){
        model.dispose();
        this.tryFinishFireAndForget();
        return;
      }
      this.progfx_model = model;
      this.mountOn(model, visual.node);
      const impact = model.playAnimation('impact');
      this.impactProgFXTimerMs = progFX === PROGFX_FIZZLE && impact ? impact.length * 1000 : 1000;
    }).catch(() => { this.endImpactLoad(); this.tryFinishFireAndForget(); });
  }

  /** A resisted power flashes on the side it came from. */
  private faceResistedPower(){
    const creator = this.getCreator();
    const parent = this.progfx_model?.parent;
    if(Number(this.visualEffect.progfx_impact) !== PROGFX_RESISTED || !creator?.position || !parent) return;
    const x = creator.position.x - this.object.position.x;
    const y = creator.position.y - this.object.position.y;
    if(!x && !y) return;
    _facing.setFromAxisAngle(_up, Math.atan2(-x, y));
    this.progfx_model!.quaternion.copy(parent.getWorldQuaternion(_hostFacing).invert().multiply(_facing));
  }

  private disposeProgFXModel(){
    this.progfx_model?.dispose();
    this.progfx_model = undefined;
  }

  progFX_Impact(){
    if(this.visualEffect.progfx_impact == '****')
      return;
    this.applyBumpedOutShell(this.visualEffect.progfx_impact);
    this.applyMotionBlurProgFX(this.visualEffect.progfx_impact);
    this.applyDistortionProgFX(this.visualEffect.progfx_impact);
    this.loadProgFXModel(Number(this.visualEffect.progfx_impact));
    // default — impact hardcoded VFX lasts 1000ms
    if(this.bumpedOutShell){
      this.impactProgFXTimerMs = 1000;
    }
  }

  progFX_Duration(){
    if(this.visualEffect.progfx_duration == '****')
      return;
    this.applyBumpedOutShell(this.visualEffect.progfx_duration);
    this.applyMotionBlurProgFX(this.visualEffect.progfx_duration);
    this.applyDistortionProgFX(this.visualEffect.progfx_duration);
  }

  /**
   * ApplyHardCodedVisualEffect → ApplyMotionBlur
   * for progFX in [0x640, 0x6a4). Only 0x641/0x642 enable speed blur
   * (VFX_DUR_SPEED progfx_duration = 1601).
   */
  private applyMotionBlurProgFX(progFX: number | string){
    if(progFX == '****' || progFX == null)
      return;
    const id = Number(progFX);
    if(!isMotionBlurProgFX(id))
      return;
    if(!MOTION_BLUR_PROGFX_ENABLE.has(id))
      return;
    if(this.motionBlurActive)
      return;
    if(!BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature))
      return;
    MotionBlurController.applyMotionBlurVFX(this.object as Creature, id);
    this.motionBlurActive = true;
  }

  /**
   * ApplyHardCodedVisualEffect → ApplyDistortion for progFX in [1800, 1900):
   * 1800 draws the object as a screen distortion (VFX_DUR_DISTORTION).
   */
  private applyDistortionProgFX(progFX: number | string){
    if(progFX == '****' || progFX == null)
      return;
    if(Number(progFX) !== PROGFX_DISTORTION)
      return;
    if(!this.object || this.distortionActive)
      return;
    this.object.distortion = true;
    this.distortionActive = true;
  }

  /** RemoveHardCodedVisualEffect → RemoveDistortion. */
  private removeDistortionProgFX(){
    if(!this.distortionActive) return;
    this.distortionActive = false;
    if(this.object) this.object.distortion = false;
  }

  /** RemoveHardCodedVisualEffect → RemoveMotionBlur. */
  private removeMotionBlurProgFX(){
    if(!this.motionBlurActive) return;
    this.motionBlurActive = false;
    MotionBlurController.removeMotionBlurVFX();
  }

  onRemove(){
    this.disposed = true;
    this.impactProgFXTimerMs = -1;
    this.removeBumpedOutShell();
    this.removeMotionBlurProgFX();
    this.removeDistortionProgFX();
    this.disposeProgFXModel();

    if(this.model instanceof GpuOdysseyModel){
      this.model.dispose();
      this.model = undefined;
    }

    if(this.impact_model instanceof GpuOdysseyModel){
      this.impact_model.dispose();
      this.impact_model = undefined;
    }

    if(this.impact_root_model instanceof GpuOdysseyModel){
      this.impact_root_model.dispose();
      this.impact_root_model = undefined;
    }

    if(this.impact_head_model instanceof GpuOdysseyModel){
      this.impact_head_model.dispose();
      this.impact_head_model = undefined;
    }
  }

}
