import { readMiniGameAnimEvent } from "@engine/module/minigame/miniGameAnimEvent";
import { Group, Node } from "@gpu/scene/Node";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameObject } from "@engine/module/game-object/GameObject";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { miniGamePlayerSerializer } from "@engine/module/serialization/MiniGamePlayerSerializer";
import { GFFObject } from "@core/resource/GFFObject";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import { Utility } from "@core/utility/Utility";
import { OdysseyModel, OdysseyModelAnimationManager } from "@engine/odyssey";
import { playMiniGameAnimation, removeOverlays, updateOverlays } from "@engine/module/minigame/mgOverlayAnimations";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
// import { NWScript } from "@engine/nwscript/NWScript";
import { IModelListItem } from "@core/interface/module/minigame/IModelListItem";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { RenderLayer } from "@engine/enums/engine/RenderLayer";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { MDLLoader } from "@engine/loaders";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import { MiniGameGunBank } from "@engine/module/minigame/MiniGameGunBank";
import type { MiniGameGunBullet } from "@engine/module/minigame/MiniGameGunBullet";
import type { MiniGameEnemy } from "@engine/module/minigame/MiniGameEnemy";
import type { MiniGameObstacle } from "@engine/module/minigame/MiniGameObstacle";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { MGTrackFollowerSounds } from "@engine/module/minigame/MGTrackFollowerSounds";
import { MGTrackFollowerAudio } from "@engine/module/minigame/MGTrackFollowerAudio";
import { MiniGameObjectArray } from "@engine/module/minigame/MiniGameObjectArray";
import { MiniGame } from "@engine/module/minigame/MiniGame";
import { MiniGameTrack } from "@engine/module/minigame/MiniGameTrack";
import { hitCheckPart } from "@engine/module/minigame/MGHitCheck";
import {
  createBulletHitInfo,
  MG_TARGET_PLAYER,
  playMG3DOneShot,
  type MGBulletHitInfo,
} from "@engine/module/minigame/MGBulletHit";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";

/** SWMGKeyInfo (0x24) appended by OnReportKey. */
export interface SWMGKeyInfo {
  time: number;
  position: Vector3;
  orientation: Quaternion;
  hasPosition: boolean;
  hasOrientation: boolean;
}

/**
* MiniGamePlayer class.
*
* Class representing the player in minigame modules.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file MiniGamePlayer.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class MiniGamePlayer extends GameObject {

  camera: GpuOdysseyModel;
  models: GpuOdysseyModel[] = [];
  track: Node;
  animationManagers: OdysseyModelAnimationManager[];
  lastRoom: AreaRoom;
  gun_hook: Node;

  gunBanks: MiniGameGunBank[] = [];
  bullets: MiniGameGunBullet[] = [];

  /** Sounds (Engine / Death) + SWMG sound properties. */
  trackFollowerSounds: MGTrackFollowerSounds = new MGTrackFollowerSounds();
  /** Engine loop + death oneshot (Go / Stop / OnDeath). */
  trackFollowerAudio: MGTrackFollowerAudio = new MGTrackFollowerAudio(this.trackFollowerSounds, true);

  //debug sphere
  /** Id of the collision sphere in {@link DebugDraw} (drawn with the collision helpers). */
  readonly debugDrawId = DebugDraw.newId('MiniGamePlayer');

  modelProps: IModelListItem[] = [];
  no_rotate: Group;
  speed_min: number;
  speed_max: number;
  /**
   * Player acceleration (speed units / s) — derived at Load from
   * (Maximum_Speed − Minimum_Speed) / Accel_Secs.
   */
  accelPerSec: number;
  /**
   * Dead bit (follower flags & 2) — set before OnDeath runs so a scripted
   * OnDeath fires once and the hit check stops obstacle / bump checks.
   */
  deadBit: boolean = false;
  /** 0x1d4 — set after a damaging bump; Control skips one auto-accel frame. */
  skipAccelNextFrame: boolean = false;
  /** Last bullet that hit this object (read by SWMG_OnBulletHit / GetLastBullet*). */
  lastBulletHit: MGBulletHitInfo = createBulletHitInfo();
  /** Enemy last bumped (last_follower_hit_index) — SWMG_GetLastFollowerHit. */
  lastFollowerHit: any = undefined;
  /** Bullet fired last by this follower's gun banks (recorded on startfire). */
  lastBulletFired: { damage: number; targetType: number } = { damage: 0, targetType: 0 };
  /** Obstacle last crossed (last_obstacle_hit) — SWMG_GetLastObstacleHit. */
  lastObstacleHit: any = undefined;
  /** OnAnimKeyEvent custom_* suffix / model — SWMG_GetLastEvent(ModelName). */
  mgLastEvent: string = '';
  mgLastEventModelName: string = '';
  accel_lateral_secs: number;
  lateralForce: number;
  invince: number;
  gear: number;
  gunTimer: number;
  /** @deprecated Use MiniGame.jumpSpeed (TSL). Kept for legacy reads. */
  jumpVelcolity: number;
  boostVelocity: number;
  falling: boolean;
  alive: boolean;
  /**
   * tunnel limits from GFF (raw floats).
   * Type 1 (swoop): position offsets. Type 2 (turret): degrees (applied as radians to rotation).
   */
  tunnel: { neg: { x: number; y: number; z: number; }; pos: { x: number; y: number; z: number; }; };
  /** KeepInTunnel: when component != 0, axis is infinite (type 2 wraps 0–360). */
  tunnelInfinite: { x: number; y: number; z: number };
  /** player origin (Start_Offset_*) added to tunnel clamps. */
  origin: { x: number; y: number; z: number };
  /**
   * Target_Offset_X/Y/Z from Load —
   * local-space aim point for BehaviorTrack / the fire callback targeting.
   */
  targetOffset: Vector3 = new Vector3();
  /**
   * offset — tunnel-local translation (swoop) or aim (turret uses rotation).
   * Applied to container local position for type 1.
   */
  playerOffset: Vector3;
  hit_points: number = 100;
  max_hps: any;
  onCreateRun: boolean;
  sphere_radius: number;
  invince_period: number;
  bump_damage: any;
  cameraRotate: any;
  num_loops: number = 1;
  /** Last HP delta for SWMG_GetLastHPChange / OnDamage. */
  lastHPChange: number = 0;
  /** AdjustPosition bank level −10..10 for BankL/R_## anims. */
  bankLevel: number = 0;
  /**
   * — continuous signed bank magnitude.
   * Mapped to bankLevel via Control thresholds.
   */
  bankMagnitude: number = 0;
  /** latch so decay snaps to plateau once per release. */
  bankDecayLatched: boolean = false;
  /**
   * DoInertia — previous modelhook velocity
   * for bump-plane projection when UseInertia.
   */
  inertiaVelocity: Vector3 = new Vector3();
  /**
   * OnReportKey → follower.trigger (Pos keys, flag≠0)
   * and MiniPlayer (Ori keys, flag==0).
   */
  inertiaKeysTrigger: SWMGKeyInfo[] = [];
  inertiaKeysReport: SWMGKeyInfo[] = [];
  /** Anim time before track.update this frame (for key-crossing emit). */
  private inertiaAnimT0: number = 0;
  private inertiaHookPrev: Vector3 = new Vector3();
  private inertiaHookCurr: Vector3 = new Vector3();
  private inertiaHookQuat: Quaternion = new Quaternion();
  private inertiaScratch: Vector3 = new Vector3();
  private inertiaInverse: Quaternion = new Quaternion();
  private inertiaPlane: Vector3 = new Vector3();
  private inertiaOut: Vector3 = new Vector3();
  private inertiaReady: boolean = false;
  private inertiaSegPrev: Vector3 = new Vector3();
  private inertiaSegCurr: Vector3 = new Vector3();
  private inertiaSegQuat: Quaternion = new Quaternion();
  private inertiaLocalMat: Matrix4 = new Matrix4();
  private inertiaWorldMat: Matrix4 = new Matrix4();
  private static readonly _mergeOrder: SWMGKeyInfo[] = [];
  private static readonly _aimOffScratch = new Vector3();
  private static readonly _aimQuatScratch = new Quaternion();

  cameraName: string = '';
  trackName: string = '';
  /**
   * bit0 — set by Go, cleared by Stop / ForceSetTrack.
   * The hit check only runs while the player follower is running.
   */
  running: boolean = false;
  /** True when `track` was created for this follower (must dispose with follower). */
  ownsTrack: boolean = false;
  /**
   * ForceSetTrack 3rd arg / GetAttachType
   * swoop=1, turret=2, enemy=0. Used when attaching rotating models to modelhook.
   */
  trackAttachType: number = 0;
  /** SetSpeed / Go — PlayAnimation("track", speed * 0.01). */
  trackAnimRate: number = 0;
  /**
   * Model world position at start of update — the obstacle hit check segment start
   * (follower GetPreviousPosition → GetPosition).
   */
  hitModelSegFrom: Vector3 = new Vector3();
  private hitModelSegReady: boolean = false;
  private static _tmpHitBump = new Vector3();
  private static _tmpHitModel = new Vector3();
  /** World pose for sphere / audio — container.position holds swoop tunnel offset. */
  private static _worldPos = new Vector3();
  /**
   * OnAnimKeyEvent — bound playEvent listeners on track + models.
   * Detached in disposeFollower.
   */
  private animPlayEventHandler: (e: { event?: string; target?: { name?: string } }) => void = (e) => {
    this.handleAnimPlayEvent(e);
  };
  private animPlayEventTargets: Array<{ target: Node; handler: (e: { event?: string; target?: { name?: string } }) => void }> = [];

  constructor(template: GFFObject){
    super();
    this.objectType |= GameObjectType.MiniGamePlayer;
    console.log('MiniGamePlayer', template, this);
    this.template = template;

    this.camera = null;
    this.gunBanks = [];
    this.modelProps = [];
    this.track = new Group();
    this.model = this.container as any;

    this.bullets = [];

    this.no_rotate = new Group();

    this.animationManagers = [];

    // ctor — speed defaults to 100 (track rate = speed*0.01).
    // ctor — min_speed = max_speed = 100, acceleration = 0.
    this.speed = 100;
    this.speed_min = 100;
    this.speed_max = 100;
    this.accelPerSec = 0;
    this.accel_lateral_secs = 0;
    this.lateralForce = 0;
    this.invince = 0;

    this.gear = -1;
    //this.timer = 0;
    this.gunTimer = 0;
    this.jumpVelcolity = 0;
    this.boostVelocity = 0;
    this.falling = true;
    this.alive = true;
    this.lastHPChange = 0;

    this.tunnel = {
      neg: {x: 0, y: 0, z: 0},
      pos: {x: 0, y: 0, z: 0}
    };
    this.tunnelInfinite = { x: 0, y: 0, z: 0 };
    this.origin = { x: 0, y: 0, z: 0 };
    this.playerOffset = new Vector3(0, 0, 0);

    this.setTrack(this.track);


    // →.
    MiniGameObjectArray.register(this);
  }

  canMove(){
    return false;
  }

  getHP(){
    return this.hit_points;
  }

  getMaxHP(){
    return this.max_hps;
  }

  setTrack(model: Node = new Group(), ownsTrack: boolean = false, attachType: number = 0){
    // ForceSetTrack: destroy previous track Gob if replacing.
    if(this.track && this.track !== model){
      this.unbindAnimPlayEvent(this.track);
      if(this.ownsTrack){
        this.track.parent?.remove(this.track);
        (this.track as GpuOdysseyModel).dispose?.();
      }
    }

    this.ownsTrack = ownsTrack;
    this.trackAttachType = attachType;
    this.track = model;
    this.running = false;
    this.rotation.reorder('YZX');

    this.rotate('x', 0);
    this.rotate('y', 0);
    this.rotate('z', 0);

    this.container.removeFromParent();
    this.no_rotate.removeFromParent();

    try{
      const hook = this.track.getObjectByName('modelhook');
      if(hook){
        hook.add(this.container);
      }else{
        this.track.add(this.container);
        console.warn('MiniGamePlayer.setTrack: no modelhook on', this.trackName);
      }
    }catch(e){
      console.error(e);
    }

    try{
      if(this.track.parent){
        this.track.parent.add(this.no_rotate);
      }else{
        GameState.group?.creatures?.add?.(this.no_rotate);
      }
      this.no_rotate.position.copy(this.track.position);
      this.no_rotate.quaternion.copy(this.track.quaternion);
    }catch(e){
      console.error(e);
    }

    this.playerOffset.set(this.origin.x, this.origin.y, this.origin.z);
    this.container.position.set(0, 0, 0);
    if(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type === MiniGameType.TURRET){
      // Start_Offset_* are degrees for type-2 aim; sync rotation.
      this.applyTurretOffsetRotation();
    }else{
      this.applySwoopTunnelOffset();
    }
    this.inertiaReady = false;
    this.clearInertiaKeyBuffers();
    this.onCreateRun = false;
    // Go RegisterCallBack(OnAnimKeyEvent) on track Gob.
    this.bindAnimPlayEvent(this.track);
  }

  /** Sync track anim playback rate — SetSpeed. */
  setFollowerSpeed(speed: number){
    this.speed = speed;
    // A negative speed plays the track backwards: the race scripts bounce a
    // swoop off an obstacle by setting a negative speed.
    this.trackAnimRate = speed * 0.01;
    if(this.running && this.track instanceof GpuOdysseyModel){
      this.ensureTrackAnimation();
    }
  }

  /**
   * Ensure "track" anim is playing.
   * Go / SetSpeed PlayAnimation("track", speed*0.01, flags)
   * looping==1 → 0x11, else 0x14 (both loop-style; JS uses loop=true).
   * OnReportKey is synthesized from modelhook key crossings (no Aurora CB).
   */
  ensureTrackAnimation(){
    if(!(this.track instanceof GpuOdysseyModel)){ return; }
    const mgr = this.track.animationManager;
    const cur = mgr?.currentAnimation;
    const want =
      this.track.odysseyAnimationMap?.get?.('track') ||
      this.track.odysseyAnimations?.[0];
    if(!want){ return; }
    if(!cur || cur !== want){
      // On its last loop the track plays once and stops at the end.
      this.track.playAnimation(want, this.num_loops !== 1);
    }
  }

  /** Where the player's model is: what enemy guns turn to. */
  getTargetPosition(out: Vector3 = new Vector3()): Vector3 {
    const model = this.models?.[0] || (this.container as Node);
    if(model && typeof (model as any).getWorldPosition === 'function'){
      return (model as Node).getWorldPosition(out);
    }
    return out.copy(this.sphere?.center || this.position);
  }

  /**
   * Where enemy shots go: the model's world position + Target_Offset, turned
   * the opposite way to the model.
   */
  getTargetAimPoint(out: Vector3 = new Vector3()): Vector3 {
    const model =
      this.models?.[0] ||
      (this.container as Node) ||
      undefined;
    if(model && typeof (model as any).getWorldPosition === 'function'){
      (model as Node).getWorldPosition(out);
      if(this.targetOffset.lengthSq() > 0){
        const q = MiniGamePlayer._aimQuatScratch;
        (model as Node).getWorldQuaternion(q);
        q.invert();
        MiniGamePlayer._aimOffScratch
          .copy(this.targetOffset)
          .applyQuaternion(q);
        out.add(MiniGamePlayer._aimOffScratch);
      }
      return out;
    }
    out.copy(this.sphere?.center || this.position);
    if(this.targetOffset.lengthSq() > 0){
      out.add(this.targetOffset);
    }
    return out;
  }

  /** Read FLOAT from template; optional legacy alias. */
  private readFloatField(label: string, legacy?: string): number {
    const root = this.template?.RootNode;
    if(!root){ return 0; }
    if(root.hasField(label)){
      return root.getFieldByLabel(label).getValue() || 0;
    }
    if(legacy && root.hasField(legacy)){
      return root.getFieldByLabel(legacy).getValue() || 0;
    }
    return 0;
  }

  update(delta: number = 0){

    this.invince -= delta;
    if(this.invince < 0) this.invince = 0;

    // Capture model world pos before motion — the obstacle hit check segment start.
    this.getHitModelWorld(this.hitModelSegFrom);
    this.hitModelSegReady = true;

    // Update — OnHeartbeat (script index 4)
    // every frame when the ResRef is set; delta is unused (no 3s/6s timer).
    if(GameState.module){
      this.triggerHeartbeat();
    }

    this.sphere.radius = this.sphere_radius;
    // Sphere/audio use world pose; container.position is KeepInTunnel local offset.
    this.syncWorldSphereAndAudio();

    for(let i = 0; i < this.container.children.length; i++){
      const model = this.container.children[i] as GpuOdysseyModel;
      if(!model){
        continue;
      }
      if(model.bonesInitialized && model.visible){
        model.update(delta);
      }
    }
    updateOverlays(this.animationManagers, delta);

    // TrackFollowerPartDie / donedie — purge follower models when die ends.
    if(!this.alive){
      for(let i = this.models.length - 1; i >= 0; i--){
        const model = this.models[i];
        if(!(model instanceof GpuOdysseyModel)){
          (model as Node | undefined)?.parent?.remove?.(model as Node);
          (model as any)?.dispose?.();
          this.models.splice(i, 1);
          continue;
        }
        const cur = model.animationManager?.currentAnimation;
        if(!cur || cur.name?.toLowerCase?.() !== 'die'){
          model.parent?.remove(model);
          model.dispose?.();
          this.models.splice(i, 1);
        }
      }
      for(let i = 0; i < this.gunBanks.length; i++){
        this.gunBanks[i]?.update?.(delta);
      }
      if(!this.models.length){
        const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;
        if(mg?.player === this){
          this.disposeFollower();
          mg.player = undefined as any;
        }
      }
      return;
    }

    //this.animationManagers
    this.forceVector.set(0, 0, 0);

    // Player per-frame control — both minigame types, no running gate.
    this.applyAutoAcceleration(delta);

    switch(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type){
      case MiniGameType.SWOOPRACE: {
        const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;

        if(this.running){
          this.forceVector.set(0, this.speed * delta, 0);
        }

        // Control order: advance track → OnReportKey → DoInertia
        // into.acceleration → offset += velocity delta → KeepInTunnel.
        // Track Gob motion is Aurora "track" anim only — never translate the mesh.
        if(this.track instanceof GpuOdysseyModel){
          const rate = this.running ? this.trackAnimRate : 0;
          const animState = this.track.animationManager?.currentAnimationState;
          this.inertiaAnimT0 = typeof animState?.lastTime === 'number'
            ? animState.lastTime
            : (typeof animState?.elapsed === 'number' ? Math.max(0, animState.elapsed - delta * rate) : 0);
          this.track.update(delta * rate);
          // Only K1 swoops are thrown outward on bends; TSL has no inertia.
          if(miniGame.useInertia && this.running && GameState.GameKey != GameEngineType.TSL){
            this.emitInertiaKeysFromTrackAnim();
            this.applyInertia(delta);
          }
        }else if(this.track){
          this.track.updateMatrixWorld();
        }

        // Axis velocity delta → tunnel offset (not lateralForce*dt).
        miniGame.commitPhysicsToPlayer(delta);
        this.updateBankAnimation(this.lateralForce, delta);
        this.lateralForce = 0;

        // TSL Control — jumpSpeed * dt on Z, then gravity.
        // K1 has no MiniGame jumpSpeed field / SWMG_SetJumpSpeed.
        if(GameState.GameKey == GameEngineType.TSL){
          const jumpBefore = miniGame.jumpSpeed;
          this.playerOffset.z += jumpBefore * delta;
          miniGame.jumpSpeed = jumpBefore - MiniGame.JUMP_GRAVITY * delta;
          this.jumpVelcolity = miniGame.jumpSpeed;
        }

        this.keepSwoopInTunnel(miniGame);
        this.applySwoopTunnelOffset();

        if(this.boostVelocity > 0){
          this.boostVelocity -= (2 * delta);
        }else{
          this.boostVelocity = 0;
        }
      } break;
      case MiniGameType.TURRET: {
        const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;
        // : Aurora advances the track Gob; we must tick it (same rate as Go/SetSpeed).
        if(this.track instanceof GpuOdysseyModel){
          if(this.running){
            this.ensureTrackAnimation();
          }
          const rate = this.running ? this.trackAnimRate : 0;
          this.track.update(delta * rate);
        }else if(this.track){
          this.track.updateMatrixWorld();
        }
        // Aim from UpdateAxis/UpdateMouse → commitPhysicsToPlayer (degree offset → rotation).
        miniGame.commitPhysicsToPlayer(delta);
        break;
      }
    }

    for(let i = 0; i < this.gunBanks.length; i++){
      this.gunBanks[i].update(delta);
    }

    // After track/physics — refresh world sphere for bumps / audio.
    this.syncWorldSphereAndAudio();

    if(this.camera instanceof GpuOdysseyModel && this.camera.bonesInitialized && this.camera.visible){
      this.camera.update(delta);
      // Re-apply after anim — Control writes offset controllers after model tick.
      if(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type === MiniGameType.SWOOPRACE){
        this.applySwoopTunnelOffset();
      }
    }
    else if(!this.camera){
      // Prefer Models-list / Camera ResRef gob; fall back to any camerahook under container or track.
      this.resolveCameraModel();
      if(!this.camera){
        const camerahook =
          this.container.getObjectByName('camerahook') ||
          this.track?.getObjectByName?.('camerahook');
        if(camerahook)
          this.camera = camerahook.parent.parent as GpuOdysseyModel;
      }
    }

  }

  /**
   * Player per-frame auto-acceleration:
   * unless the previous frame bumped (0x1d4), move speed toward max_speed by
   * acceleration*dt — up when below, down when above — then SetSpeed.
   */
  applyAutoAcceleration(delta: number = 0){
    if(!this.skipAccelNextFrame && this.speed !== this.speed_max){
      const step = delta * (this.accelPerSec || 0);
      let next: number;
      if(this.speed_max <= this.speed){
        next = this.speed - step;
        if(next <= this.speed_max){ next = this.speed_max; }
      }else{
        next = this.speed + step;
        if(next >= this.speed_max){ next = this.speed_max; }
      }
      this.setFollowerSpeed(next);
    }
    this.skipAccelNextFrame = false;
  }

  updatePaused(delta: number = 0){

  }

  damage(damage = 0){
    if(this.alive){
      // path: AdjustHitPoints → OnDamage (script or default apply + anims).
      this.adjustHitPoints(-damage, 0);
    }
  }

  /**
   * OnDeath.
   * skipScript=true = default path (OnDeath(1)).
   */
  die(skipScript: boolean = false){
    if(!this.alive){ return; }

    if(!skipScript){
      // Dead bit is set before OnDeath(0) (OnDamage / OnHitObstacle), so a
      // scripted OnDeath runs exactly once.
      if(this.deadBit){ return; }
      this.deadBit = true;
      const instance = this.scripts[ScriptHook.MGPlayerOnDeath];
      if(instance){
        instance.run(this, 0);
        return;
      }
    }

    this.deadBit = true;
    this.alive = false;
    this.stopTrack();
    void this.trackFollowerAudio.playDeathSound();

    for(let i = this.models.length - 1; i >= 0; i--){
      const model = this.models[i];
      if(!(model instanceof GpuOdysseyModel) || !model.bonesInitialized){
        model?.parent?.remove(model);
        model?.dispose?.();
        this.models.splice(i, 1);
        continue;
      }
      const dieAnim = model.odysseyAnimationMap?.get?.('die');
      if(!dieAnim){
        model.parent?.remove(model);
        model.dispose?.();
        this.models.splice(i, 1);
        continue;
      }
      model.playAnimation(dieAnim, false);
    }

    // OnDeath → each gun bank Die.
    for(let i = 0; i < this.gunBanks.length; i++){
      this.gunBanks[i]?.die?.();
    }

    // : if models empty → SetPlayer(null).
    if(!this.models.length){
      const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;
      if(mg?.player === this){
        this.disposeFollower();
        mg.player = undefined as any;
      }
    }
  }

  /** Go — Ready_01, track anim @ speed*0.01, running bit, engine.
   * Also RegisterCallBack(OnReportKey) when UseInertia path active — see emitInertiaKeysFromTrackAnim. */
  go(){
    if(this.running || !this.alive){ return; }

    for(let i = 0; i < this.models.length; i++){
      const model = this.models[i];
      if(model instanceof GpuOdysseyModel && model.bonesInitialized){
        model.playAnimation('Ready_01', true);
      }
    }

    this.setFollowerSpeed(this.speed);
    this.ensureTrackAnimation();
    this.running = true;
    this.clearInertiaKeyBuffers();
    this.syncWorldSphereAndAudio();
    this.trackFollowerAudio.go(
      MiniGamePlayer._worldPos.x,
      MiniGamePlayer._worldPos.y,
      MiniGamePlayer._worldPos.z
    );
  }

  /**
   * Stop
   * PlayAnimation("track", 0, flags) then clear running + engine Stop.
   * (Not a hard stopAnimation — disposeFollower hard-stops after this.)
   */
  stopTrack(){
    if(this.track instanceof GpuOdysseyModel && this.running){
      const want =
        this.track.odysseyAnimationMap?.get?.('track') ||
        this.track.odysseyAnimations?.[0];
      if(want){
        this.track.playAnimation(want, true);
      }
      this.trackAnimRate = 0;
    }
    this.running = false;
    this.trackFollowerAudio.stop();
  }

  /**
   * SWMG_SetFollowerPosition (TSL): back to the start of the track with no
   * motion, whatever position the script gives.
   */
  resetToTrackStart(){
    if(this.track instanceof GpuOdysseyModel){
      this.track.playAnimation('track', true);
    }
    this.trackAnimRate = 0;
    getDefaultRuntimeContext().getModule()?.area?.miniGame?.clearAxisPhysics?.();
    this.playerOffset.set(0, 0, 0);
    this.applySwoopTunnelOffset();
  }

  /**
   * Tear down follower for RestartMiniGame / DestroyMiniGameObject / area dispose.
   * Does not destroy shared LYT proto tracks — only owned follower track instances.
   */
  disposeFollower(){
    this.stopTrack();
    // SetCamera detach — camera must not stay parented under disposed HUD.
    if(FollowerCamera.mgCameraHookAttached){
      const hook = this.camera?.camerahook;
      if(!hook || FollowerCamera.camera.parent === hook){
        FollowerCamera.detachMinigameCamera();
      }
    }
    if(this.track instanceof GpuOdysseyModel){
      this.track.stopAnimation?.();
    }
    this.alive = false;
    this.unbindAnimPlayEvents();
    this.trackFollowerAudio.destroy?.();

    for(let i = 0; i < this.gunBanks.length; i++){
      const bank = this.gunBanks[i];
      while(bank.bullets?.length){
        const b = bank.bullets.pop();
        b?.disposeBullet?.();
      }
      bank.removeGunModel?.();
    }
    this.gunBanks.length = 0;

    for(let i = 0; i < this.models.length; i++){
      const model = this.models[i];
      model?.parent?.remove(model);
      model?.dispose?.();
    }
    this.models.length = 0;

    this.container?.removeFromParent?.();
    this.no_rotate?.removeFromParent?.();
    DebugDraw.remove(this.debugDrawId);

    if(this.ownsTrack && this.track){
      this.track.parent?.remove(this.track);
      (this.track as GpuOdysseyModel).dispose?.();
      this.ownsTrack = false;
    }
    this.track = new Group();
    MiniGameObjectArray.unregister(this);
  }

  /**
   * AdjustHitPoints — queue hp_adjust then OnDamage(0).
   * SetFollowerHitPoints → SetHitPoints (nAbsolute path; only if nHP > 0).
   * The Adjust script command pops one int only — nAbsolute is unused by Adjust.
   */
  adjustHitPoints(nHP = 0, nAbsolute = 0){
    if(nAbsolute){
      if(nHP > 0){
        this.hit_points = nHP;
      }
      return;
    }
    this.lastHPChange = nHP;
    this.onDamaged(false);
  }

  /**
   * OnDamage
   * param 0: OnDamage script if present (return; script may SWMG_OnDamage).
   * else / param 1: apply lastHPChange, damage anims, death if HP ≤ 0.
   */
  applyQueuedHitPoints(){
    const adjust = this.lastHPChange;
    let hp = this.hit_points + adjust;
    this.hit_points = hp;
    if(adjust < 0){
      if(hp > 0){
        this.playAnimation('damage', 0, 0, 0);
        this.playAnimation('Ready_01', 1, 1, 0);
      }else if(this.alive){
        this.die(false);
      }
    }else{
      if(this.max_hps > 0 && hp > this.max_hps){
        this.hit_points = this.max_hps;
      }
    }
  }

  startInvulnerability(){
    this.invince = this.invince_period || 0;
  }

  shoot(){
    switch(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type){
      case MiniGameType.SWOOPRACE:
        // K1 → Fire; TSL → jump (SetJumpSpeed / player hop).
        if(GameState.GameKey == GameEngineType.TSL){
          this.jump();
        }else{
          this.fire();
        }
      break;
      case MiniGameType.TURRET:
        this.fire();
      break;
    }
  }

  /**
   * TSL swoop jump key: runs the player's OnBrake script, which decides
   * whether to jump (SWMG_SetJumpSpeed). Nothing else makes the swoop jump.
   * K1 has no jump; its key fires.
   */
  jump(){
    if(GameState.GameKey != GameEngineType.TSL){ return; }
    const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    if(!miniGame || miniGame.type !== MiniGameType.SWOOPRACE){ return; }
    this.onBrake();
  }

  /**
   * Control bank curve + AdjustPosition
   * accumulate/decay continuous `bankMagnitude`, map ABS to level −10..10, play
   * Ready_01 / BankL_## / BankR_## when the discrete level changes.
   *
   * @param lateralInput signed raw axis x in [−1, 1] (keys and stick alike).
   */
  updateBankAnimation(lateralInput: number, delta: number = 0){
    if(delta < 0){ delta = 0; }

    const BANK_SNAP = 0.255;
    const signOf = (v: number) => (v < 0 ? -1 : 1);

    if(lateralInput !== 0){
      const step = delta * lateralInput;
      this.bankDecayLatched = false;
      const mag = Math.abs(this.bankMagnitude);
      const sameSign =
        (lateralInput < 0 && this.bankMagnitude < 0) ||
        (lateralInput > 0 && this.bankMagnitude > 0);
      // Same-sign accumulate only while |mag| < 0.25; at/above plateau, hold.
      if(sameSign){
        if(mag < 0.25){
          let next = this.bankMagnitude + step;
          if(next >= 0.25){ next = BANK_SNAP; }
          else if(next <= -0.25){ next = -BANK_SNAP; }
          this.bankMagnitude = next;
        }
      }else{
        this.bankMagnitude = step;
      }
    }else if(this.bankMagnitude !== 0){
      const sgn = signOf(this.bankMagnitude);
      let mag = Math.abs(this.bankMagnitude);
      // First decay frame: snap into plateaus when inside those bands.
      if(!this.bankDecayLatched){
        if(mag >= 0.23 && mag < 0.235){
          mag = 0.235;
        }else if(mag >= 0.17 && mag < 0.175){
          mag = 0.175;
        }else if(mag >= 0.1 && mag < 0.105){
          mag = 0.105;
        }else if(mag >= 0.042 && mag < 0.047){
          mag = 0.042;
        }
        this.bankMagnitude = sgn * mag;
        this.bankDecayLatched = true;
      }
      const decay = sgn * delta;
      if(Math.abs(decay) <= Math.abs(this.bankMagnitude)){
        this.bankMagnitude -= decay;
      }else{
        this.bankMagnitude = 0;
      }
    }

    // A TSL swoop stays level while its steering is switched off, as before the start.
    const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    if(GameState.GameKey == GameEngineType.TSL && miniGame?.type === MiniGameType.SWOOPRACE && miniGame.lateralAccel === 0){ return; }

    const level = MiniGamePlayer.bankMagnitudeToLevel(this.bankMagnitude);
    if(level === this.bankLevel){ return; }
    this.bankLevel = level;

    let anim = 'Ready_01';
    if(this.bankLevel !== 0){
      const side = this.bankLevel > 0 ? 'R' : 'L';
      const n = Math.abs(this.bankLevel);
      anim = `Bank${side}_${n < 10 ? '0' : ''}${n}`;
    }
    this.playAnimation(anim, 1, 0, 0);
  }

  /**
   * Control — map |bankMagnitude| thresholds → bank level 0..10.
   */
  static bankMagnitudeToLevel(magnitude: number): number {
    const sgn = magnitude < 0 ? -1 : magnitude > 0 ? 1 : 0;
    if(!sgn){ return 0; }
    const a = Math.abs(magnitude);
    let n = 0;
    if(a >= 0.25){ n = 10; }
    else if(a >= 0.24){ n = 9; }
    else if(a >= 0.23){ n = 8; }
    else if(a >= 0.2){ n = 7; }
    else if(a >= 0.17){ n = 6; }
    else if(a >= 0.135){ n = 5; }
    else if(a >= 0.1){ n = 4; }
    else if(a >= 0.071){ n = 3; }
    else if(a >= 0.042){ n = 2; }
    else if(a >= 0.021){ n = 1; }
    return sgn * n;
  }

  clearInertiaKeyBuffers(){
    this.inertiaKeysTrigger.length = 0;
    this.inertiaKeysReport.length = 0;
  }

  /**
   * OnReportKey stand-in — for each modelhook Position key crossed
   * append to follower.trigger list; Orientation keys → list.
   * World-bakes Aurora local key values for DoInertia (expects world pos/quat).
   */
  emitInertiaKeysFromTrackAnim(){
    const trackModel = this.track as GpuOdysseyModel;
    const animMgr = trackModel?.animationManager;
    const anim = animMgr?.currentAnimation;
    const state = animMgr?.currentAnimationState;
    if(!anim || !state || !anim.nodes?.length){ return; }

    const animNode = anim.nodes.find(
      (n) => n?.name && n.name.toLowerCase() === 'modelhook'
    );
    if(!animNode){ return; }

    const t0 = this.inertiaAnimT0;
    const t1 = typeof state.elapsed === 'number' ? state.elapsed : t0;
    if(!(t1 > t0)){ return; }

    const posCtrl = animNode.controllers?.get?.(OdysseyModelControllerType.Position);
    const oriCtrl = animNode.controllers?.get?.(OdysseyModelControllerType.Orientation);
    const posFrames: IOdysseyControllerFrameGeneric[] = posCtrl?.data;
    const oriFrames: IOdysseyControllerFrameGeneric[] = oriCtrl?.data;

    const hook = trackModel.getObjectByName?.('modelhook');
    const parent = hook?.parent;
    if(parent){ parent.updateWorldMatrix(true, false); }
    const parentWorld = parent?.matrixWorld || trackModel.matrixWorld;
    // Animation position keys are offsets from the hook's rest position, as
    // the animation player applies them. Without it a key lands tens of units
    // from the live hook, and crossing one flung the swoop sideways.
    const restPosition = (hook as { odysseyModelNode?: { controllers?: Map<number, { data?: IOdysseyControllerFrameGeneric[] }> } } | undefined)
      ?.odysseyModelNode?.controllers?.get?.(OdysseyModelControllerType.Position)?.data?.[0];

    if(posFrames?.length){
      for(let i = 0; i < posFrames.length; i++){
        const t = posFrames[i]?.time;
        if(typeof t !== 'number' || !(t > t0 && t <= t1)){ continue; }
        const key: SWMGKeyInfo = {
          time: t,
          position: new Vector3(),
          orientation: new Quaternion(),
          hasPosition: true,
          hasOrientation: false,
        };
        this.sampleHookWorldAt(posFrames, oriFrames, t, parentWorld, key.position, key.orientation, restPosition);
        this.inertiaKeysTrigger.push(key);
      }
    }

    if(oriFrames?.length){
      for(let i = 0; i < oriFrames.length; i++){
        const t = oriFrames[i]?.time;
        if(typeof t !== 'number' || !(t > t0 && t <= t1)){ continue; }
        // Skip if Position already emitted at same time (avoid duplicate merge events).
        if(posFrames?.some((f) => f?.time === t)){ continue; }
        const key: SWMGKeyInfo = {
          time: t,
          position: new Vector3(),
          orientation: new Quaternion(),
          hasPosition: false,
          hasOrientation: true,
        };
        this.sampleHookWorldAt(posFrames || [], oriFrames, t, parentWorld, key.position, key.orientation, restPosition);
        this.inertiaKeysReport.push(key);
      }
    }
  }

  /**
   * UseInertia: Control merges OnReportKey buffers → DoInertia
   * per segment, then remainder to live modelhook; clears counts each frame.
   * DoInertia results accumulate into MiniGame.acceleration (physicsNext),
   * not playerOffset — offset only receives the axis velocity delta afterward.
   */
  applyInertia(delta: number){
    const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    const hook = this.track?.getObjectByName?.('modelhook');
    if(!miniGame || !hook || delta <= 0){ return; }

    this.track.updateMatrixWorld(true);
    hook.getWorldPosition(this.inertiaHookCurr);
    hook.getWorldQuaternion(this.inertiaHookQuat);

    if(!this.inertiaReady){
      this.inertiaHookPrev.copy(this.inertiaHookCurr);
      this.inertiaVelocity.set(0, 0, 0);
      this.inertiaReady = true;
      this.clearInertiaKeyBuffers();
      return;
    }

    const accel = miniGame.physicsNext.acceleration;
    const merged = this.mergeInertiaKeyBuffers();
    this.inertiaSegPrev.copy(this.inertiaHookPrev);
    this.inertiaSegQuat.copy(this.inertiaHookQuat);
    let tCursor = this.inertiaAnimT0;

    for(let i = 0; i < merged.length; i++){
      const key = merged[i];
      const dt = key.time - tCursor;
      if(dt > 0){
        if(key.hasPosition){
          this.inertiaSegCurr.copy(key.position);
        }else{
          this.inertiaSegCurr.copy(this.inertiaSegPrev);
        }
        if(key.hasOrientation){
          this.inertiaSegQuat.copy(key.orientation);
        }
        this.doInertia(
          this.inertiaSegPrev,
          this.inertiaSegCurr,
          this.inertiaSegQuat,
          dt,
          this.inertiaOut
        );
        accel.add(this.inertiaOut);
        this.inertiaSegPrev.copy(this.inertiaSegCurr);
      }else{
        // Zero-dt / same-time key: update pose state only (Control coalesces).
        if(key.hasOrientation){ this.inertiaSegQuat.copy(key.orientation); }
        if(key.hasPosition){ this.inertiaSegPrev.copy(key.position); }
      }
      tCursor = key.time;
    }

    // Frame remainder → live modelhook (final DoInertia with leftover dt).
    const t1 = this.inertiaAnimT0 + delta;
    const trackModel = this.track as GpuOdysseyModel;
    const elapsed = trackModel?.animationManager?.currentAnimationState?.elapsed;
    const tEnd = typeof elapsed === 'number' && elapsed > this.inertiaAnimT0 ? elapsed : t1;
    const rem = tEnd - tCursor;
    if(rem > 1e-8){
      this.doInertia(
        this.inertiaSegPrev,
        this.inertiaHookCurr,
        this.inertiaHookQuat,
        rem,
        this.inertiaOut
      );
      accel.add(this.inertiaOut);
      this.inertiaSegPrev.copy(this.inertiaHookCurr);
      this.inertiaSegQuat.copy(this.inertiaHookQuat);
    }

    this.inertiaHookPrev.copy(this.inertiaSegPrev);
    this.inertiaHookCurr.copy(this.inertiaSegPrev);
    this.inertiaHookQuat.copy(this.inertiaSegQuat);
    this.clearInertiaKeyBuffers();
  }

  /**
   * Control merge of two 0x24 lists by ascending time.
   * Rewrites absolute times stay absolute here; segment dts computed in applyInertia.
   */
  mergeInertiaKeyBuffers(): SWMGKeyInfo[] {
    const out = MiniGamePlayer._mergeOrder;
    out.length = 0;
    const a = this.inertiaKeysTrigger;
    const b = this.inertiaKeysReport;
    let i = 0;
    let j = 0;
    while(i < a.length || j < b.length){
      if(j >= b.length || (i < a.length && a[i].time <= b[j].time)){
        out.push(a[i++]);
      }else{
        out.push(b[j++]);
      }
    }
    return out;
  }

  /**
   * Evaluate modelhook local Position/Orientation at anim time → world.
   * Position keys are offsets from `restPosition` (the hook's rest position).
   */
  sampleHookWorldAt(
    posFrames: IOdysseyControllerFrameGeneric[],
    oriFrames: IOdysseyControllerFrameGeneric[] | undefined,
    time: number,
    parentWorld: Matrix4,
    outPos: Vector3,
    outQuat: Quaternion,
    restPosition?: { x?: number; y?: number; z?: number }
  ){
    if(posFrames?.length){
      const pos = this.sampleVec3Frame(posFrames, time);
      outPos.set(pos.x, pos.y, pos.z);
    }else{
      outPos.set(0, 0, 0);
    }
    if(restPosition){
      outPos.x += restPosition.x ?? 0;
      outPos.y += restPosition.y ?? 0;
      outPos.z += restPosition.z ?? 0;
    }
    if(oriFrames?.length){
      const o = this.sampleQuatFrame(oriFrames, time);
      outQuat.set(o.x, o.y, o.z, o.w);
    }else{
      outQuat.identity();
    }
    this.inertiaLocalMat.compose(outPos, outQuat, this.inertiaScratch.set(1, 1, 1));
    this.inertiaWorldMat.multiplyMatrices(parentWorld, this.inertiaLocalMat);
    this.inertiaWorldMat.decompose(outPos, outQuat, this.inertiaScratch);
  }

  sampleVec3Frame(frames: IOdysseyControllerFrameGeneric[], time: number): { x: number; y: number; z: number } {
    if(frames.length === 1){
      const f = frames[0];
      return { x: f.x ?? 0, y: f.y ?? 0, z: f.z ?? 0 };
    }
    if(time <= frames[0].time){
      const f = frames[0];
      return { x: f.x ?? 0, y: f.y ?? 0, z: f.z ?? 0 };
    }
    const last = frames[frames.length - 1];
    if(time >= last.time){
      return { x: last.x ?? 0, y: last.y ?? 0, z: last.z ?? 0 };
    }
    for(let i = 0; i < frames.length - 1; i++){
      const a = frames[i];
      const b = frames[i + 1];
      if(time >= a.time && time <= b.time){
        const span = b.time - a.time;
        const fl = span > 0 ? (time - a.time) / span : 0;
        return {
          x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * fl,
          y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * fl,
          z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * fl,
        };
      }
    }
    return { x: last.x ?? 0, y: last.y ?? 0, z: last.z ?? 0 };
  }

  sampleQuatFrame(frames: IOdysseyControllerFrameGeneric[], time: number): { x: number; y: number; z: number; w: number } {
    if(frames.length === 1){
      const f = frames[0];
      return { x: f.x ?? 0, y: f.y ?? 0, z: f.z ?? 0, w: f.w ?? 1 };
    }
    if(time <= frames[0].time){
      const f = frames[0];
      return { x: f.x ?? 0, y: f.y ?? 0, z: f.z ?? 0, w: f.w ?? 1 };
    }
    const last = frames[frames.length - 1];
    if(time >= last.time){
      return { x: last.x ?? 0, y: last.y ?? 0, z: last.z ?? 0, w: last.w ?? 1 };
    }
    for(let i = 0; i < frames.length - 1; i++){
      const a = frames[i];
      const b = frames[i + 1];
      if(time >= a.time && time <= b.time){
        const span = b.time - a.time;
        const fl = span > 0 ? (time - a.time) / span : 0;
        this.inertiaHookQuat.set(a.x ?? 0, a.y ?? 0, a.z ?? 0, a.w ?? 1);
        this.inertiaSegQuat.set(b.x ?? 0, b.y ?? 0, b.z ?? 0, b.w ?? 1);
        this.inertiaHookQuat.slerp(this.inertiaSegQuat, fl);
        return {
          x: this.inertiaHookQuat.x,
          y: this.inertiaHookQuat.y,
          z: this.inertiaHookQuat.z,
          w: this.inertiaHookQuat.w,
        };
      }
    }
    return { x: last.x ?? 0, y: last.y ?? 0, z: last.z ?? 0, w: last.w ?? 1 };
  }

  /**
   * DoInertia
   * vel = (curr−prev)/dt; project (prevVel−vel) off BumpPlane; store vel;
   * return Inverse(quat) * tangential (scale 1.0).
   */
  doInertia(
    prevPos: Vector3,
    currPos: Vector3,
    quat: Quaternion,
    dt: number,
    out: Vector3 = new Vector3()
  ): Vector3 {
    const miniGame = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    if(!miniGame || dt <= 0){
      return out.set(0, 0, 0);
    }

    miniGame.bumpPlaneNormal(quat, this.inertiaPlane);
    this.inertiaScratch.copy(currPos).sub(prevPos).divideScalar(dt);
    out.copy(this.inertiaVelocity).sub(this.inertiaScratch);
    const along = out.dot(this.inertiaPlane);
    out.x -= this.inertiaPlane.x * along;
    out.y -= this.inertiaPlane.y * along;
    out.z -= this.inertiaPlane.z * along;
    this.inertiaVelocity.copy(this.inertiaScratch);
    // Inverse(quat) * tangential — FLOAT scale is 1.0.
    this.inertiaInverse.copy(quat).invert();
    out.applyQuaternion(this.inertiaInverse);
    return out;
  }

  /**
   * Clamps the swoop to its tunnel. In TSL, a swoop pinned against the side
   * of the tunnel loses its sideways speed, so steering away starts at once
   * instead of first cancelling the push into the wall. K1 keeps it.
   */
  keepSwoopInTunnel(miniGame: { physicsPrev: { acceleration: Vector3 }; physicsNext: { acceleration: Vector3 } }){
    const xBefore = this.playerOffset.x;
    this.keepInTunnel(this.playerOffset);
    if(GameState.GameKey == GameEngineType.TSL && Math.abs(xBefore - this.playerOffset.x) > 0.01){
      miniGame.physicsPrev.acceleration.x = 0;
      miniGame.physicsNext.acceleration.x = 0;
    }
  }

  /**
   * KeepInTunnel / TSL.
   * Type 1: clamp offset to origin±tunnel. Type 2 infinite: degrees past 359 lose a full turn,
   * those below 0 gain one.
   */
  keepInTunnel(offset: Vector3){
    const type = getDefaultRuntimeContext().getModule()?.area?.miniGame?.type;

    const clampAxis = (
      value: number,
      infinite: number,
      origin: number,
      neg: number,
      pos: number
    ): number => {
      if(infinite === 0){
        const max = origin + pos;
        const min = origin + neg;
        if(value > max){ return max; }
        if(value < min){ return min; }
        return value;
      }
      if(type === MiniGameType.TURRET){
        if(value < 0){ return value + 360; }
        if(value > 359){ return value - 360; }
      }
      return value;
    };

    offset.x = clampAxis(offset.x, this.tunnelInfinite.x, this.origin.x, this.tunnel.neg.x, this.tunnel.pos.x);
    offset.y = clampAxis(offset.y, this.tunnelInfinite.y, this.origin.y, this.tunnel.neg.y, this.tunnel.pos.y);
    offset.z = clampAxis(offset.z, this.tunnelInfinite.z, this.origin.z, this.tunnel.neg.z, this.tunnel.pos.z);
  }

  /**
   * Sphere + engine audio need world coords. container.position is KeepInTunnel
   * local offset under modelhook — do not overwrite it.
   */
  syncWorldSphereAndAudio(){
    this.container.updateMatrixWorld?.(true);
    this.container.getWorldPosition(MiniGamePlayer._worldPos);
    this.sphere.center.copy(MiniGamePlayer._worldPos);
    this.trackFollowerAudio?.updatePosition?.(
      MiniGamePlayer._worldPos.x,
      MiniGamePlayer._worldPos.y,
      MiniGamePlayer._worldPos.z
    );
  }

  /**
   * World position of primary follower model (or container) for the part hit test segments.
   */
  getHitModelWorld(out: Vector3): Vector3 {
    const model = this.models?.[0];
    if(model){
      model.updateMatrixWorld?.(true);
      return model.getWorldPosition(out);
    }
    this.container.updateMatrixWorld?.(true);
    return this.container.getWorldPosition(out);
  }

  /**
   * Named collision part on loaded follower Gobs (`hitbullet`).
   */
  getHitPart(partName: string): Node | undefined {
    const key = partName.toLowerCase();
    for(let i = 0; i < this.models.length; i++){
      const model = this.models[i];
      if(!model){ continue; }
      const node = model.nodes?.get?.(key) || model.getObjectByName?.(partName);
      if(node){ return node; }
    }
    return undefined;
  }

  /**
   * Obstacle hit check
   * Requires obstacle Gob "hitbump" part + follower models.size != 0, then the part hit test.
   * No proximity fallback (that falsely killed turret players with large Sphere_Radius).
   */
  tryHitObstacle(obstacle: MiniGameObstacle){
    // The obstacle hit check does not gate on invulnerability — scripts do.
    // No per-obstacle latch: the prev→cur segment test fires once per crossing,
    // so accel pads trigger again on later laps.
    if(!this.alive || this.deadBit){ return; }
    if(!obstacle){ return; }
    if(!obstacle.models?.length){ return; }
    // The obstacle hit check requires follower models.size != 0.
    if(!this.models?.length){ return; }

    let hit = false;
    const from = this.hitModelSegReady
      ? this.hitModelSegFrom
      : this.getHitModelWorld(MiniGamePlayer._tmpHitModel);
    const to = this.getHitModelWorld(MiniGamePlayer._tmpHitBump);

    for(let i = 0; i < obstacle.models.length; i++){
      const root = obstacle.models[i];
      if(!root){ continue; }
      const hitPart = root.nodes?.get?.('hitbump') || root.getObjectByName?.('hitbump');
      if(!hitPart){ continue; }
      if(hitCheckPart(root, hitPart, from, to)){
        hit = true;
        break;
      }
    }
    if(!hit){ return; }

    const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    if(mg){ mg.lastFollowerHit = this; mg.lastObstacleHit = obstacle; }
    obstacle.lastFollowerHit = this;
    this.lastObstacleHit = obstacle;

    // K1 runs the player's OnHitObstacle, then the obstacle's OnHitFollower.
    // TSL runs only one: the obstacle's OnHitFollower when it has one,
    // otherwise the player's OnHitObstacle.
    if(GameState.GameKey == GameEngineType.TSL){
      if(obstacle.scripts?.[ScriptHook.MGObstacleOnHitFollower]){
        obstacle.onHitFollower(this);
      }else{
        this.onHitObstacle(obstacle);
      }
      return;
    }
    this.onHitObstacle(obstacle);
    obstacle.onHitFollower(this);
  }

  /**
   * Player fire — fire each gun bank only. OnFire runs from
   * the gun's "startfire" anim event (FireGunCallback → the bank's OnFire),
   * so it never runs while a bank is on cooldown.
   */
  fire(){
    for(let i = 0; i < this.gunBanks.length; i++){
      this.gunBanks[i].fire();
    }
  }

  /** Place the player in the tunnel: metres in a race, degrees in a turret. */
  setOffset(offset: { x: number; y: number; z: number }){
    this.playerOffset.set(offset.x, offset.y, offset.z);
    this.keepInTunnel(this.playerOffset);
    if(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type === MiniGameType.TURRET){
      this.applyTurretOffsetRotation();
    }else{
      this.applySwoopTunnelOffset();
    }
  }

  /** The centre of the tunnel. Until the player starts moving, they sit on it. */
  setOrigin(origin: { x: number; y: number; z: number }){
    this.origin.x = origin.x;
    this.origin.y = origin.y;
    this.origin.z = origin.z;
    if(!this.running){ this.playerOffset.set(origin.x, origin.y, origin.z); }
  }

  /**
   * Turret aim: playerOffset is degrees (ori controllers 0x3ea/0x3eb).
   * Sync container.rotation (radians) from offset after KeepInTunnel.
   */
  applyTurretOffsetRotation(){
    this.rotation.set(
      MathUtils.degToRad(this.playerOffset.x),
      MathUtils.degToRad(this.playerOffset.y),
      MathUtils.degToRad(this.playerOffset.z)
    );
  }

  /**
   * Control — after KeepInTunnel, write offset to rotating
   * model controllers (0x3ea) and camera Gob controller (0x3eb).
   * CameraRotate==0 parents the camera to modelhook as a sibling of container;
   * both must share playerOffset so the bike stays tunnel-centered on screen.
   */
  applySwoopTunnelOffset(){
    this.container.position.set(
      this.playerOffset.x,
      this.playerOffset.y,
      this.playerOffset.z
    );
    const camera = this.camera;
    if(camera instanceof GpuOdysseyModel && camera.parent !== this.container){
      camera.position.set(
        this.playerOffset.x,
        this.playerOffset.y,
        this.playerOffset.z
      );
    }
  }

  rotate(axis = 'x', amount = 0){
    // Turret tunnels are degrees in GFF; rotation is stored in radians.
    const toRadLimit = (deg: number) => MathUtils.degToRad(deg);
    const type = getDefaultRuntimeContext().getModule()?.area?.miniGame?.type;
    const useDeg = type === MiniGameType.TURRET;

    const limPos = (v: number) => useDeg ? toRadLimit(v) : v;
    const limNeg = (v: number) => useDeg ? toRadLimit(v) : v;

    switch(axis){
      case 'x':
        this.rotation.x += amount;
        if(this.tunnelInfinite.x === 0){
          if(this.rotation.x > limPos(this.tunnel.pos.x))
            this.rotation.x = limPos(this.tunnel.pos.x);
          if(this.rotation.x < limNeg(this.tunnel.neg.x))
            this.rotation.x = limNeg(this.tunnel.neg.x);
        }
      break;
      case 'y':
        this.rotation.y += amount;
        if(this.tunnelInfinite.y === 0){
          if(this.rotation.y > limPos(this.tunnel.pos.y))
            this.rotation.y = limPos(this.tunnel.pos.y);
          if(this.rotation.y < limNeg(this.tunnel.neg.y))
            this.rotation.y = limNeg(this.tunnel.neg.y);
        }
      break;
      case 'z':
        this.rotation.z += amount;
        if(this.tunnelInfinite.z === 0){
          if(this.rotation.z > limPos(this.tunnel.pos.z))
            this.rotation.z = limPos(this.tunnel.pos.z);
          if(this.rotation.z < limNeg(this.tunnel.neg.z))
            this.rotation.z = limNeg(this.tunnel.neg.z);
        }
      break;
    }

    this.rotation.x = Utility.NormalizeRadian(this.rotation.x);
    this.rotation.y = Utility.NormalizeRadian(this.rotation.y);
    this.rotation.z = Utility.NormalizeRadian(this.rotation.z);
  }

  playAnimation(name = '', bLooping = 0, bQueue = 0, bOverlay = 0){
    // A turret's camera is a model of its own and plays the same clips, such as the HUD's.
    const camera = this.camera;
    const models = camera instanceof GpuOdysseyModel && !this.models.includes(camera) ? [...this.models, camera] : this.models;
    playMiniGameAnimation(this.animationManagers, models, name, !!bLooping, !!bQueue, !!bOverlay);
  }

  removeAnimation(name = ''){
    // const padding = ' ';
    //console.log(`remove: ${name}${padding}`.substring(0, 20));
    removeOverlays(this.animationManagers, name);
  }

  updateCollision(delta = 0){

    if(!GameState.module || !GameState.module.area)
      return;

    let _axisFront = this.forceVector.clone();
    let _oPosition = this.position.clone();

    //this.getCurrentRoom;
    const hitdist = this.sphere_radius;
    const hitdist_half = hitdist/2;

    this.box.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    this.box.translate(this.position);
    this.box.translate(_axisFront);

    const box = this.box.clone();

    //START Gravity
    GameState.raycaster.far = 10;
    let scratchVec3 = new Vector3(0, 0, 2);
    let playerFeetRay = this.position.clone().add( ( scratchVec3 ) );
    GameState.raycaster.ray.origin.set(playerFeetRay.x,playerFeetRay.y,playerFeetRay.z);
    GameState.raycaster.ray.direction.set(0, 0,-1);

    let obj = undefined;

    if(!this.room) this.getCurrentRoom();

    if(this.room){

      //START: PLACEABLE COLLISION
      this.tmpPos = this.position.clone().add(this.forceVector);
      let plcEdgeLines = [];
      let face;
      let edge;
      let line;
      let closestPoint = new Vector3(0, 0, 0);
      let distance;
      let plcCollision = false;
      /*for(let j = 0, jl = this.room.placeables.length; j < jl; j++){
        obj = this.room.placeables[j];
        if(obj && obj.walkmesh && obj.model && obj.model.visible){
          obj.box.setFromObject(obj.model);
          if(obj.box.intersectsBox(box) || obj.box.containsBox(box)){
            for(let l = 0, ll = obj.walkmesh.edgeKeys.length; l < ll; l++){
              edge = obj.walkmesh.edges[obj.walkmesh.edgeKeys[l]];
              edge.line.closestPointToPoint(this.tmpPos, true, closestPoint);
              distance = closestPoint.distanceTo(this.tmpPos);
              if(distance < hitdist_half){
                plcEdgeLines.push({
                  object: obj,
                  line: line,
                  closestPoint: closestPoint.clone(),
                  distance: distance,
                  maxDistance: hitdist_half,
                  position: this.position
                });
                plcCollision = true;
              }
            }
          }
        }
      }*/

      //END: PLACEABLE COLLISION

      //START: ROOM COLLISION
      if(!this.collisionManager.groundFace){
        this.findWalkableFace();
      }

      //room walkable edge check
      let roomCollision = false;
      for (const [index, edge] of this.room.collisionManager.walkmesh.edges) {
        if(edge && edge.transition == -1){
          edge.line.closestPointToPoint(this.tmpPos, true, closestPoint);
          distance = closestPoint.distanceTo(this.tmpPos);
          if(distance < hitdist_half){
            plcEdgeLines.push({
              object: this.room,
              line: edge.line,
              closestPoint: closestPoint.clone(),
              distance: distance,
              maxDistance: hitdist_half,
              position: this.position
            });
            roomCollision = true;
          }
        }
      }



      if(!(plcCollision && roomCollision)){
        if(plcEdgeLines.length){
          plcEdgeLines.sort((a, b) => (a.distance > b.distance) ? -1 : 1)
          let average = new Vector3();
          let edgeLine = undefined;
          let distanceOffset = 0;
          let force: Vector3;
          for(let i = 0, len = plcEdgeLines.length; i < len; i++){
            edgeLine = plcEdgeLines[i];
            distanceOffset = edgeLine.maxDistance - edgeLine.distance;
            force = edgeLine.closestPoint.clone().sub(edgeLine.position);
            force.multiplyScalar(distanceOffset * 2.5);
            force.z = 0;
            average.add( force.negate() );
          }
          this.position.copy(this.tmpPos);
          this.forceVector.copy(average.divideScalar(plcEdgeLines.length));
        }
      }else{
        this.forceVector.set(0, 0, 0);
      }
      //END: ROOM COLLISION

      //Check to see if we tp'd inside of a placeable
      if(this.forceVector.length()){
        this.tmpPos.copy(this.position).add(this.forceVector);
        for(let j = 0, jl = this.room.placeables.length; j < jl; j++){
          obj = this.room.placeables[j];
          if(obj && obj.collisionManager.walkmesh && obj.model && obj.model.visible){
            for(let i = 0, iLen = obj.collisionManager.walkmesh.faces.length; i < iLen; i++){
              face = obj.collisionManager.walkmesh.faces[i];
              if(face.triangle.containsPoint(this.tmpPos) && face.surfacemat.walk){
                //bail we should not be here
                this.forceVector.set(0, 0, 0);
                this.position.copy(_oPosition);
              }
            }
          }
        }

        //DETECT: ROOM TRANSITION
        for (const [index, edge] of this.room.collisionManager.walkmesh.edges) {
          if(edge && edge.transition >= 0){
            if(
              Utility.LineLineIntersection(
                this.position.x,
                this.position.y,
                this.position.x + this.forceVector.x,
                this.position.y + this.forceVector.y,
                edge.line.start.x,
                edge.line.start.y,
                edge.line.end.x,
                edge.line.end.y
              )
            ){
              this.attachToRoom(GameState.module.area.rooms[edge.transition]);
              break;
            }
          }
        }

        //update creature position
        this.position.add(this.forceVector);
        //DETECT: GROUND FACE
        this.lastRoom = this.room;
        this.collisionManager.lastGroundFace = this.collisionManager.groundFace;
        //this.groundFace = undefined;
        if(this.room){
          let face = this.room.findWalkableFace(this);
          if(!face){
            this.findWalkableFace();
          }
        }

        if(!this.collisionManager.groundFace){
          this.forceVector.set(0, 0, 0);
          this.position.copy(_oPosition);
          this.collisionManager.groundFace = this.collisionManager.lastGroundFace;
          this.attachToRoom(this.lastRoom);
          this.forceVector.set(0, 0, 0);
        }
      }
    }

    //END Gravity
    GameState.raycaster.far = Infinity;
    this.track.updateMatrixWorld();

    this.box.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    this.box.translate(this.position);
    this.box.translate(this.forceVector);

  }

  getCurrentRoom(){
    if(this instanceof GameObject){
      this.room = undefined;
      let aabbFaces = [];
      let intersects;// = GameState.raycaster.intersectOctreeObjects(meshesSearch);
      const box = this.box.clone();

      this.rooms = [];
      this.roomIds = [];
      for(let i = 0; i < GameState.module.area.rooms.length; i++){
        let room = GameState.module.area.rooms[i];
        let model = room.model;
        if(model){
          if(model.box.containsPoint(this.position)){
            this.roomIds.push(i);
          }
        }
      }

      if(box){
        for(let j = 0, jl = this.roomIds.length; j < jl; j++){
          let room = GameState.module.area.rooms[this.roomIds[j]];
          if(room && room.collisionManager.walkmesh && room.collisionManager.walkmesh.aabbNodes.length){
            aabbFaces.push({
              object: room,
              faces: room.collisionManager.walkmesh.getAABBCollisionFaces(box)
            });
          }
        }
      }

      let scratchVec3 = new Vector3(0, 0, 2);
      let playerFeetRay = this.position.clone().add(scratchVec3);
      GameState.raycaster.ray.origin.set(playerFeetRay.x,playerFeetRay.y,playerFeetRay.z);
      GameState.raycaster.ray.direction.set(0, 0,-1);

      for(let j = 0, jl = aabbFaces.length; j < jl; j++){
        let castableFaces = aabbFaces[j];
        intersects = castableFaces.object.collisionManager.walkmesh.raycast(GameState.raycaster, castableFaces.faces) || [];

        if(intersects.length){
          this.attachToRoom(castableFaces.object);
          return;
        }
      }
      if(this.roomIds.length){
        this.attachToRoom(GameState.module.area.rooms[this.roomIds[0]]);
        return;
      }
      this.findWalkableFace();
    }
  }

  findWalkableFace(){
    let face;
    let room;
    for(let i = 0, il = GameState.module.area.rooms.length; i < il; i++){
      room = GameState.module.area.rooms[i];
      if(room.collisionManager.walkmesh){
        for(let j = 0, jl = room.collisionManager.walkmesh.walkableFaces.length; j < jl; j++){
          face = room.collisionManager.walkmesh.walkableFaces[j];
          if(face.triangle.containsPoint(this.position)){
            this.collisionManager.groundFace = face;
            this.collisionManager.lastGroundFace = this.collisionManager.groundFace;
            this.collisionManager.surfaceId = this.collisionManager.groundFace.walkIndex;
            this.attachToRoom(room);
            face.triangle.closestPointToPoint(this.position, this.collisionManager.wm_c_point);
            this.position.z = this.collisionManager.wm_c_point.z + .005;
          }
        }
      }
    }
    return face;
  }

  load(){
    this.initProperties();
    this.loadScripts();
    DebugDraw.sphere(this.debugDrawId, DebugDrawChannel.COLLISION, this.sphere, 0x0000FF, 0.15);
    void this.trackFollowerAudio.load();
  }

  /**
   * Load Camera ResRef model. Resolves true on success.
   * Turret Load requires a successful camera (hard-fail).
   * Parenting is deferred to setCameraHook (after ForceSetTrack).
   */
  loadCamera(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if(!this.cameraName){
        resolve(false);
        return;
      }
      const resref = this.cameraName.replace(/\0[\s\S]*$/g,'').toLowerCase();
      MDLLoader.loader.load(resref).then(
        (mdl: OdysseyModel) => {
          GameModels.create(mdl, {
        animatedByOwner: true,
            context: this.context,
            // Camera HUD meshes are authored shadow 0 — do not force lit-via-castShadow.
            castShadow: false,
            receiveShadow: false
          }).then((camera: GpuOdysseyModel) => {
              try{
                this.camera = camera;
                camera.name = this.cameraName;
                // Draw after AccumulationBlurPass so speed blur does not smear HUD.
                camera.traverse((o) => { o.layers.set(RenderLayer.MG_CAMERA_HUD); });
                resolve(true);
              }catch(e){
                console.error(e);
                resolve(false);
              }
          });
        }
      ).catch((e) => {
        console.error('MiniGamePlayer.loadCamera failed', resref, e);
        resolve(false);
      });
    });
  }

  /**
   * Prefer Camera ResRef gob; else first Models-list Gob that owns a camerahook
   * (tar_m03mg: empty Camera field, m17mg_camera in Models).
   */
  resolveCameraModel(): GpuOdysseyModel | undefined {
    if(this.camera instanceof GpuOdysseyModel){
      return this.camera;
    }
    for(let i = 0; i < this.models.length; i++){
      const model = this.models[i];
      if(model instanceof GpuOdysseyModel && model.camerahook){
        this.camera = model;
        // Match loadCamera — HUD after AccumulationBlurPass so speed blur does not smear it.
        model.traverse((o) => { o.layers.set(RenderLayer.MG_CAMERA_HUD); });
        return model;
      }
    }
    return undefined;
  }

  /**
   * SetCameraHook
   * CameraRotate==0 → AttachToObject(modelhook, behavior 0); else GetAttachType.
   * Swoop (flag 0): camera Gob is a modelhook sibling; Control writes shared offset.
   * Turret (flag 1, attach 2): parent under aim container so cam/HUD follow rotation.
   */
  setCameraHook(cameraRotateFlag: number = 0){
    const camera = this.resolveCameraModel();
    if(!(camera instanceof GpuOdysseyModel)){ return; }

    camera.removeFromParent();
    const hook = this.track?.getObjectByName?.('modelhook') || this.track;
    if(hook){
      hook.add(camera);
    }else{
      GameState.group?.creatures?.add?.(camera);
    }
    // Fresh attach — identity local pose; offset/aim applied by Control each frame.
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    camera.scale.set(1, 1, 1);

    const useAttach = !!cameraRotateFlag;
    const attachType = useAttach
      ? (getDefaultRuntimeContext().getModule()?.area?.miniGame?.getAttachType?.() ?? this.trackAttachType)
      : 0;
    if(useAttach && attachType){
      // Parent under container so aim (container.rotation) carries the camera/HUD.
      camera.removeFromParent();
      this.container.add(camera);
      camera.position.set(0, 0, 0);
      camera.quaternion.identity();
      camera.scale.set(1, 1, 1);
    }else if(getDefaultRuntimeContext().getModule()?.area?.miniGame?.type === MiniGameType.SWOOPRACE){
      this.applySwoopTunnelOffset();
    }
  }

  async loadModel (){
    for(let i = 0; i < this.modelProps.length; i++){
      try{
        const item = this.modelProps[i];
        const resref = item.model.replace(/\0[\s\S]*$/g,'').toLowerCase();
        const mdl = await MDLLoader.loader.load(resref);
        const model = await GameModels.create(mdl, {
        animatedByOwner: true,
          context: this.context,
          castShadow: true,
          receiveShadow: true
        });
        if(item.rotating){
          this.container.add(model);
        }else{
          this.no_rotate.add(model);
        }
        this.models.push(model);
        model.name = item.model;
        // Go RegisterCallBack(OnAnimKeyEvent) on follower models.
        this.bindAnimPlayEvent(model);

        if(this.camera && model.name == this.camera.name)
          model.visible = false;
      }catch(e){
        console.error(e);
      }
    }
  }

  getGunHook(bankID: number): Node | undefined {
    const points = MiniGameGunBank.findGunAttachPoints(this.container, bankID);
    if(points.length){ return points[0]; }
    return this.container.getObjectByName('gunbank'+bankID) as Node;
  }

  /**
   * Load Gun_Banks then AttachGuns on each model.
   */
  async loadGunBanks(){
    for(let i = 0; i < this.gunBanks.length; i++){
      const gunbank = this.gunBanks[i];
      await gunbank.load();
      let added = 0;
      for(let m = 0; m < this.models.length; m++){
        added += await gunbank.attachGuns(this.models[m]);
      }
      // Also scan container / no_rotate roots (models may be parented there).
      if(!added){
        added += await gunbank.attachGuns(this.container);
      }
      if(!added && this.no_rotate){
        await gunbank.attachGuns(this.no_rotate);
      }
      this.gun_hook = gunbank.gunHooks[0] || this.getGunHook(gunbank.bankID);
    }
  }

  /**
   * OnAnimKeyEvent stand-in via GpuOdysseyModel playEvent.
   * custom_* → lastEvent = suffix + OnAnimEvent script; loop → Num_Loops + OnTrackLoop.
   */
  handleAnimPlayEvent(e: { event?: string; target?: { name?: string } }){
    const { custom, loop } = readMiniGameAnimEvent(e?.event, getDefaultRuntimeContext().getGameKey());
    const modelName = e?.target?.name || this.models?.[0]?.name || this.name || '';
    const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;

    if(custom !== undefined){
      mg?.recordAnimEvent?.(custom, modelName, this);
      this.onAnimEvent();
      return;
    }
    if(loop){
      // : if looping != -1, decrement + SetSpeed, then OnTrackLoop script.
      if(typeof this.num_loops === 'number' && this.num_loops !== -1){
        this.num_loops = this.num_loops - 1;
        this.setFollowerSpeed(this.speed);
      }
      this.onTrackLoop();
    }
  }

  bindAnimPlayEvent(target: Node | undefined | null){
    if(!target || typeof (target as any).addEventListener !== 'function'){ return; }
    // Avoid double-bind on the same object.
    for(let i = 0; i < this.animPlayEventTargets.length; i++){
      if(this.animPlayEventTargets[i].target === target){ return; }
    }
    (target as any).addEventListener('playEvent', this.animPlayEventHandler);
    this.animPlayEventTargets.push({ target, handler: this.animPlayEventHandler });
  }

  unbindAnimPlayEvent(target: Node | undefined | null){
    if(!target){ return; }
    for(let i = this.animPlayEventTargets.length - 1; i >= 0; i--){
      const entry = this.animPlayEventTargets[i];
      if(entry.target !== target){ continue; }
      (entry.target as any).removeEventListener?.('playEvent', entry.handler);
      this.animPlayEventTargets.splice(i, 1);
    }
  }

  unbindAnimPlayEvents(){
    for(let i = 0; i < this.animPlayEventTargets.length; i++){
      const { target, handler } = this.animPlayEventTargets[i];
      (target as any).removeEventListener?.('playEvent', handler);
    }
    this.animPlayEventTargets.length = 0;
  }

  onAnimEvent(){
    const instance = this.scripts[ScriptHook.MGPlayerOnAnimEvent];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  onCreate(){
    // Allow triggerHeartbeat (spawned gate via canProcessHeartbeat).
    this.spawned = true;
    const instance = this.scripts[ScriptHook.MGPlayerOnCreate];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  override triggerHeartbeat(){
    if(!this.canProcessHeartbeat()){ return; }
    const onHeartbeat = this.scripts[ScriptHook.MGPlayerOnHeartbeat];
    if(!onHeartbeat){ return; }
    onHeartbeat.run(this);
  }

  onDamaged(skipScript: boolean = false): boolean{
    if(!skipScript){
      const instance = this.scripts[ScriptHook.MGPlayerOnDamage];
      if(instance){
        instance.run(this, 0);
        return true;
      }
    }
    this.applyQueuedHitPoints();
    return true;
  }

  onFire(){
    const instance = this.scripts[ScriptHook.MGPlayerOnFire];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  onBrake(){
    const instance = this.scripts[ScriptHook.MGPlayerOnBrake];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  onAccelerate(){
    const instance = this.scripts[ScriptHook.MGPlayerOnAccelerate];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  /**
   * OnHitBullet for a minigame object.
   * param 0: run OnHitBullet script if set (return).
   * param 1 / no script: AdjustHitPoints(-damage) when target type & bullet target,
   * then Collision_Sound 3D one-shot at the hit point. Not gated by invulnerability.
   */
  onHitBullet( bullet?: MiniGameGunBullet, skipScript: boolean = false ){
    if(!skipScript){
      const instance = this.scripts[ScriptHook.MGPlayerOnHitBullet];
      if(instance){
        instance.mgBullet = bullet;
        instance.run(this, 0);
        return;
      }
    }
    const info = this.lastBulletHit;
    if((info.targetType & MG_TARGET_PLAYER) !== 0){
      this.adjustHitPoints(-info.damage || 0, 0);
    }
    void playMG3DOneShot(info.collisionSound, info.point, true);
  }

  onHitFollower( follower: MiniGameEnemy ){
    const instance = this.scripts[ScriptHook.MGPlayerOnHitFollower];
    if(!instance){ return; }
    instance.mgFollower = follower;
    instance.run(this, 0);
  }

  /**
   * Previous-frame world position of the primary model (GetPreviousPosition).
   */
  getPreviousHitModelWorld(out: Vector3): Vector3 {
    if(this.hitModelSegReady){ return out.copy(this.hitModelSegFrom); }
    return this.getHitModelWorld(out);
  }

  private static _bumpPlayerCur = new Vector3();
  private static _bumpPlayerPrev = new Vector3();
  private static _bumpEnemyCur = new Vector3();
  private static _bumpEnemyPrev = new Vector3();
  private static _bumpRelPrev = new Vector3();
  private static _bumpRelCur = new Vector3();
  private static _bumpNormal = new Vector3();
  private static _bumpQuat = new Quaternion();
  private static _bumpProj = new Vector3();
  private static _bumpDir = new Vector3();
  private static _bumpPush = new Vector3();
  private static _bumpSum = new Vector3();
  private static _bumpOffset = new Vector3();
  private static _bumpParentQuat = new Quaternion();

  /**
   * SphereIntersect — closest point on segment a→b to the origin
   * is closer than r. A zero-length segment (< 1e-9) never hits.
   */
  static sphereIntersectSegment(a: Vector3, b: Vector3, r: number): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if(len2 < 1e-9){ return false; }
    let t = (-a.x * dx - a.y * dy - a.z * dz) / len2;
    if(t < 0){ t = 0; } else if(t > 1){ t = 1; }
    const px = a.x + dx * t, py = a.y + dy * t, pz = a.z + dz * t;
    return Math.sqrt(px * px + py * py + pz * pz) < r;
  }

  /**
   * Shortest distance between the segments p0→p1 and q0→q1. Either may be a
   * single point.
   */
  static distanceBetweenSegments(p0: Vector3, p1: Vector3, q0: Vector3, q1: Vector3): number {
    const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
    const vx = q1.x - q0.x, vy = q1.y - q0.y, vz = q1.z - q0.z;
    const wx = p0.x - q0.x, wy = p0.y - q0.y, wz = p0.z - q0.z;
    const a = ux * ux + uy * uy + uz * uz;
    const b = ux * vx + uy * vy + uz * vz;
    const c = vx * vx + vy * vy + vz * vz;
    const d = ux * wx + uy * wy + uz * wz;
    const e = vx * wx + vy * wy + vz * wz;
    const clamp = (n: number) => Math.min(Math.max(n, 0), 1);
    const tiny = 1e-9;
    let s = 0;
    let t = 0;
    if(a <= tiny){
      t = c <= tiny ? 0 : clamp(e / c);
    }else if(c <= tiny){
      s = clamp(-d / a);
    }else{
      const denom = a * c - b * b;
      s = denom > tiny ? clamp((b * e - c * d) / denom) : 0;
      t = (b * s + e) / c;
      if(t < 0){ t = 0; s = clamp(-d / a); }
      else if(t > 1){ t = 1; s = clamp((b - d) / a); }
    }
    return Math.hypot(wx + ux * s - vx * t, wy + uy * s - vy * t, wz + uz * s - vz * t);
  }

  /**
   * Player follower hit check — one pass.
   * TSL differs from K1: it compares the two paths rather than the relative
   * path, pushes straight away from the enemy and 1.1 clear of it, keeps the
   * swoop's speed, and protects it for twice the period.
   * Events (damage, OnHitFollower) only when `firstPass`.
   * Returns the number of non-trigger enemies that pushed the player.
   */
  doFollowerHitCheck(enemies: MiniGameEnemy[], doBumping: boolean, firstPass: boolean): number {
    const model = this.models?.[0];
    if(!model){ return 0; }
    const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    const isTSL = GameState.GameKey == GameEngineType.TSL;

    const pCur = this.getHitModelWorld(MiniGamePlayer._bumpPlayerCur);
    const pPrev = this.getPreviousHitModelWorld(MiniGamePlayer._bumpPlayerPrev);
    model.getWorldQuaternion(MiniGamePlayer._bumpQuat);
    const normal = mg?.bumpPlaneNormal
      ? mg.bumpPlaneNormal(MiniGamePlayer._bumpQuat, MiniGamePlayer._bumpNormal)
      : MiniGamePlayer._bumpNormal.set(0, 0, 1);
    const planeD = -normal.dot(pCur);

    const sum = MiniGamePlayer._bumpSum.set(0, 0, 0);
    let count = 0;
    let maxBumpDamage = 0;

    for(let i = enemies.length - 1; i >= 0; i--){
      const enemy = enemies[i];
      if(!enemy){ continue; }
      if(!enemy.isTrigger && !doBumping){ continue; }
      if(!enemy.models?.length || !enemy.models[0]){ break; }

      const eCur = enemy.getHitModelWorld(MiniGamePlayer._bumpEnemyCur);
      const ePrev = enemy.getPreviousHitModelWorld(MiniGamePlayer._bumpEnemyPrev);
      const rSum = (enemy.sphere_radius || 0) + (this.sphere_radius || 0);
      if(isTSL){
        if(!(MiniGamePlayer.distanceBetweenSegments(pPrev, pCur, ePrev, eCur) < rSum)){ continue; }
      }else{
        const relPrev = MiniGamePlayer._bumpRelPrev.copy(pPrev).sub(ePrev);
        const relCur = MiniGamePlayer._bumpRelCur.copy(pCur).sub(eCur);
        if(!MiniGamePlayer.sphereIntersectSegment(relPrev, relCur, rSum)){ continue; }
      }

      if(enemy.isTrigger){
        if(firstPass){
          this.lastFollowerHit = enemy;
          if(mg){ mg.lastFollowerHit = enemy; }
          this.onHitFollower(enemy);
          enemy.lastFollowerHit = this;
          enemy.onHitFollower(this);
        }
        continue;
      }

      // K1 pushes along the bump plane: the enemy position is moved onto it first.
      const proj = MiniGamePlayer._bumpProj.copy(eCur);
      if(!isTSL){ proj.addScaledVector(normal, -(normal.dot(eCur) + planeD)); }
      const dir = MiniGamePlayer._bumpDir.copy(pCur).sub(proj);
      if(dir.lengthSq() > 0){ dir.normalize(); }
      const push = MiniGamePlayer._bumpPush.copy(proj).addScaledVector(dir, rSum + (isTSL ? 1.1 : 0.1)).sub(pCur);
      sum.add(push);

      if(firstPass){
        if(!(enemy.invince > 0)){
          enemy.hit();
          enemy.adjustHitPoints(-(this.bump_damage || 0), 0);
          enemy.invince = enemy.invince_period || 0;
        }
        maxBumpDamage = Math.max(maxBumpDamage, enemy.bump_damage || 0);
        this.lastFollowerHit = enemy;
        if(mg){ mg.lastFollowerHit = enemy; }
        this.onHitFollower(enemy);
        enemy.lastFollowerHit = this;
        enemy.onHitFollower(this);
      }
      count++;
    }

    if(!count){ return 0; }

    sum.divideScalar(count);
    // World push → offset space (container parent / modelhook local frame).
    // TSL adds the world push to the offset as it is.
    const parent = this.container.parent;
    if(parent && !isTSL){
      parent.getWorldQuaternion(MiniGamePlayer._bumpParentQuat).invert();
      sum.applyQuaternion(MiniGamePlayer._bumpParentQuat);
    }
    if(mg?.type === MiniGameType.SWOOPRACE){
      const next = MiniGamePlayer._bumpOffset.copy(this.playerOffset).add(sum);
      this.keepInTunnel(next);
      this.playerOffset.copy(next);
      this.applySwoopTunnelOffset();
      this.syncWorldSphereAndAudio();
    }

    if(!(this.invince > 0)){
      if(!isTSL){ this.setFollowerSpeed(this.speed_min); }
      this.invince = (this.invince_period || 0) * (isTSL ? 2 : 1);
      if(firstPass){
        this.hit();
        this.lastHPChange = -maxBumpDamage;
        this.onDamaged(false);
        this.skipAccelNextFrame = true;
      }
    }
    return count;
  }

  /**
   * Follower hit — "damage", queued "Ready_01", gun banks Hit.
   */
  hit(){
    this.playAnimation('damage', 0, 0, 0);
    this.playAnimation('Ready_01', 1, 1, 0);
    for(let i = 0; i < this.gunBanks.length; i++){
      this.gunBanks[i]?.hit?.();
    }
  }

  /**
   * OnHitObstacle
   * param 0: try OnHitObstacle script; else stop anims, dead bit, OnDeath(0).
   * param 1 (SWMG_OnObstacleHit default): skip script → OnDeath(0).
   */
  onHitObstacle( obstacle: MiniGameObstacle, skipScript: boolean = false ){
    if(!skipScript){
      const instance = this.scripts[ScriptHook.MGPlayerOnHitObstacle];
      if(instance){
        instance.mgObstacle = obstacle;
        instance.run(this, 0);
        return;
      }
    }
    // Without a script, an obstacle does nothing in a TSL race.
    if(GameState.GameKey == GameEngineType.TSL && getDefaultRuntimeContext().getModule()?.area?.miniGame?.type === MiniGameType.SWOOPRACE){ return; }
    if(this.alive){
      this.die(false);
    }
  }

  onTrackLoop(){
    const instance = this.scripts[ScriptHook.MGPlayerOnTrackLoop];
    if(!instance){ return; }
    instance.run(this, 0);
  }

  static readonly SCRIPT_KEYS = [
    ScriptHook.MGPlayerOnAccelerate,
    ScriptHook.MGPlayerOnAnimEvent,
    ScriptHook.MGPlayerOnBrake,
    ScriptHook.MGPlayerOnCreate,
    ScriptHook.MGPlayerOnDamage,
    ScriptHook.MGPlayerOnDeath,
    ScriptHook.MGPlayerOnFire,
    ScriptHook.MGPlayerOnHeartbeat,
    ScriptHook.MGPlayerOnHitBullet,
    ScriptHook.MGPlayerOnHitFollower,
    ScriptHook.MGPlayerOnHitObstacle,
    ScriptHook.MGPlayerOnHitWorld,
    ScriptHook.MGPlayerOnTrackLoop,
  ];

  loadScripts (){
    this.bindScriptsFromResRefs(MiniGamePlayer.SCRIPT_KEYS, 'MiniGamePlayer.loadScripts');
  }

  initProperties(){
    miniGamePlayerSerializer.deserialize(this, this.template);

    if(this.template.RootNode.hasField('Sounds')){
      this.trackFollowerSounds.loadFromSoundsStruct(
        this.template.getFieldByLabel('Sounds').getFieldStruct()
      );
    }

    const loadTunnelInfinite = (label: string) => {
      if(!this.template.RootNode.hasField(label)){ return; }
      const field = this.template.getFieldByLabel(label);
      const vec = field?.vector ?? field?.getValue?.();
      if(vec && typeof vec === 'object'){
        this.tunnelInfinite.x = vec.x ?? 0;
        this.tunnelInfinite.y = vec.y ?? 0;
        this.tunnelInfinite.z = vec.z ?? 0;
      }
    };
    if(this.template.RootNode.hasField('TunnelInfinite')){
      loadTunnelInfinite('TunnelInfinite');
    }
    loadTunnelInfinite('Tunnellnfinite');

    const startX = this.readFloatField('Start_Offset_X', 'XOrigin');
    const startY = this.readFloatField('Start_Offset_Y', 'YOrigin');
    const startZ = this.readFloatField('Start_Offset_Z', 'ZOrigin');
    this.origin.x = startX;
    this.origin.y = startY;
    this.origin.z = startZ;
    if(!this.running){
      this.playerOffset.set(startX, startY, startZ);
    }

    this.targetOffset.set(
      this.readFloatField('Target_Offset_X'),
      this.readFloatField('Target_Offset_Y'),
      this.readFloatField('Target_Offset_Z')
    );

    if(this.template.RootNode.hasField('Models')){
      let models = this.template.getFieldByLabel('Models').getChildStructs();
      for(let i = 0; i < models.length; i++){
        const modelStruct = models[i];
        const model = String(modelStruct.getFieldByLabel('Model')?.getValue() ?? '');
        if(!model.replace(/\0[\s\S]*$/g, '').trim()){ continue; }
        this.modelProps.push({
          model,
          rotating: !!(modelStruct.getFieldByLabel('RotatingModel')?.getValue() ?? 1)
        });
      }
    }

    if(this.template.RootNode.hasField('Gun_Banks')){
      const gun_banks = this.template.getFieldByLabel('Gun_Banks').getChildStructs();
      this.gunBanks.push(...MiniGameGunBank.fromStructs(gun_banks, this, true));
    }

    this.hydrateScriptResRefsFromStruct(
      this.template.getFieldByLabel('Scripts')?.getFieldStruct(),
      MiniGamePlayer.SCRIPT_KEYS
    );
    this.initialized = true;
  }


}
