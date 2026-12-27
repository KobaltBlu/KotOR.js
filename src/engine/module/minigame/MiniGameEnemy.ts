import { readMiniGameAnimEvent } from "@engine/module/minigame/miniGameAnimEvent";
import { Node } from "@gpu/scene/Node";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameObject } from "@engine/module/game-object/GameObject";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { GFFObject } from "@core/resource/GFFObject";
import { Box3, Vector3 } from "@math";

import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";
import { GameState } from "@engine/runtime/GameState";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import { OdysseyModel, OdysseyModelAnimationManager } from "@engine/odyssey";
import { playMiniGameAnimation, removeOverlays, updateOverlays } from "@engine/module/minigame/mgOverlayAnimations";
import { NWScript } from "@engine/nwscript/NWScript";
import { IModelListItem } from "@core/interface/module/minigame/IModelListItem";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { MDLLoader } from "@engine/loaders";
import { MiniGameGunBank } from "@engine/module/minigame/MiniGameGunBank";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { MGTrackFollowerSounds } from "@engine/module/minigame/MGTrackFollowerSounds";
import { MGTrackFollowerAudio } from "@engine/module/minigame/MGTrackFollowerAudio";
import { MiniGameObjectArray } from "@engine/module/minigame/MiniGameObjectArray";
import { MiniGameTrack } from "@engine/module/minigame/MiniGameTrack";
import { miniGameEnemySerializer } from "@engine/module/serialization/MiniGameEnemySerializer";
import {
  createBulletHitInfo,
  MG_TARGET_ENEMY,
  playMG3DOneShot,
  type MGBulletHitInfo,
} from "@engine/module/minigame/MGBulletHit";

/**
* MiniGameEnemy class.
*
* Class representing an enemy object found in minigame modules.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file MiniGameEnemy.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class MiniGameEnemy extends GameObject {
  /** ctor — default track playback speed. */
  static readonly DEFAULT_TRACK_SPEED = 100;

  gunBanks: MiniGameGunBank[] = [];
  models: GpuOdysseyModel[] = [];
  track: Node;
  /** Sounds + SWMG sound properties. */
  trackFollowerSounds: MGTrackFollowerSounds = new MGTrackFollowerSounds();
  /** Engine loop + death oneshot (Go / Stop / OnDeath). */
  trackFollowerAudio: MGTrackFollowerAudio = new MGTrackFollowerAudio(this.trackFollowerSounds, false);
  animationManagers: OdysseyModelAnimationManager[] = [];
  /** Models that have been given their idle clip. */
  private readonly idledModels = new WeakSet<GpuOdysseyModel>();
  gun_hook: Node;

  modelProps: IModelListItem[] = [];

  gear: number;
  timer: number;
  jumpVelcolity: number;
  boostVelocity: number;
  invince: number;
  alive: boolean;
  /** Trigger byte @ — SWMG_IsTrigger / IsObstacle fallthrough. */
  isTrigger: boolean = false;
  /** Id of the collision sphere in {@link DebugDraw} (drawn with the collision helpers). */
  readonly debugDrawId = DebugDraw.newId('MiniGameEnemy');
  sphere_radius: number;
  hit_points: number = 100;
  died: any;
  invince_period: number;
  accel_secs: any;
  bump_damage: any;
  cameraName: any;
  cameraRotate: any;
  max_hps: any;
  /** Swoop accel ceiling when present in ARE; not the track playback speed. */
  maximum_speed: number = 0;
  minimum_speed: number = 0;
  num_loops: number = 1;
  /** bit0 — Go sets, Stop clears. */
  running: boolean = false;
  /** True when track model was created for this follower. */
  ownsTrack: boolean = false;
  /**
   * ForceSetTrack 3rd arg — AddEnemy always passes 0.
   */
  trackAttachType: number = 0;
  /**
   * ctor — speed = 100.
   * Go / SetSpeed play "track" at speed * 0.01.
   */
  speed: number = 100;
  /** PlayAnimation("track", speed * 0.01). */
  trackAnimRate: number = 0;
  trackName: any;
  /**
   * OnAnimKeyEvent — playEvent on track + models.
   */
  private animPlayEventHandler = (e: { event?: string; target?: { name?: string } }) => {
    this.handleAnimPlayEvent(e);
  };
  private animPlayEventTargets: Array<{ target: Node; handler: (e: { event?: string; target?: { name?: string } }) => void }> = [];

  /**
   * Dead bit (follower flags & 2) — set before OnDeath runs so a scripted
   * OnDeath fires once.
   */
  deadBit: boolean = false;
  /** Last bullet that hit this object (SWMG_OnBulletHit / GetLastBullet*). */
  lastBulletHit: MGBulletHitInfo = createBulletHitInfo();
  /** last_follower_hit_index — the player that bumped this enemy. */
  lastFollowerHit: any = undefined;
  /** Bullet fired last by this follower's gun banks (recorded on startfire). */
  lastBulletFired: { damage: number; targetType: number } = { damage: 0, targetType: 0 };
  /** OnAnimKeyEvent custom_* suffix / model — SWMG_GetLastEvent(ModelName). */
  mgLastEvent: string = '';
  mgLastEventModelName: string = '';
  /** Primary model world position at the start of this frame (GetPreviousPosition). */
  prevHitModelWorld: Vector3 = new Vector3();
  private prevHitModelReady: boolean = false;
  /** Last HP delta for SWMG_GetLastHPChange / OnDamage. */
  lastHPChange: number = 0;
  /** World pose for sphere / audio — container.position is local under modelhook. */
  private static _worldPos = new Vector3();

  constructor(template: GFFObject){
    super();
    this.objectType |= GameObjectType.MiniGameEnemy;
    this.template = template;

    this.gunBanks = [];
    this.track = new Node();

    this.setTrack(this.track);

    this.gear = -1;
    this.timer = 0;
    this.jumpVelcolity = 0;
    this.boostVelocity = 0;
    this.invince = 0;

    this.box = new Box3();
    this.model = this.container as any;

    this.alive = true;

    //this.model.children[2].rotation.y =.1


    // →.
    MiniGameObjectArray.register(this);
  }

  setTrack(model: Node = new Node(), ownsTrack: boolean = false, attachType: number = 0){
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
    this.container.removeFromParent();

    try{
      const hook = this.track.getObjectByName('modelhook');
      if(hook){
        hook.add(this.container);
      }else{
        this.track.add(this.container);
        console.warn('MiniGameEnemy.setTrack: no modelhook on', this.trackName);
      }
    }catch(e){
      console.error(e);
    }
    this.bindAnimPlayEvent(this.track);
  }

  setFollowerSpeed(speed: number){
    this.speed = speed;
    // A negative speed plays the track backwards: the race scripts bounce a
    // swoop off an obstacle by setting a negative speed.
    this.trackAnimRate = speed * 0.01;
    if(this.running && this.track instanceof GpuOdysseyModel){
      this.ensureTrackAnimation();
    }
  }

  ensureTrackAnimation(){
    if(!(this.track instanceof GpuOdysseyModel)){ return; }
    const want =
      this.track.odysseyAnimationMap?.get?.('track') ||
      this.track.odysseyAnimations?.[0];
    if(!want){ return; }
    const cur = this.track.animationManager?.currentAnimation;
    if(!cur || cur !== want){
      // On its last loop the track plays once and stops at the end.
      this.track.playAnimation(want, this.num_loops !== 1);
    }
  }

  /**
   * Sphere + engine audio need world coords. Do not write container.position
   * (local under modelhook) — that would break attach pose.
   */
  syncWorldSphereAndAudio(){
    this.container.updateMatrixWorld?.(true);
    this.container.getWorldPosition(MiniGameEnemy._worldPos);
    this.sphere.center.copy(MiniGameEnemy._worldPos);
    this.trackFollowerAudio.updatePosition(
      MiniGameEnemy._worldPos.x,
      MiniGameEnemy._worldPos.y,
      MiniGameEnemy._worldPos.z
    );
  }

  update(delta: number = 0){

    this.invince -= delta;
    if(this.invince < 0) this.invince = 0;

    // Previous-frame model position — the follower hit check swept test start.
    this.getHitModelWorld(this.prevHitModelWorld);
    this.prevHitModelReady = true;

    this.sphere.radius = this.sphere_radius;
    this.syncWorldSphereAndAudio();

    for(let i = 0; i < this.models.length; i++){
      let child_model = this.models[i];
      if(child_model instanceof GpuOdysseyModel && child_model.bonesInitialized && child_model.visible){

        if(this.alive && this.hit_points > 0){
          // Idle from the start; after that whatever was played last holds.
          if(!this.idledModels.has(child_model)){
            this.idledModels.add(child_model);
            if(!child_model.animationManager.currentAnimation) child_model.playAnimation('Ready_01', true);
          }
        }

        child_model.update(delta);
      }
    }
    updateOverlays(this.animationManagers, delta);

    // TrackFollowerPartDie / donedie — purge model when non-looping die ends.
    if(!this.alive && this.died){
      for(let i = this.models.length - 1; i >= 0; i--){
        const child_model = this.models[i];
        if(!(child_model instanceof GpuOdysseyModel)){
          this.removeModelAt(i);
          continue;
        }
        const cur = child_model.animationManager?.currentAnimation;
        if(!cur || cur.name?.toLowerCase?.() !== 'die'){
          this.removeModelAt(i);
        }
      }
    }

    if(this.hit_points <= 0 && this.alive){
      this.die();
    }

    if(this.models[0]){
      this.box.setFromObject(this.models[0]);
    }

    if(this.track instanceof GpuOdysseyModel){
      if(this.alive && this.running){
        if(this.num_loops !== 1){ this.ensureTrackAnimation(); }
        // SetSpeed/Go: rate = speed*0.01 — never fall back to 1 when speed is 0.
        const rate = this.trackAnimRate;
        this.track.update(delta * rate);
      }else if(!this.alive && this.track.animationManager?.currentAnimation){
        this.track.stopAnimation();
      }else if(this.alive && !this.running){
        // Not started yet — still tick idle track pose.
        this.track.update(delta);
      }
    }

    for(let i = 0; i < this.gunBanks.length; i++){
      const bank = this.gunBanks[i];
      bank.update(delta);
      if(!this.alive){ continue; }
      const player = getDefaultRuntimeContext().getModule()?.area?.miniGame?.player;
      if(!player?.alive){ continue; }

      // Only TrackAndFire (targeting) banks fire on their own
      // (the track-and-fire behaviour). A gun bank's fire is otherwise
      // only triggered by the player firing, so non-targeting enemy banks
      // never auto-fire.
      if(bank.isTargetting()){
        bank.fire((gunIndex) => bank.isPlayerInSensingRange(player, gunIndex));
      }
    }

    // Update — OnHeartbeat every frame.
    if(GameState.module){
      this.triggerHeartbeat();
    }
  }

  updatePaused(delta: number = 0){

  }

  damage(damage = 0){
    if(this.alive){
      this.adjustHitPoints(-damage, 0);
    }
  }

  /**
   * AdjustHitPoints — queue hp_adjust then OnDamage(0).
   * SetFollowerHitPoints → SetHitPoints (nAbsolute; only if nHP > 0).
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
   * OnDamage default apply path.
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
    }else if(this.max_hps > 0 && hp > this.max_hps){
      this.hit_points = this.max_hps;
    }
  }

  startInvulnerability(){
    this.invince = this.invince_period || 0;
  }

  playAnimation(name = '', bLooping = 0, bQueue = 0, bOverlay = 0){
    playMiniGameAnimation(this.animationManagers, this.models, name, !!bLooping, !!bQueue, !!bOverlay);
  }

  removeAnimation(name = ''){
    removeOverlays(this.animationManagers, name);
    let model: GpuOdysseyModel
    for(let i = 0; i < this.models.length; i++){
      model = this.models[i];
      if(model instanceof GpuOdysseyModel){
        let anim = model.odysseyAnimationMap.get(name.toLowerCase().trim());

        if(anim){
          let animLoopIdx = model.animLoops.indexOf(anim);
          if(animLoopIdx >= 0){
            model.animLoops.splice(animLoopIdx, 1);
          }

          if(model.animationManager.currentAnimation == anim){
            model.stopAnimation();
          }

        }
      }
    }

  }

  updateCollision(delta = 0){
    this.track.updateMatrixWorld();
  }

  async load(){
    this.initProperties();
    this.loadScripts();
    DebugDraw.sphere(this.debugDrawId, DebugDrawChannel.COLLISION, this.sphere, 0xFF0000, 0.15);
    void this.trackFollowerAudio.load();
    return this.template;
  }

  async loadModel (){
    for(let i = 0; i < this.modelProps.length; i++){
      const item = this.modelProps[i];
      try{
        const resref = item.model.replace(/\0[\s\S]*$/g,'').toLowerCase();
        const mdl = await MDLLoader.loader.load(resref);
        const model = await GameModels.create(mdl, {
          animatedByOwner: true,
          context: this.context,
          castShadow: true,
          receiveShadow: true
        });
        this.models.push(model);
        this.container.add(model);
        model.name = item.model;
        this.bindAnimPlayEvent(model);
      }catch(e){
        console.error(e);
      }
    }
  }

  async loadGunBanks(){
    for(let i = 0; i < this.gunBanks.length; i++){
      const gunbank = this.gunBanks[i];
      await gunbank.load();
      let added = 0;
      for(let m = 0; m < this.models.length; m++){
        added += await gunbank.attachGuns(this.models[m]);
      }
      if(!added){
        added += await gunbank.attachGuns(this.container);
      }
      this.gun_hook = gunbank.gunHooks[0] || this.getGunHook(gunbank.bankID);
    }
  }

  getGunHook(bankID: number): Node | undefined {
    const points = MiniGameGunBank.findGunAttachPoints(this.container, bankID);
    if(points.length){ return points[0]; }
    return this.container.getObjectByName('gunbank'+bankID) as Node;
  }

  /**
   * OnAnimKeyEvent stand-in via GpuOdysseyModel playEvent.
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
      if(typeof this.num_loops === 'number' && this.num_loops !== -1){
        this.num_loops = this.num_loops - 1;
        this.setFollowerSpeed(this.speed);
      }
      this.onTrackLoop();
    }
  }

  bindAnimPlayEvent(target: Node | undefined | null){
    if(!target || typeof (target as any).addEventListener !== 'function'){ return; }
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
    const onAnimEvent = this.scripts[ScriptHook.MGEnemyOnAnimEvent];
    if(!onAnimEvent){ return; }
    onAnimEvent.run(this, 0);
  }

  onCreate(){
    this.spawned = true;
    const onCreate = this.scripts[ScriptHook.MGEnemyOnCreate];
    if(!onCreate){ return; }
    onCreate.run(this, 0);
  }

  override triggerHeartbeat(){
    if(!this.canProcessHeartbeat()){ return; }
    const onHeartbeat = this.scripts[ScriptHook.MGEnemyOnHeartbeat];
    if(!onHeartbeat){ return; }
    onHeartbeat.run(this);
  }

  /** Go. */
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
    this.syncWorldSphereAndAudio();
    this.trackFollowerAudio.go(
      MiniGameEnemy._worldPos.x,
      MiniGameEnemy._worldPos.y,
      MiniGameEnemy._worldPos.z
    );
  }

  /**
   * OnDeath.
   * skipScript=true = default path (OnDeath(1)).
   */
  die(skipScript: boolean = false){
    if(!this.alive){ return; }

    if(!skipScript){
      // Dead bit is set before OnDeath(0), so a scripted OnDeath runs once.
      if(this.deadBit){ return; }
      this.deadBit = true;
      const onDeath = this.scripts[ScriptHook.MGEnemyOnDeath];
      if(onDeath){
        onDeath.run(this, 0);
        return;
      }
    }

    this.deadBit = true;
    this.alive = false;
    this.stopTrack();
    void this.trackFollowerAudio.playDeathSound();

    // Play die on each model; RemoveModel immediately if die missing.
    for(let i = this.models.length - 1; i >= 0; i--){
      const model = this.models[i];
      if(!(model instanceof GpuOdysseyModel) || !model.bonesInitialized){
        this.removeModelAt(i);
        continue;
      }
      const dieAnim = model.odysseyAnimationMap?.get?.('die');
      if(!dieAnim){
        this.removeModelAt(i);
        continue;
      }
      model.playAnimation(dieAnim, false);
      this.died = true;
    }

    // OnDeath → each gun bank Die.
    for(let i = 0; i < this.gunBanks.length; i++){
      this.gunBanks[i]?.die?.();
    }

    const mg = getDefaultRuntimeContext().getModule()?.area?.miniGame;
    if(mg){
      mg.removeEnemy(this);
      if(this.models.length){
        mg.noteDyingEnemy(this);
      }else{
        mg.adoptBullets(this);
        this.disposeFollower();
      }
    }else if(!this.models.length){
      this.disposeFollower();
    }
  }

  /** RemoveModel. */
  removeModelAt(index: number){
    if(index < 0 || index >= this.models.length){ return; }
    const model = this.models[index];
    this.unbindAnimPlayEvent(model);
    model?.parent?.remove(model);
    model?.dispose?.();
    this.models.splice(index, 1);
  }

  /**
   * Stop
   * PlayAnimation("track", 0, flags) then clear running + engine Stop.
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

  disposeFollower(){
    this.stopTrack();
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
    DebugDraw.remove(this.debugDrawId);

    if(this.ownsTrack && this.track){
      this.track.parent?.remove(this.track);
      (this.track as GpuOdysseyModel).dispose?.();
      this.ownsTrack = false;
    }
    this.track = new Node();
    MiniGameObjectArray.unregister(this);
  }

  /**
   * OnDamage
   * param 0: script if present; else / param 1: apply lastHPChange.
   */
  onDamaged(skipScript: boolean = false){
    if(!skipScript){
      const onDamage = this.scripts[ScriptHook.MGEnemyOnDamage];
      if(onDamage){
        onDamage.run(this, 0);
        return true;
      }
    }
    this.applyQueuedHitPoints();
    return true;
  }

  onFire(){
    const onFire = this.scripts[ScriptHook.MGEnemyOnFire];
    if(!onFire){ return; }
    onFire.run(this, 0);
  }

  onAccelerate(){
    const onAccelerate = this.scripts[ScriptHook.MGEnemyOnAccelerate];
    if(!onAccelerate){ return; }
    onAccelerate.run(this, 0);
  }

  /**
   * OnHitBullet for a minigame object.
   * param 0: OnHitBullet script if set. param 1 / no script: AdjustHitPoints(-damage)
   * when target type (ENEMY) & bullet target, then Collision_Sound 3D one-shot.
   */
  onHitBullet(bullet?: any, skipScript: boolean = false){
    if(!skipScript){
      const onHitBullet = this.scripts[ScriptHook.MGEnemyOnHitBullet];
      if(onHitBullet){
        onHitBullet.mgBullet = bullet;
        onHitBullet.run(this, 0);
        return;
      }
    }
    const info = this.lastBulletHit;
    if((info.targetType & MG_TARGET_ENEMY) !== 0){
      this.adjustHitPoints(-info.damage || 0, 0);
    }
    void playMG3DOneShot(info.collisionSound, info.point, false);
  }

  onHitFollower(follower?: any){
    const onHitFollower = this.scripts[ScriptHook.MGEnemyOnHitFollower];
    if(!onHitFollower){ return; }
    if(follower){ onHitFollower.mgFollower = follower; }
    onHitFollower.run(this, 0);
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

  /** World position of the primary follower model (or container). */
  getHitModelWorld(out: Vector3): Vector3 {
    const model = this.models?.[0];
    if(model){
      model.updateMatrixWorld?.(true);
      return model.getWorldPosition(out);
    }
    this.container.updateMatrixWorld?.(true);
    return this.container.getWorldPosition(out);
  }

  /** GetPreviousPosition — model world position captured at the start of update. */
  getPreviousHitModelWorld(out: Vector3): Vector3 {
    if(this.prevHitModelReady){ return out.copy(this.prevHitModelWorld); }
    return this.getHitModelWorld(out);
  }

  /**
   * OnHitObstacle — script if set (param 0); else OnDeath(0).
   * skipScript=true = SWMG_OnObstacleHit default (param 1).
   */
  onHitObstacle(skipScript: boolean = false){
    if(!skipScript){
      const onHitObstacle = this.scripts[ScriptHook.MGEnemyOnHitObstacle];
      if(onHitObstacle){
        onHitObstacle.run(this, 0);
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
    const onTrackLoop = this.scripts[ScriptHook.MGEnemyOnTrackLoop];
    if(!onTrackLoop){ return; }
    onTrackLoop.run(this, 0);
  }

  static readonly SCRIPT_KEYS = [
    ScriptHook.MGEnemyOnAccelerate,
    ScriptHook.MGEnemyOnAnimEvent,
    ScriptHook.MGEnemyOnBrake,
    ScriptHook.MGEnemyOnCreate,
    ScriptHook.MGEnemyOnDamage,
    ScriptHook.MGEnemyOnDeath,
    ScriptHook.MGEnemyOnFire,
    ScriptHook.MGEnemyOnHeartbeat,
    ScriptHook.MGEnemyOnHitBullet,
    ScriptHook.MGEnemyOnHitFollower,
    ScriptHook.MGEnemyOnHitObstacle,
    ScriptHook.MGEnemyOnHitWorld,
    ScriptHook.MGEnemyOnTrackLoop,
  ];

  loadScripts (){
    this.bindScriptsFromResRefs(MiniGameEnemy.SCRIPT_KEYS, 'MiniGameEnemy.loadScripts');
  }

  initProperties(){
    miniGameEnemySerializer.deserialize(this, this.template);

    if(this.template.RootNode.hasField('Sounds')){
      this.trackFollowerSounds.loadFromSoundsStruct(
        this.template.getFieldByLabel('Sounds').getFieldStruct()
      );
    }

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
      this.gunBanks.push(...MiniGameGunBank.fromStructs(gun_banks, this, false));
    }

    this.hydrateScriptResRefsFromStruct(
      this.template.getFieldByLabel('Scripts')?.getFieldStruct(),
      MiniGameEnemy.SCRIPT_KEYS
    );
    this.initialized = true;
  }


}
