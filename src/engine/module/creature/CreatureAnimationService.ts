import { canFaceToward } from '@engine/module/facingMinDistance';
import { DIALOG_LOOK_RANGE, yawToward, yawWithinHeadReach } from '@engine/movement/facing';
import { Vector3 } from "@math";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { ActionType } from '@core/enums/actions/ActionType';
import { AnimationPlaybackMode } from '@core/enums/animation/AnimationPlaybackMode';
import { CombatMode } from '@core/enums/combat/CombatMode';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { ModuleCreatureAmbientState } from '@core/enums/module/ModuleCreatureAmbientState';
import { ModuleCreatureAnimState, isTransientCombatAnimIndex } from '@core/enums/module/ModuleCreatureAnimState';
import { LIPObject } from '@core/resource/LIPObject';
import { Utility } from '@core/utility/Utility';
import { LipSyncPlayer } from '@engine/audio/LipSyncPlayer';
import { isUnarmedDuelist } from '@engine/combat/combatDueling';
import { spawnWorldImpactVfx } from '@engine/combat/rangedImpactVfx';
import { animForSetState, getActiveSetStateType } from '@engine/effects/setStateEffect';
import {
  isAnimation2DAFlagSet,
  isStationaryAnimation,
  isPauseAnimation,
  isWalkingAnimation,
  isRunningAnimation,
  isHideEquippedItemsAnimation,
  isParryAnimation,
  isDialogAnimation,
  isPlayOutOfPlaceServerId,
} from '@engine/module/animation/animation2daFlag';
import {
  combatAnimationAttackKey,
  combatAnimationWeaponDigit,
  combatReactionClipDigit,
} from '@engine/module/animation/combatWieldDigit';
import type { CreatureAnimationContext } from '@engine/module/animation/CreatureAnimationContext';
import { resolveCreatureAnimation } from '@engine/module/animation/resolveCreatureAnimation';
import {
  applyWorldOriginPose,
  beginWorldSpaceAnimationPose,
  endWorldSpaceAnimationPose,
  type WorldSpaceAnimationPose,
  isWorldDialogStuntAnimation,
} from '@engine/module/animation/worldSpaceDialogAnimation';
import { resolveDebilitatedCreatureAnimation } from '@engine/module/animation/resolveDebilitatedCreatureAnimation';
import {
  resolvePlaybackMode,
  resolveOverlayStopFlags,
  resolveOverlayStartFlags,
} from '@engine/module/animation/resolvePlaybackMode';
import { isMultiplayerGuest } from '@engine/multiplayer/multiplayerRole';
import { LOOPING_OVERLAY_IDS } from '@engine/module/animation/setAnimationModeTables';
import { appliedHeadLookPitch, applyHeadTrackingToHturn, headLookPitch, headWorldPitch, stripHeadTrackingFromHturn } from '@engine/module/creature/applyHeadTrackingToHturn';
import { poseTransitionRows } from '@engine/module/animation/poseTransitions';
import { holdCorpsePose, isCorpsePose, proneDeathRows, proneGetUpRow } from '@engine/module/creature/deathPose';
import type { Item } from '@engine/module/Item';
import { OdysseyModelAnimation } from '@engine/odyssey';
import { coalesceDriveAnimRun, coalesceDriveAnimWalk } from '@engine/pathfinding/movementRate';
import { finishForcePushSequence, isForcePushRecovering } from '@engine/pathfinding/forcePushLoco';
import { isLoopingRun } from '@engine/odyssey/AnimRun';
import { WIELD_GESTURE_LENGTH } from '@engine/module/animation/combatWieldDigit';
import type { SWAnimation } from '@engine/rules/SWAnimation';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import { GameObject } from '@engine/module/game-object/GameObject';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

const TALK_AND_LISTEN_POSES: ReadonlySet<ModuleCreatureAnimState> = new Set([
  ModuleCreatureAnimState.LISTEN,
  ModuleCreatureAnimState.LISTEN_INJURED,
  ModuleCreatureAnimState.TALK_NORMAL,
  ModuleCreatureAnimState.TALK_PLEADING,
  ModuleCreatureAnimState.TALK_FORCEFUL,
  ModuleCreatureAnimState.TALK_LAUGHING,
  ModuleCreatureAnimState.TALK_SAD,
  ModuleCreatureAnimState.TALK_INJURED,
]);

/** What a creature can be doing when a turn on the spot makes it step round. */
const TURN_FROM_POSES: ReadonlySet<ModuleCreatureAnimState> = new Set([
  ModuleCreatureAnimState.PAUSE,
  ModuleCreatureAnimState.READY,
  ModuleCreatureAnimState.HEAD_TURN_LEFT,
  ModuleCreatureAnimState.HEAD_TURN_RIGHT,
  ...TALK_AND_LISTEN_POSES,
]);

/** Metres a creature looks across unless told otherwise. */
const LOOK_RANGE = 10;
/** Slower than this share of its run stride, a creature walks when told to run. */
const SLOW_RUN_SHARE = 0.37;
/** Seconds the head takes over a turn. */
const LOOK_BLEND_TIME = 0.25;
/** No neck turns further than this, whatever its appearance says. */
const LOOK_MAX_ANGLE = 89 * Math.PI / 180;

const LOCOMOTION_POSES: ReadonlySet<ModuleCreatureAnimState> = new Set([
  ModuleCreatureAnimState.WALKING,
  ModuleCreatureAnimState.WALKING_BACK,
  ModuleCreatureAnimState.RUNNING,
  ModuleCreatureAnimState.WALK_INJ,
  ModuleCreatureAnimState.RUN_INJ,
  ModuleCreatureAnimState.WALK_STEALTH,
]);

/** Getting up off the ground after a knockdown. */
const GET_UP_CLIPS: ReadonlySet<string | undefined> = new Set(['getupdead', 'getupdead1', 'cgustandb']);

/** Standing about, in or out of a fight. */
const STANDING_POSES: ReadonlySet<ModuleCreatureAnimState | undefined> = new Set([
  ModuleCreatureAnimState.PAUSE,
  ModuleCreatureAnimState.PAUSE_INJ,
  ModuleCreatureAnimState.READY,
]);

/** What a roll of the dice makes an idle creature do; higher rolls shift its weight. */
const IDLE_FIDGETS: readonly ModuleCreatureAnimState[] = [
  ModuleCreatureAnimState.HEAD_TURN_LEFT,
  ModuleCreatureAnimState.HEAD_TURN_RIGHT,
  ModuleCreatureAnimState.PAUSE_SCRATCH_HEAD,
  ModuleCreatureAnimState.PAUSE_BORED,
];
const SIMPLE_FIDGETS: ReadonlySet<ModuleCreatureAnimState> = new Set(IDLE_FIDGETS.slice(0, 2));

export class CreatureAnimationService {
  /** Seconds spent standing idle, and how many it takes before the next fidget. */
  private idleTime = 0;
  private idleWait = 60 + 30 * Math.floor(Math.random() * 4);
  private poseBeforeTurn: ModuleCreatureAnimState = ModuleCreatureAnimState.PAUSE;

  /**
   * Opt-in coarser skeletal pose LOD (disabled by default). When false, only
   * the existing visibility / distance / fog policy applies.
   */
  static skeletalEvalLodEnabled = false;
  /** Distance (m) before optional stride-based pose skip may apply. */
  static skeletalEvalLodDistance = 80;
  /** Pose every N rendered opportunities when skeletalEvalLodEnabled. */
  static skeletalEvalLodStride = 3;
  /** Distance (m) past which a creature poses at {@link distantPoseRate}. */
  static distantPoseDistance = 50;
  /** Poses a second for distant creatures and those in the fog's near band. */
  static distantPoseRate = 30;

  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /** On a guest: a clip the host has started, which no line of a talk here can hold up. */
  private isShownForHost(): boolean {
    return isMultiplayerGuest() && !this.host.animationState.started && getDefaultRuntimeContext().getMode() !== EngineMode.DIALOG;
  }

  updateAnimationState(){

    if(!(this.host.model instanceof GpuOdysseyModel))
      return;

    let currentAnimation = this.host.model.getAnimationName();

    // Overlay runs concurrently with drive — never early-return past locomotion.
    if(this.host.overlayAnimationState.animationName && !this.host.isDead()){
      // Whoever filled the slot chose overlay playback. Talk and listen gestures are
      // overlays by id, though animations.2da doesn't flag their rows as such.
      if(this.host.overlayAnimationState.animation){
        const overlayPlaying = this.host.model.animationManager?.overlayAnimation?.name?.toLowerCase()
          === this.host.overlayAnimationState.animationName.toLowerCase();
        if(!this.host.overlayAnimationState.started){
          this.host.overlayAnimationState.started = true;
          this.host.applyOverlayToBodyAndHead(
            this.host.overlayAnimationState.animationName,
            this.host.overlayAnimationState.animation
          );
        }else if(!overlayPlaying && !isAnimation2DAFlagSet(this.host.overlayAnimationState.animation.looping)){
          this.host.stopOverlayAnimation();
        }
      }else if(this.host.overlayAnimationState.started){
        this.host.stopOverlayAnimation();
      }
    }

    // Dialog listen/talk owns the pose while stationary (AnimationDialog drive block).
    // Debilitated poses are exempt: the force-push land clip carries the dialog flag.
    if(
      !this.host.isDead() &&
      !this.host.speed &&
      !this.host.isDebilitated() &&
      !isForcePushRecovering(this.host) &&
      // Nor does it hold up a pose that starts with a fall, whose clip has the flag too.
      !this.host.animationState.next?.length &&
      !this.isShownForHost() &&
      (
        ((getDefaultRuntimeContext().getMode() == EngineMode.DIALOG) && this.host.dialogAnimation) ||
        isDialogAnimation(this.host.animationState.animation)
      )
    ){
      return;
    }

    if(this.host.animationState.animation){
      const desiredName = this.host.animationState.animation.name?.toLowerCase();
      // The desired clip is playing when it leads the base stack, even if a
      // finished clip above it is still fading out (getAnimationName names that
      // one). Lower on the stack under a newer clip crossfading in, it is being
      // faded out: a run that stops then starts again within the crossfade
      // would otherwise keep easing into the pause pose while it moves.
      const playingOnStack =
        !!desiredName &&
        !!this.host.model.animationManager?.isLeadingBaseNamed?.(desiredName);
      const nameMatches =
        !!desiredName &&
        currentAnimation?.toLowerCase() === desiredName;

      if(!nameMatches && !playingOnStack){
        if(!this.host.animationState.started){
          this.host.animationState.started = true;
          // Drive loco must loop — animations.2da often leaves walk/run as fireforget=0
          // looping≠1 (e.g. walkSS/runSS), which would end the clip and freeze/slide.
          const isDriveLoco = !this.isGettingUp() && (
            this.host.animationState.index == ModuleCreatureAnimState.RUNNING ||
            this.host.animationState.index == ModuleCreatureAnimState.WALKING ||
            this.host.animationState.index == ModuleCreatureAnimState.WALKING_BACK
          );
          // Living NPCs holding ActionPlayAnimation(DEAD) need a looping corpse pose.
          const scriptedDeadPose =
            !this.host.isDead() &&
            (
              this.host.animationState.index == ModuleCreatureAnimState.DEAD ||
              this.host.animationState.index == ModuleCreatureAnimState.DEAD1
            );
          let aLooping =
            isDriveLoco ||
            scriptedDeadPose ||
            (
              !this.host.animationState.animation.fireforget &&
              this.host.animationState.animation.looping
            );
          const speed = this.host.animationState.reversed
            ? -Math.abs(this.host.animationState.speed || 1)
            : this.host.animationState.speed || 1;
          const startAt = aLooping && speed > 0 ? this.getPoseProgress() : 0;
          const clipName = this.host.animationState.animation.name?.toLowerCase();
          if(startAt > 0){
            this.host.model.playAnimation(clipName, aLooping, speed, startAt);
          }else{
            this.host.model.playAnimation(clipName, aLooping, speed);
          }
          this.host.syncAnimationFlagSideEffects(this.host.animationState.animation, this.host.animationState.index);
        }else if(isForcePushRecovering(this.host) && this.host.fp_land_played){
          // Get-up clip finished a frame ahead of the recovery timer.
          finishForcePushSequence(this.host);
        }else if(this.host.animationState.next?.length){
          this.host.animationState.animation = this.host.animationState.next.shift();
          this.host.animationState.reversed = false;
          const gesture = this.host.gestureState;
          if(gesture?.active && gesture.animation === this.host.animationState.animation){
            // A flourish that had to wait still ends on time.
            this.host.animationState.index = gesture.serverId;
            this.host.animationState.speed = WIELD_GESTURE_LENGTH / Math.max(0.05, gesture.remaining);
          }
          this.host.animationState.started = false;
        }else if(
          this.host.animationState.index == ModuleCreatureAnimState.TURN_LEFT ||
          this.host.animationState.index == ModuleCreatureAnimState.TURN_RIGHT
        ){
          this.host.setAnimationState(this.poseAfterTurn());
        }else if(this.host.animationState.index == ModuleCreatureAnimState.DEAD_PRONE){
          this.host.animationState.started = false;
        }else if(
          this.host.animationState.index == ModuleCreatureAnimState.DIE ||
          this.host.animationState.index == ModuleCreatureAnimState.DIE1
        ){
          // DIE fireforget finished → DEAD (corpses and living Min1HP scripted defeat).
          // SetAnimation keeps looping DEAD while DIE FAF plays; we promote here.
          const deadPose =
            this.host.animationState.index == ModuleCreatureAnimState.DIE1
              ? ModuleCreatureAnimState.DEAD1
              : ModuleCreatureAnimState.DEAD;
          this.host.setAnimationState(deadPose);
          if(this.host.isDead() || this.host.willDestroy){
            this.host.deathAnimationPlayed = true;
          }
        }else if(
          this.host.animationState.index == ModuleCreatureAnimState.DEAD ||
          this.host.animationState.index == ModuleCreatureAnimState.DEAD1
        ){
          // Scripted living dead pose — re-loop; never fall through to READY/PAUSE.
          this.host.animationState.started = false;
        }else if(this.isHoldingFall()){
          // Stay as the fall ended, flat on the ground.
        }else if(this.host.combatData.combatState){
          // GetPauseReadyAnimation while engaged — don't drop to out-of-combat pause.
          if(this.host.animationState.index == ModuleCreatureAnimState.READY){
            this.host.animationState.started = false;
          }else{
            this.host.setAnimationState(ModuleCreatureAnimState.READY);
          }
        }else if(getDefaultRuntimeContext().getMode() == EngineMode.DIALOG && this.host.animationState.index != ModuleCreatureAnimState.PAUSE){
          if(isAnimation2DAFlagSet(this.host.animationState.animation.fireforget)){
            // A one-shot gesture (greeting, nod, shrug...) plays once per line,
            // then the creature idles for the rest of it.
            this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
          }else{
            // The line owns the pose until the next entry — re-apply
            // looping talk/listen/READY instead of falling through to idle pause.
            this.host.animationState.started = false;
          }
        }else if(
          (
            this.host.animationState.index == ModuleCreatureAnimState.RUNNING ||
            this.host.animationState.index == ModuleCreatureAnimState.WALKING ||
            this.host.animationState.index == ModuleCreatureAnimState.WALKING_BACK
          ) &&
          (
            (this.host.playerControl?.lastAnimMoveSpeed ?? 0) > 0 ||
            this.host.speed > 0
          )
        ){
          // Still driving locomotion — re-play clip; never demote to PAUSE (freeze/slide).
          this.host.animationState.started = false;
        }else if(!isStationaryAnimation(this.host.animationState.animation)){
          // Non-stationary clip finished while standing — re-assert pause/ready.
          this.host.setAnimationState(
            this.host.combatData.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE
          );
        }else if(
          isPauseAnimation(this.host.animationState.animation) &&
          (
            this.host.animationState.index == ModuleCreatureAnimState.PAUSE ||
            this.host.animationState.index == ModuleCreatureAnimState.PAUSE_INJ ||
            this.host.animationState.index == ModuleCreatureAnimState.READY
          )
        ){
          // Already on a pause-class pose — re-loop instead of redundant set.
          this.host.animationState.started = false;
        }else{
          this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
        }
      }else if(playingOnStack && !this.host.animationState.started){
        // Clip already on stack (e.g. crossfade) — mark started without re-play
        this.host.animationState.started = true;
      }
    }else if(this.host.isDead() || this.host.willDestroy){
      if(!isCorpsePose(this.host.animationState.index)){
        holdCorpsePose(this.host);
        this.host.deathAnimationPlayed = true;
      }
    }else{
      if(!this.host.animationMissingLogged){
        this.host.animationMissingLogged = true;
        // console.error('Animation Missing', this.host.getTag, this.host.getName, this.host.animationState);
      }
      this.host.setAnimationState(
        this.host.combatData.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE
      );
    }

  }

  primeAnimationPose(){
    if(!(this.host.model instanceof GpuOdysseyModel)){
      return;
    }
    this.resumeHeldAnimation();
    if(!this.host.animationState.animation){
      this.host.setAnimationState(
        this.host.combatData.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE
      );
    }
    this.host.updateAnimationState();
    // updateAnimationState may only setAnimationState (started=false) when the
    // clip was missing — drive play + pose on a second pass.
    if(this.host.animationState.animation && !this.host.animationState.started){
      this.host.updateAnimationState();
    }
    if(this.host.model.bonesInitialized){
      this.host.model.animateFrame = true;
      this.host.model.animationManager.completeBlends();
      this.host.model.update(0.0000000000000000000001);
      this.host.model.flushPose();
    }
  }

  /**
   * A new body plays nothing yet. It takes up the pose the creature was
   * holding, in its own version of it: a beast idles in cpause1 where a person
   * idles in pause1. A one-shot counts as finished.
   */
  private resumeHeldAnimation(){
    const state = this.host.animationState;
    const model = this.host.model as GpuOdysseyModel;
    const name = state.animation?.name?.toLowerCase();
    if(!name || isAnimation2DAFlagSet(state.animation.fireforget)){ return; }
    if(model.getAnimationName()?.toLowerCase() === name || model.animationManager?.isLeadingBaseNamed?.(name)){ return; }
    const has = (animation?: SWAnimation) => model.odysseyAnimationMap.has(animation?.name?.toLowerCase() ?? '');
    if(!has(state.animation)){
      const own = this.animationConstantToAnimation(state.index);
      if(!has(own)){
        if(!this.host.isDead()){
          this.host.setAnimationState(
            this.host.combatData.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE
          );
        }
        return;
      }
      state.animation = own;
    }
    state.started = false;
  }

  /**
   * Dialog listen/talk clip ownership while living and not mid-locomotion.
   * Caller must skip when dead (death transition owns that branch).
   */
  updateDialogAnimation(){
    if(this.host.dialogAnimation && (getDefaultRuntimeContext().getMode() == EngineMode.DIALOG) && (!this.host.action || this.host.action.type != ActionType.ActionPlayAnimation)){
      if(this.host.model){

        if(!this.host.speed){

          let _animIsValid = (this.host.dialogAnimation.animation instanceof OdysseyModelAnimation);
          if(_animIsValid){
            let _animIsPlaying = (this.host.model.animationManager.currentAnimation == this.host.dialogAnimation.animation);
            if(!_animIsPlaying && !this.host.dialogAnimation.started){
              let _newAnim = this.host.dialogAnimation.animation;
              if(_newAnim instanceof OdysseyModelAnimation){
                // The 2DA flag is '0' / '1' (or a boolean): '0' must play once,
                // or a fire-forget clip never ends and WAIT_ANIM never clears.
                this.host.model.playAnimation( _newAnim, isAnimation2DAFlagSet(this.host.dialogAnimation.data.looping) );
                this.host.dialogAnimation.started = true;
                if((this.host.dialogAnimation.data as { worldSpace?: boolean }).worldSpace){
                  this.beginWorldSpaceAnimation(_newAnim);
                }
              }else{
                //Kill the dialogAnimation if the animation isn't valid
                this.host.dialogAnimation = null;
              }
            }else if(!_animIsPlaying && this.host.dialogAnimation.started){
              //Kill the dialogAnimation if it has already played
              this.host.dialogAnimation = null;
            }
          }else{
            //Kill the dialogAnimation if the animation isn't valid
            this.host.dialogAnimation = null;
          }

        }

      }else{
        //Kill the dialogAnimation if there is no model to animate?
        this.host.dialogAnimation = null;
      }
    }else{
      this.host.dialogAnimation = null;
    }
  }

  /** How far through its cycle the looping clip on the model is (0 to 1). The next pose picks up from there. */
  private getPoseProgress(): number {
    const run = this.host.model?.animationManager?.getActiveBaseRun?.();
    const length = run?.animation?.length ?? 0;
    if(!run || run.fadingOut || !isLoopingRun(run) || !(length > 0)) return 0;
    return Math.min(1, Math.max(0, (run.state?.elapsed ?? 0) / length));
  }

  /** Knocked down and already in the fall, which plays once: the creature lies there until the knockdown ends. */
  private isHoldingFall(): boolean {
    const index = this.host.animationState.index;
    return (index == ModuleCreatureAnimState.KNOCKED_DOWN || index == ModuleCreatureAnimState.KNOCKED_DOWN2)
      && (this.host.heldByHost || this.host.isKnockedDown());
  }

  /** On the way up from a knockdown, to stand or already moving off. */
  private isGettingUp(): boolean {
    const { index, animation, next } = this.host.animationState;
    return next?.length === 1 && (STANDING_POSES.has(index) || LOCOMOTION_POSES.has(index))
      && GET_UP_CLIPS.has(animation?.name?.toLowerCase());
  }

  /** Straight on to what comes after getting up. */
  cutGettingUpShort(){
    if(!this.isGettingUp()) return;
    const state = this.host.animationState;
    state.animation = state.next?.[0];
    state.next = undefined;
    state.started = false;
  }

  /** Steering out of a fight drops whatever the character was in the middle of. */
  private isSteeringOutOfFight(): boolean {
    return !!this.host.combatData.combatState && !!this.host.playerControl?.active;
  }

  updateDebilitatedPose(){
    if(!this.host.isDebilitated()) return;
    this.host.force = 0;
    this.host.speed = 0;
    if(!this.host.combatData.combatState){
      const state = getActiveSetStateType(this.host);
      // Without a state it is a plain knockdown, which has set its own pose.
      if(state > 0 && !this.isHoldingFall()) this.host.setAnimationState(animForSetState(state));
    }
  }

  /**
   * IDLE == PAUSE (10000); promote out-of-combat idle to combat ready while engaged.
   * Also honor animations.2da pause flag on the current clip.
   */
  promoteIdleCombatAnimation(){
    // The host has already picked the pose they are held in.
    if(this.host.heldByHost) return;
    if(this.host.combatMode === CombatMode.COUNTERSPELL){
      if(
        this.host.animationState.index == ModuleCreatureAnimState.PAUSE ||
        this.host.animationState.index == ModuleCreatureAnimState.READY ||
        isPauseAnimation(this.host.animationState.animation)
      ){
        this.host.setAnimationState(ModuleCreatureAnimState.CASTOUT1_LP);
      }
    }else if(
      this.host.combatData.combatState &&
      (
        this.host.animationState.index == ModuleCreatureAnimState.PAUSE ||
        isPauseAnimation(this.host.animationState.animation)
      )
    ){
      this.host.setAnimationState(ModuleCreatureAnimState.READY);
    }else if(
      !this.host.combatData.combatState &&
      isPauseAnimation(this.host.animationState.animation) &&
      this.looksInjured() &&
      this.host.animationState.index != ModuleCreatureAnimState.PAUSE_INJ
    ){
      this.host.setAnimationState(ModuleCreatureAnimState.PAUSE_INJ);
    }else if(
      !this.host.combatData.combatState &&
      this.host.animationState.index == ModuleCreatureAnimState.PAUSE_INJ &&
      isPauseAnimation(this.host.animationState.animation) &&
      !this.looksInjured() &&
      GameState.PartyManager?.party?.includes(this.host)
    ){
      // The party straightens up once healed, or when a save kept the hurt pose.
      this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
    }
  }

  /** The party leader stands up straight in free look, however hurt. */
  private looksInjured(): boolean {
    if(!this.host.isInjured()) return false;
    return getDefaultRuntimeContext().getMode() != EngineMode.FREELOOK || GameState.PartyManager?.party?.[0] !== this.host;
  }

  /**
   * Outside gameplay (chargen, party selection) the creature's own update is
   * the only thing that advances its model: the GUI 3D view leaves game
   * objects' models to their owners. The previews idle on their pause clips.
   */
  updatePreviewModel(delta = 0){
    const model = this.host.model;
    if(!(model instanceof GpuOdysseyModel) || !model.bonesInitialized) return;
    model.update(delta);
  }

  /**
   * Distance/fog animate-frame cull, body playback, lip sync, and head tracking.
   * Caller must only invoke when model bones are initialized.
   */
  updateModelPlayback(delta = 0){
    if(!(this.host.model instanceof GpuOdysseyModel) || !this.host.model.bonesInitialized){
      return;
    }

    //BEGIN: Animation Optimization
    // Default distance/fog/visibility LOD (always on). Optional skeletalEvalLod*
    // adds a coarser skip and stays disabled until measured.
    this.host.model.animateFrame = true;
    // Seconds between drawn poses; 0 poses every frame. The model applies it
    // when it poses once per drawn frame (the game's loop); clips advance
    // every update regardless.
    let poseInterval = 0;
    const distantInterval = 1 / Math.max(1, CreatureAnimationService.distantPoseRate);
    const runtime = getDefaultRuntimeContext();
    const inParty = (runtime.getParty?.() ?? []).indexOf(this.host) != -1;
    // Last-frame cull (visibility sync runs after creature ticks). Party,
    // dialog, cutscene, and TSL forceAlwaysUpdate keep posing.
    if(
      !this.host.forceAlwaysUpdate &&
      !this.host.model.visible &&
      !inParty &&
      !this.host.cutsceneMode &&
      runtime.getMode() != EngineMode.DIALOG
    ){
      this.host.model.animateFrame = false;
    }
    // Far creatures pose at a lower rate (every other frame at 60 Hz).
    if(this.host.model.animateFrame && this.host.distanceToCamera > CreatureAnimationService.distantPoseDistance){
      poseInterval = distantInterval;
    }

    if(this.host.model.animateFrame){
      //If we can animate and there is fog, make sure the distance isn't greater than the far point of the fog effect
      const fog = this.host.area?.renderSettings.fog;
      if(!inParty && fog?.enabled){
        if(this.host.distanceToCamera >= fog.far){
          this.host.model.animateFrame = false;
          //If the object is past the near point, and the near point is greater than zero, animate every other frame
        }else if(fog.near && this.host.distanceToCamera >= fog.near){
          poseInterval = Math.max(poseInterval, distantInterval);
        }
      }
    }

    // Opt-in coarser skeletal pose skip (disabled by default). Timing/events
    // still advance in animationManager.update; only animateFrame posing slows.
    if(
      CreatureAnimationService.skeletalEvalLodEnabled &&
      this.host.model.animateFrame &&
      !inParty &&
      !this.host.cutsceneMode &&
      runtime.getMode() != EngineMode.DIALOG &&
      this.host.distanceToCamera > CreatureAnimationService.skeletalEvalLodDistance
    ){
      // Every Nth frame at 60 Hz.
      const stride = Math.max(2, CreatureAnimationService.skeletalEvalLodStride | 0);
      poseInterval = Math.max(poseInterval, stride / 60);
    }
    this.host.model.poseInterval = this.host.model.animateFrame ? poseInterval : 0;
    //END: Animation Optimization

    // Strip look before anim so blend does not start from a looked pose.
    if(this.host.model.hturn_g){
      stripHeadTrackingFromHturn(this.host.model.hturn_g);
    }

    // The model poses the talk shapes on itself and its head after their
    // clips; the creature owns the LIP clock.
    const lip = this.host.lipObject instanceof LIPObject ? this.host.lipObject : null;
    this.host.model.lip = lip;

    const locomoting = !this.isGettingUp() && (
      this.host.animationState.index == ModuleCreatureAnimState.RUNNING ||
      this.host.animationState.index == ModuleCreatureAnimState.WALKING ||
      this.host.animationState.index == ModuleCreatureAnimState.WALKING_BACK
    );
    // A walk or run clip is paced to the ground actually covered (stride from
    // appearance walkdist/rundist, slowed through the start and arrival
    // ramps) in conversations too: a cutscene walk-in plays the clip at full
    // rate otherwise, running in place while the walker gets up to speed.
    // Talk, listen and other poses keep the plain clock in a conversation.
    if(locomoting || runtime.getMode() != EngineMode.DIALOG){
      // Walk-back reuses walk rows with reverse playback.
      const playback =
        (locomoting ? this.host.animSpeed : this.host.movementSpeed) *
        (this.host.animationState.index == ModuleCreatureAnimState.WALKING_BACK ? -1 : 1);
      this.host.model.update(playback * delta);
    }else{
      this.host.model.update( delta );
    }
    if(lip){
      LipSyncPlayer.advance(lip, delta, this.host);
    }

    this.host.updateHeadTracking(delta);
  }

  /**
   * Step round with the feet when turning on the spot. The clip plays to its
   * end even when the body gets there first, then the creature goes back to
   * what it was doing. Beasts have no such clip and just pivot.
   */
  updateStationaryTurnAnimation(){
    const { turning, animationState } = this.host;
    if(!turning || !TURN_FROM_POSES.has(animationState.index)) return;
    // Another animation can stand in the pause slot; only a real pause gives way.
    if(animationState.index === ModuleCreatureAnimState.PAUSE && !isPauseAnimation(animationState.animation)) return;
    if(this.host.dialogAnimation && getDefaultRuntimeContext().getMode() == EngineMode.DIALOG) return;
    if(this.host.isSimpleCreature()) return;

    const turn = turning > 0 ? ModuleCreatureAnimState.TURN_LEFT : ModuleCreatureAnimState.TURN_RIGHT;
    const clip = this.host.animationConstantToAnimation(turn)?.name?.toLowerCase();
    if(!clip || !this.host.model?.odysseyAnimationMap?.has(clip)) return;

    this.poseBeforeTurn = animationState.index;
    this.host.setAnimationState(turn);
  }

  /** A talking or listening creature carries on with it after a turn; the rest go back to standing. */
  private poseAfterTurn(): ModuleCreatureAnimState {
    if(
      TALK_AND_LISTEN_POSES.has(this.poseBeforeTurn) &&
      getDefaultRuntimeContext().getMode() == EngineMode.DIALOG
    ){
      return this.poseBeforeTurn;
    }
    return this.host.combatData.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE;
  }

  /** Few creatures move this slowly for the length of their stride: small droids, brith, drexl. */
  private isSlowRunner(): boolean {
    const stride = this.host.creatureAppearance?.rundist || 0;
    return stride > 0 && this.host.getRunSpeed() < SLOW_RUN_SHARE * stride;
  }

  private getAnimationResolveContext(): CreatureAnimationContext {
    const { RIGHTHAND, LEFTHAND } = this.host.equipment ?? {};
    const held = [RIGHTHAND, LEFTHAND].filter((item) => !!item);
    return {
      simple: this.host.isSimpleCreature(),
      injured: this.looksInjured(),
      poisoned: this.host.isPoisoned(),
      diseased: this.host.isDiseased(),
      weaponType: this.host.getCombatAnimationWeaponType(),
      weaponLit: held.some((item) => !item.isLightsaber?.() || item.poweredDesired),
      onlyLightsabers: held.length > 0 && held.every((item) => item.isLightsaber?.()),
      trainedUnarmed: isUnarmedDuelist(this.host),
      stealth: this.host.isSlowedByStealth(),
      slowRunner: this.isSlowRunner(),
      gameKey: getDefaultRuntimeContext().getGameKey() === 'k2'
        ? GameEngineType.TSL
        : GameEngineType.KOTOR,
    };
  }

  animationConstantToAnimation( animation_constant = 10000 ): SWAnimation | undefined {
    const animations = getDefaultRuntimeContext().getSWRuleSet?.()?.animations;

    // The push pose sequence outlives the 0.1 s FORCEPUSH state. The dead lie
    // dead, whatever still holds them.
    const debilitatedState = this.host.isDead() ? 0 : this.host.getDebilitatedState() ||
      (isForcePushRecovering(this.host) ? GameEffectSetStateType.FORCEPUSH : 0);
    const debilitated = resolveDebilitatedCreatureAnimation(
      debilitatedState,
      {
        simple: this.host.isSimpleCreature(),
        fp_push_played: this.host.fp_push_played,
        fp_land_played: this.host.fp_land_played,
        fp_getup_played: this.host.fp_getup_played,
      },
      animations,
    );
    if(debilitated !== undefined){
      return debilitated;
    }

    return resolveCreatureAnimation(
      animation_constant,
      this.getAnimationResolveContext(),
      animations,
    );
  }

  setAnimationState(animState: ModuleCreatureAnimState){
    if(!animState){ return; }
    this.stopLoopingOverlay();

    // SetAnimation — insert DIE/DIE1 before looping DEAD.
    const CreatureClass = this.host.constructor as typeof import("@engine/module/creature/Creature").Creature;
    animState = CreatureClass.resolveEnterDeadTransition(animState, this.host.animationState?.index);
    // SetAnimation — a living creature leaving the corpse pose gets up first.
    if(!this.host.isDead()){
      animState = CreatureClass.resolveLeaveDeadTransition(animState, this.host.animationState?.index);
    }

    const previousAnim = this.host.animationState?.animation;
    const previousIndex = this.host.animationState?.index;
    // Already on the way into this pose.
    if(animState === previousIndex && this.host.animationState.next?.length){ return; }
    // Neither a change of stance nor moving off cuts getting up short: only what
    // comes after it changes, so someone who moves at once slides until they are up.
    if(this.isGettingUp() && (
      STANDING_POSES.has(animState) || (LOCOMOTION_POSES.has(animState) && !this.isSteeringOutOfFight())
    )){
      const stance = this.host.animationConstantToAnimation(animState);
      if(stance){
        this.host.animationState.index = animState;
        this.host.animationState.next = [stance];
        return;
      }
    }
    // A speed (or running backwards) belongs to the animation it was given for.
    if(animState !== previousIndex) this.host.animationState.speed = 1;
    this.host.animationState.index = animState;
    this.host.animationState.animation = this.host.animationConstantToAnimation(animState);
    this.host.animationState.next = undefined;
    this.host.animationState.reversed = false;
    this.applyProneDeath(animState, previousIndex);
    this.applyPoseTransition(animState, previousIndex);
    this.host.animationState.started = false;
    if(this.host.animationState.animation){
      this.host.animationMissingLogged = false;
    }
    this.host.syncAnimationFlagSideEffects(this.host.animationState.animation, animState, previousAnim);
  }

  /** Falling into the prone corpse pose takes several clips, and it has a get-up of its own. */
  private applyProneDeath(index: ModuleCreatureAnimState, previous: ModuleCreatureAnimState | undefined){
    const entering = index === ModuleCreatureAnimState.DEAD_PRONE && !isCorpsePose(previous);
    const leaving = previous === ModuleCreatureAnimState.DEAD_PRONE && index === ModuleCreatureAnimState.GET_UP_DEAD;
    if(!entering && !leaving){ return; }
    const animations = getDefaultRuntimeContext().getSWRuleSet?.()?.animations;
    if(!animations){ return; }
    const simple = this.host.isSimpleCreature();
    const rows = entering ? proneDeathRows(previous, simple) : [proneGetUpRow(simple)];
    const clips = rows.map((row) => animations[row]).filter(Boolean);
    if(!clips.length){ return; }
    this.host.animationState.animation = clips.shift();
    this.host.animationState.next = clips;
  }

  /** Kneel, sit or fall into a held pose, and get up out of it. */
  private applyPoseTransition(index: ModuleCreatureAnimState, previous: ModuleCreatureAnimState | undefined){
    const state = this.host.animationState;
    const pose = state.animation;
    if(!pose || state.next || isAnimation2DAFlagSet(pose.fireforget)){ return; }
    // Only something that lasts waits for it; anyone who has to be off just goes,
    // unless they have been knocked down.
    const wasDown = previous === ModuleCreatureAnimState.KNOCKED_DOWN || previous === ModuleCreatureAnimState.KNOCKED_DOWN2;
    if(LOCOMOTION_POSES.has(index) && (!wasDown || this.isSteeringOutOfFight())){ return; }
    const transition = poseTransitionRows(previous, index, this.host.isSimpleCreature());
    if(!transition){ return; }
    const animations = getDefaultRuntimeContext().getSWRuleSet?.()?.animations;
    const clips = transition.rows.map((row) => animations?.[row])
      .filter((clip) => clip && this.host.model?.odysseyAnimationMap?.has(clip.name?.toLowerCase()));
    if(!clips.length){ return; }
    state.animation = clips.shift();
    state.next = [...clips, pose];
    state.reversed = transition.reversed;
  }

  /**
   * Now and then someone standing about looks round, scratches their head or
   * shifts their weight.
   */
  updateIdleFidget(delta: number){
    const { animationState } = this.host;
    if(animationState.index !== ModuleCreatureAnimState.PAUSE || !isPauseAnimation(animationState.animation)){
      this.idleTime = 0;
      return;
    }
    this.idleTime += delta;
    if(this.idleTime < this.idleWait || getDefaultRuntimeContext().getMode() == EngineMode.DIALOG) return;
    this.idleTime = 0;
    this.idleWait = 15 + 5 * Math.floor(Math.random() * 4);
    if(this.host.isPoisoned() || this.host.isDiseased() || this.host.isInjured() || this.host.isDebilitated()) return;
    const simple = this.host.isSimpleCreature();
    const fidget = IDLE_FIDGETS[Math.floor(Math.random() * (simple ? 5 : 7))];
    const pose = simple && !SIMPLE_FIDGETS.has(fidget) ? ModuleCreatureAnimState.PAUSE4 : fidget ?? ModuleCreatureAnimState.PAUSE4;
    const clip = this.host.animationConstantToAnimation(pose)?.name?.toLowerCase();
    if(clip && this.host.model?.odysseyAnimationMap?.has(clip)) this.host.setAnimationState(pose);
  }

  resetAnimationState(){
    this.host.animationState = {
      index: ModuleCreatureAnimState.PAUSE,
      animation: undefined,
      started: false,
      speed: 1,
    }
  }

  playTwoDAAnimation(animation: SWAnimation){
    if(animation){
      this.stopLoopingOverlay();
      // combat/cutscene swings use SetAnimation — clear dialog slot so
      // updateAnimationState is not blocked by a lingering dialog READY pose.
      this.host.dialogAnimation = null;
      const previousAnim = this.host.animationState?.animation;
      this.host.resetAnimationState();
      this.host.animationState = {
        index: ModuleCreatureAnimState.PAUSE,
        animation: animation,
        started: false,
        speed: 1,
      }
      this.host.syncAnimationFlagSideEffects(animation, ModuleCreatureAnimState.PAUSE, previousAnim);
    }
  }

  playOverlayAnimation(NWScriptAnimId = -1){
    this.host.resetOverlayAnimationState();
    let animationName = '';
    switch(NWScriptAnimId){
      case 123:
        animationName = 'diveroll';
      break;
      default:
        if(NWScriptAnimId >= 10000){
          const row = this.host.animationConstantToAnimation(NWScriptAnimId);
          if(row?.name){
            animationName = row.name.toLowerCase();
          }
        }
      break;
    }

    if(!animationName){ return; }

    const anim = OdysseyModelAnimation.GetAnimation2DA(animationName);
    const mode = resolvePlaybackMode(NWScriptAnimId, anim);
    if(mode === AnimationPlaybackMode.OVERLAY || (anim && isAnimation2DAFlagSet(anim.overlay))){
      this.host.overlayAnimationState.animationIndex = NWScriptAnimId;
      this.host.overlayAnimationState.animationName = animationName;
      this.host.overlayAnimationState.animation = anim;
      this.host.overlayAnimationState.stopFlag = resolveOverlayStopFlags(NWScriptAnimId);
      this.host.overlayAnimationState.started = false;
    }else if(anim){
      // Non-overlay NWScript overlay opcode still falls through to base play.
      this.host.playTwoDAAnimation(anim);
    }
  }

  /**
   * Swing at a bolt that is being turned back, over whatever the creature is
   * doing. A one-shot animation that is already playing is left alone.
   */
  playBoltDeflection(){
    if(this.host.isDead() || isAnimation2DAFlagSet(this.host.animationState?.animation?.fireforget)) return;
    const id = Math.random() < 0.5
      ? ModuleCreatureAnimState.BLASTER_DEFLECTION_1H
      : ModuleCreatureAnimState.BLASTER_DEFLECTION_2H;
    const animation = this.host.animationConstantToAnimation(id);
    if(!animation?.name) return;
    this.host.overlayAnimationState = {
      animationIndex: id,
      animationName: animation.name.toLowerCase(),
      animation,
      started: false,
      speed: 1,
      stopFlag: resolveOverlayStopFlags(id),
    };
  }

  applyOverlayToBodyAndHead(name: string, data: SWAnimation){
    const flags = resolveOverlayStartFlags(this.host.overlayAnimationState?.animationIndex || 0);
    if(this.host.model instanceof GpuOdysseyModel){
      this.host.model.playOverlayAnimation(name, data, flags);
    }
  }

  stopOverlayAnimation(){
    const stopFlag = this.host.overlayAnimationState.stopFlag || 0x80;
    if(this.host.model instanceof GpuOdysseyModel){
      this.host.model.animationManager?.stopOverlayAnimation(stopFlag);
    }
    this.host.resetOverlayAnimationState();
  }

  /** End a listen or talk gesture. Pass an id to end only that one. */
  stopLoopingOverlay(serverId?: number){
    const playing = this.host.overlayAnimationState?.animationIndex ?? -1;
    if(!LOOPING_OVERLAY_IDS.has(playing)){ return; }
    if(serverId !== undefined && serverId !== playing){ return; }
    this.stopOverlayAnimation();
  }

  applyAnimationByMode(serverId: number, speed: number = 1){
    if(!serverId){ return; }
    const twoDA = this.host.animationConstantToAnimation(serverId);
    const mode = resolvePlaybackMode(serverId, twoDA);
    if(mode === AnimationPlaybackMode.OVERLAY){
      if(twoDA?.name){
        this.stopLoopingOverlay();
        this.host.overlayAnimationState = {
          animationIndex: serverId,
          animationName: twoDA.name.toLowerCase(),
          animation: twoDA,
          started: false,
          speed: speed || 1,
          stopFlag: resolveOverlayStopFlags(serverId),
        };
      }
      return;
    }
    if(mode === AnimationPlaybackMode.REVERSE){
      this.host.setAnimationState(serverId as ModuleCreatureAnimState);
      this.host.animationState.speed = speed >= 0 ? -Math.abs(speed || 1) : speed;
      return;
    }
    // Mode 2 — weapon-primary clips prefer item Gob when equipped.
    if(twoDA?.name && String((twoDA as any).weapon) === '1'){
      this.host.startWeaponGesture(twoDA.name.toLowerCase(), this.host.getAnimationLength(serverId) || 1.5);
    }
    this.host.setAnimationState(serverId as ModuleCreatureAnimState);
    this.host.animationState.speed = speed || 1;
    this.host.setPlayOutOfPlaceActive(isPlayOutOfPlaceServerId(serverId));
  }

  resetOverlayAnimationState(){
    this.host.overlayAnimationState = {
      animationIndex: -1,
      animationName: '',
      animation: undefined,
      started: false,
      speed: 1,
      stopFlag: 0x80,
    }
  }

  resetGestureState(){
    this.host.gestureState = {
      serverId: -1,
      animation: undefined,
      started: false,
      remaining: 0,
      active: false,
    };
  }

  resetWeaponGestureState(){
    this.host.weaponGestureState = {
      animationName: '',
      remaining: 0,
      active: false,
    };
  }

  startWeaponGesture(clipName: string, durationSec: number){
    if(!clipName){ return; }
    let played = false;
    if(this.host.equipment.RIGHTHAND?.playWeaponGesture(clipName)){ played = true; }
    if(this.host.equipment.LEFTHAND?.playWeaponGesture(clipName)){ played = true; }
    // Only arm the timer when a clip actually played on an item Gob.
    if(!played){ return; }
    this.host.weaponGestureState = {
      animationName: clipName,
      remaining: Math.max(durationSec, 0.1),
      active: true,
    };
  }

  dialogPlayOdysseyAnimation(anim: OdysseyModelAnimation, animationId: number = -1){
    console.log('dialogPlayOdysseyAnimation', anim)
    if(!this.host.model){ 
      console.warn('dialogPlayOdysseyAnimation failed');
      console.log(this.host, anim);
      return; 
    }
    // IsLoopingDialogStuntAnimation — l/wl CUT ids loop.
    const looping = animationId > 0x577 && animationId < 0x6c0;
    this.host.dialogAnimation = {
      animation: anim,
      data: {
        fireforget: looping ? 0 : 1,
        looping: looping ? 1 : 0,
        worldSpace: isWorldDialogStuntAnimation(animationId),
      } as any,
      started: false,
    };
  }

  /** Draw the model from the world origin while a world-space CUT clip plays. */
  beginWorldSpaceAnimation(animation: OdysseyModelAnimation){
    const model = this.host.model;
    if(!model) return;
    if(this.host.worldSpaceAnimationPose){
      this.endWorldSpaceAnimation(this.host.worldSpaceAnimationPose);
    }
    this.host.worldSpaceAnimationPose = beginWorldSpaceAnimationPose(model, animation);
    model.animationManager?.completeBaseBlend();
    this.updateWorldSpaceAnimationPose();
  }

  /**
   * Keep a world-space CUT clip at the world origin however the creature
   * moves or turns, and give the model its own pose back once another
   * animation takes over.
   */
  updateWorldSpaceAnimationPose(){
    const pose = this.host.worldSpaceAnimationPose;
    if(!pose) return;
    const model = this.host.model;
    if(!model){
      this.host.worldSpaceAnimationPose = undefined;
      return;
    }
    if(model.animationManager?.currentAnimation === pose.animation){
      applyWorldOriginPose(model, this.host.container);
      return;
    }
    this.endWorldSpaceAnimation(pose);
    this.host.worldSpaceAnimationPose = undefined;
  }

  /**
   * Give the model its own pose back after a world-space clip. The clip's
   * nodes still hold its area coordinates, and talk, listen and pause don't
   * key all of them (`cutscenedummy` above all), so they go back to the rest
   * pose too; left as they were, the body is drawn the creature's own
   * position away from where it stands. Neither game blends into or out of
   * these clips: a blend cut short by the next clip would leave the body
   * stranded partway.
   */
  private endWorldSpaceAnimation(pose: WorldSpaceAnimationPose){
    const model = this.host.model;
    if(!model) return;
    endWorldSpaceAnimationPose(model, pose);
    if(pose.animation instanceof OdysseyModelAnimation){
      const current = model.animationManager?.currentAnimation;
      model.animationManager?.resetNodesKeyedBy(
        pose.animation,
        current instanceof OdysseyModelAnimation ? current : undefined,
      );
    }
    model.animationManager?.completeBaseBlend();
  }

  dialogPlayAnimation(data: SWAnimation = {} as SWAnimation){
    console.log('dialogPlayAnimation', data)
    if(!this.host.model){ 
      console.warn('dialogPlayAnimation failed');
      console.log(this.host, data);
      return; 
    }
    this.host.dialogAnimation = { 
      animation: this.host.model.odysseyAnimationMap.get(data.name.toLowerCase().trim()),
      data: data,
      started: false,
    };
  }

  getModelAnimationByName( name: string ): OdysseyModelAnimation {
    return this.host.model.odysseyAnimationMap.get(name.toLowerCase().trim());
  }

  /** Weapon digit for parrying, dodging and being hit: trained unarmed fighters (TSL) have their own set, 10. */
  private reactionWeaponDigit(): number {
    const digit = this.host.getCombatAnimationWeaponType();
    return digit === 8 && isUnarmedDuelist(this.host as unknown as Creature) ? 10 : digit;
  }

  getDamageAnimation( attackAnimName: string ): SWAnimation {

    const attackAnimNamel = attackAnimName.toLowerCase().trim();
    
    let attackAnimIndex = -1;

    let modeltype = this.host.creatureAppearance.modeltype;
    const weaponWield = this.reactionWeaponDigit();
    // Heavy (9) shares g7* clips / combatanimations *7 columns with rifle.
    const clipDigit = combatReactionClipDigit(weaponWield);
    
    const attackAnim = this.runtime.getSWRuleSet?.().animationNameMap.get(attackAnimNamel);

    const combatAnimation = attackAnim?.combatAnimation;
    if(combatAnimation){
      const damageAnimID = combatAnimation.getDamageAnimation(weaponWield);
      const damageAnim = this.runtime.getSWRuleSet?.().animationIdMap.get(damageAnimID);
      if(damageAnim && this.host.getModelAnimationByName(damageAnim.name)){
        return OdysseyModelAnimation.GetAnimation2DA(damageAnim.name);
      }
    }

    switch(modeltype){
      case 'S':
      case 'L':
        return OdysseyModelAnimation.GetAnimation2DA('cdamages')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
    }
    //console.log(attackAnim);
    
    switch((attackAnimName || '').toLowerCase()){
      case 'c2a1':
        return OdysseyModelAnimation.GetAnimation2DA('c2d1')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
      case 'c2a2':
        return OdysseyModelAnimation.GetAnimation2DA('c2d2')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
      case 'c2a3':
        return OdysseyModelAnimation.GetAnimation2DA('c2d3')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
      case 'c2a4':
        return OdysseyModelAnimation.GetAnimation2DA('c2d4')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
      case 'c2a5':
        return OdysseyModelAnimation.GetAnimation2DA('c2d5')
          || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);
    }

    return OdysseyModelAnimation.GetAnimation2DA('g'+clipDigit+'d1')
      || this.host.animationConstantToAnimation(ModuleCreatureAnimState.DAMAGE);

  }

  getDodgeAnimation( attackAnimName: string ): SWAnimation {

    const attackAnimNamel = attackAnimName.toLowerCase().trim();

    const modeltype = this.host.creatureAppearance.modeltype;
    const attackKey = this.host.getCombatAnimationAttackType();
    const weaponWield = this.reactionWeaponDigit();
    const clipDigit = combatReactionClipDigit(weaponWield);
    
    const attackAnim = this.runtime.getSWRuleSet?.().animationNameMap.get(attackAnimNamel);

    const combatAnimation = attackAnim?.combatAnimation;
    if(combatAnimation){
      if(combatAnimation.hits == 1 && [4, 2, 3].indexOf(weaponWield) >= 0){
        const dodgeAnimID = combatAnimation.getDodgeAnimation(weaponWield);
        const dodgeAnim = this.runtime.getSWRuleSet?.().animationIdMap.get(dodgeAnimID);
        if(dodgeAnim && this.host.getModelAnimationByName(dodgeAnim.name)){
          //console.log('dodge/parry anim', this.host.getName, damageAnim.name)
          return OdysseyModelAnimation.GetAnimation2DA(dodgeAnim.name);
        }
      }
      
      const dodgeAnimID = combatAnimation.getDodgeAnimation(weaponWield);
      const dodgeAnim = this.runtime.getSWRuleSet?.().animationIdMap.get(dodgeAnimID);
      if(dodgeAnim && this.host.getModelAnimationByName(dodgeAnim.name)){
        //console.log('dodge anim', this.host.getName, dodgeAnim.name)
        return OdysseyModelAnimation.GetAnimation2DA(dodgeAnim.name);
      }
    }

    switch(modeltype){
      case 'S':
      case 'L':
        return OdysseyModelAnimation.GetAnimation2DA('cdodgeg');
    }
    
    switch(attackAnimNamel){
      case 'c2a1':
        return OdysseyModelAnimation.GetAnimation2DA('c2d1')
      case 'c2a2':
        return OdysseyModelAnimation.GetAnimation2DA('c2d2')
      case 'c2a3':
        return OdysseyModelAnimation.GetAnimation2DA('c2d3')
      case 'c2a4':
        return OdysseyModelAnimation.GetAnimation2DA('c2d4')
      case 'c2a5':
        return OdysseyModelAnimation.GetAnimation2DA('c2d5')
    }

    return OdysseyModelAnimation.GetAnimation2DA('g'+clipDigit+'g1');

  }

  getParryAnimation( attackAnimName: string ): SWAnimation {

    const attackAnimNamel = attackAnimName.toLowerCase();

    const modeltype = this.host.creatureAppearance.modeltype;
    const attackKey = this.host.getCombatAnimationAttackType();
    const weaponWield = this.reactionWeaponDigit();
    const clipDigit = combatReactionClipDigit(weaponWield);
    
    const attackAnim = this.runtime.getSWRuleSet?.().animationNameMap.get(attackAnimNamel);

    /** Get the combat animation from the attack animation. */
    const combatAnimation = attackAnim?.combatAnimation;
    if(combatAnimation){
      const parryAnimID = combatAnimation.getParryAnimation(weaponWield);
      const parryAnim = this.runtime.getSWRuleSet?.().animationIdMap.get(parryAnimID);
      if(parryAnim && this.host.getModelAnimationByName(parryAnim.name)){
        return OdysseyModelAnimation.GetAnimation2DA(parryAnim.name);
      }
    }

    switch(modeltype){
      case 'S':
      case 'L':
        return OdysseyModelAnimation.GetAnimation2DA('cdodgeg');
    }
    //console.log(attackAnim);
    switch(attackAnimNamel){
      case 'c2a1':
        return OdysseyModelAnimation.GetAnimation2DA('c2p1')
      case 'c2a2':
        return OdysseyModelAnimation.GetAnimation2DA('c2p2')
      case 'c2a3':
        return OdysseyModelAnimation.GetAnimation2DA('c2p3')
      case 'c2a4':
        return OdysseyModelAnimation.GetAnimation2DA('c2p4')
      case 'c2a5':
        return OdysseyModelAnimation.GetAnimation2DA('c2p5')
    }

    return OdysseyModelAnimation.GetAnimation2DA('g'+clipDigit+'g1');
    
  }

  getCombatAnimationAttackType(): string {
    return combatAnimationAttackKey(this.host.equipment);
  }

  getCombatAnimationWeaponType(){
    return combatAnimationWeaponDigit(this.host.equipment, this.host.isSimpleCreature());
  }

  lookAt(oObject: GameObject | undefined, range = LOOK_RANGE){
    // Nobody looks around in a fight.
    if(this.host.combatData?.combatState) oObject = undefined;
    if(oObject && this.host.position.distanceTo(oObject.position) > range){
      // KotOR looks away from whatever it was watching; TSL keeps watching it.
      if(GameState.GameKey != GameEngineType.TSL){ this.host.lookAtObject = undefined; }
      return;
    }
    this.host.lookAtObject = oObject;
    this.lookRange = range;
  }

  /** How far away the looked-at object may get before the look ends. */
  private lookRange = LOOK_RANGE;
  /** The turn TSL eases back from once a look ends, and the time left for it. */
  private readonly lookRelease = { yaw: 0, pitch: 0, left: 0 };

  /**
   * Face someone in conversation, at once rather than by turning. Close by,
   * the head does what it can and the body makes up the rest; farther off, or
   * when the head can't follow, the whole body faces them.
   */
  faceInDialog(partner: GameObject){
    const { position } = this.host;
    if(!canFaceToward(position.x, position.y, partner.position.x, partner.position.y)) return;
    const toward = yawToward(position.x, position.y, partner.position.x, partner.position.y);
    const headFollows = this.host.headTrackingEnabled && !this.host.headLockedInDialog &&
      position.distanceTo(partner.position) <= DIALOG_LOOK_RANGE;
    this.lookAt(headFollows ? partner : undefined);
    this.host.setFacing(
      headFollows ? yawWithinHeadReach(this.host.rotation.z, toward, this.host.headMaxHorizontalAngle) : toward,
      true
    );
  }

  /** Where the head looks from (its hturn bone, in the world). */
  private readonly headOrigin = new Vector3();

  private unwindHeadTrackingLook(delta: number){
    if(!(this.host.model instanceof GpuOdysseyModel) || !this.host.model.hturn_g) return;
    const release = this.lookRelease;
    release.left = GameState.GameKey == GameEngineType.TSL ? Math.max(0, release.left - delta) : 0;
    this.host.headTrackingAngle = release.yaw * release.left / LOOK_BLEND_TIME;
    this.host.headTrackingPitch = release.pitch * release.left / LOOK_BLEND_TIME;
    this.applyHeadLook();
  }

  /**
   * The look composes onto hturn after each pose (the model owns that, since
   * it may pose later, once per drawn frame); applied now as well so this
   * tick's readers see it.
   */
  private applyHeadLook(){
    const model = this.host.model as GpuOdysseyModel;
    model.setHeadLook(this.host.headTrackingAngle, this.host.headTrackingPitch);
    applyHeadTrackingToHturn(model.hturn_g, this.host.headTrackingAngle, this.host.headTrackingPitch);
    model.onNodesPosed();
    model.posedThisFrame = true;
  }

  updateHeadTracking(delta: number){
    if(!this.host.lookAtObject){
      this.unwindHeadTrackingLook(delta);
      return;
    }
    if(
      this.host.lookAtObject === this.host || this.host.lookAtObject.isDead() ||
      this.host.position.distanceTo(this.host.lookAtObject.position) > this.lookRange
    ){
      this.host.lookAtObject = undefined;
      this.unwindHeadTrackingLook(delta);
      return;
    }
    if(!(this.host.model instanceof GpuOdysseyModel) || !this.host.model.hturn_g){
      return;
    }
    if(!this.host.headTrackingEnabled){
      this.unwindHeadTrackingLook(delta);
      return;
    }

    // A creature is looked at in the eyes (its camerahook), anything else at its reticle.
    const target = this.host.lookAtObject;
    const eyes = target.model instanceof GpuOdysseyModel ? target.model.findNode('camerahook') : undefined;
    const reticle = eyes ?? target.getReticleNode();
    if(reticle){
      this.host.lookAtPosition.copy(reticle.getWorldPosition(this.host.lookAtPosition));
    }else if(target.position){
      this.host.lookAtPosition.copy(target.position);
    }else{
      this.host.lookAtObject = undefined;
      this.unwindHeadTrackingLook(delta);
      return;
    }
    // Measured from the head itself, as posed.
    const hturn = this.host.model.hturn_g;
    const origin = hturn.getWorldPosition(this.headOrigin);
    const dx = this.host.lookAtPosition.x - origin.x;
    const dy = this.host.lookAtPosition.y - origin.y;
    const dz = this.host.lookAtPosition.z - origin.z;
    const horizontalDist = Math.sqrt(dx * dx + dy * dy);

    const worldAngleToTarget = Math.atan2(dy, dx);
    const bodyFacing = this.host.rotation.z + Math.PI / 2;
    const relativeYaw = Utility.NormalizeRadian(worldAngleToTarget - bodyFacing);
    const elevation = Math.atan2(dz, horizontalDist);

    // Someone further round is still followed, as far as the neck allows.
    const maxYaw = Math.min(this.host.headMaxHorizontalAngle, LOOK_MAX_ANGLE);
    const maxPitch = Math.min(this.host.headMaxVerticalAngle, LOOK_MAX_ANGLE);
    const targetYaw = Math.max(-maxYaw, Math.min(maxYaw, relativeYaw));
    const targetPitch = headLookPitch(elevation, headWorldPitch(hturn.matrixWorld), appliedHeadLookPitch(hturn), maxPitch);

    const blend = Math.min(1, delta / LOOK_BLEND_TIME);
    this.host.headTrackingAngle += (targetYaw - this.host.headTrackingAngle) * blend;
    this.host.headTrackingPitch += (targetPitch - this.host.headTrackingPitch) * blend;
    this.lookRelease.yaw = this.host.headTrackingAngle;
    this.lookRelease.pitch = this.host.headTrackingPitch;
    this.lookRelease.left = LOOK_BLEND_TIME;

    // Do not force idle axes to 0 - that wipes female neck/hturn bind cancel
    // (+/-0.1745) after anim and makes Model B heads look down (p_bastilah).
    this.applyHeadLook();
  }

  clearLocomotionAnimation(){
    const idx = this.host.animationState?.index;
    if(
      idx === ModuleCreatureAnimState.RUNNING ||
      idx === ModuleCreatureAnimState.WALKING ||
      idx === ModuleCreatureAnimState.WALKING_BACK
    ){
      this.host.setAnimationState(ModuleCreatureAnimState.PAUSE);
    }
  }

  isDriveAnimationBlocked(): boolean {
    if(this.host.dialogAnimation){
      return true;
    }
    return isDialogAnimation(this.host.animationState?.animation);
  }

  syncAnimationFlagSideEffects(
    next: SWAnimation | undefined,
    serverId: number = 0,
    previous?: SWAnimation | undefined
  ){
    const hideNext = isHideEquippedItemsAnimation(next);
    if(hideNext){
      this.host.hideEquippedItemsForAnimation();
    }else if(this.host.animationHideEquippedItemsActive && !this.host.dialogHiddenItems?.hands){
      this.host.showEquippedItemsAfterAnimation();
    }

    this.host.setPlayOutOfPlaceActive(
      isPlayOutOfPlaceServerId(serverId) || isPlayOutOfPlaceServerId(next?.animationId ?? 0)
    );

    void previous;
  }

  setPlayOutOfPlaceActive(active: boolean){
    if(this.host.model instanceof GpuOdysseyModel){
      this.host.model.playOutOfPlaceActive = !!active;
    }
  }

  hideEquippedItemsForAnimation(){
    if(this.host.animationHideEquippedItemsActive) return;
    this.host.animationHideEquippedItemsActive = true;
    const hide = (item: Item | undefined) => {
      if(item?.model instanceof GpuOdysseyModel){
        item.model.visible = false;
      }
    };
    hide(this.host.equipment.RIGHTHAND);
    hide(this.host.equipment.LEFTHAND);
  }

  showEquippedItemsAfterAnimation(){
    if(!this.host.animationHideEquippedItemsActive) return;
    this.host.animationHideEquippedItemsActive = false;
    this.host.thrownLightsaber?.dispose();
    const show = (item: Item | undefined) => {
      if(item?.model instanceof GpuOdysseyModel){
        item.model.visible = true;
      }
    };
    if(this.host.dialogHiddenItems?.hands) return;
    show(this.host.equipment.RIGHTHAND);
    show(this.host.equipment.LEFTHAND);
  }

  isCurrentAnimationParry(): boolean {
    return isParryAnimation(this.host.animationState?.animation);
  }

  isFlourishMoving(): boolean {
    const pc = this.host.playerControl;
    if(pc && (this.host.isPlayer || this.host.isPM || this.host.isPC)){
      return Math.abs(pc.axisForward) > 1e-4 || Math.abs(pc.axisRight) > 1e-4;
    }
    return this.host.speed > 0.01 || this.host.force > 0.01;
  }

  showLightSaberContactVisual(): void {
    const position = new Vector3();
    // Nothing flashes on a body without the hook for it.
    if(!this.host.model?.getNodeWorldPosition('lightsaberhook', position)) return;
    spawnWorldImpactVfx(0xfab, position, this.host.context);
  }
}
