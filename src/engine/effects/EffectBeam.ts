import { Matrix4, Quaternion, Vector3 } from "@math";
import { GameEffect } from "@engine/effects/GameEffect";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { EffectLoopSound } from "@engine/effects/EffectLoopSound";
import { MDLLoader } from "@engine/loaders";
import { OdysseyModel } from "@engine/odyssey";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import type { GameObject } from "@engine/module/game-object/GameObject";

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
  private loopSound: EffectLoopSound | undefined;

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

  loadModel(): Promise<void> {
    if(!this.modelName) return Promise.resolve();
    return new Promise<void>( ( resolve ) => {
      MDLLoader.loader.load(this.modelName)
      .then((mdl: OdysseyModel) => {
        GameModels.create(mdl, {
          context: this.object.context,
        }).then((model: GpuOdysseyModel) => {
          this.model = model;
          // The effect is applied without waiting for its model.
          if(this.applied) this.attachBeam();
          resolve();
        }).catch(() => {
          resolve();
        });
      }).catch(() => {
        resolve();
      });
    });
  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();
    this.attachBeam();
    this.loopSound = EffectLoopSound.fromCell(this.visualEffect?.soundduration);
    const impactSound = this.visualEffect?.soundimpact;
    if(impactSound && !impactSound.startsWith('***')) this.object?.audioEmitter?.playSoundFireAndForget?.(impactSound);
  }

  /** Hang the beam on the caster's body node, aimed at the target (once applied and loaded). */
  private attachBeam(){
    if(!(this.model instanceof GpuOdysseyModel) || this.model.parent)
      return;

    const caster = this.getCaster();
    if(!(caster?.model instanceof GpuOdysseyModel))
      return;

    // nwscript: nBodyPart is the origin on oEffector (BODY_NODE_HAND → handconjure).
    // The caster animates the beam with its own model.
    const origin = this.resolveBodyNode(caster, this.getInt(1));
    if(!origin || !caster.model.attachToHook(origin, this.model)){
      caster.model.add(this.model);
      caster.model.attachments.push(this.model);
      this.model.mountedOn = caster.model;
    }
    // Lightning and point-to-point emitters end on the target's impact node.
    const target = this.object?.model;
    this.model.emitterTarget = target instanceof GpuOdysseyModel ? (target.findNode('impact') ?? target) : null;
    this.aimed = this.takeAim();
    this.holdAim();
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
   * Map BODY_NODE_* (nwscript.nss) → named hooks on the effector model.
   * BODY_NODE_HAND (0) → handconjure per Bioware note on the constant, and
   * BODY_NODE_HEAD (2) → headconjure: the point above the head that the casting
   * loops raise a hand to (Force Storm, Death Field). headhook is the mount for
   * head gear down at the neck, so it only stands in when there's no conjure node.
   */
  private resolveBodyNode(
    obj: GameObject,
    bodyNode: number
  ): string | undefined {
    const model = obj?.model;
    if(!(model instanceof GpuOdysseyModel)) return undefined;

    const byName = (name: string) => model.hasNode(name) ? name : undefined;

    switch(bodyNode | 0){
      case 0: // BODY_NODE_HAND
        return byName('handconjure') || byName('rhand');
      case 1: // BODY_NODE_CHEST
        return byName('impact') || byName('lookathook') || byName('rootdummy');
      case 2: // BODY_NODE_HEAD
        return byName('headconjure') || byName('headhook');
      case 3: // BODY_NODE_HAND_LEFT
        return byName('lhand');
      case 4: // BODY_NODE_HAND_RIGHT
        return byName('rhand');
      default:
        return undefined;
    }
  }

  onRemove(){
    super.onRemove();
    this.loopSound?.stop();
    this.loopSound = undefined;
    if(this.model instanceof GpuOdysseyModel){
      this.model.dispose();
      this.model = undefined;
    }
  }

  update(delta = 0){
    super.update(delta);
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
