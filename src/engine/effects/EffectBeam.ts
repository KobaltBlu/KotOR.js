import { Matrix4, Quaternion, Vector3 } from "@math";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { EffectLoopSound } from "@engine/effects/EffectLoopSound";
import { MDLLoader } from "@engine/loaders";
import { OdysseyModel } from "@engine/odyssey";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { EFFECT_LIGHT_PRIORITY } from "@engine/render/odysseyLighting";
import { GameModels } from "@engine/render/gpu/GameModels";
import type { GameObject } from "@engine/module/game-object/GameObject";

const BODY_NODE_CHEST = 1;
const BODY_NODE_HEAD = 2;
/** By BODY_NODE_*: hand, chest, head, left hand, right hand. The first and third are where casting raises the hands to. */
const CREATURE_NODES = ['handconjure', 'impact', 'headconjure', 'lhand', 'rhand'];
const PLACEABLE_NODES = ['_hand', '_impact', '_head'];

const _from = new Vector3();
const _to = new Vector3();
const _turn = new Quaternion();

/**
 * EffectBeam class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EffectBeam.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectBeam extends GameEffect {
  /** Not set for a number no beam belongs to: nothing is drawn. */
  modelName?: string;
  model: GpuOdysseyModel;
  visualEffect: any;
  /** How the beam is turned in the world: toward the target, as it was when the beam was hung. */
  private readonly aim = new Quaternion();
  private aimed = false;
  /** The body the beam ends on; the target may get a new one. */
  private targetModel: unknown;
  private loopSound: EffectLoopSound | undefined;
  private removed = false;
  private loading = false;

  constructor(){
    super();
    this.type = GameEffectType.EffectBeam;

    //intList[0] : visualeffects.2da id
    //intList[1] : BODY_NODE_* on oEffector (beam origin)
    //intList[2] : hit or miss

    //objectList[0] : caster / oEffector
  }

  initialize() {
    if(this.initialized)
      return this;

    const visualeffects2DA = GameState.TwoDAManager.datatables.get('visualeffects');
    if(visualeffects2DA){
      this.visualEffect = visualeffects2DA.getByID(this.getInt(0));
    }

    super.initialize();

    // 2DA cells are strings.
    switch(Number(this.visualEffect?.progfx_duration)){
      case 616:
        this.modelName = 'v_coldray_dur';
      break;
      case 612:
        this.modelName = 'v_deathfld_dur';
      break;
      case 613:
        this.modelName = 'v_drain_dur';
      break;
      case 611:
        this.modelName = 'v_drdkill_dur';
      break;
      case 610:
        this.modelName = 'v_drddisab_dur';
      break;
      case 620:
        this.modelName = 'v_drdstun_dur';
      break;
      case 614:
        this.modelName = 'v_flame_dur';
      break;
      case 619:
        this.modelName = 'v_fstorm_dur';
      break;
      case 617:
        this.modelName = 'v_ionray01_dur';
      break;
      case 618:
        this.modelName = 'v_ionray02_dur';
      break;
      case 609:
        this.modelName = 'v_lightnx_dur';
      break;
      case 608:
        this.modelName = 'v_lightns_dur';
      break;
      case 621:
        this.modelName = 'v_fshock_dur';
      break;
      case 615:
        this.modelName = 'v_stunray_dur';
      break;
      case 622:
        this.modelName = 'v_flamep_dur';
      break;
      case 623:
        this.modelName = 'v_flamepl_dur';
      break;
    }
    return this;
  }

  override get isLoadingModels(): boolean { return this.loading; }

  loadModel(): Promise<void> {
    if(!this.modelName || this.missed()) return Promise.resolve();
    this.loading = true;
    return new Promise<void>( ( resolve ) => {
      MDLLoader.loader.load(this.modelName)
      .then((mdl: OdysseyModel) => {
        GameModels.create(mdl, {
          fogged: false,
          context: this.object.context,
        }).then((model: GpuOdysseyModel) => {
          // The beam ended before its model loaded.
          if(this.removed){
            model.dispose();
            resolve();
            return;
          }
          this.model = model;
          model.setLightPriority(EFFECT_LIGHT_PRIORITY);
          // The effect is applied without waiting for its model.
          if(this.applied) this.attachBeam();
          resolve();
        }).catch(() => {
          resolve();
        });
      }).catch(() => {
        resolve();
      });
    }).finally(() => { this.loading = false; });
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();
    if(this.missed()){
      this.discardAfterApply = true;
      return;
    }
    this.attachBeam();
    this.loopSound = EffectLoopSound.fromCell(this.visualEffect?.soundduration);
    const impactSound = this.visualEffect?.soundimpact;
    if(impactSound && !impactSound.startsWith('***')) this.object?.audioEmitter?.playSoundFireAndForget?.(impactSound);
  }

  /** A beam that misses goes off out of sight, as any visual effect that misses does. */
  private missed(): boolean {
    return this.getInt(2) === 1;
  }

  /** Hang the beam on the caster's body node, aimed at the target (once applied and loaded). */
  private attachBeam(){
    if(!(this.model instanceof GpuOdysseyModel) || this.model.parent)
      return;

    const caster = this.getCaster();
    if(!(caster?.model instanceof GpuOdysseyModel))
      return;

    // The caster animates the beam with its own model.
    const origin = this.bodyNode(caster, this.getInt(1));
    if(!origin || !caster.model.attachToHook(origin, this.model)){
      caster.model.add(this.model);
      caster.model.attachments.push(this.model);
      this.model.mountedOn = caster.model;
    }
    // The caster got a new body: hang on that one.
    (this.model.userData ??= {}).remount = () => {
      this.attachBeam();
      return !!this.model?.parent;
    };
    this.findTarget();
    this.aimed = this.takeAim();
    this.holdAim();
    this.model.playAnimation('cast01', true);
  }

  /** Lightning, point-to-point emitters and the burst at the end of a ray go to the target's impact node. */
  private findTarget(){
    const target = this.object?.model;
    this.targetModel = target;
    if(!(target instanceof GpuOdysseyModel)){
      this.model.emitterTarget = null;
      return;
    }
    const node = this.bodyNode(this.object, BODY_NODE_CHEST);
    this.model.emitterTarget = target.findNode(node) ?? target;
    for(const burst of this.model.reattachReferences(target, node)){
      // The target got a new body: burst on that one.
      (burst.userData ??= {}).remount = () => {
        this.findTarget();
        return !!burst.parent;
      };
    }
  }

  /** Turn the beam so that its Z axis runs from the caster's hand to the target's node. */
  private takeAim(): boolean {
    const target = this.model.emitterTarget as { updateWorldMatrix?: (parents: boolean, children: boolean) => void; matrixWorld: Matrix4 } | null;
    if(!target) return false;
    this.model.updateWorldMatrix(true, false);
    target.updateWorldMatrix?.(true, false);
    _from.setFromMatrixPosition(this.model.matrixWorld);
    _to.setFromMatrixPosition(target.matrixWorld).sub(_from);
    if(_to.lengthSq() < 1e-8) return false;
    this.aim.setFromUnitVectors(_from.set(0, 0, 1), _to.normalize());
    return true;
  }

  /** The beam moves with the caster's hand but does not turn with it. */
  private holdAim(){
    const parent = this.model?.parent;
    if(!this.aimed || !parent) return;
    parent.updateWorldMatrix(true, false);
    parent.matrixWorld.decompose(_from, _turn, _to);
    this.model.quaternion.copy(_turn.invert().multiply(this.aim));
  }

  /**
   * The node on a creature, door or placeable that a beam starts from or ends
   * at. Doors and placeables name theirs after their own model, without its
   * "dor_" or "plc_" start. Without such a node the beam uses the model's root.
   */
  private bodyNode(obj: GameObject, bodyNode: number): string {
    const type = obj.objectType;
    const own = (obj.model?.names?.[0] ?? '').slice(4);
    if(BitWise.InstanceOf(type, GameObjectType.Door)) return own + (bodyNode >= 0 && bodyNode <= BODY_NODE_HEAD ? 'impc' : 'grnd');
    if(BitWise.InstanceOf(type, GameObjectType.Placeable)) return own + (PLACEABLE_NODES[bodyNode] ?? '_ground');
    return CREATURE_NODES[bodyNode] ?? '';
  }

  onRemove(){
    super.onRemove();
    this.removed = true;
    this.loopSound?.stop();
    this.loopSound = undefined;
    if(this.model instanceof GpuOdysseyModel){
      this.model.dispose();
      this.model = undefined;
    }
  }

  update(delta = 0){
    super.update(delta);
    if(this.model?.parent && this.object?.model !== this.targetModel) this.findTarget();
    this.holdAim();

    if(this.durationEnded && this.getDurationType() == GameEffectDurationType.TEMPORARY){
      return;
    }
    if(this.object?.position) this.loopSound?.update(this.object.position);
  }

  getCaster(){
    return this.getObject(0);
  }

}
