import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { Action } from "@engine/actions/Action";

import { isCreature } from "@engine/module/guards/isCreature";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
enum ActionPlayAnimationType
{
  LOOPING = 0,
  FIRE_AND_FORGET = 1,
  TIMED = 2,
}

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
  animationType: ActionPlayAnimationType;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionPlayAnimation;

    //PARAMS
    // 0 - int: nAnimation (animation state id, e.g. 10000+)
    // 1 - float: fSpeed (speed multiplier, default 1.0)
    // 2 - float: fDurationSeconds (duration in seconds; 0.0 = fire & forget, -1.0 = looping, >0 = timed)
    // 3 - int: bFirstRun (state flag: 1 on enqueue, cleared to 0 once started)
    // 4 - int: bSoundPlayed (tracks whether associated animation sound effect triggered)
    // 5 - int: nSoundDelayMS (sound delay offset in milliseconds)
    
  }

  update(delta: number = 0): ActionStatus {
    if(!this.bInitialized){
      this.animation = this.getParameter<number>(0);
      this.speed = this.getParameter<number>(1);
      this.time = this.getParameter<number>(2);
      this.elapsed = 0;
      this.animationType = this.time == -1 ? ActionPlayAnimationType.LOOPING : this.time == 0 ? ActionPlayAnimationType.FIRE_AND_FORGET : ActionPlayAnimationType.TIMED;
    }

    // A creature can also be given a plain animations.2da row number.
    if(!(this.animation >= (isCreature(this.owner) ? 1 : 10000))){
      console.error('ActionPlayAnimation Invalid animation', this.owner.getName(), this.animation, this);
      return ActionStatus.FAILED;
    }

    if(!this.bInitialized){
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

    // Played faster or slower, one pass takes less or more time.
    this.animationLength = this.owner.getAnimationLength(this.animation) / (Math.abs(this.speed) || 1);
    this.bInitialized = true;

    //If the time is -1, the animation will loop until the next animation is applied
    if(this.animationType == ActionPlayAnimationType.LOOPING){
      return ActionStatus.COMPLETE;
    }
    //If the time is 0, the animation will play once
    else if(this.animationType == ActionPlayAnimationType.FIRE_AND_FORGET)
    {
      this.elapsed += delta;
      if(this.elapsed >= this.animationLength){
        this.elapsed = 0;
        this.endGesture();
        return ActionStatus.COMPLETE;
      }
      return ActionStatus.IN_PROGRESS;
    }
    //If the time is greater than 0, the animation will play for the specified time
    else if(this.animationType == ActionPlayAnimationType.TIMED)
    {
      this.elapsed += delta;
      if(this.elapsed >= this.time){
        this.elapsed = 0;
        this.endGesture();
        return ActionStatus.COMPLETE;
      }
      return ActionStatus.IN_PROGRESS;
    }

    return ActionStatus.FAILED;
  }

  /** A talk or listen gesture loops until told to stop, so it ends with the action. */
  private endGesture(): void {
    if(isCreature(this.owner)) this.owner.stopLoopingOverlay?.(this.animation);
  }

}
