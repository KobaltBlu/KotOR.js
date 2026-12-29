import { CameraMode } from "@core/enums/dialog/CameraMode";
import { DLGConversationType } from "@core/enums/dialog/DLGConversationType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { EngineMode } from "@engine/enums/engine";
import { CutsceneFocusPull, cutsceneSubject, type FocusCandidate } from "@engine/managers/cutscene/cutsceneFocus";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { DepthOfFieldState } from "@engine/render/gpu/GpuDepthOfField";
import { isCameraCut } from "@engine/render/gpu/GpuTemporalAA";
import { GameState } from "@engine/runtime/GameState";
import { Matrix4, Vector3 } from "@math";

/** Somebody who moves this far between two frames, in metres, was put somewhere else: the focus goes with them at once. */
const JUMP = 1;
/** How long a check for walls between the camera and somebody holds, in seconds. */
const SIGHT_SECONDS = 0.5;
/**
 * Where a face is, best first: the mouth, then where a separate head model
 * joins the body. Animated cutscenes move the body away from the creature's
 * own position and leave its camera hook behind, so that comes last.
 */
/** Where the head sits on the body, for a creature whose face has no talkdummy. */
const HEAD_NODES = ['headhook', 'lookathook'] as const;
const _head = new Vector3();
const _camera = new Vector3();

/**
 * The Depth of Field option in the game's own cutscenes and conversations:
 * each frame, finds who the shot is of and focuses there.
 *
 * @file cutsceneDepthOfField.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CutsceneDepthOfField {
  private readonly pull = new CutsceneFocusPull();
  private readonly previous = new Matrix4();
  private following = false;
  private readonly heads = new Map<number, Vector3>();
  private jumped = false;
  private readonly sight = new Map<number, { until: number; clear: boolean }>();

  /** The focus of the frame about to be drawn, or null when all of it is sharp. `now` in seconds. */
  update(camera: { readonly matrixWorld: Matrix4; readonly projectionMatrix: Matrix4; readonly fov: number }, now: number): DepthOfFieldState | null {
    if (!isCutsceneShot()) {
      this.following = false;
      this.pull.reset();
      return null;
    }
    const cut = !this.following || isCameraCut(this.previous, camera.matrixWorld);
    this.following = true;
    this.previous.copy(camera.matrixWorld);
    if (cut) {
      this.sight.clear();
      this.heads.clear();
    }
    this.jumped = false;
    const subject = cutsceneSubject(this.candidates(camera.matrixWorld, camera.projectionMatrix, now));
    const look = this.pull.update(subject, camera.fov, now, cut || this.jumped);
    return look.amount > 0 ? look : null;
  }

  private candidates(view: Matrix4, projection: Matrix4, now: number): FocusCandidate[] {
    const state = GameState.CutsceneManager.cameraState;
    const speaker = state.speaker.participant, listener = state.listener.participant;
    const framed = state.mode === CameraMode.DIALOG;
    const people = new Set<GameObject>([speaker, listener].filter((o) => !!o));
    // The dialog camera is placed for its two people; other cameras may show anybody.
    if (!framed) {
      for (const creature of GameState.module?.area?.creatures ?? []) people.add(creature);
      for (const creature of GameState.PartyManager?.party ?? []) people.add(creature);
    }
    const e = view.elements, p = projection.elements;
    _camera.set(e[12], e[13], e[14]);
    const found: FocusCandidate[] = [];
    for (const object of people) {
      const creature = object as Creature;
      // Doors, consoles and unseen voices speak too; there is nobody there to focus on.
      if (!isShownCreature(creature)) continue;
      facePosition(creature, _head);
      const role = object === speaker ? 'speaker' : object === listener ? 'listener' : 'other';
      if (role !== 'other') this.track(object.id);
      const x = _head.x - e[12], y = _head.y - e[13], z = _head.z - e[14];
      const distance = -(x * e[8] + y * e[9] + z * e[10]);
      if (distance <= 0) continue;
      const candidate: FocusCandidate = {
        id: object.id, role, distance,
        x: ((x * e[0] + y * e[1] + z * e[2]) * p[0]) / distance,
        y: ((x * e[4] + y * e[5] + z * e[6]) * p[5]) / distance,
        seeThrough: !!creature.isHologram,
      };
      if (framed || this.inSight(object.id, now)) found.push(candidate);
    }
    return found;
  }

  /** Notice when the head in `_head` is suddenly elsewhere. */
  private track(id: number): void {
    const last = this.heads.get(id);
    if (!last) {
      this.heads.set(id, _head.clone());
      return;
    }
    if (last.distanceTo(_head) > JUMP) {
      this.jumped = true;
      this.sight.delete(id);
    }
    last.copy(_head);
  }

  /** Whether no wall stands between the camera and the head in `_head`. */
  private inSight(id: number, now: number): boolean {
    let known = this.sight.get(id);
    if (!known || now >= known.until) {
      known = { until: now + SIGHT_SECONDS, clear: !GameState.CutsceneManager.isViewBlocked(_camera, _head) };
      this.sight.set(id, known);
    }
    return known.clear;
  }
}

/** Whether the picture is a cutscene's or a conversation's own shot (not a computer screen, a take or free look). */
function isCutsceneShot(): boolean {
  const manager = GameState.CutsceneManager;
  if (GameState.Mode !== EngineMode.DIALOG || !manager?.active || !manager.dialog) return false;
  if (manager.dialog.getConversationType() === DLGConversationType.COMPUTER) return false;
  const camera = GameState.currentCamera;
  return !!camera && (camera === GameState.camera_dialog || camera === GameState.camera_animated);
}

function facePosition(creature: Creature, out: Vector3): void {
  if (creature.model?.faceModel.getNodeWorldPosition('talkdummy', out)) return;
  if (creature.model?.getNodeWorldPosition(HEAD_NODES, out)) return;
  out.copy(creature.getCameraHookPosition());
}

function isShownCreature(object: Creature): boolean {
  return !!object.model && object.model.visible !== false && BitWise.InstanceOf(object.objectType, GameObjectType.Creature);
}
