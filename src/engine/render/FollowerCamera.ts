import { Camera, PerspectiveCamera } from "@gpu/scene/Camera";
import { Node } from "@gpu/scene/Node";
import { Box3, Euler, MathUtils, Quaternion, Raycaster, Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ClientCameraMode } from "@engine/enums/engine/ClientCameraMode";
import { Utility } from "@core/utility/Utility";
import type { Area } from "@engine/module/area/Area";
import type { MiniGamePlayer } from "@engine/module/minigame/MiniGamePlayer";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { Mouse } from "@engine/controls/Mouse";
import { ingameMouseLookY } from "@engine/controls/gameplayOptions";
import { FLY_DEFAULT_SPEED, FLY_PAN_SPEED, FLY_TILT_SPEED, clampFlyPitch, flyEase, flyLook, flySpeedAfterWheel, flyStep, flyTurnScale } from "@engine/render/FlyCamera";

const HALF_PI = Math.PI / 2;
/** TSL: how fast the mouse's extra tilt goes away again, in degrees a second. */
const MOUSE_TILT_RETURN_DEG = 180;
/** A target the player cycles to ends up this far to the side of the view. */
const FOCUS_SIDE_ANGLE = MathUtils.degToRad(15);
/** The camera stops following a target this near its middle line, in metres. */
const FOCUS_DONE_SIDE = 0.866;
/** How far the death camera keeps from walls. */
const DEATH_WALL_GAP = 0.25;

function isTSL(): boolean {
  return GameState.GameKey === GameEngineType.TSL;
}

/** ChangeLocation flags — SendServerToPlayerCamera_ChangeLocation */
export const CAMERA_LOC_FLAG_FACING = 0x01;
export const CAMERA_LOC_FLAG_PITCH = 0x02;
export const CAMERA_LOC_FLAG_DISTANCE = 0x04;
export const CAMERA_LOC_FLAG_TRANSITION = 0x08;

/**
 * FollowerCamera class.
 *
 * Client chase camera — OnAStick chase (Control, SetCameraStyle,
 * HitCheckCamera) plus death-camera blends.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file FollowerCamera.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class FollowerCamera {

  static DEBUG_OFFSET = 0;

  static DEFAULT_FOV = 55;
  /** Nearest and farthest drawn distance in every area; a minigame sets its own while it runs. */
  static readonly DEFAULT_NEAR = 0.1;
  static readonly DEFAULT_FAR = 10000;

  /** SetCameraStyle fallbacks when camerastyle.2da is missing */
  static readonly DEFAULT_STYLE_DISTANCE = 6.25;
  static readonly DEFAULT_STYLE_SPEED = 20.0;
  static readonly DEFAULT_STYLE_PITCH_DEG = 80.0;
  static readonly DEFAULT_STYLE_HEIGHT = 3.5;

  /** cameraPersonalSpace global */
  static readonly DEFAULT_CAMERA_PERSONAL_SPACE = 0.35;
  /** With the personal space, how far the camera rises when it is pulled all the way in. */
  static readonly CAMERA_HIT_RISE = 0.15;
  /**
   * cameraInterpDistAmt — new camera position
   * blends current XY cam distance toward style dist each tick.
   */
  static readonly CAMERA_INTERP_DIST_AMT = 0.5;
  /**
   * Control_AccelerateInterp — rate clamp / accelerate when
   * desired↔current position sep² crosses 1.0 (used for soft yaw catch-up).
   */
  static readonly CAMERA_INTERP_AMT_MIN = 2.5;
  static readonly CAMERA_INTERP_AMT_MAX = 7.5;
  static readonly CAMERA_INTERP_ACCEL = 3.0;
  static readonly CAMERA_INTERP_DECEL = 5.0;

  /**
   * UpdateCameraModeChaseCam / BG / EQ defaults (UpdateCameraFollow).
   * Applied when SetCameraMode switches away from OnAStick.
   */
  static readonly CHASE_MIN_DIST = 5.0;
  static readonly CHASE_MAX_DIST = 20.0;
  static readonly CHASE_MAX_PITCH_DEG = 50.0;
  static readonly STIFF_DIST = 6.0;
  static readonly STIFF_MAX_PITCH_DEG = 62.0;
  static readonly CHASE_YAW_SOFT = 2.0;
  static readonly STIFF_YAW_MULT = 5.0;
  /** camerastyle.2da row used by combat camera ctor */
  static readonly COMBAT_STYLE_ROW = 8;
  /** Navigate default move rates (Message turn/tilt/speed/strafe consumed per frame) */
  static readonly NAVIGATE_MOVE_SPEED = 8.0;
  static readonly NAVIGATE_TURN_SPEED = 1.5;
  static readonly NAVIGATE_TILT_SPEED = 1.2;

  /** Ini defaults matching swkotor.ini Game Options */
  static readonly DEFAULT_KEYBOARD_DPS = 200.0;
  static readonly DEFAULT_KEYBOARD_ACCEL = 500.0;
  static readonly DEFAULT_KEYBOARD_DECEL = 2000.0;

  /** camerastyle.2da DEFAULT MinTurnRate / MaxTurnRate (deg/sec) */
  static readonly DEFAULT_MIN_TURN_RATE_DEG = 150;
  static readonly DEFAULT_MAX_TURN_RATE_DEG = 1500;

  static camera: PerspectiveCamera = new PerspectiveCamera( 55, ResolutionManager.getViewportWidth() / ResolutionManager.getViewportHeight(), FollowerCamera.DEFAULT_NEAR, FollowerCamera.DEFAULT_FAR );
  static box: Box3 = new Box3();

  static turning: boolean = false;

  static facing: number = 0;
  static dir: number = 0;
  static maxDistance: number = FollowerCamera.DEFAULT_STYLE_DISTANCE;
  static distance: number = FollowerCamera.DEFAULT_STYLE_DISTANCE;

  // camerastyle.2da
  static pitch: number = 0;
  /** Style pitch at last SetCameraStyle — mouse tilt clamps around this. */
  static stylePitch: number = 0;
  static height: number = FollowerCamera.DEFAULT_STYLE_HEIGHT;
  static fov: number = 55;
  static styleSpeed: number = FollowerCamera.DEFAULT_STYLE_SPEED;
  static tiltUp: number = 30;
  static tiltDown: number = 30;
  static tiltSpeed: number = 0;
  /** TSL: how far the mouse may tilt the view while it turns the camera, in degrees up and down. */
  static mouseTiltUp: number = 0;
  static mouseTiltDown: number = 0;
  /** Looking up (1) or down (-1) this tick, from the screen's top and bottom edges. */
  static tiltDir: number = 0;
  static rotation: number = 90;
  /**
   * Mouse movement in one frame that counts as a full turn step: the movement
   * is divided by this, held to [-1, 1] and multiplied by the sensitivity.
   */
  static readonly MOUSE_DELTA_NORMALIZE_PX = 100;
  /** Cached from camerastyle MinTurnRate / MaxTurnRate for CamRelative Control */
  static minTurnRateDeg: number = FollowerCamera.DEFAULT_MIN_TURN_RATE_DEG;
  static maxTurnRateDeg: number = FollowerCamera.DEFAULT_MAX_TURN_RATE_DEG;

  /**
   * freelook camera style columns (UpdateCamraStyle).
   * Defaults when 2DA missing: rotate/tilt 60°.
   */
  static flTiltSpeed: number = 60;
  static flRotateSpeed: number = 60;
  static flLookUp: number = 60;
  static flLookDown: number = 60;
  static freeLookPitchDeg: number = 0;
  /** Axis inputs (−1…1) consumed each FreeLook frame */
  static freeLookPitchAxis: number = 0;
  static freeLookYawAxis: number = 0;
  static freeLookActive: boolean = false;
  /** Pre-FreeLook chase mode restored on exit (SetFreeLookCamera / RestoreCamera). */
  static preFreeLookCameraMode = ClientCameraMode.ON_A_STICK;
  /** Chase pitch/facing saved before FreeLook or Navigate so exit does not keep fly/look pose. */
  static preChasePitch = 0;
  static preChaseFacing = 0;
  static chasePoseSaved = false;
  /**
   * Free look's speed from the keys or stick: the tilt in degrees a second,
   * the turn in radians a second.
   */
  static freeLookPitchVel = 0;
  static freeLookYawVel = 0;
  static readonly FREELOOK_KEY_DPS = 200.0;
  static readonly FREELOOK_KEY_ACCEL = 500.0;

  /** Turn speed in radians a second, positive to the left. It counts as stopped below minSpeed. */
  static speed: number = 0;
  static maxSpeed: number = MathUtils.degToRad(FollowerCamera.DEFAULT_KEYBOARD_DPS);
  static minSpeed: number = MathUtils.degToRad(0.1);
  static accelRad: number = MathUtils.degToRad(FollowerCamera.DEFAULT_KEYBOARD_ACCEL);
  static decelRad: number = MathUtils.degToRad(FollowerCamera.DEFAULT_KEYBOARD_DECEL);

  static cameraStyle: any = {};

  static focusObject: GameObject | undefined = undefined;

  /**
   * SendServerToPlayerCamera_ChangeLocation client transition.
   * Flags select facing/pitch/distance; transitionType 0 = SNAP; else CAMERA_TRANSITION_TYPE_* (2…100).
   */
  static locationTransitionActive = false;
  static locationTransitionSpeed = 0;
  static locationTargetFacing = 0;
  static locationTargetPitch = 0;
  static locationTargetDistance = 0;
  static locationHasFacing = false;
  static locationHasPitch = false;
  static locationHasDistance = false;

  /**
   * death camera — set when party wipe starts.
   * It turns 30° a second and climbs until it looks straight down, 3 m off;
   * height 0.75→0, log_pitch/height 0.01, log_distance 0.5, log_yaw 0.5.
   */
  static deathCamActive = false;
  static deathYaw = 0;
  static deathPitch = 0;
  static deathDistance = 3;
  static deathHeight = 0.75;
  static readonly DEATH_SPEED_YAW_DEG = 30.0;
  static readonly DEATH_DESIRED_PITCH_DEG = 0;
  static readonly DEATH_DESIRED_DISTANCE = 3.0;
  static readonly DEATH_DESIRED_HEIGHT = 0.0;
  static readonly DEATH_LOG_YAW = 0.5;
  static readonly DEATH_LOG_PITCH = 0.01;
  static readonly DEATH_LOG_DISTANCE = 0.5;
  static readonly DEATH_LOG_HEIGHT = 0.01;

  static raycaster: Raycaster = new Raycaster();
  static tmpOrigin: Vector3 = new Vector3();
  static tmpDesiredCam: Vector3 = new Vector3();
  static tmpSafeCam: Vector3 = new Vector3();
  static tmpHookPos: Vector3 = new Vector3();
  static tmpHookQuat: Quaternion = new Quaternion();
  static tmpEuler: Euler = new Euler(0, 0, 0, 'YZX');

  /**
   * Soft yaw catch-up rate — Control_AccelerateInterp.
   * Clamped [CAMERA_INTERP_AMT_MIN, CAMERA_INTERP_AMT_MAX].
   */
  static positionInterpRate = 2.5;

  /** Last mode seen — triggers ChaseCam/BG/EQ param apply on change */
  static lastAppliedCameraMode = -1;

  /**
   * SetCombatCamera / RestoreCamera — enter mode 6 from party combat,
   * restore prior mode when combat clears (client SetCombatMode).
   */
  static combatCameraActive = false;
  static preCombatCameraMode = ClientCameraMode.ON_A_STICK;
  static savedAreaCameraStyle: any = undefined;
  /**
   * navigate camera — free-fly state (Control).
   * Axes are set by controls and consumed each navigate frame.
   * navigateHoverMode maps to hsMode != 0 (ship-style flight).
   */
  static navigateActive = false;
  static navigateHoverMode = false;
  static navigateTurn = 0;
  static navigateTilt = 0;
  static navigateSpeed = 0;
  static navigateStrafe = 0;
  static navigateRaise = 0;
  static navigateRoll = 0;
  static navigateLastRoll = 0;
  /** Mode restored when leaving Navigate (SetNavigateCamera saves OnAStick). */
  static preNavigateCameraMode = ClientCameraMode.ON_A_STICK;
  /** Fly-cam orientation — isolated from chase FollowerCamera.pitch/facing. */
  static navigateYaw = 0;
  static navigatePitch = 0;
  /** Mouse movement (pixels) since the last navigate frame. */
  static navigateLookX = 0;
  static navigateLookY = 0;
  /** Fly-cam base speed (world units/s); the mouse wheel changes it, and it carries over between flights. */
  static navigateBaseSpeed = FLY_DEFAULT_SPEED;
  static readonly navigateVelocity = new Vector3();
  /** Arrow-key pan and tilt rates (rad/s), eased like the velocity. */
  static navigateTurnRate = 0;
  static navigateTiltRate = 0;
  /** Physical keys held (KeyboardEvent.code), modifiers included, for the fly camera. */
  static readonly navigateKeys = new Set<string>();

  private static parseStyleFloat(value: any, fallback: number): number {
    if(value === undefined || value === null || value === '****') return fallback;
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * SetCameraStyle — load camerastyle.2da row columns.
   * DISTANCE, SPEED, PITCH, HEIGHT, TILTUP, TILTDOWN, TILTSPEED, ROTATION, VIEWANGLE.
   */
  static setCameraStyle(cameraStyle: any = {}){
    FollowerCamera.cameraStyle = cameraStyle || {};

    const dist = FollowerCamera.parseStyleFloat(cameraStyle?.distance, FollowerCamera.DEFAULT_STYLE_DISTANCE);
    const speed = FollowerCamera.parseStyleFloat(cameraStyle?.speed, FollowerCamera.DEFAULT_STYLE_SPEED);
    const pitchDeg = FollowerCamera.parseStyleFloat(cameraStyle?.pitch, FollowerCamera.DEFAULT_STYLE_PITCH_DEG);
    const height = FollowerCamera.parseStyleFloat(cameraStyle?.height, FollowerCamera.DEFAULT_STYLE_HEIGHT);
    const tiltUp = FollowerCamera.parseStyleFloat(cameraStyle?.tiltup, 30);
    const tiltDown = FollowerCamera.parseStyleFloat(cameraStyle?.tiltdown, 30);
    const tiltSpeed = FollowerCamera.parseStyleFloat(cameraStyle?.tiltspeed, 0);
    const rotation = FollowerCamera.parseStyleFloat(cameraStyle?.rotation, 90);
    let viewAngle = FollowerCamera.parseStyleFloat(cameraStyle?.viewangle, 0);
    if(viewAngle === 0) viewAngle = FollowerCamera.DEFAULT_FOV;

    FollowerCamera.distance = FollowerCamera.maxDistance = dist;
    FollowerCamera.styleSpeed = speed;
    FollowerCamera.pitch = MathUtils.degToRad(pitchDeg);
    FollowerCamera.stylePitch = FollowerCamera.pitch;
    FollowerCamera.height = height;
    FollowerCamera.tiltUp = tiltUp;
    FollowerCamera.tiltDown = tiltDown;
    FollowerCamera.resetMouseLookTilt();
    if(isTSL()){
      // TSL looks level, moved only as far as the tilt columns make it. Tilting
      // down is the TILTUP column and up the TILTDOWN one.
      const offset = Math.min(Math.max(0, -tiltUp), tiltDown);
      FollowerCamera.pitch = FollowerCamera.stylePitch = MathUtils.degToRad(90 + offset);
      FollowerCamera.tiltDown = offset + tiltUp;
      FollowerCamera.tiltUp = tiltDown - offset;
    }
    FollowerCamera.tiltSpeed = tiltSpeed;
    FollowerCamera.rotation = rotation;
    // FreeLook columns (FL_TiltSpeed / FL_RotateSpeed / FL_LOOKUP / FL_LOOKDOWN)
    FollowerCamera.applyFreeLookStyleColumns(cameraStyle);

    // CamRelative Control caches Min/MaxTurnRate (controller Init / SetCameraStyle)
    FollowerCamera.minTurnRateDeg = FollowerCamera.parseStyleFloat(
      cameraStyle?.minturnrate ?? cameraStyle?.MinTurnRate,
      FollowerCamera.DEFAULT_MIN_TURN_RATE_DEG
    );
    FollowerCamera.maxTurnRateDeg = FollowerCamera.parseStyleFloat(
      cameraStyle?.maxturnrate ?? cameraStyle?.MaxTurnRate,
      FollowerCamera.DEFAULT_MAX_TURN_RATE_DEG
    );

    FollowerCamera.refreshKeyboardTurnOptions();
    FollowerCamera.setCameraFOV(viewAngle);
  }

  /**
   * UpdateCamraStyle — load FL_* from camerastyle.2da (area camera_style row).
   * Caps look pitch to [-FL_LOOKDOWN, FL_LOOKUP] degrees.
   */
  static applyFreeLookStyleColumns(cameraStyle: any = {}){
    FollowerCamera.flTiltSpeed = FollowerCamera.parseStyleFloat(
      cameraStyle?.fl_pc_tiltspeed ?? cameraStyle?.fl_tiltspeed ?? cameraStyle?.FL_TiltSpeed,
      60
    );
    FollowerCamera.flRotateSpeed = FollowerCamera.parseStyleFloat(
      cameraStyle?.fl_pc_rotatespeed ?? cameraStyle?.fl_rotatespeed ?? cameraStyle?.FL_RotateSpeed,
      60
    );
    FollowerCamera.flLookUp = FollowerCamera.parseStyleFloat(
      cameraStyle?.fl_lookup ?? cameraStyle?.FL_LOOKUP,
      60
    );
    FollowerCamera.flLookDown = FollowerCamera.parseStyleFloat(
      cameraStyle?.fl_lookdown ?? cameraStyle?.FL_LOOKDOWN,
      60
    );
  }

  /** UpdateCamraStyle — re-read FL_* from the active area style. */
  static refreshFreeLookStyle(){
    const style = GameState.module?.area?.getCameraStyle?.()
      ?? FollowerCamera.cameraStyle
      ?? {};
    FollowerCamera.applyFreeLookStyleColumns(style);
    FollowerCamera.cameraStyle = style;
  }

  /**
   * Clamp FreeLook pitch to [-FL_LOOKDOWN, FL_LOOKUP] after ±180 wrap (Control).
   * Zero RK4 velocity when against a stop so look cannot push past the cap.
   */
  static clampFreeLookPitch(){
    let pitch = FollowerCamera.wrapDeg180(FollowerCamera.freeLookPitchDeg);
    const lookDown = Math.max(0, FollowerCamera.flLookDown);
    const lookUp = Math.max(0, FollowerCamera.flLookUp);
    if(pitch < -lookDown){
      pitch = -lookDown;
      if(FollowerCamera.freeLookPitchVel < 0) FollowerCamera.freeLookPitchVel = 0;
    }
    if(pitch > lookUp){
      pitch = lookUp;
      if(FollowerCamera.freeLookPitchVel > 0) FollowerCamera.freeLookPitchVel = 0;
    }
    FollowerCamera.freeLookPitchDeg = pitch;
  }

  /**
   * Refresh Keyboard Camera DPS / Acceleration / Deceleration from ini
   * (Control_CheckAndUpdateCameraStyle).
   */
  static refreshKeyboardTurnOptions(){
    const ini = GameState.iniConfig;
    const dps = FollowerCamera.parseStyleFloat(
      ini?.getProperty?.('Game Options.Keyboard Camera DPS'),
      FollowerCamera.DEFAULT_KEYBOARD_DPS
    );
    const accel = FollowerCamera.parseStyleFloat(
      ini?.getProperty?.('Game Options.Keyboard Camera Acceleration'),
      FollowerCamera.DEFAULT_KEYBOARD_ACCEL
    );
    const decel = FollowerCamera.parseStyleFloat(
      ini?.getProperty?.('Game Options.Keyboard Camera Deceleration'),
      FollowerCamera.DEFAULT_KEYBOARD_DECEL
    );

    FollowerCamera.maxSpeed = MathUtils.degToRad(Math.max(1, dps));
    FollowerCamera.accelRad = MathUtils.degToRad(Math.max(1, accel));
    FollowerCamera.decelRad = MathUtils.degToRad(Math.max(1, decel));
  }

  static setCameraFOV(fov: number = 55){
    FollowerCamera.fov = FollowerCamera.camera.fov = fov;
    FollowerCamera.resize();
  }

  /** Put the drawn distance back to the game's own, for an area that sets none. */
  static resetClipDistances(){
    FollowerCamera.camera.near = FollowerCamera.DEFAULT_NEAR;
    FollowerCamera.camera.far = FollowerCamera.DEFAULT_FAR;
    FollowerCamera.camera.updateProjectionMatrix();
  }

  /** After a conversation the camera is behind the leader again; in a fight it also faces the target. */
  static returnFromConversation(){
    const mode = GameState.clientCameraMode | 0;
    if(mode !== ClientCameraMode.ON_A_STICK && mode !== ClientCameraMode.COMBAT) return;
    const leader = GameState.PartyManager.getCurrentPlayer();
    if(!leader) return;
    const target = mode === ClientCameraMode.COMBAT ? FollowerCamera.getCombatLookTarget(leader) : undefined;
    if(target && target !== leader){
      FollowerCamera.facing = Utility.NormalizeRadian(
        Math.atan2(target.position.y - leader.position.y, target.position.x - leader.position.x) + Math.PI
      );
    }else{
      FollowerCamera.facing = FollowerCamera.behindFacing(leader);
    }
    FollowerCamera.pitch = FollowerCamera.stylePitch || FollowerCamera.pitch;
    FollowerCamera.snapToChasePosition();
  }

  /** Snapshot chase pitch/facing before leaving OnAStick (once per excursion). */
  static saveChasePose(){
    if(FollowerCamera.freeLookActive || FollowerCamera.navigateActive){
      return;
    }
    FollowerCamera.preChasePitch = FollowerCamera.pitch;
    FollowerCamera.preChaseFacing = FollowerCamera.facing;
    FollowerCamera.chasePoseSaved = true;
  }

  /**
   * Restore chase pitch/facing and snap camera back onto the stick.
   * Prefer saved pose; fall back to stylePitch when nothing was saved.
   */
  static restoreChasePose(){
    if(FollowerCamera.chasePoseSaved){
      FollowerCamera.pitch = FollowerCamera.preChasePitch;
      FollowerCamera.facing = Utility.NormalizeRadian(FollowerCamera.preChaseFacing);
    }else{
      FollowerCamera.pitch = FollowerCamera.stylePitch || FollowerCamera.pitch;
    }
    FollowerCamera.chasePoseSaved = false;
    FollowerCamera.snapToChasePosition();
  }

  /**
   * Place camera at chase stick pose (behind followee) and clear Navigate roll.
   * Used when leaving FreeLook / Navigate so the next frame is not stuck mid-air.
   */
  static snapToChasePosition(){
    const followee = GameState.PartyManager.getCurrentPlayer();
    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(
      FollowerCamera.pitch,
      0,
      FollowerCamera.facing + HALF_PI
    );
    if(!followee){
      FollowerCamera.camera.updateProjectionMatrix();
      return;
    }

    const headHeight = FollowerCamera.getFolloweeHeadHeight(followee);
    const camHeight = headHeight + FollowerCamera.height;
    const distance = Math.max(
      0.5,
      FollowerCamera.distance || FollowerCamera.maxDistance || FollowerCamera.DEFAULT_STYLE_DISTANCE
    );
    FollowerCamera.tmpOrigin.set(
      followee.position.x,
      followee.position.y,
      followee.position.z + camHeight
    );
    const dirX = Math.cos(FollowerCamera.facing);
    const dirY = Math.sin(FollowerCamera.facing);
    FollowerCamera.tmpDesiredCam.set(
      FollowerCamera.tmpOrigin.x + distance * dirX,
      FollowerCamera.tmpOrigin.y + distance * dirY,
      FollowerCamera.tmpOrigin.z
    );

    const area = GameState.module?.area;
    if(area){
      FollowerCamera.hitCheckCamera(
        area,
        followee,
        FollowerCamera.tmpOrigin.setZ(followee.position.z + headHeight),
        FollowerCamera.tmpDesiredCam,
        FollowerCamera.tmpSafeCam
      );
      FollowerCamera.camera.position.copy(FollowerCamera.tmpSafeCam);
    }else{
      FollowerCamera.camera.position.copy(FollowerCamera.tmpDesiredCam);
    }
    FollowerCamera.camera.updateProjectionMatrix();
  }

  /**
   * SetFreeLookCamera — save OnAStick settings, face PC along cam→PC,
   * switch client mode to FREELOOK (5), reset look offsets.
   */
  static beginFreeLook(){
    const mode = GameState.clientCameraMode | 0;
    if(mode === ClientCameraMode.ON_A_STICK || mode === ClientCameraMode.CHASE
      || mode === ClientCameraMode.STIFF_CHASE || mode === ClientCameraMode.TOP_DOWN
      || mode === ClientCameraMode.COMBAT){
      FollowerCamera.preFreeLookCameraMode = mode;
    }

    FollowerCamera.saveChasePose();
    // UpdateCamraStyle — FL_LOOKUP / FL_LOOKDOWN / tilt+rotate speeds for this area
    FollowerCamera.refreshFreeLookStyle();

    // Face creature along normalize(pc − cam) so freelook matches chase forward.
    const followee = GameState.PartyManager.getCurrentPlayer();
    if(followee){
      const dx = followee.position.x - FollowerCamera.camera.position.x;
      const dy = followee.position.y - FollowerCamera.camera.position.y;
      const len = Math.hypot(dx, dy);
      if(len > 1e-4){
        const facing = Utility.NormalizeRadian(-Math.atan2(dx / len, dy / len));
        followee.setFacing?.(facing, true);
      }
      // Same-frame hide — area sync gate also keeps PC hidden while FREELOOK.
      if(followee.model){
        followee.model.visible = false;
      }
      if(followee.shadowBlobModel){
        followee.shadowBlobModel.visible = false;
      }
    }

    GameState.clientCameraMode = ClientCameraMode.FREELOOK;
    FollowerCamera.lastAppliedCameraMode = ClientCameraMode.FREELOOK;
    FollowerCamera.freeLookActive = true;
    FollowerCamera.freeLookPitchDeg = 0;
    FollowerCamera.freeLookPitchAxis = 0;
    FollowerCamera.freeLookYawAxis = 0;
    FollowerCamera.freeLookPitchVel = 0;
    FollowerCamera.freeLookYawVel = 0;
    FollowerCamera.clearFocusObject();
  }

  /** Leave FreeLook: the chase camera goes behind the way the character now faces. */
  static endFreeLook(){
    const followee = GameState.PartyManager.getCurrentPlayer();
    FollowerCamera.freeLookActive = false;
    FollowerCamera.freeLookPitchAxis = 0;
    FollowerCamera.freeLookYawAxis = 0;
    FollowerCamera.freeLookPitchVel = 0;
    FollowerCamera.freeLookYawVel = 0;
    FollowerCamera.freeLookPitchDeg = 0;
    if(followee) FollowerCamera.preChaseFacing = FollowerCamera.behindFacing(followee);
    FollowerCamera.restoreChasePose();

    if((GameState.clientCameraMode | 0) === ClientCameraMode.FREELOOK){
      const restore = FollowerCamera.combatCameraActive
        ? ClientCameraMode.COMBAT
        : (FollowerCamera.preFreeLookCameraMode | 0) || ClientCameraMode.ON_A_STICK;
      GameState.clientCameraMode = restore;
      FollowerCamera.lastAppliedCameraMode = -1;
    }

    // Mode is already non-FREELOOK when called from SetEngineMode — restore VIS.
    followee?.updateModelVisibility?.();
    followee?.updateShadowBlobVisibility?.();
  }

  /**
   * SetCamera — BehaviorAttach live camera to camerahook.
   * Identity local transform; world pose follows the hook (no per-frame copy).
   */
  static mgCameraHookAttached = false;

  static attachMinigameCamera(hook: Node){
    if(!hook){ return; }
    if(FollowerCamera.mgCameraHookAttached && FollowerCamera.camera.parent === hook){
      return;
    }
    FollowerCamera.detachMinigameCamera();
    hook.add(FollowerCamera.camera);
    FollowerCamera.camera.position.set(0, 0, 0);
    FollowerCamera.camera.quaternion.identity();
    FollowerCamera.camera.scale.set(1, 1, 1);
    FollowerCamera.mgCameraHookAttached = true;
  }

  /** Leave MINIGAME / dispose follower — restore free camera in world space. */
  static detachMinigameCamera(){
    const cam = FollowerCamera.camera;
    if(!FollowerCamera.mgCameraHookAttached && !cam.parent){ return; }
    if(cam.parent){
      cam.getWorldPosition(FollowerCamera.tmpHookPos);
      cam.getWorldQuaternion(FollowerCamera.tmpHookQuat);
      cam.removeFromParent();
      cam.position.copy(FollowerCamera.tmpHookPos);
      cam.quaternion.copy(FollowerCamera.tmpHookQuat);
      cam.scale.set(1, 1, 1);
    }
    FollowerCamera.mgCameraHookAttached = false;
  }

  /** Set FreeLook look axes (−1…1) for this frame; consumed in updateFreeLook. */
  static setFreeLookAxes(yawAxis: number = 0, pitchAxis: number = 0){
    if(Math.abs(yawAxis) > Math.abs(FollowerCamera.freeLookYawAxis)){
      FollowerCamera.freeLookYawAxis = yawAxis;
    }
    if(Math.abs(pitchAxis) > Math.abs(FollowerCamera.freeLookPitchAxis)){
      FollowerCamera.freeLookPitchAxis = pitchAxis;
    }
  }

  /**
   * UpdateCamera mouse path while rightClickHeld (or Mouse Look):
   * TurnCamera(dx * GetMouseSenSetting), TiltCamera(dy * GetMouseSenSetting).
   * dx/dy are pixel movement this frame (browser); normalized like DI [-1,1].
   */
  static applyMouseLookDelta(dx: number, dy: number, sensitivityDeg?: number, norm: number = FollowerCamera.MOUSE_DELTA_NORMALIZE_PX){
    if(!dx && !dy) return;

    const sens = typeof sensitivityDeg === 'number'
      ? sensitivityDeg
      : Mouse.getSensitivityDegrees();
    let nx = dx / norm;
    let ny = dy / norm;
    if(nx > 1) nx = 1;
    else if(nx < -1) nx = -1;
    if(ny > 1) ny = 1;
    else if(ny < -1) ny = -1;

    // Default cameraHorizAxisFlip / cameraVertAxisFlip off → negate for natural look
    FollowerCamera.facing = Utility.NormalizeRadian(
      FollowerCamera.facing + MathUtils.degToRad(-nx * sens)
    );

    FollowerCamera.clearFocusObject();
    // The fighting camera turns with the mouse but never tilts.
    if((GameState.clientCameraMode | 0) === ClientCameraMode.COMBAT) return;

    // Holding the left button too levels the view, so it leaves the tilt alone.
    if(isTSL() && !Mouse.leftDown) FollowerCamera.widenMouseLookTilt();
    const pitchMin = FollowerCamera.stylePitch
      - MathUtils.degToRad(Math.max(0, FollowerCamera.tiltDown, FollowerCamera.mouseTiltDown));
    const pitchMax = FollowerCamera.stylePitch
      + MathUtils.degToRad(Math.max(0, FollowerCamera.tiltUp, FollowerCamera.mouseTiltUp));
    let nextPitch = FollowerCamera.pitch + MathUtils.degToRad(-ny * sens);
    if(nextPitch < pitchMin) nextPitch = pitchMin;
    if(nextPitch > pitchMax) nextPitch = pitchMax;
    // Keep within chase-safe band
    if(nextPitch < 0) nextPitch = 0;
    if(nextPitch > HALF_PI && !isTSL()) nextPitch = HALF_PI;
    FollowerCamera.pitch = nextPitch;
  }

  private static resetMouseLookTilt(){
    FollowerCamera.mouseTiltUp = FollowerCamera.mouseTiltDown = 0;
  }

  /** TSL: turning the camera with the mouse also looks up and down, as far as the first style's look columns allow. */
  private static widenMouseLookTilt(){
    const row = GameState.TwoDAManager?.datatables?.get('camerastyle')?.rows?.[0];
    const levelDeg = 90 - MathUtils.radToDeg(FollowerCamera.stylePitch);
    FollowerCamera.mouseTiltDown = FollowerCamera.parseStyleFloat(row?.fl_lookup, 15) - levelDeg;
    FollowerCamera.mouseTiltUp = FollowerCamera.parseStyleFloat(row?.fl_lookdown, 20) + levelDeg;
  }

  /** The view settles back within the style's own limits once the mouse lets go, or while both buttons are held. */
  private static narrowMouseLookTilt(delta: number){
    if(!FollowerCamera.mouseTiltUp && !FollowerCamera.mouseTiltDown) return;
    if(Mouse.isCameraHoldDesired?.() && !Mouse.leftDown) return;
    const step = MOUSE_TILT_RETURN_DEG * delta;
    FollowerCamera.mouseTiltUp = Math.max(0, FollowerCamera.mouseTiltUp - step);
    FollowerCamera.mouseTiltDown = Math.max(0, FollowerCamera.mouseTiltDown - step);
    const up = Math.max(0, FollowerCamera.tiltUp, FollowerCamera.mouseTiltUp);
    const down = Math.max(0, FollowerCamera.tiltDown, FollowerCamera.mouseTiltDown);
    FollowerCamera.pitch = Math.min(
      Math.max(FollowerCamera.pitch, FollowerCamera.stylePitch - MathUtils.degToRad(down)),
      FollowerCamera.stylePitch + MathUtils.degToRad(up)
    );
  }

  /**
   * Resolve FreeLookHook → CameraHook → root+2 (Control GetPartPosition).
   */
  static resolveFreeLookHook(followee: GameObject): boolean {
    const model = (followee as any).model;
    if(model?.freelookhook){
      model.freelookhook.getWorldPosition(FollowerCamera.tmpHookPos);
      model.freelookhook.getWorldQuaternion(FollowerCamera.tmpHookQuat);
      return true;
    }
    if(model?.camerahook){
      model.camerahook.getWorldPosition(FollowerCamera.tmpHookPos);
      model.camerahook.getWorldQuaternion(FollowerCamera.tmpHookQuat);
      return true;
    }
    // root + z+2 fallback
    if(model){
      model.getWorldPosition(FollowerCamera.tmpHookPos);
      model.getWorldQuaternion(FollowerCamera.tmpHookQuat);
      FollowerCamera.tmpHookPos.z += 2.0;
      return false;
    }
    FollowerCamera.tmpHookPos.copy(followee.position);
    FollowerCamera.tmpHookPos.z += 2.0;
    FollowerCamera.tmpHookQuat.identity();
    return false;
  }

  /** Wrap degrees into [-180, 180] like FreeLook Control. */
  static wrapDeg180(deg: number): number {
    let d = deg;
    while(d < -180) d += 360;
    while(d > 180) d -= 360;
    return d;
  }

  /**
   * Control — attach to FreeLookHook, turn the character and apply the tilt limits.
   * Orientation: YawPitchRoll(hookYaw, pitch + 90°, 0).
   */
  static updateFreeLook(delta: number = 0){
    const followee = GameState.PartyManager.getCurrentPlayer();
    if(!followee) return;

    const dt = Math.max(0, delta);

    const mx = Mouse.MouseX - Mouse.OldMouseX;
    const my = ingameMouseLookY(Mouse.MouseY - Mouse.OldMouseY, GameState.iniConfig);
    const step = (moved: number) =>
      MathUtils.clamp(moved / FollowerCamera.MOUSE_DELTA_NORMALIZE_PX, -1, 1) * Mouse.getSensitivityDegrees();

    // The mouse tilts the view at once; the keys and stick speed up and slow down.
    if(my){
      FollowerCamera.freeLookPitchDeg -= step(my);
      FollowerCamera.freeLookPitchVel = 0;
    }else{
      const top = FollowerCamera.FREELOOK_KEY_DPS;
      const eased = FollowerCamera.easeSpeed(
        FollowerCamera.freeLookPitchVel, FollowerCamera.freeLookPitchAxis * top, FollowerCamera.FREELOOK_KEY_ACCEL / top, dt
      );
      FollowerCamera.freeLookPitchVel = eased.speed;
      FollowerCamera.freeLookPitchDeg += eased.moved;
    }

    // Looking round turns the character, who holds still in a fight.
    if(!FollowerCamera.combatCameraActive){
      let turn = 0;
      if(mx){
        turn = MathUtils.degToRad(-step(mx));
        FollowerCamera.freeLookYawVel = 0;
      }else{
        FollowerCamera.refreshKeyboardTurnOptions();
        const axis = FollowerCamera.freeLookYawAxis;
        const eased = FollowerCamera.easeSpeed(
          FollowerCamera.freeLookYawVel, axis * FollowerCamera.maxSpeed,
          (axis ? FollowerCamera.accelRad : FollowerCamera.decelRad) / FollowerCamera.maxSpeed, dt
        );
        FollowerCamera.freeLookYawVel = eased.speed;
        turn = eased.moved;
      }
      if(turn) followee.setFacing(followee.rotation.z + turn, true);
    }

    // Control — clamp to [-FL_LOOKDOWN, FL_LOOKUP]
    FollowerCamera.clampFreeLookPitch();

    FollowerCamera.resolveFreeLookHook(followee);
    FollowerCamera.camera.position.copy(FollowerCamera.tmpHookPos);

    // Hook yaw (YZX .z); pitch = lookPitch + 90° (YawPitchRoll)
    FollowerCamera.tmpEuler.setFromQuaternion(FollowerCamera.tmpHookQuat, 'YZX');
    const yaw = FollowerCamera.tmpEuler.z;
    const pitch = MathUtils.degToRad(FollowerCamera.freeLookPitchDeg + 90);
    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(pitch, 0, yaw);

    FollowerCamera.freeLookPitchAxis = 0;
    FollowerCamera.freeLookYawAxis = 0;
    FollowerCamera.camera.updateProjectionMatrix();
  }

  /** Begin death camera aimed at the fallen party member. */
  static beginDeathCamera(target?: GameObject){
    FollowerCamera.deathCamActive = true;
    FollowerCamera.focusObject = target;
    FollowerCamera.deathYaw = MathUtils.radToDeg(FollowerCamera.facing);
    FollowerCamera.deathPitch = MathUtils.radToDeg(FollowerCamera.pitch);
    FollowerCamera.deathDistance = Math.max(FollowerCamera.distance, 1.5);
    FollowerCamera.deathHeight = 0.75;
  }

  static endDeathCamera(){
    FollowerCamera.deathCamActive = false;
    FollowerCamera.focusObject = undefined;
  }

  /**
   * Apply camera ChangeLocation (CAMERA msg subtype 1).
   * Payload: flags + up to 3 floats (facing/pitch/distance) + optional transition byte.
   * Floats of -1 mean "keep current".
   * @param transitionType 0 = snap; else lerp speed (CAMERA_TRANSITION_TYPE_*)
   */
  static changeLocation(options: {
    facingDeg?: number;
    pitchDeg?: number;
    distance?: number;
    transitionType?: number;
    flags?: number;
  } = {}){
    const transitionType = options.transitionType ?? 0;
    const flags = options.flags ?? (
      (typeof options.facingDeg === 'number' && options.facingDeg !== -1 ? CAMERA_LOC_FLAG_FACING : 0) |
      (typeof options.pitchDeg === 'number' && options.pitchDeg !== -1 ? CAMERA_LOC_FLAG_PITCH : 0) |
      (typeof options.distance === 'number' && options.distance !== -1 && options.distance > 0 ? CAMERA_LOC_FLAG_DISTANCE : 0) |
      (transitionType > 0 ? CAMERA_LOC_FLAG_TRANSITION : 0)
    );

    const applyFacing = (flags & CAMERA_LOC_FLAG_FACING) !== 0 &&
      typeof options.facingDeg === 'number' && options.facingDeg !== -1;
    const applyPitch = (flags & CAMERA_LOC_FLAG_PITCH) !== 0 &&
      typeof options.pitchDeg === 'number' && options.pitchDeg !== -1;
    const applyDistance = (flags & CAMERA_LOC_FLAG_DISTANCE) !== 0 &&
      typeof options.distance === 'number' && options.distance !== -1 && options.distance > 0;

    const targetFacing = applyFacing
      ? MathUtils.degToRad(options.facingDeg as number)
      : FollowerCamera.facing;
    const targetPitch = applyPitch
      ? MathUtils.degToRad(options.pitchDeg as number)
      : FollowerCamera.pitch;
    const targetDistance = applyDistance
      ? (options.distance as number)
      : FollowerCamera.maxDistance;

    const useTransition = (flags & CAMERA_LOC_FLAG_TRANSITION) !== 0 && transitionType > 0;

    if(!useTransition){
      FollowerCamera.locationTransitionActive = false;
      if(applyFacing) FollowerCamera.facing = Utility.NormalizeRadian(targetFacing);
      if(applyPitch) FollowerCamera.pitch = targetPitch;
      if(applyDistance){
        FollowerCamera.distance = targetDistance;
        FollowerCamera.maxDistance = targetDistance;
      }
      return;
    }

    FollowerCamera.locationHasFacing = applyFacing;
    FollowerCamera.locationHasPitch = applyPitch;
    FollowerCamera.locationHasDistance = applyDistance;
    FollowerCamera.locationTargetFacing = Utility.NormalizeRadian(targetFacing);
    FollowerCamera.locationTargetPitch = targetPitch;
    FollowerCamera.locationTargetDistance = targetDistance;
    // speeds: CRAWL=2 … VERY_FAST=100 — approach rate scale
    FollowerCamera.locationTransitionSpeed = Math.max(1, transitionType);
    FollowerCamera.locationTransitionActive = true;
  }

  static updateLocationTransition(delta: number = 0){
    if(!FollowerCamera.locationTransitionActive) return;

    const dt = Math.max(0, delta);
    // Map transition speed → exponential rate (100 ≈ ~3/s settle, 2 ≈ crawl)
    const rate = (FollowerCamera.locationTransitionSpeed / 100) * 3.0;
    const t = 1 - Math.exp(-rate * dt);
    let settled = true;

    if(FollowerCamera.locationHasFacing){
      let diff = FollowerCamera.locationTargetFacing - FollowerCamera.facing;
      diff = ((diff + Math.PI) % (2 * Math.PI) + (2 * Math.PI)) % (2 * Math.PI) - Math.PI;
      if(Math.abs(diff) > 0.001){
        FollowerCamera.facing = Utility.NormalizeRadian(FollowerCamera.facing + diff * t);
        settled = false;
      }else{
        FollowerCamera.facing = FollowerCamera.locationTargetFacing;
      }
    }

    if(FollowerCamera.locationHasPitch){
      const d = FollowerCamera.locationTargetPitch - FollowerCamera.pitch;
      if(Math.abs(d) > 0.001){
        FollowerCamera.pitch += d * t;
        settled = false;
      }else{
        FollowerCamera.pitch = FollowerCamera.locationTargetPitch;
      }
    }

    if(FollowerCamera.locationHasDistance){
      const d = FollowerCamera.locationTargetDistance - FollowerCamera.maxDistance;
      if(Math.abs(d) > 0.01){
        FollowerCamera.maxDistance += d * t;
        FollowerCamera.distance = FollowerCamera.maxDistance;
        settled = false;
      }else{
        FollowerCamera.maxDistance = FollowerCamera.locationTargetDistance;
        FollowerCamera.distance = FollowerCamera.locationTargetDistance;
      }
    }

    if(settled){
      FollowerCamera.locationTransitionActive = false;
    }
  }

  /**
   * Control — per-frame multiplicative blends + yaw orbit.
   */
  static updateDeathCamera(delta: number = 0){
    const target = FollowerCamera.focusObject;
    if(!target || target.destroyed){
      FollowerCamera.endDeathCamera();
      return;
    }

    const dt = Math.max(0, delta);

    // height = (desired - height) * log_height + height (per-frame, no delta)
    FollowerCamera.deathHeight =
      (FollowerCamera.DEATH_DESIRED_HEIGHT - FollowerCamera.deathHeight) * FollowerCamera.DEATH_LOG_HEIGHT +
      FollowerCamera.deathHeight;

    // yaw orbit in degrees (speed_yaw * deltaT)
    let yawDeg = FollowerCamera.deathYaw + FollowerCamera.DEATH_SPEED_YAW_DEG * dt;
    if(yawDeg < 0) yawDeg += 360;
    else if(yawDeg >= 360) yawDeg -= 360;
    FollowerCamera.deathYaw = yawDeg;

    // Pitch is measured from straight down (0° = looking at the floor,
    // 90° = level), so the camera slowly climbs overhead.
    const desiredPitchDeg = FollowerCamera.DEATH_DESIRED_PITCH_DEG;
    FollowerCamera.deathPitch =
      (desiredPitchDeg - FollowerCamera.deathPitch) * FollowerCamera.DEATH_LOG_PITCH +
      FollowerCamera.deathPitch;

    const targetPos = target.position;

    // Distance blend from current camera-to-target magnitude toward desired_distance
    const curDx = FollowerCamera.camera.position.x - targetPos.x;
    const curDy = FollowerCamera.camera.position.y - targetPos.y;
    const curDz = FollowerCamera.camera.position.z - targetPos.z;
    const curMag = Math.sqrt(curDx * curDx + curDy * curDy + curDz * curDz) || FollowerCamera.deathDistance;
    FollowerCamera.deathDistance =
      (FollowerCamera.DEATH_DESIRED_DISTANCE - curMag) * FollowerCamera.DEATH_LOG_DISTANCE + curMag;

    const yawRad = Utility.NormalizeRadian(
      FollowerCamera.facing + FollowerCamera.DEATH_LOG_YAW
        * FollowerCamera.shortestAngleDiff(FollowerCamera.facing, MathUtils.degToRad(FollowerCamera.deathYaw))
    );
    const pitchRad = MathUtils.degToRad(FollowerCamera.deathPitch);

    // Straight back from where the camera looks.
    const back = FollowerCamera.tmpDesiredCam.set(
      Math.sin(pitchRad) * Math.cos(yawRad),
      Math.sin(pitchRad) * Math.sin(yawRad),
      Math.cos(pitchRad)
    );
    const origin = FollowerCamera.tmpOrigin.set(targetPos.x, targetPos.y, targetPos.z + FollowerCamera.deathHeight);
    const area = GameState.module?.area;
    if(area) FollowerCamera.deathDistance = FollowerCamera.clearDeathDistance(area, target, origin, back);
    const distance = FollowerCamera.deathDistance;
    FollowerCamera.camera.position.copy(origin).addScaledVector(back, distance);

    FollowerCamera.facing = yawRad;
    FollowerCamera.pitch = pitchRad;
    FollowerCamera.distance = distance;

    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(pitchRad, 0, yawRad + HALF_PI);
    FollowerCamera.camera.updateProjectionMatrix();
  }

  /** GetTargetHeadPosition — model camerahook / 1.5 fallback + appearance offset. */
  static getFolloweeHeadHeight(followee: GameObject): number {
    let head = 1.5 + FollowerCamera.DEBUG_OFFSET;
    if(typeof (followee as any).getCameraHeight === 'function'){
      head = (followee as any).getCameraHeight() + FollowerCamera.DEBUG_OFFSET;
    }

    if(GameState.Mode == EngineMode.MINIGAME){
      return head;
    }

    // The combat camera leaves the appearance's own camera height out.
    if((GameState.clientCameraMode | 0) === ClientCameraMode.COMBAT){
      return head;
    }

    const appearance = (followee as any).creatureAppearance;
    if(appearance && (appearance.cameraheightoffset > 0 || appearance.cameraheightoffset < 0)){
      head += appearance.cameraheightoffset;
    }
    return head;
  }

  /** How near the camera may come to a creature. */
  static getCameraPersonalSpace(creature: GameObject): number {
    return (creature as any).creatureAppearance?.cameraspace ?? 0.6;
  }

  /** Camera yaw that places the chase cam behind the creature (Area spawn). */
  static behindFacing(followee: GameObject): number {
    const facing = typeof (followee as any).getFacing === 'function'
      ? (followee as any).getFacing()
      : (followee as any).rotation?.z ?? 0;
    return Utility.NormalizeRadian(facing - HALF_PI);
  }

  /** The follow camera swings behind whoever takes the lead, unless there is fighting or a conversation. */
  static turnBehindNewLeader(leader: GameObject | undefined): void {
    if(!leader || GameState.clientCameraMode !== ClientCameraMode.ON_A_STICK) return;
    if(GameState.Mode === EngineMode.DIALOG || GameState.Mode === EngineMode.MINIGAME) return;
    FollowerCamera.facing = FollowerCamera.behindFacing(leader);
  }

  static shortestAngleDiff(from: number, to: number): number {
    let diff = to - from;
    diff = ((diff + Math.PI) % (2 * Math.PI) + (2 * Math.PI)) % (2 * Math.PI) - Math.PI;
    return diff;
  }

  /**
   * UpdateCameraModeChaseCam / BG / EQ / Combat — apply distance/pitch when mode changes.
   */
  static applyCameraModeStyle(mode: number){
    if(mode === FollowerCamera.lastAppliedCameraMode) return;
    FollowerCamera.lastAppliedCameraMode = mode;

    if(mode === ClientCameraMode.CHASE || mode === ClientCameraMode.TOP_DOWN){
      FollowerCamera.maxDistance = Math.max(
        FollowerCamera.CHASE_MIN_DIST,
        Math.min(FollowerCamera.CHASE_MAX_DIST, FollowerCamera.maxDistance)
      );
      FollowerCamera.distance = Math.min(FollowerCamera.distance, FollowerCamera.maxDistance);
      const pitchCap = MathUtils.degToRad(FollowerCamera.CHASE_MAX_PITCH_DEG);
      if(FollowerCamera.pitch > pitchCap) FollowerCamera.pitch = pitchCap;
      if(mode === ClientCameraMode.TOP_DOWN){
        FollowerCamera.pitch = pitchCap;
      }
    }else if(mode === ClientCameraMode.STIFF_CHASE){
      FollowerCamera.maxDistance = FollowerCamera.STIFF_DIST;
      FollowerCamera.distance = FollowerCamera.STIFF_DIST;
      const pitchCap = MathUtils.degToRad(FollowerCamera.STIFF_MAX_PITCH_DEG);
      if(FollowerCamera.pitch > pitchCap) FollowerCamera.pitch = pitchCap;
    }else if(mode === ClientCameraMode.COMBAT){
      FollowerCamera.applyCombatStyleRow();
    }else if(mode === ClientCameraMode.ON_A_STICK){
      const dist = FollowerCamera.parseStyleFloat(
        FollowerCamera.cameraStyle?.distance,
        FollowerCamera.DEFAULT_STYLE_DISTANCE
      );
      FollowerCamera.maxDistance = dist;
    }else if(mode === ClientCameraMode.NAVIGATE){
      FollowerCamera.beginNavigate(FollowerCamera.navigateHoverMode);
    }

    if(mode !== ClientCameraMode.NAVIGATE && FollowerCamera.navigateActive){
      FollowerCamera.endNavigate();
    }
  }

  /** Load camerastyle.2da row 8 — combat camera ctor. */
  static applyCombatStyleRow(){
    const table = GameState.TwoDAManager?.datatables?.get('camerastyle');
    const row = table?.rows?.[FollowerCamera.COMBAT_STYLE_ROW]
      ?? table?.rows?.[8]
      ?? FollowerCamera.cameraStyle
      ?? {};
    FollowerCamera.savedAreaCameraStyle = FollowerCamera.cameraStyle;
    FollowerCamera.setCameraStyle(row);
    // The fighting camera has the row's own angle in both games.
    FollowerCamera.pitch = FollowerCamera.stylePitch = MathUtils.degToRad(
      FollowerCamera.parseStyleFloat(row?.pitch, FollowerCamera.DEFAULT_STYLE_PITCH_DEG)
    );
  }

  /**
   * Client SetCombatMode → SetCombatCamera / RestoreCamera.
   * Only auto-switches from OnAStick so scripted FreeLook/Navigate stay intact.
   */
  static setCombatCameraActive(active: boolean){
    if(active){
      if(FollowerCamera.combatCameraActive) return;
      const mode = GameState.clientCameraMode | 0;
      // SetCombatCamera only swaps when already OnAStick (mode 3).
      if(mode !== ClientCameraMode.ON_A_STICK){
        return;
      }
      FollowerCamera.preCombatCameraMode = mode;
      FollowerCamera.combatCameraActive = true;
      GameState.clientCameraMode = ClientCameraMode.COMBAT;
      FollowerCamera.lastAppliedCameraMode = -1;
      FollowerCamera.applyCameraModeStyle(ClientCameraMode.COMBAT);
      return;
    }

    if(!FollowerCamera.combatCameraActive) return;
    FollowerCamera.combatCameraActive = false;
    if((GameState.clientCameraMode | 0) === ClientCameraMode.COMBAT){
      GameState.clientCameraMode = FollowerCamera.preCombatCameraMode;
      FollowerCamera.lastAppliedCameraMode = -1;
      if(FollowerCamera.savedAreaCameraStyle){
        FollowerCamera.setCameraStyle(FollowerCamera.savedAreaCameraStyle);
        FollowerCamera.savedAreaCameraStyle = undefined;
      }
      FollowerCamera.applyCameraModeStyle(GameState.clientCameraMode | 0);
    }
  }

  /** The fighting camera, and the style it put aside, end with the module: the next one starts with its own. */
  static resetForUnload(){
    FollowerCamera.savedAreaCameraStyle = undefined;
    if(!FollowerCamera.combatCameraActive) return;
    FollowerCamera.combatCameraActive = false;
    FollowerCamera.lastAppliedCameraMode = -1;
    if((GameState.clientCameraMode | 0) === ClientCameraMode.COMBAT){
      GameState.clientCameraMode = FollowerCamera.preCombatCameraMode;
    }
  }

  /**
   * Who the fighting camera faces when it is put back, after a conversation.
   * It otherwise stays where the player turned it.
   */
  static getCombatLookTarget(followee: GameObject): GameObject | undefined {
    if(FollowerCamera.focusObject && !FollowerCamera.focusObject.destroyed){
      return FollowerCamera.focusObject;
    }
    const attack = (followee as any).combatData?.lastAttackTarget
      ?? (followee as any).combatData?.lastAttemptedAttackTarget;
    if(attack && attack !== followee && !attack.destroyed){
      return attack;
    }
    return undefined;
  }

  static beginNavigate(hoverMode = false){
    if(FollowerCamera.navigateActive){
      if(hoverMode) FollowerCamera.navigateHoverMode = true;
      return;
    }
    const mode = GameState.clientCameraMode | 0;
    if(mode !== ClientCameraMode.NAVIGATE){
      FollowerCamera.preNavigateCameraMode =
        mode === ClientCameraMode.FREELOOK
          ? ClientCameraMode.ON_A_STICK
          : mode;
    }
    FollowerCamera.saveChasePose();
    // Seed fly orientation from chase pose (not live camera euler — FreeLook leaves π/2 pitch)
    FollowerCamera.navigateYaw = FollowerCamera.facing + HALF_PI;
    FollowerCamera.navigatePitch = FollowerCamera.pitch;
    GameState.clientCameraMode = ClientCameraMode.NAVIGATE;
    FollowerCamera.lastAppliedCameraMode = ClientCameraMode.NAVIGATE;
    FollowerCamera.navigateActive = true;
    FollowerCamera.navigateHoverMode = hoverMode;
    FollowerCamera.navigateTurn = 0;
    FollowerCamera.navigateTilt = 0;
    FollowerCamera.navigateSpeed = 0;
    FollowerCamera.navigateStrafe = 0;
    FollowerCamera.navigateRaise = 0;
    FollowerCamera.navigateRoll = 0;
    FollowerCamera.navigateLastRoll = 0;
    FollowerCamera.navigateLookX = 0;
    FollowerCamera.navigateLookY = 0;
    FollowerCamera.navigateVelocity.set(0, 0, 0);
    FollowerCamera.navigateTurnRate = 0;
    FollowerCamera.navigateTiltRate = 0;
  }

  /** Put the fly camera at a pose (a machinima key, say): it carries on flying from there. */
  static placeNavigate(position: Vector3, quaternion: Quaternion){
    const euler = new Euler().setFromQuaternion(quaternion, 'YZX');
    FollowerCamera.navigateYaw = Utility.NormalizeRadian(euler.z);
    FollowerCamera.navigatePitch = clampFlyPitch(euler.x);
    FollowerCamera.navigateVelocity.set(0, 0, 0);
    FollowerCamera.camera.position.copy(position);
    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(FollowerCamera.navigatePitch, 0, FollowerCamera.navigateYaw);
    FollowerCamera.camera.updateMatrixWorld();
  }

  /** Feed fly-cam look from mouse movement (pixels, after the invert-Y option). */
  static addNavigateLook(dx: number, dy: number){
    FollowerCamera.navigateLookX += dx;
    FollowerCamera.navigateLookY += dy;
  }

  /** Mouse wheel while flying: positive notches speed the fly camera up. */
  static adjustNavigateSpeed(notches: number){
    FollowerCamera.navigateBaseSpeed = flySpeedAfterWheel(FollowerCamera.navigateBaseSpeed, notches);
  }

  /** Track a physical key for the fly camera (all keys, modifiers included). */
  static setNavigateKey(code: string, down: boolean){
    if(down) FollowerCamera.navigateKeys.add(code);
    else FollowerCamera.navigateKeys.delete(code);
  }

  /** Enter Navigate with hsMode!=0 ship flight (freelook cheat path). */
  static beginNavigateHover(){
    FollowerCamera.beginNavigate(true);
  }

  /** Leave Navigate — restore prior chase mode and chase pitch/facing. */
  static endNavigate(){
    FollowerCamera.navigateActive = false;
    FollowerCamera.navigateHoverMode = false;
    FollowerCamera.clearNavigateAxes();
    FollowerCamera.navigateRoll = 0;
    FollowerCamera.navigateLastRoll = 0;
    FollowerCamera.restoreChasePose();
    if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
      GameState.clientCameraMode =
        (FollowerCamera.preNavigateCameraMode | 0) || ClientCameraMode.ON_A_STICK;
      FollowerCamera.lastAppliedCameraMode = -1;
    }
  }

  /** Axis inputs for Navigate Message turn/tilt/speed/strafe/raise (held keys overwrite). */
  static setNavigateAxes(turn?: number, tilt?: number, speed?: number, strafe?: number, raise?: number){
    if(turn !== undefined) FollowerCamera.navigateTurn = turn;
    if(tilt !== undefined) FollowerCamera.navigateTilt = tilt;
    if(speed !== undefined) FollowerCamera.navigateSpeed = speed;
    if(strafe !== undefined) FollowerCamera.navigateStrafe = strafe;
    if(raise !== undefined) FollowerCamera.navigateRaise = raise;
  }

  /**
   * Control.
   * hsMode==0: yaw/pitch from camera orientation + orientation-relative move.
   * hsMode!=0: scaled ship flight + roll blend.
   */
  static updateNavigate(delta: number){
    FollowerCamera.beginNavigate(FollowerCamera.navigateHoverMode);

    if(FollowerCamera.navigateHoverMode){
      FollowerCamera.updateNavigateHover(delta);
      return;
    }

    const keys = FollowerCamera.navigateKeys;
    const held = (code: string) => (keys.has(code) ? 1 : 0);
    const axis = (bound: number, raw: number) => Math.max(-1, Math.min(1, bound + raw));
    const fast = !!(held('ShiftLeft') || held('ShiftRight'));
    const slow = !!(held('AltLeft') || held('AltRight'));

    // Look: mouse pixels turn a fixed angle each; the arrow keys (and pad)
    // pan and tilt at an eased rate, for steady pans with the mouse free.
    const look = flyLook(
      FollowerCamera.navigateYaw, FollowerCamera.navigatePitch,
      FollowerCamera.navigateLookX, FollowerCamera.navigateLookY,
      MathUtils.degToRad(Mouse.getSensitivityDegrees())
    );
    FollowerCamera.navigateLookX = 0;
    FollowerCamera.navigateLookY = 0;
    const rate = flyTurnScale(fast, slow);
    FollowerCamera.navigateTurnRate = flyEase(FollowerCamera.navigateTurnRate,
      axis(FollowerCamera.navigateTurn, held('ArrowLeft') - held('ArrowRight')) * FLY_PAN_SPEED * rate, delta);
    FollowerCamera.navigateTiltRate = flyEase(FollowerCamera.navigateTiltRate,
      axis(FollowerCamera.navigateTilt, held('ArrowUp') - held('ArrowDown')) * FLY_TILT_SPEED * rate, delta);
    const yaw = Utility.NormalizeRadian(look.yaw + FollowerCamera.navigateTurnRate * delta);
    const pitch = clampFlyPitch(look.pitch + FollowerCamera.navigateTiltRate * delta);

    // Move: bound actions plus WASD / E-Q, Shift fast, Alt slow.
    const velocity = flyStep(FollowerCamera.navigateVelocity, yaw, pitch, {
      forward: axis(FollowerCamera.navigateSpeed, held('KeyW') - held('KeyS')),
      strafe: axis(FollowerCamera.navigateStrafe, held('KeyD') - held('KeyA')),
      raise: axis(FollowerCamera.navigateRaise, held('KeyE') - held('KeyQ')),
      fast,
      slow,
    }, FollowerCamera.navigateBaseSpeed, delta);
    FollowerCamera.camera.position.addScaledVector(velocity, delta);

    FollowerCamera.navigateYaw = yaw;
    FollowerCamera.navigatePitch = pitch;
    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(pitch, 0, yaw);
    FollowerCamera.camera.updateProjectionMatrix();

    FollowerCamera.clearNavigateAxes();
  }

  /**
   * Navigate Control hsMode!=0 — input scales 5/3/3.33/2.67, roll blend, −speed forward.
   */
  static updateNavigateHover(delta: number){
    let turn = FollowerCamera.navigateTurn * 2.67;
    let tilt = FollowerCamera.navigateTilt * 3.33;
    let speed = FollowerCamera.navigateSpeed * 5.0;
    let strafe = FollowerCamera.navigateStrafe * 3.0;
    const raise = FollowerCamera.navigateRaise;

    FollowerCamera.navigateYaw = Utility.NormalizeRadian(
      FollowerCamera.navigateYaw + turn * delta
    );

    // Roll blend: (2Δ+0.033)*roll + (0.967−2Δ)*lastRoll — strafe as roll input
    const rollIn = strafe * 0.35;
    const roll = (delta + delta + 0.033) * rollIn
      + (0.967 - (delta + delta)) * FollowerCamera.navigateLastRoll;
    FollowerCamera.navigateRoll = roll;
    FollowerCamera.navigateLastRoll = roll;

    const pitchDelta = tilt * delta;
    let nextPitch = FollowerCamera.navigatePitch - pitchDelta;
    if(nextPitch > -HALF_PI && nextPitch < HALF_PI){
      FollowerCamera.navigatePitch = nextPitch;
    }

    const yaw = FollowerCamera.navigateYaw;
    const pitch = FollowerCamera.navigatePitch;
    const forwardX = Math.cos(yaw) * Math.cos(pitch);
    const forwardY = Math.sin(yaw) * Math.cos(pitch);
    const forwardZ = Math.sin(pitch);
    const rightX = Math.cos(yaw - HALF_PI);
    const rightY = Math.sin(yaw - HALF_PI);

    FollowerCamera.camera.position.x +=
      forwardX * (-speed) * FollowerCamera.NAVIGATE_MOVE_SPEED * delta + rightX * strafe * FollowerCamera.NAVIGATE_MOVE_SPEED * delta;
    FollowerCamera.camera.position.y +=
      forwardY * (-speed) * FollowerCamera.NAVIGATE_MOVE_SPEED * delta + rightY * strafe * FollowerCamera.NAVIGATE_MOVE_SPEED * delta;
    FollowerCamera.camera.position.z +=
      forwardZ * (-speed) * FollowerCamera.NAVIGATE_MOVE_SPEED * delta + raise * FollowerCamera.NAVIGATE_MOVE_SPEED * delta;

    FollowerCamera.camera.rotation.order = 'YZX';
    FollowerCamera.camera.rotation.set(pitch, roll, yaw);
    FollowerCamera.camera.updateProjectionMatrix();

    FollowerCamera.clearNavigateAxes();
  }

  static clearNavigateAxes(){
    FollowerCamera.navigateTurn = 0;
    FollowerCamera.navigateTilt = 0;
    FollowerCamera.navigateSpeed = 0;
    FollowerCamera.navigateStrafe = 0;
    FollowerCamera.navigateRaise = 0;
  }

  /**
   * Mode 0/2 yaw follow (ChaseCam soft / EQ stiff).
   * Modes 1/3 leave yaw to player; so does mode 6, in a fight.
   */
  static updateCameraModeYaw(followee: GameObject, delta: number){
    const mode = GameState.clientCameraMode | 0;
    FollowerCamera.applyCameraModeStyle(mode);

    if(mode === ClientCameraMode.TOP_DOWN || mode === ClientCameraMode.ON_A_STICK
      || mode === ClientCameraMode.COMBAT || mode === ClientCameraMode.NAVIGATE){
      return;
    }

    if(mode === ClientCameraMode.CHASE || mode === ClientCameraMode.STIFF_CHASE){
      const desired = FollowerCamera.behindFacing(followee);
      let diff = FollowerCamera.shortestAngleDiff(FollowerCamera.facing, desired);
      if(mode === ClientCameraMode.CHASE){
        if(diff > HALF_PI) diff = HALF_PI;
        if(diff < -HALF_PI) diff = -HALF_PI;
      }
      if(Math.abs(diff) <= MathUtils.degToRad(1)) return;

      const rate = mode === ClientCameraMode.STIFF_CHASE
        ? FollowerCamera.STIFF_YAW_MULT
        : FollowerCamera.positionInterpRate;
      const step = diff * rate * delta;
      if(Math.abs(step) >= Math.abs(diff)){
        FollowerCamera.facing = desired;
      }else{
        FollowerCamera.facing = Utility.NormalizeRadian(FollowerCamera.facing + step);
      }
    }
  }

  /**
   * Control_AccelerateInterp — bump soft rate from desired↔current sep².
   */
  static updatePositionInterpRate(
    current: Vector3,
    desired: Vector3,
    delta: number
  ){
    const dx = desired.x - current.x;
    const dy = desired.y - current.y;
    const dz = desired.z - current.z;
    const sep2 = dx * dx + dy * dy + dz * dz;
    let rate = FollowerCamera.positionInterpRate;
    if(sep2 > 1.0){
      rate += FollowerCamera.CAMERA_INTERP_ACCEL * delta;
    }
    if(sep2 < 1.0){
      rate -= FollowerCamera.CAMERA_INTERP_DECEL * delta;
    }
    if(rate < FollowerCamera.CAMERA_INTERP_AMT_MIN) rate = FollowerCamera.CAMERA_INTERP_AMT_MIN;
    if(rate > FollowerCamera.CAMERA_INTERP_AMT_MAX) rate = FollowerCamera.CAMERA_INTERP_AMT_MAX;
    FollowerCamera.positionInterpRate = rate;
  }

  /**
   * new camera position distance blend:
   * styleDist + (1 − cameraInterpDistAmt) * (currentDist − styleDist).
   */
  static blendStyleDistance(styleDist: number, currentDist: number): number {
    const amt = FollowerCamera.CAMERA_INTERP_DIST_AMT;
    return styleDist + (1 - amt) * (currentDist - styleDist);
  }

  /**
   * Pull the camera in front of any creature whose camera space it would sit
   * in, party members included. A creature standing over the line's start is
   * left out.
   */
  static shrinkDistanceByCreatures(
    area: Area,
    followee: GameObject,
    origin: Vector3,
    maxDist: number
  ): number {
    const creatures: any[] = area?.creatures ?? [], party: any[] = GameState.PartyManager?.party ?? [];
    const count = creatures.length + party.length;
    if(!count || maxDist <= 0) return maxDist;

    const dirX = Math.cos(FollowerCamera.facing);
    const dirY = Math.sin(FollowerCamera.facing);
    let distance = maxDist;
    let camX = origin.x + distance * dirX;
    let camY = origin.y + distance * dirY;
    let changed = true;
    let guard = 0;

    while(changed && guard++ < 16){
      changed = false;
      for(let i = 0; i < count; i++){
        const c = i < creatures.length ? creatures[i] : party[i - creatures.length];
        if(!c || c === followee || c.destroyed || c.willDestroy) continue;
        const radius = FollowerCamera.getCameraPersonalSpace(c);
        if(!(radius > 0)) continue;

        const dx = camX - c.position.x;
        const dy = camY - c.position.y;
        const r2 = radius * radius;
        if(dx * dx + dy * dy >= r2) continue;

        const near = getPathPersonalSpace(c);
        if((c.position.x - origin.x) ** 2 + (c.position.y - origin.y) ** 2 <= near * near) continue;

        // Pull end point just outside the circle along the ray from origin
        const ox = origin.x;
        const oy = origin.y;
        const vx = camX - ox;
        const vy = camY - oy;
        const len2 = vx * vx + vy * vy;
        if(len2 < 1e-8) continue;

        const cx = c.position.x - ox;
        const cy = c.position.y - oy;
        const a = len2;
        const b = -2 * (vx * cx + vy * cy);
        const cc = cx * cx + cy * cy - r2;
        const disc = b * b - 4 * a * cc;
        if(disc < 0) continue;

        const sqrtD = Math.sqrt(disc);
        // Prefer nearer intersection toward origin (smaller t in [0,1])
        let t0 = (-b - sqrtD) / (2 * a);
        let t1 = (-b + sqrtD) / (2 * a);
        let t = -1;
        if(t0 >= 0 && t0 <= 1) t = t0;
        else if(t1 >= 0 && t1 <= 1) t = t1;
        if(t < 0) continue;

        // Stop 1 mm short of the circle.
        t = Math.max(0, t - 0.001 / Math.sqrt(len2));
        camX = ox + vx * t;
        camY = oy + vy * t;
        const newDist = Math.hypot(camX - ox, camY - oy);
        if(newDist < distance){
          distance = newDist;
          changed = true;
        }
      }
    }

    return distance;
  }

  /**
   * Where the camera can stand on its way from the leader's head (`head`) to
   * `desired`. Four lines run from the head to points around the wanted place;
   * the longest blocked part of any of them pulls the camera in, and the
   * further in it comes the higher it rises over the shoulder.
   */
  static hitCheckCamera(
    area: Area,
    followee: GameObject,
    head: Vector3,
    desired: Vector3,
    out: Vector3
  ): Vector3 {
    out.copy(desired);

    const reach = Math.hypot(out.x - head.x, out.y - head.y);
    if(reach < 1e-6) return out;
    const kept = FollowerCamera.shrinkDistanceByCreatures(area, followee, head, reach);
    if(kept < reach) out.lerpVectors(head, desired, kept / reach);

    const dx = out.x - head.x;
    const dy = out.y - head.y;
    const dz = out.z - head.z;
    const length = Math.hypot(dx, dy, dz);
    if(length < 1e-6) return out;

    const space = FollowerCamera.DEFAULT_CAMERA_PERSONAL_SPACE;
    const sideX = -dy / Math.hypot(dx, dy) * space;
    const sideY = dx / Math.hypot(dx, dy) * space;

    FollowerCamera.box.min.copy(head);
    FollowerCamera.box.max.copy(head);
    FollowerCamera.box.expandByPoint(out);
    FollowerCamera.box.expandByScalar(space + 0.5);
    const blockers = FollowerCamera.cameraBlockers(area, followee);

    let blocked = 0;
    const { ray } = FollowerCamera.raycaster;
    for(const [x, y, z] of [[sideX, sideY, 0], [-sideX, -sideY, 0], [0, 0, space], [0, 0, -space]]){
      ray.origin.copy(head);
      ray.direction.set(dx + x, dy + y, dz + z);
      const line = ray.direction.length();
      ray.direction.divideScalar(line);
      FollowerCamera.raycaster.far = line;
      for(const blocker of blockers){
        const hit = blocker.walkmesh.nearestHitDistance(FollowerCamera.raycaster, blocker.faces);
        if(hit < line) blocked = Math.max(blocked, line - hit);
      }
    }
    FollowerCamera.raycaster.far = Infinity;

    if(blocked > 0){
      blocked = Math.min(blocked, length);
      out.x -= dx / length * blocked;
      out.y -= dy / length * blocked;
      out.z -= dz / length * blocked;
      out.z += (space + FollowerCamera.CAMERA_HIT_RISE) * (blocked / length);
    }
    return out;
  }

  /** How far the death camera can stand from `origin` along `back` before a wall or shut door. */
  private static clearDeathDistance(area: Area, target: GameObject, origin: Vector3, back: Vector3): number {
    const reach = FollowerCamera.deathDistance + DEATH_WALL_GAP;
    FollowerCamera.box.min.copy(origin);
    FollowerCamera.box.max.copy(origin);
    FollowerCamera.box.expandByPoint(FollowerCamera.tmpSafeCam.copy(origin).addScaledVector(back, reach));
    FollowerCamera.box.expandByScalar(0.5);
    const { raycaster } = FollowerCamera;
    raycaster.ray.origin.copy(origin);
    raycaster.ray.direction.copy(back);
    raycaster.far = reach;
    let free = reach;
    for(const blocker of FollowerCamera.cameraBlockers(area, target)){
      for(const hit of blocker.walkmesh.raycast(raycaster, blocker.faces) || []){
        if(hit.distance > 1e-3) free = Math.min(free, hit.distance);
      }
    }
    raycaster.far = Infinity;
    return Math.max(0, free - DEATH_WALL_GAP);
  }

  /** The walls and shut doors near the camera's line (`box`). */
  private static cameraBlockers(area: Area, followee: GameObject): { walkmesh: any; faces: any[] }[] {
    const blockers: { walkmesh: any; faces: any[] }[] = [];
    // Every room near the line, not only the followee's: the wall between the
    // camera and the creature can belong to the next room.
    const rooms = area.rooms || [];
    for(let r = -1; r < rooms.length; r++){
      const room = r < 0 ? followee.room : rooms[r];
      if(!room || (r >= 0 && room === followee.room)) continue;
      const walkmesh = room?.collisionManager?.walkmesh;
      if(!walkmesh || !walkmesh.aabbNodes.length) continue;
      if(room !== followee.room && walkmesh.box && !walkmesh.box.isEmpty() && !walkmesh.box.intersectsBox(FollowerCamera.box)) continue;
      const faces = walkmesh.getAABBCollisionFaces(FollowerCamera.box);
      if(faces.length) blockers.push({ walkmesh, faces });
    }
    for(const door of area.doors){
      const walkmesh = door?.collisionManager.walkmesh;
      if(!walkmesh || door.isOpen()) continue;
      if(door.box.intersectsBox(FollowerCamera.box) || door.box.containsBox(FollowerCamera.box)){
        blockers.push({ walkmesh, faces: walkmesh.faces });
      }
    }
    return blockers;
  }

  /**
   * Turn the chase camera with the right stick this frame. The stick drives
   * the same accelerated turn as the keyboard keys (Keyboard Camera DPS,
   * acceleration and deceleration), scaled by how far it is pushed; x is
   * the stick's horizontal axis, right positive.
   */
  static turnWithStick(x: number){
    if(!x) return;
    FollowerCamera.turning = true;
    FollowerCamera.dir = -x;
  }

  /** A speed closing in on `target` along a curve, and how far it carries in `dt` seconds. */
  private static easeSpeed(speed: number, target: number, rate: number, dt: number){
    const gap = speed - target;
    const left = Math.exp(-rate * dt);
    return { speed: target + gap * left, moved: target * dt + gap * (1 - left) / rate };
  }

  /**
   * One tick of the keyboard / stick yaw. The turn speed closes in on Keyboard
   * Camera DPS along a curve while turning, and fades out the same way when not.
   * TSL counts no more than 0.2 s a frame.
   */
  static applyTurnRamp(delta: number){
    const dt = GameState.GameKey == GameEngineType.TSL ? Math.min(delta, 0.2) : delta;
    const { turning, maxSpeed } = FollowerCamera;
    const target = turning ? FollowerCamera.dir * maxSpeed : 0;
    const rate = (turning ? FollowerCamera.accelRad : FollowerCamera.decelRad) / maxSpeed;
    const gap = FollowerCamera.speed - target;
    if(!target && !gap){ return; }

    const eased = FollowerCamera.easeSpeed(FollowerCamera.speed, target, rate, dt);
    FollowerCamera.facing = Utility.NormalizeRadian(FollowerCamera.facing + eased.moved);
    FollowerCamera.speed = eased.speed;
    if(!turning && Math.abs(FollowerCamera.speed) < FollowerCamera.minSpeed){
      FollowerCamera.speed = 0;
    }
  }

  /** Tilt at the camera style's speed, no farther than the style lets it. */
  static applyTilt(delta: number){
    const dir = FollowerCamera.tiltDir;
    FollowerCamera.tiltDir = 0;
    if(!dir || (GameState.clientCameraMode | 0) === ClientCameraMode.COMBAT) return;
    const step = MathUtils.degToRad(FollowerCamera.tiltSpeed) * delta;
    if(dir > 0){
      const max = FollowerCamera.stylePitch + MathUtils.degToRad(Math.abs(FollowerCamera.tiltUp));
      FollowerCamera.pitch = Math.min(FollowerCamera.pitch + step, Math.max(FollowerCamera.pitch, max));
    }else{
      const min = FollowerCamera.stylePitch - MathUtils.degToRad(Math.abs(FollowerCamera.tiltDown));
      FollowerCamera.pitch = Math.max(FollowerCamera.pitch - step, Math.min(FollowerCamera.pitch, min));
    }
  }

  static update(delta: number = 0, area: Area){
    if(FollowerCamera.deathCamActive){
      FollowerCamera.updateDeathCamera(delta);
      return;
    }

    // Mode 4 — UpdateCameraFollow early-out (no follow tick)
    if((GameState.clientCameraMode | 0) === ClientCameraMode.RESERVED_4){
      return;
    }

    if(GameState.Mode == EngineMode.FREELOOK || FollowerCamera.freeLookActive){
      FollowerCamera.updateFreeLook(delta);
      return;
    }

    // Mode 7 — navigate camera free-fly
    if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
      FollowerCamera.applyCameraModeStyle(ClientCameraMode.NAVIGATE);
      FollowerCamera.updateNavigate(delta);
      return;
    }

    FollowerCamera.updateLocationTransition(delta);
    FollowerCamera.narrowMouseLookTilt(delta);
    FollowerCamera.refreshKeyboardTurnOptions();

    const mode = GameState.clientCameraMode | 0;
    const allowPlayerYaw =
      mode === ClientCameraMode.ON_A_STICK
      || mode === ClientCameraMode.TOP_DOWN
      || mode === ClientCameraMode.CHASE
      || mode === ClientCameraMode.DRIVE
      || mode === ClientCameraMode.COMBAT;

    // Keyboard / stick yaw ramp — Keyboard Camera DPS / Accel / Decel
    if(allowPlayerYaw){
      FollowerCamera.applyTurnRamp(delta);
      FollowerCamera.applyTilt(delta);
    }else{
      FollowerCamera.speed = 0;
    }

    FollowerCamera.turning = false;

    const followee = GameState.PartyManager.getCurrentPlayer();
    if(!followee) return;

    FollowerCamera.updateCameraModeYaw(followee, delta);

    // SetLookAtTarget-style focus yaw (SelectNext / SelectPrev)
    if(mode !== ClientCameraMode.COMBAT && FollowerCamera.focusObject){
      if(FollowerCamera.focusObject.destroyed || FollowerCamera.focusObject.willDestroy){
        FollowerCamera.focusObject = undefined;
      }else{
        const dx = FollowerCamera.focusObject.position.x - followee.position.x;
        const dy = FollowerCamera.focusObject.position.y - followee.position.y;
        // How far to the left of the view the target is, in metres.
        const side = dx * Math.sin(FollowerCamera.facing) - dy * Math.cos(FollowerCamera.facing);
        const targetFacing = Utility.NormalizeRadian(
          Math.atan2(dy, dx) + Math.PI - (side < 0 ? -FOCUS_SIDE_ANGLE : FOCUS_SIDE_ANGLE)
        );
        const reach = FollowerCamera.distance;
        const height = FollowerCamera.getFolloweeHeadHeight(followee) + FollowerCamera.height;
        FollowerCamera.updatePositionInterpRate(
          FollowerCamera.camera.position,
          FollowerCamera.tmpDesiredCam.set(
            followee.position.x + reach * Math.cos(targetFacing),
            followee.position.y + reach * Math.sin(targetFacing),
            followee.position.z + height
          ),
          delta
        );
        FollowerCamera.facing = Utility.NormalizeRadian(
          FollowerCamera.facing
            + FollowerCamera.shortestAngleDiff(FollowerCamera.facing, targetFacing)
            * Math.min(1, FollowerCamera.positionInterpRate * delta)
        );
        // Close enough to the middle of the view: the camera lets go of it.
        if(Math.abs(side) < FOCUS_DONE_SIDE) FollowerCamera.focusObject = undefined;
      }
    }

    const headHeight = FollowerCamera.getFolloweeHeadHeight(followee);
    const camHeight = headHeight + FollowerCamera.height;
    const styleDist = (mode === ClientCameraMode.STIFF_CHASE
      ? FollowerCamera.STIFF_DIST
      : FollowerCamera.maxDistance) * GameState.CameraDebugZoom;

    // new camera position — soft blend toward style distance.
    // Combat CalculateDesiredLocation uses this->distance directly.
    let distance = mode === ClientCameraMode.COMBAT
      ? styleDist
      : FollowerCamera.blendStyleDistance(styleDist, FollowerCamera.distance);

    FollowerCamera.tmpOrigin.set(
      followee.position.x,
      followee.position.y,
      followee.position.z + camHeight
    );

    const dirX = Math.cos(FollowerCamera.facing);
    const dirY = Math.sin(FollowerCamera.facing);
    FollowerCamera.tmpDesiredCam.set(
      FollowerCamera.tmpOrigin.x + distance * dirX,
      FollowerCamera.tmpOrigin.y + distance * dirY,
      FollowerCamera.tmpOrigin.z
    );

    // Combat / chase: PutAtDesiredLocation + HitCheckCamera / DetermineSafePosition
    FollowerCamera.hitCheckCamera(
      area,
      followee,
      FollowerCamera.tmpOrigin.setZ(followee.position.z + headHeight),
      FollowerCamera.tmpDesiredCam,
      FollowerCamera.tmpSafeCam
    );

    if(GameState.Mode == EngineMode.MINIGAME){
      if(BitWise.InstanceOf(followee?.objectType, GameObjectType.MiniGamePlayer)){
        ( (mgPlayer: MiniGamePlayer) => {
          const hook = mgPlayer.camera?.camerahook;
          if(hook){
            // SetCamera — attach to camerahook (no world-pose copy).
            FollowerCamera.attachMinigameCamera(hook);
          }else{
            FollowerCamera.detachMinigameCamera();
          }
          FollowerCamera.camera.fov = area.miniGame.cameraViewAngle;
          // clip_start/clip_end (Near_Clip / Far_Clip)
          if(area.miniGame.nearClip > 0){
            FollowerCamera.camera.near = area.miniGame.nearClip;
          }
          if(area.miniGame.farClip > 0){
            FollowerCamera.camera.far = area.miniGame.farClip;
          }
          FollowerCamera.camera.updateProjectionMatrix();
        })(followee as any);
      }
    }else{
      if(FollowerCamera.mgCameraHookAttached){
        FollowerCamera.detachMinigameCamera();
      }
      FollowerCamera.updatePositionInterpRate(
        FollowerCamera.camera.position,
        FollowerCamera.tmpSafeCam,
        delta
      );

      // HitCheckCamera / DetermineSafePosition result (GetNextPosition
      // duration is 0 from GetNextYaw — snap every tick).
      FollowerCamera.camera.position.copy(FollowerCamera.tmpSafeCam);

      distance = Math.hypot(
        FollowerCamera.camera.position.x - FollowerCamera.tmpOrigin.x,
        FollowerCamera.camera.position.y - FollowerCamera.tmpOrigin.y
      );

      if(distance > styleDist){
        distance = styleDist;
      }

      FollowerCamera.distance = distance;

      FollowerCamera.camera.rotation.order = 'YZX';
      FollowerCamera.camera.rotation.set(FollowerCamera.pitch, 0, FollowerCamera.facing + HALF_PI);
    }

    FollowerCamera.camera.updateProjectionMatrix();
  }

  static setFocusObject(object: GameObject | undefined){
    // Free look has no camera to turn, now or once it ends.
    if(object && FollowerCamera.freeLookActive) return;
    FollowerCamera.focusObject = object;
  }

  static clearFocusObject(){
    FollowerCamera.focusObject = undefined;
  }

  static resize(){
    const width = ResolutionManager.getViewportWidth();
    const height = ResolutionManager.getViewportHeight();
    FollowerCamera.camera.fov = FollowerCamera.fov;
    FollowerCamera.camera.aspect = width / height;
    FollowerCamera.camera.updateProjectionMatrix();
  }

}
