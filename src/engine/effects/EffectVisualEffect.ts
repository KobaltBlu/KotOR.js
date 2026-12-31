import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameState } from "@engine/runtime/GameState";
import { EffectLoopSound } from "@engine/effects/EffectLoopSound";
import { MDLLoader } from "@engine/loaders";
// import { TwoDAManager } from "@engine/managers";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { OdysseyModel } from "@engine/odyssey";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { EFFECT_LIGHT_PRIORITY } from "@engine/render/odysseyLighting";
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
import { ViewWidening } from '@engine/render/ViewWidening';
import { EndingVisual } from '@engine/effects/EndingVisual';

/** Glowing shells on each object, oldest first. Only the newest shows; the one below returns when it ends. */
const shells = new WeakMap<GameObject, { effect: object; texture: string }[]>();

function showNewestShell(object: GameObject): void {
  // The renderer draws the shell from this texture.
  object.forceShieldTexture = shells.get(object)?.at(-1)?.texture ?? '';
}

/** How many running effects distort each object. */
const distorters = new WeakMap<object, number>();

/** Hard-coded visual: the view opens wide for a moment (Knight Speed and Master Speed). */
const PROGFX_WIDE_VIEW = 1500;

/** Hard-coded visual: draw the object as a screen distortion. */
const PROGFX_DISTORTION = 1800;

/**
 * Hard-coded visuals that show a model: a Force power that fizzled or was
 * resisted, and worn things (medal, Revan's masks, TSL's breath in the cold).
 */
const PROGFX_MODELS: Readonly<Record<number, { model: string; node: string }>> = {
  1200: { model: 'v_fizzle_imp', node: 'headconjure' },
  1201: { model: 'v_fizzle_imp', node: 'handconjure' },
  1202: { model: 'v_fresist_imp', node: 'impact' },
  1700: { model: 'v_medal_dur', node: 'medalhook' },
  1701: { model: 'v_revmask1_dur', node: 'revmask1hook' },
  1702: { model: 'v_revmask2_dur', node: 'revmask2hook' },
  1703: { model: 'v_mthmst', node: 'maskhook' },
};
const PROGFX_FIZZLE = 1201;
const PROGFX_RESISTED = 1202;

/** How long a finished one-shot model stays, so its last particles can fade. */
const FADE_MS = 3000;
/** How long a one-shot model without an impact animation is shown before it fades. */
const NO_IMPACT_MS = 1000;

type ImpactKey = 'impact_model' | 'impact_root_model' | 'impact_head_model';
const IMPACT_KEYS: readonly ImpactKey[] = ['impact_model', 'impact_root_model', 'impact_head_model'];

/** Where an effect's models sit on a creature, and the node endings on a door or placeable. */
type AttachPoint = 'ground' | 'impact' | 'head';
const CREATURE_NODES: Readonly<Record<AttachPoint, string>> = { ground: '', impact: 'impact', head: 'talkdummy' };
const DOOR_ENDINGS: Readonly<Record<AttachPoint, string>> = { ground: 'grnd', impact: 'impc', head: 'hhit' };
const PLACEABLE_ENDINGS: Readonly<Record<AttachPoint, string>> = { ground: '_ground', impact: '_impact', head: '_head_hit' };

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
  /** The row's looping sound. */
  private loopSound: EffectLoopSound | undefined;
  /** The model of a hard-coded visual. */
  private progfx_model: GpuOdysseyModel | undefined;
  private readonly impactClocks: Partial<Record<ImpactKey, ImpactClock>> = {};
  private removed: boolean = false;
  /** Set once the visual is taken down — async MDL loads must not attach after dispose. */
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
  /** The row blurs the picture while its wearer is the creature being controlled. */
  private blursMotion: boolean = false;
  /** ApplyMotionBlur — this effect holds a motionBlurVFXCount ref. */
  private motionBlurActive: boolean = false;
  /** ApplyDistortion — this effect turned its object's distortion on. */
  private distortionActive: boolean = false;
  /**
   * The effect whose models and sound this one keeps going. An object shows a
   * lasting visual once however many effects carry it: the first draws it, the
   * others have none, and the last to end takes it down.
   */
  private display: EffectVisualEffect | undefined;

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

    this.display?.updateDisplay(delta);
  }

  private updateDisplay(delta: number){
    if(this.disposed) return;

    if(this.object?.position) this.loopSound?.update(this.object.position);

    this.syncMotionBlur();
    if(this.isOnControlledCreature()) ViewWidening.update(this, delta);
    else ViewWidening.stop(this);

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
        for(const [name, c_node] of this.model.nodes){
          const node = this.object.model.nodes.get(name) ?? this.object.model.head?.nodes.get(name);
          if(!node) continue;
          c_node.position.copy(node.position);
          c_node.quaternion.copy(node.quaternion);
          c_node.scale.copy(node.scale);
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
        model.playAnimationOrDefault('duration', true);
        clock = { phase: 'duration' };
      }else{
        if(!impact) model.playAnimationOrDefault('impact');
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
          model.playAnimationOrDefault('duration', true);
          clock.phase = 'duration';
          clock.left = undefined;
        }
      }
    }
    if(Number(this.visualEffect.orientationoff) && model.parent){
      model.quaternion.copy(model.parent.getWorldQuaternion(_hostFacing).invert());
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

  /** Stays on the object until its effect ends. Beams go by who holds them, not only by their row. */
  private isLasting(): boolean {
    return !!this.visualEffect && !this.isOneShot() && this.visualEffect.type_fd != 'B' && this.getInt(2) !== 1;
  }

  private isSameVisual(other: GameEffect): other is EffectVisualEffect {
    return other !== this && other instanceof EffectVisualEffect && !other.removed &&
      other.applied && other.isLasting() && other.getInt(0) === this.getInt(0);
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

  override get isLoadingModels(): boolean { return this.pendingImpactLoads > 0; }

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

    if(this.isLasting() && this.object?.effects?.some((other) => this.isSameVisual(other) && other.display)){
      this.applied = true;
      return;
    }
    this.display = this;

    this.shakeCamera();

    // Shown as a miss it plays far from its target, out of sight, in both games.
    if(this.getInt(2) === 1){
      this.applied = true;
      this.discardAfterApply = true;
      return;
    }

    this.loopSound = EffectLoopSound.fromCell(this.visualEffect.soundduration);

    // A placeholder at a location only shows the row's own models.
    if(this.object?.objectType){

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
      const size = Number((this.object as Creature).getAppearance().sizecategory);
      const { imp_root_h_node: huge, imp_root_l_node: large, imp_root_m_node: medium } = this.visualEffect;
      const models = size == 5 ? [huge, large, medium] : size == 4 ? [large, medium] : [medium];
      return models.find((name: string) => name && name != '****') ?? '****';
    }
    return this.visualEffect.imp_root_m_node;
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
            fogged: false,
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
                const attachNodeName = this.getString(0)?.toLowerCase();
                const node = attachNodeName && this.object.model.hasNode?.(attachNodeName) ? attachNodeName : this.getAttachNode('impact');
                if(!this.mountOn(model, node)) this.dropImpactModel('impact_model');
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
            fogged: false,
          context: this.object.context,
        }).then((model: GpuOdysseyModel) => {
          this.endImpactLoad();
          if(this.disposed){
            model.dispose();
            return;
          }
          this.impact_root_model = model;
          if(this.object.model){
            if(!this.mountOn(model, this.getAttachNode('ground'))) this.dropImpactModel('impact_root_model');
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
            fogged: false,
            context: this.object.context,
          }).then((model: GpuOdysseyModel) => {
            this.endImpactLoad();
            if(this.disposed){
              model.dispose();
              return;
            }
            this.impact_head_model = model;
            if(!this.object.model || !this.mountOn(model, this.getAttachNode('head'), true)) this.dropImpactModel('impact_head_model');
          }).catch(() => { this.endImpactLoad(); });
        }
      ).catch(() => { this.endImpactLoad(); });
    }
  }

  /**
   * The node a model hangs on. Doors and placeables name theirs after their
   * own model, without its "dor_" or "plc_" start.
   */
  private getAttachNode(point: AttachPoint): string {
    const type = this.object?.objectType;
    const endings = BitWise.InstanceOf(type, GameObjectType.Door) ? DOOR_ENDINGS
      : BitWise.InstanceOf(type, GameObjectType.Placeable) ? PLACEABLE_ENDINGS : undefined;
    return endings ? (this.object.model?.names?.[0] ?? '').slice(4) + endings[point] : CREATURE_NODES[point];
  }

  /**
   * Hang an impact model on a node of the object's model (its root for '').
   * It rides there and this effect animates it; a location effect's
   * placeholder simply holds it. False when the object has no such node: the
   * model is not shown then. `onFace` looks for the node on a creature's head.
   */
  private mountOn(model: GpuOdysseyModel, node: string, onFace = false): boolean {
    model.setLightPriority(EFFECT_LIGHT_PRIORITY);
    const host = this.object.model;
    if(host instanceof GpuOdysseyModel){
      const owner = onFace ? host.faceModel : host;
      if(node && !owner.hasNode(node)) return false;
      host.mount(node, model, owner);
      // The object got a new body: hang on that one.
      (model.userData ??= {}).remount = () => this.mountOn(model, node, onFace);
    }else{
      (host as unknown as { add(child: GpuOdysseyModel): void }).add(model);
    }
    return true;
  }

  private dropImpactModel(key: ImpactKey){
    this.disposeImpactModel(key);
    this.tryFinishFireAndForget();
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
   * ProgFX 1400–1499 attaches a normal-offset shell to the target (and a creature's head
   * item) so it inherits transform + skinning — not a separate scene-rooted model.
   */
  private applyBumpedOutShell(progFX: number | string){
    if(progFX == '****' || progFX == null)
      return;
    const id = Number(progFX);
    if(!(id > 1400 && id < 1500))
      return;
    if(!this.object) return;

    const others = shells.get(this.object) ?? [];
    shells.set(this.object, others);
    others.push({ effect: this, texture: this.getProgFXTexture(id) });
    showNewestShell(this.object);
    this.bumpedOutShell = true;
  }

  /** RemoveBumpedOutShell */
  private removeBumpedOutShell(){
    if(!this.bumpedOutShell) return;
    this.bumpedOutShell = false;
    if(!this.object) return;
    const own = shells.get(this.object)?.findIndex((shell) => shell.effect === this) ?? -1;
    if(own >= 0) shells.get(this.object)!.splice(own, 1);
    showNewestShell(this.object);
  }

  /** The row's own camera shake, felt wherever the effect is. */
  private shakeCamera(){
    if(Number(this.visualEffect.shaketype) !== 2) return;
    GameState.CameraShakeManager?.shake(
      Number(this.visualEffect.shakedelay) || 0,
      Number(this.visualEffect.shakeduration) || 0
    );
  }

  /** Show the model of a hard-coded visual on the creature. */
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
      if(!this.mountOn(model, visual.node)){
        this.disposeProgFXModel();
        this.tryFinishFireAndForget();
        return;
      }
      const impact = model.playAnimation('impact');
      if(this.isOneShot()) this.impactProgFXTimerMs = progFX === PROGFX_FIZZLE && impact ? impact.length * 1000 : 1000;
    }).catch(() => { this.endImpactLoad(); this.tryFinishFireAndForget(); });
  }

  /** A resisted power flashes on the side it came from. */
  private faceResistedPower(){
    const source = this.getObject(0) || this.getCreator();
    const parent = this.progfx_model?.parent;
    if(Number(this.visualEffect.progfx_impact) !== PROGFX_RESISTED || !source?.position || !parent) return;
    const x = source.position.x - this.object.position.x;
    const y = source.position.y - this.object.position.y;
    if(!x && !y) return;
    _facing.setFromAxisAngle(_up, Math.atan2(-x, y));
    this.progfx_model!.quaternion.copy(parent.getWorldQuaternion(_hostFacing).invert().multiply(_facing));
  }

  private disposeProgFXModel(){
    this.progfx_model?.dispose();
    this.progfx_model = undefined;
  }

  /** A row with a model at the feet shows nothing hard-coded, in both games. */
  private hasRootModel(): boolean {
    return (this.getImpactRootModel() ?? '****') != '****';
  }

  progFX_Impact(){
    if(this.visualEffect.progfx_impact == '****' || this.hasRootModel())
      return;
    this.applyBumpedOutShell(this.visualEffect.progfx_impact);
    this.applyMotionBlurProgFX(this.visualEffect.progfx_impact);
    this.applyDistortionProgFX(this.visualEffect.progfx_impact);
    this.loadProgFXModel(Number(this.visualEffect.progfx_impact));
    if(Number(this.visualEffect.progfx_impact) === PROGFX_WIDE_VIEW && this.isOnControlledCreature()){
      ViewWidening.start(this);
      this.impactProgFXTimerMs = ViewWidening.LENGTH_MS;
    }
    // default — impact hardcoded VFX lasts 1000ms
    if(this.bumpedOutShell){
      this.impactProgFXTimerMs = 1000;
    }
  }

  progFX_Duration(){
    if(this.visualEffect.progfx_duration == '****' || this.hasRootModel())
      return;
    this.applyBumpedOutShell(this.visualEffect.progfx_duration);
    this.applyMotionBlurProgFX(this.visualEffect.progfx_duration);
    this.applyDistortionProgFX(this.visualEffect.progfx_duration);
    this.loadProgFXModel(Number(this.visualEffect.progfx_duration));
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
    this.blursMotion = true;
    this.syncMotionBlur();
  }

  private isOnControlledCreature(): boolean {
    return !!this.object && this.object === GameState.PartyManager?.getCurrentPlayer();
  }

  /** The blur is for whoever is being controlled, and stops while they can't act. */
  private syncMotionBlur(){
    if(!this.blursMotion) return;
    if(!this.isOnControlledCreature() || (this.object as Creature).isDebilitated()){
      this.removeMotionBlurProgFX();
    }else if(!this.motionBlurActive){
      MotionBlurController.applyMotionBlurVFX();
      this.motionBlurActive = true;
    }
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
    distorters.set(this.object, (distorters.get(this.object) ?? 0) + 1);
    this.object.distortion = true;
    this.distortionActive = true;
  }

  /** RemoveHardCodedVisualEffect → RemoveDistortion. */
  private removeDistortionProgFX(){
    if(!this.distortionActive) return;
    this.distortionActive = false;
    if(!this.object) return;
    const left = Math.max(0, (distorters.get(this.object) ?? 0) - 1);
    distorters.set(this.object, left);
    this.object.distortion = left > 0;
  }

  /** RemoveHardCodedVisualEffect → RemoveMotionBlur. */
  private removeMotionBlurProgFX(){
    if(!this.motionBlurActive) return;
    this.motionBlurActive = false;
    MotionBlurController.removeMotionBlurVFX();
  }

  onRemove(){
    this.removed = true;
    const display = this.display;
    this.display = undefined;
    if(!display) return;
    const next = this.isLasting() ? this.object?.effects?.find((other) => this.isSameVisual(other)) : undefined;
    if(next) (next as EffectVisualEffect).display = display;
    else display.takeDown();
  }

  private takeDown(){
    this.disposed = true;
    this.impactProgFXTimerMs = -1;
    this.removeBumpedOutShell();
    this.blursMotion = false;
    this.removeMotionBlurProgFX();
    ViewWidening.stop(this);
    this.removeDistortionProgFX();
    this.disposeProgFXModel();
    this.loopSound?.stop();
    this.loopSound = undefined;

    if(this.model instanceof GpuOdysseyModel){
      this.model.dispose();
      this.model = undefined;
    }

    // Models with an ending animation play it out on the object they sit on.
    const models = IMPACT_KEYS.map((key) => this[key]).filter((model) => model instanceof GpuOdysseyModel);
    const ending = models.length && this.object?.model && this.object.endingVisuals ? EndingVisual.start(models) : undefined;
    if(ending) this.object.endingVisuals.push(ending);
    for(const key of IMPACT_KEYS){
      if(ending) this[key] = undefined;
      else this.disposeImpactModel(key);
    }
  }

}
