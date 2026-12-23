import { CameraMode } from "@core/enums/dialog/CameraMode";
import { ClientCameraMode } from "@engine/enums/engine/ClientCameraMode";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameState } from "@engine/runtime/GameState";
import { Quaternion, Vector3 } from "@math";

/**
 * Where the game's sound is heard from, and which way that faces.
 *
 * It always faces the way the picture does, tilt and roll included. The place
 * depends on the camera: the chase and combat cameras hear from most of the
 * way to the character's head, so that what happens around the character
 * sounds close. Every other camera (looking around, conversations, minigames,
 * a machinima shot) hears from where it is. A camera placed in the area can
 * hear from further ahead in a conversation: its microphone range.
 *
 * @file soundListener.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How far from the chase camera to the character's head it is heard from. */
export const HEARD_TOWARD_HEAD = 0.75;

export interface SoundListener { position: Vector3; forward: Vector3; up: Vector3 }

const listener: SoundListener = { position: new Vector3(), forward: new Vector3(0, 1, 0), up: new Vector3(0, 0, 1) };
const turn = new Quaternion();
const head = new Vector3();

/** The microphone range of the placed camera that a conversation is showing. */
function placedCameraRange(): number {
  const state = GameState.CutsceneManager?.cameraState;
  if(GameState.Mode !== EngineMode.DIALOG || state?.mode !== CameraMode.PLACEABLE){ return 0; }
  const camera = GameState.module?.area?.cameras?.find((c) => c?.cameraID === state.cameraID);
  return Number.isFinite(camera?.micRange) ? camera.micRange : 0;
}

/** The head of the character that the chase or combat camera is on; null for any other camera. */
function followedHead(): Vector3 | null {
  if(GameState.currentCamera !== GameState.camera){ return null; }
  if(GameState.Mode === EngineMode.MINIGAME || GameState.Mode === EngineMode.DIALOG){ return null; }
  const mode = GameState.clientCameraMode | 0;
  if(mode !== ClientCameraMode.ON_A_STICK && mode !== ClientCameraMode.COMBAT){ return null; }
  const character = GameState.PartyManager?.getCurrentPlayer?.();
  if(!character){ return null; }
  head.copy(character.position);
  head.z += FollowerCamera.getFolloweeHeadHeight(character);
  return head;
}

/** The listener for this frame, from the camera as it stands. The result is reused by the next call. */
export function soundListener(): SoundListener {
  const camera = GameState.currentCamera;
  // A minigame's camera hangs on the vehicle, so its own position is not where it is.
  camera.getWorldPosition(listener.position);
  camera.getWorldQuaternion(turn);
  listener.forward.set(0, 0, -1).applyQuaternion(turn);
  listener.up.set(0, 1, 0).applyQuaternion(turn);
  const toward = followedHead();
  if(toward) listener.position.lerp(toward, HEARD_TOWARD_HEAD);
  else listener.position.addScaledVector(listener.forward, placedCameraRange());
  return listener;
}
