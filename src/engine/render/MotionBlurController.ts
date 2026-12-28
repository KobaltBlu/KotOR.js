import { GameState } from "@engine/runtime/GameState";

/**
 * SWMG_SetSpeedBlurEffect / Force Speed ApplyMotionBlur —
 * the speed blur ratio, enable/disable and the Force Speed VFX refcount (the
 * renderer reads them each frame).
 */
export class MotionBlurController {
  static speedBlurEnabled: boolean = false;
  static speedBlurRatio: number = 0.75;
  /** Force Speed progFX 0x641/0x642 refcount. */
  static motionBlurVFXCount: number = 0;

  /**
   * SWMG_SetSpeedBlurEffect —
   * AurSetSpeedBlurRatio (default 0.75) + AurEnable/DisableSpeedBlur.
   */
  static SetSpeedBlurEffect(enabled: boolean, ratio: number = 0.75){
    MotionBlurController.speedBlurEnabled = !!enabled;
    if(typeof ratio === 'number' && Number.isFinite(ratio)){
      MotionBlurController.speedBlurRatio = ratio;
    }
  }

  /**
   * A speed power blurs the picture for the creature being controlled (not
   * during a minigame); the effect lets go of it when control moves on.
   */
  static applyMotionBlurVFX(){
    MotionBlurController.motionBlurVFXCount++;
    const inMiniGame = !!GameState.module?.area?.miniGame;
    if(MotionBlurController.motionBlurVFXCount === 1 && !inMiniGame){
      MotionBlurController.SetSpeedBlurEffect(true, 0.75);
    }
  }

  /**
   * RemoveMotionBlur — disable when refcount hits zero (outside MG).
   */
  static removeMotionBlurVFX(){
    MotionBlurController.motionBlurVFXCount--;
    if(MotionBlurController.motionBlurVFXCount < 0){
      MotionBlurController.motionBlurVFXCount = 0;
      return;
    }
    if(MotionBlurController.motionBlurVFXCount !== 0){
      return;
    }
    if(!GameState.module?.area?.miniGame){
      MotionBlurController.SetSpeedBlurEffect(false);
    }
  }

  /**
   * UpdateMotionBlur — ratio = clamp(speed/driveMax, 1) * 0.75.
   *
   * Must run AFTER locomotion this frame. WASD calls cancelLocomotionActions
   * (zeros speed) in controls.Update before creature.update; pathfinding
   * creature loco sets speed before area.update. Syncing here (Render) sees the
   * post-movement speed for both.
   *
   * Prefers playerControl.lastAnimMoveSpeed when live,
   * else creature.speed (creature walk update).
   */
  static syncMotionBlurRatio(){
    if(MotionBlurController.motionBlurVFXCount <= 0 || !MotionBlurController.speedBlurEnabled){
      return;
    }
    // SWMG_SetSpeedBlurEffect owns ratio during minigames.
    if(GameState.module?.area?.miniGame){
      return;
    }
    const creature = GameState.PartyManager.getCurrentPlayer();
    if(!creature){
      return;
    }
    const driveMax = creature.getAppearance()?.drivemaxspeed || 0;
    if(!(driveMax > 0)){
      return;
    }
    const anim = creature.playerControl?.lastAnimMoveSpeed ?? 0;
    const raw = typeof creature.speed === 'number' ? creature.speed : 0;
    // Pathfinding never writes lastAnimMoveSpeed; WASD does.
    const speed = anim > 0 ? anim : raw;
    let t = speed / driveMax;
    if(t > 1) t = 1;
    if(t < 0) t = 0;
    MotionBlurController.speedBlurRatio = t * 0.75;
  }

  /** Clear Force Speed / MG blur state when unloading a module. */
  static resetForUnload(){
    MotionBlurController.motionBlurVFXCount = 0;
    MotionBlurController.SetSpeedBlurEffect(false);
  }

  /** Leaving minigame: clear blur unless Force Speed VFX still holds it. */
  static onLeaveMinigame(){
    if(MotionBlurController.motionBlurVFXCount <= 0){
      MotionBlurController.SetSpeedBlurEffect(false);
    }
  }
}
