import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { Action } from "@engine/actions/Action";
import { isOwnerDown } from "@engine/actions/ownerDown";
import { isAnimation2DAFlagSet } from "@engine/module/animation/animation2daFlag";
import { GameState } from "@engine/runtime/GameState";

import { isCreature } from "@engine/module/guards/isCreature";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/** How long an animation without a known length takes. */
const UNKNOWN_LENGTH_SECONDS = 1;
/** From this length on, the same animation queued again behind it adds nothing. */
const HOLD_SECONDS = 30;

type WorkSound = { sound: string; delay: number };

/** What the player's character is heard doing, some way into the animation. */
const WORK_SOUNDS: Record<number, WorkSound> = {
  0x2790: { sound: 'gui_lockpick', delay: 0.25 },
  0x2793: { sound: 'gui_lockpick', delay: 0.25 },
  0x2794: { sound: 'gui_minedisarm', delay: 0.75 },
  0x2796: { sound: 'gui_minedisarm', delay: 0.75 },
  0x2797: { sound: 'gui_minedisarm', delay: 0.75 },
  0x279d: { sound: 'gui_minedisarm', delay: 0.75 },
  0x279c: { sound: 'gui_minearm', delay: 0.75 },
  // TSL only
  0x28bd: { sound: 'gui_doorsaber', delay: 0 },
};

/**
 * ActionPlayAnimation class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionPlayAnimation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionPlayAnimation extends Action {
  /** When set, force mode-1 overlay routing (SetOverlayAnimation). */
  overlayAnimation: any;
  animation: number;
  speed: number;
  time: number;
  animationLength: number = 0;
  elapsed: number = 0;
  bInitialized: boolean;
  private workSound: WorkSound | undefined;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionPlayAnimation;

    //PARAMS
    // 0 - int: nAnimation (animation state id, e.g. 10000+)
    // 1 - float: fSpeed (speed multiplier, default 1.0)
    // 2 - float: fDurationSeconds (duration in seconds; one-shot animations and 0 or less = once through)
    // 3 - int: bFirstRun (1 when queued by work on a lock or mine, which the player hears)
    // 4 - int: bSoundPlayed (tracks whether associated animation sound effect triggered)
    // 5 - int: nSoundDelayMS (sound delay offset in milliseconds)
    
  }

  update(delta: number = 0): ActionStatus {
    if(isOwnerDown(this.owner)) return ActionStatus.FAILED;

    if(!this.bInitialized){
      this.animation = this.getParameter<number>(0);
      this.speed = this.getParameter<number>(1);
      this.time = this.getParameter<number>(2);
      this.elapsed = 0;
    }

    // A creature can also be given a plain animations.2da row number.
    if(!(this.animation >= (isCreature(this.owner) ? 1 : 10000))){
      console.error('ActionPlayAnimation Invalid animation', this.owner.getName(), this.animation, this);
      return ActionStatus.FAILED;
    }

    if(!this.bInitialized){
      this.dropRepeats();
      if(this.getParameter<number>(3) === 1){
        this.setParameter(3, ActionParameterType.INT, 0);
        if(this.owner === GameState.PartyManager?.getCurrentPlayer?.()) this.workSound = WORK_SOUNDS[this.animation];
      }
      if(isCreature(this.owner) && typeof this.owner.applyAnimationByMode === 'function'){
        if(this.overlayAnimation && typeof this.owner.playOverlayAnimation === 'function'){
          this.owner.playOverlayAnimation(this.animation);
        }else{
          this.owner.applyAnimationByMode(this.animation, this.speed || 1);
        }
      }else{
        this.owner.setAnimationState(this.animation);
        if(isPlaceable(this.owner)) this.owner.animStateInfo.speed = this.speed || 1;
      }
    }

    this.bInitialized = true;
    this.animationLength = this.playingTime();

    this.elapsed += delta;
    if(this.workSound && this.elapsed >= this.workSound.delay){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.(this.workSound.sound);
      this.workSound = undefined;
    }
    if(this.elapsed < this.animationLength) return ActionStatus.IN_PROGRESS;

    this.elapsed = 0;
    this.endPose();
    return ActionStatus.COMPLETE;
  }

  /**
   * Seconds the action takes. Only a looping animation can be held for a given
   * time; a one-shot always plays through once, as does a loop without a time.
   */
  private playingTime(): number {
    const oneShot = isAnimation2DAFlagSet(this.owner.animationConstantToAnimation?.(this.animation)?.fireforget);
    if(this.time > 0 && !oneShot) return this.time;
    // Played faster or slower, one pass takes less or more time.
    return (this.owner.getAnimationLength(this.animation) || UNKNOWN_LENGTH_SECONDS) / (Math.abs(this.speed) || 1);
  }

  /** A long pose swallows the same pose queued again right behind it. */
  private dropRepeats(): void {
    if(!(this.time >= HOLD_SECONDS) || this.queue?.[0] !== this) return;
    while(this.queue.length > 1){
      const next: Action = this.queue[1];
      if(
        next.type !== ActionType.ActionPlayAnimation ||
        next.getParameter<number>(0) !== this.animation ||
        next.getParameter<number>(1) !== this.speed
      ) return;
      this.queue.splice(1, 1).map((repeat: Action) => repeat.dispose());
    }
  }

  /** A creature goes back to standing; a talk or listen gesture stops looping. */
  private endPose(): void {
    if(!isCreature(this.owner)) return;
    this.owner.stopLoopingOverlay?.(this.animation);
    if(this.owner.animationState?.index === this.animation){
      this.owner.setAnimationState?.(ModuleCreatureAnimState.IDLE);
    }
  }

}
