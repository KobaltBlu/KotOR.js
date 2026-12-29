import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Frustum, Matrix4, Quaternion, Vector3 } from "@math";
import { PerspectiveCamera } from "@gpu/scene/Camera";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { ClientCameraMode } from "@engine/enums/engine/ClientCameraMode";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { flySpeedAfterWheel } from "@engine/render/FlyCamera";
import { GpuAreaView, type ShotTransitionFrame } from "@engine/render/gpu/GpuAreaView";
import { ReflectionViews } from "@engine/render/ReflectionViews";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { resolveScriptAnimationConstant } from "@engine/module/animation/resolveScriptAnimationConstant";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import {
  DEFAULT_FOV, newSequence, sequenceDuration, sequenceOptions, validateSequence,
  type ActorClip, type ActorTrack, type AnimClip, type CameraKey, type CameraShot, type Clip, type ClipType, type MachinimaSequence, type MarkEquipment, type New, type Vec3Tuple,
} from "@engine/machinima/MachinimaSequence";
import { CLIP_KIND, clipInSeconds, clipLength, defaultClip, isSpan } from "@engine/machinima/clips";
import { focusLook, shotFocus } from "@engine/machinima/focus";
import { TRANSITION_SOFTNESS, shotViews, transitionSide, type ShotView } from "@engine/machinima/transitions";
import { filterAt, filterEffects, isPlainLook } from "@engine/machinima/filters";
import { changesSpeed, overlaysAt, speedAt } from "@engine/machinima/picture";
import { colorLut, loadLuts } from "@engine/machinima/colorLuts";
import { loadOverlays } from "@engine/machinima/pictureImages";
import { loadSounds, stopListening } from "@engine/machinima/soundLibrary";
import { MachinimaSoundPlayer } from "@engine/machinima/MachinimaSoundPlayer";
import { canUseItem, findCarriedItem, usableItems, type CarriedItem } from "@engine/machinima/carriedItems";
import { echoAtPoint } from "@engine/machinima/gameEchoes";
import type { RoomEcho } from "@engine/machinima/roomEcho";
import { addWatermark, findWatermark, titleClips, type TitleStyle } from "@engine/machinima/titles";
import { findGameEffect, gameEffectRow, gameEffects, OVERBRIGHTEN_EFFECT, SPEED_BLUR_EFFECT, type GameEffect } from "@engine/machinima/gameEffects";
import type { DepthOfFieldState } from "@engine/render/gpu/GpuDepthOfField";
import { MAX_LUTS, type PictureFilterState } from "@engine/render/gpu/GpuPictureFilter";
import type { PictureLayer } from "@engine/render/gpu/GpuPictureLayers";
import { actorFor, actorKey, addActor, addLayerTrack, cameraTrack, findActor, findTrack, fitSequence, isActorRef, newId, sortClips } from "@engine/machinima/tracks";
import { resolveBeginConversationDialog } from "@engine/actions/dialogStart";
import { evaluateCamera, evaluateShot, newPose, type CameraPose } from "@engine/machinima/cameraEval";
import { addShot, findKey, isGameShot, isKeyShown, keyViewTime, setShotLength, shotAt, shotRanges, sortKeys } from "@engine/machinima/sequenceShots";
import { sequenceRange } from "@engine/machinima/sequenceRange";
import { floorTriangles, floorUnder, headingOf, horizontalFov, type PlanView } from "@engine/machinima/pathPlan";
import { MachinimaSession } from "@engine/machinima/MachinimaSession";
import { MachinimaRecorder, saveTake, type MachinimaTake } from "@engine/machinima/MachinimaRecorder";
import { MachinimaFrameRecorder } from "@engine/machinima/MachinimaFrameRecorder";
import { applyGraphics, restoreGraphics, type GraphicsOverrides, type GraphicsSnapshot } from "@engine/machinima/graphicsOverrides";
import { MACHINIMA_PRESETS, type MachinimaPreset } from "@engine/machinima/presets";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { GameLoop } from "@engine/runtime/GameLoop";
import { ViewportController } from "@engine/runtime/ViewportController";
import type { IScreenResolution } from "@core/interface/graphics/IScreenResolution";
import { AreaPresentation } from "@engine/render/AreaPresentation";
import type { Area } from "@engine/module/area/Area";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ResourceLoader } from "@engine/loaders";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";

/**
 * Machinima: sequences of camera shots and what goes on in them, played over the live game, with a
 * countdown so the player can start moving in time, and optional recording.
 * Exposed as `KotOR.Machinima` for the debug panel and the devtools console.
 *
 * @file MachinimaDirector.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type CaptureMode = 'builtin' | 'external';
export type DirectorState = 'idle' | 'countdown' | 'playing' | 'preview' | 'scrub';

export interface PlayOptions {
  /** Record the canvas (builtin) or only run the countdown and camera for OBS (external). Default builtin. */
  mode?: CaptureMode;
  /** Record at all (builtin only). Default true. */
  record?: boolean;
  /** Seconds of countdown; default from the sequence (5). */
  countdown?: number;
  /** Put the controlled character on the sequence's mark first. Default true when the sequence has one. */
  placeOnMark?: boolean;
  /** Record game audio too. Default true. A frame-by-frame take renders it in step with the frames, as a WAV beside the video. */
  audio?: boolean;
  /** Graphics for this take instead of the sequence's, e.g. ORIGINAL_GRAPHICS for a before/after A pass. */
  graphics?: GraphicsOverrides;
  /** Record frame by frame (see MachinimaOptions.frameStep) instead of the sequence's setting. */
  frameStep?: boolean;
  /** Output size for this take instead of the sequence's; null for the window's own. */
  resolution?: [number, number] | null;
}

export interface PreviewOptions {
  /** Start from this time (default: the sequence's in point, else its start). It stops at the out point when that is still ahead. */
  from?: number;
  /** Run what the actors do. Default true. */
  actors?: boolean;
  hideHud?: boolean;
  /** Graphics for this preview instead of the sequence's. */
  graphics?: GraphicsOverrides;
}

/**
 * Who drives the camera while editing: the game's own chase camera, the fly
 * camera, or the sequence (held at a time, previewing or recording).
 */
export type DirectorCameraMode = 'player' | 'fly' | 'sequence';

/** A fixed camera of the area, and its view as a key. */
export interface PlacedCamera { id: number; view: New<CameraKey> }

export interface DirectorStatus {
  state: DirectorState;
  cameraMode: DirectorCameraMode;
  /** Sequence edits that undo() / redo() can step through. */
  canUndo: boolean;
  canRedo: boolean;
  sequenceName: string | null;
  t: number;
  duration: number;
  countdown: number;
  recording: boolean;
  mode: CaptureMode | null;
  takes: number;
  /** Goes up each time the saved-sequence store changes. */
  storeRevision: number;
  lastError: string | null;
}

const STORE_KEY = 'machinima_sequences';
/** Tags aim this far above an object's origin (about chest height); a key's offset adds to it. */
export const TAG_AIM_HEIGHT = 1.5;

type Listener = (status: DirectorStatus) => void;

/** Edits kept for undo; older ones drop off. */
const UNDO_LIMIT = 100;
/** The way a new shot travels, by the side it comes from. */
const TRAVEL = { left: [1, 0], right: [-1, 0], top: [0, 1], bottom: [0, -1] } as const;

/** Edits in the same group this close together (a drag, a slider) undo as one. */
const UNDO_MERGE_MS = 600;

export class MachinimaDirector {
  static readonly camera = (() => {
    const camera = new PerspectiveCamera(DEFAULT_FOV, 16 / 9, 0.05, 15000);
    camera.up = new Vector3(0, 0, 1);
    return camera;
  })();

  static sequence: MachinimaSequence | null = null;
  static state: DirectorState = 'idle';
  static t = 0;
  static countdown = 0;
  static mode: CaptureMode | null = null;
  static lastError: string | null = null;
  private static storeRevision = 0;
  static readonly takes: MachinimaTake[] = [];

  private static session: MachinimaSession | null = null;
  private static readonly recorder = new MachinimaRecorder();
  private static readonly frameRecorder = new MachinimaFrameRecorder();
  private static readonly sounds = new MachinimaSoundPlayer();
  private static readonly listeners = new Set<Listener>();
  private static hooked = false;
  private static readonly pose: CameraPose = newPose();
  private static saved: { timeScale: number; hideHud: boolean; suppressSpeedBlur: boolean; hideCursor: boolean } | null = null;
  /** The output size, and the screen resolution the GUI was laid out for, before a take changed them. */
  private static outputSaved: { size: { width: number; height: number } | null; resolution: IScreenResolution } | null = null;
  /** The game's camera is swapped for the director's. */
  private static driving = false;
  /** The area placed the camera (and culled for it) this tick. */
  private static placedThisTick = false;
  /** The sequence sets the world's speed while it plays. */
  private static setsSpeed = false;
  private static graphicsSnapshot: GraphicsSnapshot | null = null;
  private static graphicsApplied: GraphicsOverrides | null = null;
  private static beepCtx: AudioContext | null = null;
  private static notifyTimer = 0;
  /** Sequence snapshots (JSON) before each edit, and the ones undone since. */
  private static readonly undoStack: string[] = [];
  private static readonly redoStack: string[] = [];
  private static lastEdit: { group: string; at: number } | null = null;
  private static savedAs: string | null = null;
  /** Animations started by clips, until their action ends (see updateClipAnims). */
  private static readonly clipAnims: Array<{ object: any; action: any; anim: number }> = [];

  // --- sequences ---------------------------------------------------------------

  /** Load a sequence to play (validated; throws with every problem listed). */
  static load(sequence: MachinimaSequence | string): MachinimaSequence {
    const input = typeof sequence === 'string' ? JSON.parse(sequence) : sequence;
    const { sequence: valid, errors } = validateSequence(input);
    if (!valid) throw new Error(`Machinima sequence is not valid:\n- ${errors.join('\n- ')}`);
    MachinimaDirector.stop();
    MachinimaDirector.sequence = valid;
    MachinimaDirector.savedAs = null;
    MachinimaDirector.t = 0;
    MachinimaDirector.clearHistory();
    MachinimaDirector.notify();
    return valid;
  }

  /** New sequences start with the logo as a watermark. */
  static watermarkNew = false;

  /** Start a new, empty sequence (add shots with addShotFromView). */
  static create(name = 'Untitled'): MachinimaSequence {
    MachinimaDirector.stop();
    const sequence = newSequence(name);
    sequence.module = GameState.module?.filename;
    if (MachinimaDirector.watermarkNew) addWatermark(sequence);
    MachinimaDirector.sequence = sequence;
    MachinimaDirector.savedAs = null;
    MachinimaDirector.t = 0;
    MachinimaDirector.clearHistory();
    MachinimaDirector.notify();
    return sequence;
  }

  /**
   * Change the loaded sequence in place (for the panel's editors); it is
   * validated when played or saved. Edits sharing a `group` within a moment
   * of each other (typing, a slider) undo as one step, and those of one
   * `gesture` (a drag, with a group of its own) however long it takes.
   */
  static edit(mutate: (sequence: MachinimaSequence) => void, group?: string, gesture = false): void {
    if (!MachinimaDirector.sequence) MachinimaDirector.create();
    MachinimaDirector.checkpoint(group, gesture);
    mutate(MachinimaDirector.sequence!);
    fitSequence(MachinimaDirector.sequence!);
    MachinimaDirector.keepHold();
    MachinimaDirector.notify();
  }

  /** A key with what the screen shows now (the chase, fly or scripted camera), not in a shot yet. */
  static viewKey(): New<CameraKey> {
    const camera = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!camera) throw new Error('Machinima: no camera yet');
    return viewOf(camera);
  }

  /** The fixed cameras the area has for its conversations and cutscenes, by id. */
  static placedCameras(): PlacedCamera[] {
    const found = new Map<number, PlacedCamera>();
    for (const { cameraID: id, perspectiveCamera: camera } of GameState.module?.area?.cameras ?? []) {
      // The game takes the first of any that share an id.
      if (camera && !found.has(id)) found.set(id, { id, view: viewOf(camera) });
    }
    return [...found.values()].sort((a, b) => a.id - b.id);
  }

  /** What `peek` shows, as a shot that holds it. */
  private static peeked: CameraShot | null = null;

  /** Show a view for now, without adding it to anything (null to stop). Does nothing while a take or preview runs. */
  static peek(view: New<CameraKey> | null): void {
    MachinimaDirector.peeked = view && { id: '', length: 1, keys: [{ ...view, id: '', t: 0 }] };
    if (view) MachinimaDirector.hook();
  }

  private static get peeking(): boolean {
    return !!MachinimaDirector.peeked && (MachinimaDirector.state === 'idle' || MachinimaDirector.state === 'scrub');
  }

  /** The loaded sequence, about to be edited (a new one when there is none). */
  private static toEdit(): MachinimaSequence {
    if (!MachinimaDirector.sequence) MachinimaDirector.create();
    MachinimaDirector.checkpoint();
    return MachinimaDirector.sequence!;
  }

  /**
   * Add a key from the view at time `t` (default: 2 s after the last key), in
   * the shot there. The last shot grows to reach a key past its end.
   */
  static keyFromView(t?: number, ease?: CameraKey['ease']): CameraKey {
    const view = MachinimaDirector.viewKey();
    if (ease) view.ease = ease;
    const sequence = MachinimaDirector.toEdit();
    const shots = shotRanges(sequence);
    const last = shots[shots.length - 1];
    if (t === undefined) t = last ? last.start + (last.shot.keys[last.shot.keys.length - 1]?.t ?? 0) + 2 : 0;
    let key: CameraKey;
    const range = shotAt(shots, t);
    if (!range) {
      const shot = addShot(sequence, view);
      key = shot.keys[0];
      key.t = round(t);
      if (t > shot.length) shot.length = round(t);
    } else {
      if (isGameShot(range.shot)) throw new Error('The game films this shot, so it takes no keys');
      if (t > range.end) setShotLength(sequence, range.id, t - range.start);
      key = { ...view, id: newId(), t: round(t - range.start) };
      range.shot.keys.push(key);
      sortKeys(range.shot);
    }
    MachinimaDirector.notify();
    return key;
  }

  /**
   * Add a shot that holds the view, after shot `after` (default the last),
   * and move the playhead to its start. With `game` the game's own camera
   * films it instead, and with a `view` it holds that one. Returns its id.
   */
  static addShotFromView(after?: number, length?: number, game = false, view: New<CameraKey> | null = game ? null : MachinimaDirector.viewKey()): string {
    const sequence = MachinimaDirector.toEdit();
    const shot = addShot(sequence, view, after, length);
    MachinimaDirector.t = shotRanges(sequence).find((s) => s.id === shot.id)!.start;
    MachinimaDirector.notify();
    return shot.id;
  }

  /**
   * Add a key from the view at the playhead (or `time`), and move the
   * playhead to it. A sequence with no shots gets its first one. On the last
   * key of a shot the new key goes at the shot's end, so two keys in a row
   * make a move that fills it; on any other key it replaces that key's view,
   * keeping its easing and roll.
   */
  static addKeyAtPlayhead(time: number = MachinimaDirector.t): { key: CameraKey; replaced: boolean } {
    const view = MachinimaDirector.viewKey();
    // By the exact time: held just before a cut, the playhead is still in the shot before it.
    const at = Math.max(0, time);
    if (isGameShot(shotAt(shotRanges(MachinimaDirector.sequence), at)?.shot)) throw new Error('The game films this shot, so it takes no keys');
    const sequence = MachinimaDirector.toEdit();
    const range = shotAt(shotRanges(sequence), at);
    let key: CameraKey;
    let replaced = false;
    if (!range) key = addShot(sequence, view).keys[0];
    else {
      const { shot, start, end } = range;
      const t = round(at - start);
      const shown = shot.keys.filter((k) => isKeyShown(shot, k));
      const on = shown.find((k) => Math.abs(k.t - t) < KEY_TIME_EPSILON);
      if (on && (on !== shown[shown.length - 1] || shot.length - on.t < KEY_TIME_EPSILON)) {
        takeView(on, view);
        key = on;
        replaced = true;
      } else {
        // Only the last shot can be past its end.
        if (at > end + KEY_TIME_EPSILON) setShotLength(sequence, shot.id, t);
        key = { ...view, id: newId(), t: on ? shot.length : Math.min(t, shot.length) };
        shot.keys.push(key);
        sortKeys(shot);
      }
    }
    MachinimaDirector.t = keyViewTime(sequence, key.id);
    MachinimaDirector.notify();
    return { key, replaced };
  }

  /**
   * Give a key the position, aim and lens of the view; its time, easing and
   * roll stay. With a `view` of its own it matches that exactly, so its roll goes.
   */
  static updateKeyFromView(id: string, view?: New<CameraKey>): CameraKey {
    const seen = view ?? MachinimaDirector.viewKey();
    const key = findKey(MachinimaDirector.toEdit(), id)?.key;
    if (!key) throw new Error('Machinima: no such key');
    takeView(key, seen);
    if (view) delete key.roll;
    MachinimaDirector.notify();
    return key;
  }

  /** Remember where the controlled character stands (and the chase camera looks) as the start mark. */
  static setMarkFromPlayer(): void {
    const pc = GameState.PartyManager?.getCurrentPlayer();
    if (!pc) throw new Error('Machinima: no player character');
    if (!MachinimaDirector.sequence) MachinimaDirector.create();
    MachinimaDirector.checkpoint();
    MachinimaDirector.sequence!.mark = {
      pos: [round(pc.position.x), round(pc.position.y), round(pc.position.z)],
      facing: round(pc.rotation.z, 5),
      cameraFacing: round(FollowerCamera.facing, 5),
    };
    MachinimaDirector.notify();
  }

  /**
   * Add a clip of a type at `t` (default: the playhead). It goes on track
   * `on` when that is given (an actor can also be named by tag or `@name`),
   * else on the first of its kind, or a new one. An actor's is set up for where
   * they stand. Returns its id.
   */
  static addClip(type: ClipType, t: number = MachinimaDirector.t, on?: string): string {
    return MachinimaDirector.placeClip(defaultClip(type, t, { ...MachinimaDirector.clipContext(CLIP_KIND[type] === 'actor' ? on ?? 'pc' : undefined) }), on);
  }

  /** What a new clip is set up with: where the sequence ends, and where the actor stands. */
  private static clipContext(on?: string): { pos?: Vec3Tuple; facing?: number; end?: number } {
    const sequence = MachinimaDirector.sequence;
    const track = findTrack(sequence, on);
    const spot = on !== undefined ? MachinimaDirector.spotOf(track?.kind === 'actor' ? track.tag : on) : null;
    const shots = shotRanges(sequence);
    return { ...(spot ?? {}), end: shots[shots.length - 1]?.end };
  }

  /** Add a clip made elsewhere (see addClip for where it goes). Returns its id. */
  static placeClip(clip: New<Clip>, on?: string): string {
    return MachinimaDirector.placeClips([clip], on);
  }

  /** Add a ready-made title at `t` (default: the playhead). Returns the id of its words. */
  static addTitle(style: TitleStyle, t: number = MachinimaDirector.t, on?: string): string {
    return MachinimaDirector.placeClips(titleClips(style, t, MachinimaDirector.clipContext().end), on);
  }

  /** Add clips of one kind to a track, as one edit. Returns the id of the last. */
  private static placeClips(clips: New<Clip>[], on?: string): string {
    const kind = CLIP_KIND[clips[0].type];
    const sequence = MachinimaDirector.toEdit();
    let track = findTrack(sequence, on);
    if (track?.kind !== kind) {
      if (kind === 'actor') track = actorFor(sequence, on ?? 'pc') ?? addActor(sequence, on ?? 'pc');
      else track = sequence.tracks.find((x) => x.kind === kind && !x.locked && x !== findWatermark(sequence)?.track) ?? addLayerTrack(sequence, kind as 'overlay' | 'effects' | 'sound');
    }
    const added = clips.map((clip) => ({ ...clip, id: newId() }) as Clip);
    (track as { clips: Clip[] }).clips.push(...added);
    // After any at the same time, so clips added in a row run in that order.
    sortClips(track as ActorTrack);
    MachinimaDirector.notify();
    return added[added.length - 1].id;
  }

  /** Where the controlled character stands and which way it faces (rotation.z), or null with no character. */
  static playerSpot(): { pos: Vec3Tuple; facing: number } | null {
    return spotOfObject(GameState.PartyManager?.getCurrentPlayer?.());
  }

  /** Where the object that `tag` names stands, or null when it is not here. */
  static spotOf(tag: string): { pos: Vec3Tuple; facing: number } | null {
    return actorKey(tag) === 'pc' ? MachinimaDirector.playerSpot() : spotOfObject(MachinimaDirector.findObject(tag));
  }

  /**
   * Tags a clip can name in this area: the controlled character and party
   * first (pc, party1, party2), then creatures, doors and placeables. A tag
   * shared by several objects is listed once with its count.
   */
  static sceneTags(): Array<{ tag: string; kind: 'party' | 'creature' | 'door' | 'placeable'; name: string; count: number }> {
    const out: Array<{ tag: string; kind: 'party' | 'creature' | 'door' | 'placeable'; name: string; count: number }> = [];
    const pc = GameState.PartyManager?.getCurrentPlayer?.();
    if (pc) out.push({ tag: 'pc', kind: 'party', name: objectName(pc) || 'Your character', count: 1 });
    const others = ((GameState.PartyManager as any)?.party ?? []).filter((c: any) => c && c !== pc);
    others.forEach((c: any, i: number) => out.push({ tag: `party${i + 1}`, kind: 'party', name: objectName(c) || `Party member ${i + 1}`, count: 1 }));
    const area = GameState.module?.area as any;
    if (!area) return out;
    const seen = new Map<string, number>();
    const lists: Array<[any[] | undefined, 'creature' | 'door' | 'placeable']> = [[area.creatures, 'creature'], [area.doors, 'door'], [area.placeables, 'placeable']];
    for (const [list, kind] of lists) {
      for (const object of list ?? []) {
        const tag = String(object?.getTag?.() ?? object?.tag ?? '').trim();
        if (!tag) continue;
        const at = seen.get(tag.toLowerCase());
        if (at !== undefined) { out[at].count++; continue; }
        seen.set(tag.toLowerCase(), out.length);
        out.push({ tag, kind, name: objectName(object), count: 1 });
      }
    }
    return out;
  }

  /** Put the controlled character back on the mark, with the chase camera behind them as when it was set. */
  static placeOnMark(): boolean {
    const mark = MachinimaDirector.sequence?.mark;
    const pc = GameState.PartyManager?.getCurrentPlayer();
    if (!mark || !pc) return false;
    pc.clearAllActions?.(true);
    pc.setPosition(mark.pos[0], mark.pos[1], mark.pos[2]);
    pc.setFacing(mark.facing, true);
    FollowerCamera.facing = mark.cameraFacing ?? FollowerCamera.behindFacing(pc);
    FollowerCamera.snapToChasePosition();
    if (mark.equip) void MachinimaDirector.equipMark(pc, mark.equip);
    return true;
  }

  /**
   * Bring the party to full health for a take (unless the sequence asks for
   * `health: 'asIs'`), so no one plays the injured stance or limp on camera.
   */
  static healParty(sequence: MachinimaSequence | null = MachinimaDirector.sequence): void {
    if (!sequence || sequence.health === 'asIs') return;
    const party: any[] = GameState.PartyManager?.party ?? [];
    for (const member of party) {
      if (!member || member.isDead?.()) continue;
      const max = member.getMaxHP?.();
      if (max > 0 && member.getHP?.() < max) member.setHP(max);
    }
  }

  /**
   * Put the mark's items in the character's hands. They are props: made from
   * their templates and handed over without the usual feat checks, so any
   * character can hold a lightsaber. A hand already holding the item is left
   * alone, so going back to the mark does not restart the weapon.
   */
  static async equipMark(creature: any, equip: MarkEquipment): Promise<void> {
    const hands: [keyof MarkEquipment, number, 'RIGHTHAND' | 'LEFTHAND'][] = [
      ['rightHand', ModuleCreatureArmorSlot.RIGHTHAND, 'RIGHTHAND'],
      ['leftHand', ModuleCreatureArmorSlot.LEFTHAND, 'LEFTHAND'],
    ];
    for (const [hand, slot, key] of hands) {
      if (!(hand in equip)) continue;
      const resref = (equip[hand] ?? '').trim().toLowerCase();
      const held = creature.equipment?.[key];
      try {
        if (!resref) {
          if (held) creature.unequipSlot(slot);
          continue;
        }
        if ((held?.getTemplateResRef?.() ?? '').toLowerCase() === resref) continue;
        const buffer = ResourceLoader.loadCachedResource(ResourceTypes['uti'], resref);
        if (!buffer) { console.warn(`Machinima: no item template "${resref}" for the mark's ${hand}`); continue; }
        const item = new GameState.Module.Area.Item(new GFFObject(buffer));
        item.initProperties();
        // Remembered so the next trip to the mark finds it already in the hand.
        item.setTemplateResRef(resref);
        await creature.equipItem(slot, item);
      } catch (error) {
        console.warn(`Machinima: could not put "${resref}" in the ${hand}`, error);
      }
    }
  }

  // --- presets and locations ------------------------------------------------

  /** The built-in sequences (camera moves made to show off the renderer), for the current game. */
  static presets(): MachinimaSequence[] {
    return MachinimaDirector.presetCatalog().map((p) => p.sequence);
  }

  /** The current game's presets with their library details (location, feature tags). */
  static presetCatalog(): MachinimaPreset[] {
    const game = String(GameState.GameKey ?? '').toLowerCase() || 'kotor';
    return MACHINIMA_PRESETS.filter((p) => p.game === game);
  }

  /** Load a built-in sequence by name. With `travel`, also go to its module and put the character on its mark. */
  static async loadPreset(name: string, options: { travel?: boolean } = {}): Promise<MachinimaSequence> {
    const preset = MachinimaDirector.presets().find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!preset) throw new Error(`Machinima: no preset "${name}"`);
    const sequence = MachinimaDirector.load(preset);
    if (options.travel) await MachinimaDirector.travel(sequence);
    return sequence;
  }

  /** The module loaded now (lower case), or null. */
  static currentModule(): string | null {
    const name = GameState.module?.filename;
    return name ? String(name).toLowerCase() : null;
  }

  /**
   * Go to the sequence's module if another is loaded (the player and party come
   * along, as through a door), then put the character on the mark.
   */
  static async travel(sequence: MachinimaSequence = MachinimaDirector.requireSequence()): Promise<void> {
    const module = sequence.module?.toLowerCase();
    if (module && MachinimaDirector.currentModule() !== module) {
      if (!GameState.PartyManager?.getCurrentPlayer?.()) throw new Error('Machinima: load a save first, so there is a character to take there');
      MachinimaDirector.stop();
      // A trip for filming is not progress: leave the player's Auto Save slot
      // alone, here and wherever a cutscene or door goes next, until a save is loaded.
      ModuleLoadCoordinator.skipAutoSave = true;
      void ModuleLoadCoordinator.LoadModule(module);
      const loaded = await waitFor(() => !GameState.loadingModule && MachinimaDirector.currentModule() === module
        && (GameState.Mode === EngineMode.INGAME || GameState.Mode === EngineMode.DIALOG), 180);
      if (!loaded) throw new Error(`Machinima: ${module} did not finish loading`);
      // Let the first frames run (rooms, lights and reflections settle; entry scripts start their conversations).
      await waitFor(() => false, 1.5);
    }
    // A module may open with a conversation or cutscene; abort it as the Esc key does, until play is back.
    for (let i = 0; i < 10 && GameState.Mode === EngineMode.DIALOG; i++) {
      GameState.CutsceneManager?.endConversation?.(true);
      await waitFor(() => GameState.Mode === EngineMode.INGAME, 2);
    }
    if (GameState.Mode !== EngineMode.INGAME) throw new Error('Machinima: the game is not in play (a conversation or menu is open)');
    if (sequence.mark) MachinimaDirector.placeOnMark();
  }

  // --- saved sequences ---------------------------------------------------------

  static async list(): Promise<string[]> {
    return Object.keys(await MachinimaDirector.store()).sort();
  }

  static async save(sequence: MachinimaSequence | null = MachinimaDirector.sequence): Promise<void> {
    if (!sequence) throw new Error('Machinima: no sequence to save');
    const { sequence: valid, errors } = validateSequence(sequence);
    if (!valid) throw new Error(`Machinima sequence is not valid:\n- ${errors.join('\n- ')}`);
    const store = await MachinimaDirector.store();
    store[valid.name] = valid;
    await idbSet(STORE_KEY, store);
    if (sequence === MachinimaDirector.sequence) MachinimaDirector.savedAs = valid.name;
    MachinimaDirector.storeRevision++;
    MachinimaDirector.notify();
  }

  /** Is there a saved sequence with this name. */
  static async isSaved(name: string): Promise<boolean> {
    return name in await MachinimaDirector.store();
  }

  /**
   * The name the loaded sequence was last opened or saved under, or null when
   * it has not been saved (a new sequence, a preset, an import).
   */
  static get savedName(): string | null {
    return MachinimaDirector.savedAs;
  }

  /**
   * Rename a saved sequence. The loaded sequence follows when it is that one.
   * Throws when the new name is empty or already taken.
   */
  static async rename(from: string, to: string): Promise<void> {
    const name = to.trim();
    if (!name) throw new Error('Machinima: a sequence needs a name');
    if (name === from) return;
    const store = await MachinimaDirector.store();
    if (!store[from]) throw new Error(`Machinima: no saved sequence "${from}"`);
    if (store[name]) throw new Error(`A saved sequence is already called "${name}"`);
    store[name] = { ...store[from], name };
    delete store[from];
    await idbSet(STORE_KEY, store);
    if (MachinimaDirector.sequence && MachinimaDirector.savedAs === from) {
      MachinimaDirector.sequence.name = name;
      MachinimaDirector.savedAs = name;
    }
    MachinimaDirector.storeRevision++;
    MachinimaDirector.notify();
  }

  /**
   * Name the loaded sequence. One that is saved is renamed in the library too,
   * so it never leaves a copy under the old name.
   */
  static async renameSequence(to: string): Promise<void> {
    const name = to.trim();
    if (!name) throw new Error('Machinima: a sequence needs a name');
    const sequence = MachinimaDirector.sequence;
    if (!sequence || sequence.name === name) return;
    const from = MachinimaDirector.savedAs;
    if (from && await MachinimaDirector.isSaved(from)) { await MachinimaDirector.rename(from, name); return; }
    MachinimaDirector.edit((t) => { t.name = name; }, 'name');
  }

  static async open(name: string): Promise<MachinimaSequence> {
    const sequence = (await MachinimaDirector.store())[name];
    if (!sequence) throw new Error(`Machinima: no saved sequence "${name}"`);
    const loaded = MachinimaDirector.load(sequence);
    MachinimaDirector.savedAs = name;
    return loaded;
  }

  static async remove(name: string): Promise<void> {
    const store = await MachinimaDirector.store();
    delete store[name];
    await idbSet(STORE_KEY, store);
    if (MachinimaDirector.savedAs === name) MachinimaDirector.savedAs = null;
    MachinimaDirector.storeRevision++;
    MachinimaDirector.notify();
  }

  static exportJson(sequence: MachinimaSequence | null = MachinimaDirector.sequence): string {
    return JSON.stringify(sequence, null, 2);
  }

  static importJson(json: string): MachinimaSequence {
    return MachinimaDirector.load(json);
  }

  private static async store(): Promise<Record<string, MachinimaSequence>> {
    return ((await idbGet(STORE_KEY)) as Record<string, MachinimaSequence> | undefined) ?? {};
  }

  // --- playback -------------------------------------------------------------

  /**
   * Count down, then play the loaded sequence and (in builtin mode) record it,
   * from its in point to its out point when it has them.
   * Resolves with the take when recording, else null, once the take ends.
   */
  static play(options: PlayOptions = {}): Promise<MachinimaTake | null> {
    const sequence = MachinimaDirector.requireSequence();
    MachinimaDirector.stop();
    const opts = sequenceOptions(sequence);
    const mode: CaptureMode = options.mode ?? 'builtin';
    const record = mode === 'builtin' && options.record !== false;
    let frameStep = record && (options.frameStep ?? opts.frameStep);
    if (frameStep && !MachinimaFrameRecorder.canRecord()) throw new Error('Machinima: this browser cannot encode video frame by frame');
    if (record && !frameStep && !MachinimaRecorder.canRecord()) throw new Error('Machinima: this browser cannot record the canvas');
    if (options.placeOnMark !== false && sequence.mark) MachinimaDirector.placeOnMark();
    MachinimaDirector.healParty(sequence);
    // The sequence's graphics go on before the countdown, so exposure and TAA have settled by "go".
    MachinimaDirector.enterGraphics(sequence, options.graphics);
    MachinimaDirector.enterOutput(options.resolution !== undefined ? options.resolution : opts.resolution);
    const range = sequenceRange(sequence);
    MachinimaDirector.t = range?.start ?? 0;
    MachinimaDirector.cleanTake = opts.recordClean;
    MachinimaDirector.readyPicture();
    MachinimaDirector.mode = mode;
    MachinimaDirector.lastError = null;
    const frames = MachinimaDirector.frameRecorder;

    return new Promise((resolve) => {
      const session: MachinimaSession = new MachinimaSession(sequence, {
        onCountdown: (n) => {
          MachinimaDirector.state = 'countdown';
          MachinimaDirector.countdown = n;
          MachinimaDirector.beep(false);
          MachinimaDirector.notify();
        },
        onGo: () => {
          MachinimaDirector.countdown = 0;
          MachinimaDirector.state = 'playing';
          MachinimaDirector.beginTake(opts.hideHud, opts.speedBlur, opts.cursor);
          MachinimaDirector.beep(true);
          if (record) {
            try {
              if (frameStep) frames.start(opts.fps);
              else MachinimaDirector.recorder.start(opts.fps, options.audio !== false);
            } catch (error) {
              MachinimaDirector.lastError = String((error as Error)?.message ?? error);
              console.error(error);
            }
          }
          MachinimaDirector.notify();
        },
        onFrame: (t) => { MachinimaDirector.t = t; MachinimaDirector.sounds.play(sequence, t, session.phase === 'tail', range?.end); },
        onClip: (clip, by) => MachinimaDirector.runClip(clip, by),
        onEnd: async (aborted) => {
          const name = slug(sequence.name) + (aborted ? '-aborted' : '');
          MachinimaDirector.sounds.stop();
          // Stop stepping frames before the take ends: ending it puts the window's output size back.
          const frameTake = frames.recording ? frames.stop(name) : null;
          MachinimaDirector.endTake();
          if (MachinimaDirector.session === session) {
            MachinimaDirector.session = null;
            MachinimaDirector.state = 'idle';
            MachinimaDirector.mode = null;
            MachinimaDirector.countdown = 0;
          }
          let take: MachinimaTake | null = null;
          if (frameTake) take = await frameTake;
          else if (MachinimaDirector.recorder.recording) take = await MachinimaDirector.recorder.stop(name);
          if (take) MachinimaDirector.takes.push(take);
          MachinimaDirector.notify();
          resolve(take);
        },
      }, { countdown: options.countdown ?? opts.countdown, tail: opts.tail, startAt: range?.start, endAt: range?.end });
      MachinimaDirector.session = session;
      MachinimaDirector.hook();
      // Overlays show and sounds play from the first frame, so what they need comes first.
      const media = loadMedia(sequence);
      const start = () => { if (MachinimaDirector.session === session) session.start(); };
      if (!frameStep) { if (media) void media.then(start); else session.start(); return; }
      // Pick the codec for the output size before the countdown, so recording starts on "go" exactly.
      // Room for the whole take's sound, with a margin for the tail and the last frames.
      const audioSeconds = options.audio !== false ? session.duration - (range?.start ?? 0) + opts.tail + 2 : null;
      frames.prepare(opts.fps, audioSeconds).catch((error) => {
        MachinimaDirector.lastError = `${String((error as Error)?.message ?? error)}; recording in real time instead`;
        console.error(error);
        frameStep = false;
      }).then(() => media).then(start);
    });
  }

  /** Play the sequence now with no countdown or recording. */
  static preview(options: PreviewOptions = {}): Promise<void> {
    const sequence = MachinimaDirector.requireSequence();
    MachinimaDirector.stop();
    const opts = sequenceOptions(sequence);
    MachinimaDirector.healParty(sequence);
    MachinimaDirector.enterGraphics(sequence, options.graphics);
    MachinimaDirector.enterOutput(opts.resolution);
    MachinimaDirector.readyPicture();
    const range = sequenceRange(sequence);
    const from = options.from ?? range?.start;
    const endAt = range && (from ?? 0) < range.end ? range.end : undefined;
    return new Promise((resolve) => {
      const session: MachinimaSession = new MachinimaSession(sequence, {
        onGo: () => {
          MachinimaDirector.state = 'preview';
          MachinimaDirector.beginTake(options.hideHud ?? opts.hideHud, opts.speedBlur, opts.cursor);
          MachinimaDirector.notify();
        },
        onFrame: (t) => { MachinimaDirector.t = t; MachinimaDirector.sounds.play(sequence, t, session.phase === 'tail', endAt); },
        onClip: (clip, by) => MachinimaDirector.runClip(clip, by),
        onEnd: () => {
          MachinimaDirector.sounds.stop();
          MachinimaDirector.endTake();
          if (MachinimaDirector.session === session) {
            MachinimaDirector.session = null;
            MachinimaDirector.state = 'idle';
          }
          MachinimaDirector.notify();
          resolve();
        },
      }, { actors: options.actors !== false, startAt: from, endAt, tail: 0 });
      MachinimaDirector.session = session;
      MachinimaDirector.hook();
      const media = loadMedia(sequence);
      if (media) void media.then(() => { if (MachinimaDirector.session === session) session.start(); });
      else session.start();
    });
  }

  /** Hold the camera at a time in the sequence (the actors do nothing); `release()` hands the camera back. */
  static scrub(t: number, graphics?: GraphicsOverrides): void {
    const sequence = MachinimaDirector.requireSequence();
    if (MachinimaDirector.session) MachinimaDirector.stop();
    MachinimaDirector.hook();
    MachinimaDirector.enterGraphics(sequence, graphics);
    MachinimaDirector.enterOutput(sequenceOptions(sequence).resolution);
    MachinimaDirector.readyPicture();
    MachinimaDirector.state = 'scrub';
    MachinimaDirector.t = Math.max(0, Math.min(t, sequenceDuration(sequence)));
    MachinimaDirector.notify();
  }

  /** Does the sequence place the camera anywhere, so there is a view to hold. */
  static get canHold(): boolean {
    return !!cameraTrack(MachinimaDirector.sequence)?.shots.some((shot) => !isGameShot(shot) && shot.keys.length);
  }

  /**
   * Move the playhead. A sequence that places the camera holds it there, as
   * `scrub` does. One filmed by the game's own camera, or with no shots yet,
   * has nothing to hold, so only the time changes.
   */
  static seek(t: number): void {
    const sequence = MachinimaDirector.sequence;
    if (!sequence) return;
    if (MachinimaDirector.canHold) { MachinimaDirector.scrub(t); return; }
    MachinimaDirector.stop();
    // Until there are shots, clips may go anywhere.
    const end = shotRanges(sequence).length ? sequenceDuration(sequence) : Infinity;
    MachinimaDirector.t = Math.max(0, Math.min(t, end));
    MachinimaDirector.notify();
  }

  static release(): void {
    if (MachinimaDirector.state === 'scrub') {
      MachinimaDirector.state = 'idle';
      MachinimaDirector.restoreCamera();
      MachinimaDirector.leaveGraphics();
      MachinimaDirector.leaveOutput();
      MachinimaDirector.notify();
    }
  }

  /** Stop whatever is running (a recording in progress is kept as an aborted take). */
  static stop(): void {
    if (MachinimaDirector.session) {
      MachinimaDirector.session.abort();
      return;
    }
    MachinimaDirector.release();
  }

  static async download(take: MachinimaTake | number = MachinimaDirector.takes[MachinimaDirector.takes.length - 1]): Promise<void> {
    const found = typeof take === 'number' ? MachinimaDirector.takes.find((t) => t.id === take) : take;
    if (!found) throw new Error('Machinima: no such take');
    await saveTake(found);
  }

  static discardTake(id: number): void {
    const index = MachinimaDirector.takes.findIndex((t) => t.id === id);
    if (index < 0) return;
    URL.revokeObjectURL(MachinimaDirector.takes[index].url);
    if (MachinimaDirector.takes[index].audio) URL.revokeObjectURL(MachinimaDirector.takes[index].audio!.url);
    MachinimaDirector.takes.splice(index, 1);
    MachinimaDirector.notify();
  }

  // --- undo -----------------------------------------------------------------

  /** Remember the sequence as it is now, before an edit (merged with the last edit in the same group; for a `gesture`, however long ago). */
  static checkpoint(group?: string, gesture = false): void {
    const sequence = MachinimaDirector.sequence;
    if (!sequence) return;
    const now = Date.now();
    const last = MachinimaDirector.lastEdit;
    const merge = !!group && !!last && last.group === group && (gesture || now - last.at < UNDO_MERGE_MS);
    MachinimaDirector.lastEdit = group ? { group, at: now } : null;
    if (merge) return;
    MachinimaDirector.undoStack.push(JSON.stringify(sequence));
    if (MachinimaDirector.undoStack.length > UNDO_LIMIT) MachinimaDirector.undoStack.shift();
    MachinimaDirector.redoStack.length = 0;
  }

  /** Step the sequence back one edit. Nothing changes while a take or preview runs. */
  static undo(): boolean {
    return MachinimaDirector.stepHistory(MachinimaDirector.undoStack, MachinimaDirector.redoStack);
  }

  /** Put back the last edit undone. */
  static redo(): boolean {
    return MachinimaDirector.stepHistory(MachinimaDirector.redoStack, MachinimaDirector.undoStack);
  }

  private static stepHistory(from: string[], to: string[]): boolean {
    const state = MachinimaDirector.state;
    if (!MachinimaDirector.sequence || !from.length || (state !== 'idle' && state !== 'scrub')) return false;
    to.push(JSON.stringify(MachinimaDirector.sequence));
    MachinimaDirector.sequence = JSON.parse(from.pop()!) as MachinimaSequence;
    MachinimaDirector.lastEdit = null;
    MachinimaDirector.keepHold();
    MachinimaDirector.notify();
    return true;
  }

  /** After a sequence change while the camera is held: stay inside the sequence, or let go when there is no view left to hold. */
  private static keepHold(): void {
    const sequence = MachinimaDirector.sequence;
    if (MachinimaDirector.state !== 'scrub' || !sequence) return;
    if (MachinimaDirector.canHold) MachinimaDirector.t = Math.min(MachinimaDirector.t, sequenceDuration(sequence));
    else MachinimaDirector.release();
  }

  private static clearHistory(): void {
    MachinimaDirector.undoStack.length = 0;
    MachinimaDirector.redoStack.length = 0;
    MachinimaDirector.lastEdit = null;
  }

  /** The fly camera's base speed (world units a second); the mouse wheel changes it while flying. */
  static get flySpeed(): number {
    return FollowerCamera.navigateBaseSpeed;
  }

  static set flySpeed(speed: number) {
    if (Number.isFinite(speed)) FollowerCamera.navigateBaseSpeed = flySpeedAfterWheel(speed, 0);
  }

  // --- map ------------------------------------------------------------------

  private static floorCache: { area: unknown; faces: number; triangles: Float32Array } | null = null;

  /** The loaded area's walkable floor from above (see floorTriangles), kept until the area changes. */
  static planFloor(): Float32Array {
    const area = GameState.module?.area as { rooms?: any[] } | undefined;
    const rooms = area?.rooms ?? [];
    const cache = MachinimaDirector.floorCache;
    // Rooms and their walkmeshes load in over a few frames: build again when the face count changes.
    let faces = 0;
    for (const room of rooms) faces += room?.collisionManager?.walkmesh?.faces?.length ?? 0;
    if (cache && cache.area === area && cache.faces === faces) return cache.triangles;
    const triangles = floorTriangles(rooms);
    MachinimaDirector.floorCache = { area, faces, triangles };
    return triangles;
  }

  /** The height of the floor under a point, or undefined where there is none. */
  static floorUnder(x: number, y: number, z: number): number | undefined {
    return floorUnder((GameState.module?.area as { rooms?: any[] } | undefined)?.rooms, x, y, z);
  }

  private static readonly planPose: CameraPose = newPose();

  /** Horizontal view angle (radians) on the output screen for a key's vertical field of view. */
  static planFov(verticalDeg: number = DEFAULT_FOV): number {
    return horizontalFov(verticalDeg, MachinimaDirector.screenAspect());
  }

  /** Where the sequence puts the camera at time `t`, from above. */
  static planPlayhead(t: number = MachinimaDirector.t): PlanView | null {
    const sequence = MachinimaDirector.sequence;
    const pose = sequence && evaluateCamera(sequence, t, MachinimaDirector.resolveTag, MachinimaDirector.planPose);
    return pose && {
      x: pose.position.x, y: pose.position.y, z: pose.position.z,
      heading: headingOf(pose.quaternion),
      fov: horizontalFov(pose.fov, MachinimaDirector.screenAspect()),
    };
  }

  /** The echo of the room that the sequence's camera is in at `t`; null when it is in none, or the game films it. */
  static cameraEcho(t: number = MachinimaDirector.t): RoomEcho | null {
    const at = MachinimaDirector.planPlayhead(t);
    return at && echoAtPoint(at);
  }

  /** The camera the screen shows now (chase, fly or sequence), from above. */
  static planView(): PlanView | null {
    const camera = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!GameState.module?.area || !camera?.matrixWorld) return null;
    camera.updateMatrixWorld();
    const position = new Vector3();
    const quaternion = new Quaternion();
    camera.matrixWorld.decompose(position, quaternion, new Vector3());
    return {
      x: position.x, y: position.y, z: position.z,
      heading: headingOf(quaternion),
      fov: horizontalFov(camera.fov ?? DEFAULT_FOV, MachinimaDirector.screenAspect()),
    };
  }

  /** Where the party stands, the controlled character first. */
  static planParty(): Array<{ x: number; y: number; z: number; heading: number; leader: boolean }> {
    if (!GameState.module?.area) return [];
    const leader = GameState.PartyManager?.getCurrentPlayer?.();
    const party = (GameState.PartyManager as any)?.party as any[] | undefined;
    const members = [leader, ...(party ?? []).filter((m) => m && m !== leader)].filter(Boolean);
    return members.map((m: any) => ({
      x: m.position.x, y: m.position.y, z: m.position.z,
      // Creatures face along +y at rotation 0.
      heading: (m.rotation?.z ?? 0) + Math.PI / 2,
      leader: m === leader,
    }));
  }

  /** Who drives the camera now (see DirectorCameraMode). */
  static get cameraMode(): DirectorCameraMode {
    if (MachinimaDirector.state !== 'idle') return 'sequence';
    return (GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE ? 'fly' : 'player';
  }

  /**
   * Hand the camera to the player, the fly camera or the sequence.
   * Fly from a held sequence starts where the sequence camera was, so a key can be
   * nudged from its own view. Nothing changes while a take or preview runs.
   */
  static setCameraMode(mode: DirectorCameraMode, t: number = MachinimaDirector.t): boolean {
    const state = MachinimaDirector.state;
    if (state !== 'idle' && state !== 'scrub') return false;
    if (mode === 'sequence') {
      if (!MachinimaDirector.canHold) return false;
      if ((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE) FollowerCamera.endNavigate();
      MachinimaDirector.scrub(t);
      return true;
    }
    if (!MachinimaDirector.canDriveCamera()) return false;
    let pose: { pos: Vector3; quat: Quaternion } | undefined;
    if (state === 'scrub') {
      const camera = MachinimaDirector.camera;
      camera.updateMatrixWorld();
      pose = { pos: new Vector3(), quat: new Quaternion() };
      camera.matrixWorld.decompose(pose.pos, pose.quat, new Vector3());
      MachinimaDirector.release();
    }
    const flying = (GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE;
    if (mode === 'player') {
      if (flying) FollowerCamera.endNavigate();
      if (GameState.Mode === EngineMode.FREELOOK) EngineModeController.SetEngineMode(EngineMode.INGAME);
    } else {
      if (GameState.Mode === EngineMode.FREELOOK) EngineModeController.SetEngineMode(EngineMode.INGAME);
      if (!flying) FollowerCamera.beginNavigate(false);
      if (pose) FollowerCamera.placeNavigate(pose.pos, pose.quat);
    }
    MachinimaDirector.notify();
    return true;
  }

  /** Player and fly cameras only exist in the open world (not menus, dialogs or loads). */
  private static canDriveCamera(): boolean {
    return GameState.Mode === EngineMode.INGAME || GameState.Mode === EngineMode.FREELOOK;
  }

  static status(): DirectorStatus {
    const sequence = MachinimaDirector.sequence;
    return {
      state: MachinimaDirector.state,
      cameraMode: MachinimaDirector.cameraMode,
      canUndo: MachinimaDirector.undoStack.length > 0,
      canRedo: MachinimaDirector.redoStack.length > 0,
      sequenceName: sequence?.name ?? null,
      t: MachinimaDirector.t,
      duration: sequence ? sequenceDuration(sequence) : 0,
      countdown: MachinimaDirector.countdown,
      recording: MachinimaDirector.recorder.recording || MachinimaDirector.frameRecorder.recording,
      mode: MachinimaDirector.mode,
      takes: MachinimaDirector.takes.length,
      storeRevision: MachinimaDirector.storeRevision,
      lastError: MachinimaDirector.lastError,
    };
  }

  static onChange(listener: Listener): () => void {
    MachinimaDirector.listeners.add(listener);
    return () => MachinimaDirector.listeners.delete(listener);
  }

  // --- per frame ------------------------------------------------------------

  private static hook(): void {
    if (MachinimaDirector.hooked) return;
    MachinimaDirector.hooked = true;
    GameStateEvents.addEventListener('afterUpdate', MachinimaDirector.update);
    AreaPresentation.cameraOverride = MachinimaDirector.beforeAreaCull;
  }

  /** Runs every tick after the mode has placed its camera, before audio and the draw. */
  static update = (delta: number): void => {
    const real = Math.max(0, delta || 0);
    MachinimaDirector.keepWorldRunning();
    MachinimaDirector.session?.tick(real);
    if (MachinimaDirector.setsSpeed && MachinimaDirector.sequence) GameState.timeScale = speedAt(MachinimaDirector.sequence, MachinimaDirector.t);
    MachinimaDirector.updateClipAnims();
    if (MachinimaDirector.drivesCamera()) {
      if (MachinimaDirector.placedThisTick) {
        // The area culled against this camera already; keep it for the draw.
        GameState.currentCamera = MachinimaDirector.camera;
      } else {
        MachinimaDirector.applyCamera();
      }
    } else {
      // On to a shot the game films.
      if (MachinimaDirector.driving) MachinimaDirector.restoreCamera();
      // The area went first, before this transition began: keep what the old shot sees drawn too.
      if (!MachinimaDirector.second && MachinimaDirector.placeSecond()) MachinimaDirector.cullForCamera();
    }
    MachinimaDirector.rememberGameView();
    MachinimaDirector.placedThisTick = false;
    const state = MachinimaDirector.state;
    // Keep the panel's clock moving without re-rendering it every frame.
    if (state !== 'idle') {
      MachinimaDirector.notifyTimer += real;
      if (MachinimaDirector.notifyTimer >= 0.1) { MachinimaDirector.notifyTimer = 0; MachinimaDirector.notify(); }
    }
  };

  /**
   * A take runs with the world moving: an auto-pause (enemy or mine sighted,
   * a combat round ending) would freeze the cast mid-shot while the camera
   * carried on, and a pause left over from play would freeze it from the
   * start. Scrubbing holds the world still on purpose and is left alone.
   */
  private static keepWorldRunning(): void {
    const state = MachinimaDirector.state;
    if (state !== 'countdown' && state !== 'playing' && state !== 'preview') return;
    if (GameState.Mode === EngineMode.DIALOG && MachinimaDirector.sequence && sequenceOptions(MachinimaDirector.sequence).skipConversations) {
      GameState.CutsceneManager?.endConversation?.(true);
    }
    if (GameState.State !== EngineState.PAUSED) return;
    GameState.AutoPauseManager?.Unpause?.();
    if (GameState.State === EngineState.PAUSED) GameState.State = EngineState.RUNNING;
  }

  /** The director places the camera now (not in a shot the game films). */
  private static drivesCamera(): boolean {
    if (MachinimaDirector.peeking) return true;
    const state = MachinimaDirector.state;
    if (state !== 'playing' && state !== 'preview' && state !== 'scrub') return false;
    const shot = shotViews(MachinimaDirector.sequence, MachinimaDirector.t)?.main.range.shot;
    return !!shot && !isGameShot(shot) && shot.keys.length > 0;
  }

  /** The shot a transition shows under the one on screen now, if any. */
  private static shotUnder(): ShotView | undefined {
    const state = MachinimaDirector.state;
    if (MachinimaDirector.peeking) return undefined;
    if (state !== 'playing' && state !== 'preview' && state !== 'scrub') return undefined;
    return shotViews(MachinimaDirector.sequence, MachinimaDirector.t)?.under;
  }

  /**
   * Called by the area at the start of its frame, after the chase camera
   * moved and before room VIS, the room frustum cull and the object cull, so
   * doors and placeables are tested against the shot camera, not the hidden
   * chase camera behind the player.
   */
  private static readonly beforeAreaCull = (area: Area): void => {
    const under = MachinimaDirector.placeSecond();
    if (!MachinimaDirector.drivesCamera()) {
      if (area.showAllRooms !== under) area.showAllRooms = under;
      return;
    }
    if (MachinimaDirector.placeCamera()) {
      area.showAllRooms = true;
      MachinimaDirector.placedThisTick = true;
    }
  };

  /** When the area didn't run this tick (or for a scrub): place and cull here. */
  private static applyCamera(): void {
    const area = GameState.module?.area;
    if (!area || !MachinimaDirector.placeCamera()) return;
    MachinimaDirector.placeSecond();
    MachinimaDirector.cullForCamera();
  }

  /** Test every room and object against the cameras of this frame. */
  private static cullForCamera(): void {
    const area = GameState.module?.area;
    if (!area) return;
    area.showAllRooms = true;
    area.updateRoomVisibility(0);
    area.applyRoomRenderFrustumCull();
    area.syncObjectModelVisibility?.();
  }

  /** Put the director's camera at the sequence's pose for `t` and make it the current camera. */
  private static placeCamera(): boolean {
    const sequence = MachinimaDirector.sequence;
    const peeked = MachinimaDirector.peeking ? MachinimaDirector.peeked : null;
    if ((!sequence && !peeked) || !GameState.module?.area) return false;
    if (GameState.Mode !== EngineMode.INGAME && GameState.Mode !== EngineMode.FREELOOK) return false;
    const view = peeked ? { range: { shot: peeked }, into: 0 } : shotViews(sequence, MachinimaDirector.t)?.main;
    const camera = MachinimaDirector.camera;
    if (!view || !MachinimaDirector.poseCamera(camera, sequence ?? {}, view)) return false;

    GameState.currentCamera = camera;
    MachinimaDirector.driving = true;
    GameState.frustumMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    GameState.viewportFrustum.setFromProjectionMatrix(GameState.frustumMat4);
    GameState.currentCameraPosition.copy(camera.position);
    GameState.module?.area?.weather?.poseAroundCurrentCamera?.();
    return true;
  }

  /** Put a camera where a shot has it; false when the game films the shot. */
  private static poseCamera(camera: PerspectiveCamera, sequence: Pick<MachinimaSequence, 'interp' | 'near' | 'far'>, view: { range: Pick<ShotView['range'], 'shot'>; into: number }): boolean {
    const pose = evaluateShot(sequence, view.range.shot, view.into, MachinimaDirector.resolveTag, MachinimaDirector.pose);
    if (!pose) return false;
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    camera.fov = pose.fov;
    camera.near = sequence.near ?? 0.05;
    camera.far = sequence.far ?? 15000;
    const width = GameState.ResolutionManager?.getViewportWidth?.() || 16;
    const height = GameState.ResolutionManager?.getViewportHeight?.() || 9;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    return true;
  }

  private static readonly underCamera = new PerspectiveCamera();
  private static readonly underMatrix = new Matrix4();
  /** The camera of the shot under a transition now: one of ours, or the game's own. */
  private static second: PerspectiveCamera | null = null;

  /**
   * What the game's camera last showed in the shot it films now, and in the
   * one before. The game has one camera, so once a shot is over this is all
   * there is of it: the old shot of a transition holds still.
   */
  private static gameViews: Array<{ shot: string; camera: PerspectiveCamera }> = [];

  /** Runs once the game has placed its camera, so the last of these is what the last frame of the shot shows. */
  private static rememberGameView(): void {
    const state = MachinimaDirector.state;
    const shown = GameState.currentCamera as PerspectiveCamera | undefined;
    if ((state !== 'playing' && state !== 'preview') || !shown || shown === MachinimaDirector.camera) return;
    const shot = shotViews(MachinimaDirector.sequence, MachinimaDirector.t)?.main.range.shot;
    if (!shot || !isGameShot(shot)) return;
    const views = MachinimaDirector.gameViews;
    if (views[0]?.shot !== shot.id) {
      views.unshift({ shot: shot.id, camera: (views.length > 1 ? views.pop()!.camera : new PerspectiveCamera()) });
    }
    const { camera } = views[0];
    shown.updateMatrixWorld();
    shown.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
    camera.fov = shown.fov;
    camera.near = shown.near;
    camera.far = shown.far;
    camera.aspect = shown.aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  /** The camera of a shot the game films, under a transition into another. */
  private static gameCameraUnder(shot: string): PerspectiveCamera | null {
    const seen = MachinimaDirector.gameViews.find((view) => view.shot === shot);
    if (seen) return seen.camera;
    // Played from the middle of the transition, or scrubbed to it: the game's camera now will do, unless it films the new shot.
    return MachinimaDirector.drivesCamera() ? GameState.camera as PerspectiveCamera : null;
  }

  /** Place the camera of the shot under a transition, and keep what it sees drawn. Returns whether there is one. */
  private static placeSecond(): boolean {
    const sequence = MachinimaDirector.sequence;
    const under = sequence && GameState.module?.area ? MachinimaDirector.shotUnder() : undefined;
    let camera: PerspectiveCamera | null = null;
    if (sequence && under) {
      if (isGameShot(under.range.shot)) camera = MachinimaDirector.gameCameraUnder(under.range.id);
      else if (MachinimaDirector.poseCamera(MachinimaDirector.underCamera, sequence, under)) camera = MachinimaDirector.underCamera;
    }
    MachinimaDirector.second = camera;
    if (!camera) { ReflectionViews.second = null; return false; }
    const kept = ReflectionViews.second ??= { frustum: new Frustum(), position: new Vector3() };
    camera.updateMatrixWorld();
    kept.position.setFromMatrixPosition(camera.matrixWorld);
    kept.frustum.setFromProjectionMatrix(MachinimaDirector.underMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return true;
  }

  /** The transition the frame about to be drawn shows, or null. */
  static readonly transitionNow = (): ShotTransitionFrame | null => {
    const state = MachinimaDirector.state;
    const sequence = MachinimaDirector.sequence;
    if (!sequence || MachinimaDirector.peeking || (state !== 'playing' && state !== 'preview' && state !== 'scrub')) return null;
    const views = shotViews(sequence, MachinimaDirector.t);
    const transition = views?.transition;
    if (!views || !transition) return null;
    const under = views.under && MachinimaDirector.second;
    // Nothing is left of the old shot, or it cannot be filmed here (a menu): the picture on screen stays as it is.
    // One camera is enough to dip or go through a blur, though.
    const passes = (transition.type === 'blur' || transition.type === 'dip') && isGameShot(views.main.range.shot);
    if (views.under && !under && !passes) return null;
    return {
      key: `${views.main.range.id}|${sequence.name}`,
      kind: transition.type,
      progress: views.progress,
      travel: TRAVEL[transitionSide(transition)],
      color: transition.color ?? [0, 0, 0],
      reverse: !!transition.reverse,
      softness: transition.softness ?? TRANSITION_SOFTNESS,
      alone: !under,
      under: under ? {
        camera: under,
        focus: (view) => MachinimaDirector.focusOf(views.under!, view),
        still: MachinimaDirector.gameViews.some(({ camera }) => camera === under),
      } : undefined,
    };
  };

  private static restoreCamera(): void {
    // A cutscene that began meanwhile has its own camera on.
    if (GameState.currentCamera === MachinimaDirector.camera) GameState.currentCamera = GameState.camera;
    MachinimaDirector.driving = false;
    MachinimaDirector.placedThisTick = false;
    MachinimaDirector.second = null;
    ReflectionViews.second = null;
    const area = GameState.module?.area;
    if (area?.showAllRooms) {
      area.showAllRooms = false;
      GameLoop.updateViewportFrustum();
      area.updateRoomVisibility(0);
      area.applyRoomRenderFrustumCull();
      area.syncObjectModelVisibility?.();
    }
  }

  // --- filters --------------------------------------------------------------

  private static liveFilterOn = false;
  private static liveFocusOn = false;
  /** This take leaves the filter out (options.recordClean). */
  private static cleanTake = false;

  /** Show the filter at the playhead while nothing plays too, to set one up (the studio turns it on). */
  static get liveFilter(): boolean { return MachinimaDirector.liveFilterOn; }
  static set liveFilter(on: boolean) {
    MachinimaDirector.liveFilterOn = on;
    if (on) MachinimaDirector.readyPicture();
  }

  /** The same for the camera's focus. */
  static get liveFocus(): boolean { return MachinimaDirector.liveFocusOn; }
  static set liveFocus(on: boolean) {
    MachinimaDirector.liveFocusOn = on;
    if (on) GpuAreaView.depthOfField = MachinimaDirector.focusNow;
  }

  /**
   * The focus of the frame about to be drawn, seen from the camera that draws
   * it, or null when everything is sharp. Clean takes keep it: it is part of
   * the shot, and cannot be added to a video later.
   */
  static readonly focusNow = (view: { readonly elements: ArrayLike<number> }): DepthOfFieldState | null => {
    if (MachinimaDirector.state === 'idle' && !MachinimaDirector.liveFocusOn) return null;
    const shown = shotViews(MachinimaDirector.sequence, MachinimaDirector.t)?.main;
    return MachinimaDirector.focusOf(MachinimaDirector.peeking ? undefined : shown, view);
  };

  private static focusOf(shown: ShotView | undefined, view: { readonly elements: ArrayLike<number> }): DepthOfFieldState | null {
    const sequence = MachinimaDirector.sequence;
    if (!sequence) return null;
    const e = view.elements;
    const distanceTo = (tag: string) => {
      const p = MachinimaDirector.resolveTag(tag);
      // Along the view (a camera looks down its own -Z), as the depth is.
      return p && -((p.x - e[12]) * e[8] + (p.y - e[13]) * e[9] + (p.z - e[14]) * e[10]);
    };
    const look = shown ? shotFocus(sequence, shown.range.shot, shown.into, distanceTo) : focusLook(sequence.focus, distanceTo);
    return look.amount > 0 ? look : null;
  }

  /** The game's own screen effects, as a filter's `effect` can name them here. */
  static gameEffects(): GameEffect[] {
    return gameEffects(GameState.VideoEffectManager?.videoEffects ?? []);
  }

  /** Hand the renderer the filter, the focus and the overlays from now on, with the textures its effects draw with on their way. */
  private static readyPicture(): void {
    GpuAreaView.pictureFilter = MachinimaDirector.pictureNow;
    GpuAreaView.depthOfField = MachinimaDirector.focusNow;
    GpuAreaView.pictureLayers = MachinimaDirector.layersNow;
    GpuAreaView.shotTransition = MachinimaDirector.transitionNow;
    const sequence = MachinimaDirector.sequence;
    if (!sequence) return;
    const names: string[] = [];
    for (const id of filterEffects(sequence)) {
      const row = gameEffectRow(GameState.VideoEffectManager?.videoEffects ?? [], id);
      if (row?.enableScanNoise) names.push('filmnoisetex');
      if (row?.enableClairVoyance || row?.enableClairVoyanceFull) names.push('fx_clair01');
      if (row?.enableFury) names.push(`fx_fury0${row.furyLevel}`);
      if (!row && !findGameEffect(MachinimaDirector.gameEffects(), id)) console.warn(`Machinima: this game has no "${id}" screen effect`);
    }
    if (names.length) void GpuAreaView.instance?.preloadScreenTextures(names);
  }

  /**
   * Leave the filter out, or show it only to the right of `splitAt` (0 to 1
   * across the picture), to compare it with the picture before it. While
   * editing and in previews; a take never does.
   */
  static compare: 'before' | 'split' | null = null;
  static splitAt = 0.5;

  /** The filter the frame about to be drawn shows, or null for none. */
  static readonly pictureNow = (): PictureFilterState | null => {
    const sequence = MachinimaDirector.sequence;
    if (!sequence || MachinimaDirector.cleanTake) return null;
    const state = MachinimaDirector.state;
    if (state === 'idle' && !MachinimaDirector.liveFilterOn) return null;
    const compare = state === 'playing' || state === 'countdown' ? null : MachinimaDirector.compare;
    if (compare === 'before') return null;
    const look = filterAt(sequence, MachinimaDirector.t);
    if (isPlainLook(look)) return null;
    return {
      values: look.values,
      color: look.color,
      time: MachinimaDirector.t,
      videoEffect: look.effect ? gameEffectRow(GameState.VideoEffectManager?.videoEffects ?? [], look.effect) ?? null : null,
      speedBlur: look.effect === SPEED_BLUR_EFFECT,
      overbrighten: look.effect === OVERBRIGHTEN_EFFECT,
      effectAmount: look.effectAmount,
      luts: look.luts.flatMap(({ name, amount }) => { const lut = colorLut(name); return lut ? [{ lut, amount }] : []; }).slice(0, MAX_LUTS),
      ...(compare === 'split' ? { split: MachinimaDirector.splitAt } : {}),
    };
  };

  /** What is laid over the frame about to be drawn: the overlays at the playhead, while the sequence plays or is held. */
  static readonly layersNow = (screenAspect: number): PictureLayer[] => {
    const sequence = MachinimaDirector.sequence;
    const state = MachinimaDirector.state;
    if (!sequence || (state !== 'playing' && state !== 'preview' && state !== 'scrub')) return [];
    const layers = overlaysAt(sequence, MachinimaDirector.t, screenAspect);
    return state === 'scrub' && MachinimaDirector.safeMargins ? [...layers, { kind: 'guides' }] : layers;
  };

  /** Show lines to keep titles inside of while the camera is held; previews and takes never have them. */
  static safeMargins = false;

  /** Who plays each actor track in the take running now, by the track's id. */
  private static readonly bound = new Map<string, any>();

  /**
   * Look the actors up once, as the take starts. `tag#1` is found by counting,
   * so looked up later it could be someone else once an object has gone. One
   * who is not here yet (whom a script brings in) is looked up when needed.
   */
  private static bindActors(): void {
    MachinimaDirector.bound.clear();
    for (const track of MachinimaDirector.sequence?.tracks ?? []) {
      if (track.kind !== 'actor') continue;
      const object = MachinimaDirector.findObject(track.tag);
      if (object) MachinimaDirector.bound.set(track.id, object);
      else console.warn(`Machinima: nobody here to play "${track.name ?? track.tag}" (${track.tag})`);
    }
  }

  /** Who an actor track is, in the take running now or as things stand. */
  private static actorObject(track: ActorTrack): any {
    return MachinimaDirector.bound.get(track.id) ?? MachinimaDirector.findObject(track.tag);
  }

  private static beginTake(hideHud: boolean, speedBlur = false, cursor = false): void {
    stopListening();
    MachinimaDirector.bindActors();
    MachinimaDirector.saved = {
      timeScale: GameState.timeScale,
      hideHud: GpuAreaView.hideHud,
      suppressSpeedBlur: GpuAreaView.suppressSpeedBlur,
      hideCursor: GpuAreaView.hideCursor,
    };
    GpuAreaView.hideHud = hideHud;
    GpuAreaView.suppressSpeedBlur = !speedBlur;
    GpuAreaView.hideCursor = !cursor;
    MachinimaDirector.gameViews = [];
    MachinimaDirector.setsSpeed = changesSpeed(MachinimaDirector.sequence!);
  }

  private static endTake(): void {
    const saved = MachinimaDirector.saved;
    if (saved) {
      GameState.timeScale = saved.timeScale;
      GpuAreaView.hideHud = saved.hideHud;
      GpuAreaView.suppressSpeedBlur = saved.suppressSpeedBlur;
      GpuAreaView.hideCursor = saved.hideCursor;
    }
    MachinimaDirector.saved = null;
    MachinimaDirector.cleanTake = false;
    MachinimaDirector.bound.clear();
    MachinimaDirector.endClipAnims();
    MachinimaDirector.setsSpeed = false;
    MachinimaDirector.gameViews = [];
    MachinimaDirector.restoreCamera();
    MachinimaDirector.leaveGraphics();
    MachinimaDirector.leaveOutput();
  }

  /**
   * Render at the sequence's output size until `leaveOutput` (null leaves the window's size).
   * The GUI is laid out at that size too, as a fixed screen resolution, so the HUD and
   * menus keep their shape in the frames whatever shape the window is.
   */
  private static enterOutput(resolution: [number, number] | null | undefined): void {
    if (!resolution) { MachinimaDirector.leaveOutput(); return; }
    const manager = GameState.ResolutionManager;
    if (!MachinimaDirector.outputSaved) {
      MachinimaDirector.outputSaved = { size: GpuAreaView.outputSize, resolution: manager.screenResolution };
    }
    const [width, height] = resolution;
    GpuAreaView.setOutputSize({ width, height });
    manager.screenResolution = {
      label: `Machinima ${width} x ${height}`, width, height, ratio: width / height, isDynamicRes: false,
      getName() { return this.label; },
    };
    ViewportController.EventOnResize();
  }

  private static leaveOutput(): void {
    const saved = MachinimaDirector.outputSaved;
    if (!saved) return;
    MachinimaDirector.outputSaved = null;
    GpuAreaView.setOutputSize(saved.size);
    GameState.ResolutionManager.screenResolution = saved.resolution;
    ViewportController.EventOnResize();
  }

  /**
   * Switch on the take's graphics settings: `override` (an A/B pass) or else
   * the sequence's. `leaveGraphics` puts the player's back.
   */
  private static enterGraphics(sequence: MachinimaSequence, override?: GraphicsOverrides): void {
    const ini = GameState.iniConfig;
    const graphics = override ?? sequence.graphics;
    if (!ini || !graphics) return;
    // A different pass replaces the one already applied, from the player's settings.
    if (MachinimaDirector.graphicsSnapshot) {
      if (MachinimaDirector.graphicsApplied === graphics) return;
      MachinimaDirector.leaveGraphics();
    }
    MachinimaDirector.graphicsSnapshot = applyGraphics(ini, graphics);
    MachinimaDirector.graphicsApplied = graphics;
  }

  private static leaveGraphics(): void {
    const snapshot = MachinimaDirector.graphicsSnapshot;
    MachinimaDirector.graphicsSnapshot = null;
    MachinimaDirector.graphicsApplied = null;
    if (snapshot && GameState.iniConfig) restoreGraphics(GameState.iniConfig, snapshot);
  }

  /**
   * An animation a clip started ends with its action: one cycle, or the clip's
   * length. A looping one would otherwise go on playing, so put the object back
   * to standing (or its combat stance) once the action is gone.
   */
  private static updateClipAnims(): void {
    const list = MachinimaDirector.clipAnims;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.object?.actionQueue?.includes?.(entry.action)) continue;
      list.splice(i, 1);
      stopClipAnim(entry.object, entry.anim);
    }
  }

  /** Stop animations that clips started (on one object, or all of them), now. */
  static endClipAnims(object?: any): void {
    const list = MachinimaDirector.clipAnims;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (object && entry.object !== object) continue;
      list.splice(i, 1);
      if (entry.object?.actionQueue?.includes?.(entry.action)) entry.object.actionQueue.clearAction?.(entry.action);
      stopClipAnim(entry.object, entry.anim);
    }
  }

  // --- clips ----------------------------------------------------------------

  /**
   * Have an actor do something now. `track` is the track it is on, looked up
   * when left out. An overlay or effect comes from the time alone, so with
   * nothing playing the playhead goes to where it shows in full.
   */
  static runClip(clip: Clip, track?: ActorTrack): void {
    if (isSpan(clip)) {
      if (!MachinimaDirector.session) MachinimaDirector.seek(clip.t + Math.min(clipInSeconds(clip), clip.length / 2));
      return;
    }
    track ??= MachinimaDirector.sequence?.tracks.find((t): t is ActorTrack => t.kind === 'actor' && t.clips.includes(clip as ActorClip));
    if (!track) return;
    const actor = MachinimaDirector.actorObject(track);
    const missing = (who: string = track!.tag) => console.warn(`Machinima: ${clip.type} at ${clip.t}s found no object "${who}"`);
    if (!actor) return missing();
    try {
      switch (clip.type) {
        case 'walkTo': {
          if (typeof actor.actionQueue?.add !== 'function') return missing();
          const action = new GameState.ActionFactory.ActionMoveToPoint();
          action.setParameter(0, ActionParameterType.FLOAT, clip.pos[0]);
          action.setParameter(1, ActionParameterType.FLOAT, clip.pos[1]);
          action.setParameter(2, ActionParameterType.FLOAT, clip.pos[2]);
          action.setParameter(3, ActionParameterType.DWORD, GameState.module.area.id);
          action.setParameter(4, ActionParameterType.DWORD, 0);
          action.setParameter(5, ActionParameterType.INT, clip.run ? 1 : 0);
          action.setParameter(6, ActionParameterType.FLOAT, 0.25);
          action.setParameter(7, ActionParameterType.INT, 0);
          action.setParameter(8, ActionParameterType.FLOAT, 30.0);
          actor.actionQueue.add(action);
          return;
        }
        case 'move': {
          actor.clearAllActions?.(true);
          actor.setPosition(clip.pos[0], clip.pos[1], clip.pos[2]);
          if (clip.facing !== undefined) actor.setFacing(clip.facing, true);
          return;
        }
        case 'anim': {
          if (typeof actor.actionQueue?.addFront !== 'function') return missing();
          const anim = resolveScriptAnimationConstant(clip.anim);
          // A new animation on the same object takes over from one that is still running.
          MachinimaDirector.endClipAnims(actor);
          const action = new GameState.ActionFactory.ActionPlayAnimation();
          action.setParameter(0, ActionParameterType.INT, anim);
          action.setParameter(1, ActionParameterType.FLOAT, clip.speed ?? 1);
          action.setParameter(2, ActionParameterType.FLOAT, clip.length ?? 0);
          actor.actionQueue.addFront(action);
          // A looping animation keeps playing after its action ends; watch it so it can stop.
          MachinimaDirector.clipAnims.push({ object: actor, action, anim });
          MachinimaDirector.hook();
          return;
        }
        case 'flourish': {
          if (typeof actor.playDrawAnimation !== 'function') return missing();
          actor.playDrawAnimation();
          // The draw starts the combat stance timer; holding it keeps the blade lit.
          if (clip.length !== undefined) actor.combatStateTimer = Math.max(actor.combatStateTimer ?? 0, clip.length * 1000);
          return;
        }
        case 'face': {
          let facing = clip.facing;
          if (clip.toward !== undefined) {
            const target = typeof clip.toward === 'string' ? MachinimaDirector.findObject(clip.toward)?.position : new Vector3(...clip.toward);
            if (target) facing = Math.atan2(actor.position.y - target.y, actor.position.x - target.x) + Math.PI / 2;
          }
          if (facing !== undefined) actor.setFacing(facing, !!clip.instant);
          return;
        }
        case 'script': {
          const instance = GameState.NWScript?.Load?.(clip.script);
          if (!instance) { console.warn('Machinima: no script', clip.script); return; }
          instance.run(actor, 0);
          return;
        }
        case 'cast': {
          if (typeof actor.actionQueue?.add !== 'function') return missing();
          const target = typeof clip.target === 'string' ? MachinimaDirector.findObject(clip.target) : undefined;
          if (typeof clip.target === 'string' && !target) return missing(clip.target);
          const point = target?.position ?? new Vector3(...(clip.target as Vec3Tuple));
          const action = new GameState.ActionFactory.ActionCastSpell();
          action.setParameter(0, ActionParameterType.INT, clip.spell);
          // Class index -1 with the cheat flag: any creature can use any power, for free.
          action.setParameter(1, ActionParameterType.INT, -1);
          action.setParameter(2, ActionParameterType.INT, 0);
          action.setParameter(3, ActionParameterType.INT, 0);
          action.setParameter(4, ActionParameterType.INT, 1);
          action.setParameter(5, ActionParameterType.DWORD, target ? target.id : GameObjectConstant.OBJECT_INVALID);
          action.setParameter(6, ActionParameterType.FLOAT, point.x);
          action.setParameter(7, ActionParameterType.FLOAT, point.y);
          action.setParameter(8, ActionParameterType.FLOAT, point.z);
          action.setParameter(9, ActionParameterType.INT, clip.instant ? 0x40000000 : 0);
          action.setParameter(10, ActionParameterType.INT, -1);
          action.setParameter(11, ActionParameterType.INT, -1);
          action.setParameter(12, ActionParameterType.INT, 0);
          actor.clearAllActions?.(true);
          actor.actionQueue.add(action);
          return;
        }
        case 'attack': {
          const target = MachinimaDirector.findObject(clip.target);
          if (!target || typeof actor.attackCreature !== 'function') return missing(target ? undefined : clip.target);
          actor.clearAllActions?.(true);
          actor.attackCreature(target);
          return;
        }
        case 'use': {
          const target = MachinimaDirector.findObject(clip.target);
          if (!target || typeof actor.actionQueue?.add !== 'function') return missing(target ? undefined : clip.target);
          const door = typeof target.openDoor === 'function';
          const action = door ? new GameState.ActionFactory.ActionOpenDoor() : new GameState.ActionFactory.ActionUseObject();
          action.setParameter(0, ActionParameterType.DWORD, target.id);
          if (door) action.setParameter(1, ActionParameterType.INT, 0);
          actor.actionQueue.add(action);
          return;
        }
        case 'useItem': {
          const target = clip.target ? MachinimaDirector.findObject(clip.target) : actor;
          if (!target || typeof actor.actionQueue?.add !== 'function') return missing(target ? undefined : clip.target);
          const item = findCarriedItem(actor, clip.item);
          if (!canUseItem(item)) { console.warn(`Machinima: ${track.tag} ${item ? 'cannot use' : 'does not carry'} "${clip.item}"`); return; }
          item.useItemOnObject(actor, target, { isUserAction: true });
          return;
        }
        case 'conversation': {
          const listener = clip.listener ? MachinimaDirector.findObject(clip.listener) : GameState.PartyManager?.getCurrentPlayer?.();
          const dialog = resolveBeginConversationDialog(clip.dialog ?? '', undefined, actor);
          if (!dialog) { console.warn('Machinima: no conversation', clip.dialog ?? `on ${track.tag}`); return; }
          GameState.CutsceneManager.startConversation(dialog, actor, listener);
          return;
        }
      }
    } catch (error) {
      console.warn('Machinima: clip failed', clip, error);
    }
  }

  // --- helpers --------------------------------------------------------------

  /** The items that whoever plays a track carries and can use. */
  static actorItems(track: ActorTrack): CarriedItem[] {
    return usableItems(MachinimaDirector.actorObject(track));
  }

  /**
   * How many seconds an animation takes on whoever plays the track: one pass
   * of it, or undefined when they are not in this area or have no such animation.
   */
  static animSeconds(clip: Pick<AnimClip, 'anim' | 'speed'>, track: ActorTrack): number | undefined {
    const length = MachinimaDirector.actorObject(track)?.getAnimationLength?.(resolveScriptAnimationConstant(clip.anim));
    return length > 0 ? length / (Math.abs(clip.speed ?? 1) || 1) : undefined;
  }

  /** How many seconds a clip lasts, or undefined for one that takes as long as it takes. */
  static clipSeconds(clip: Clip, track: { kind: string }): number | undefined {
    return clipLength(clip) ?? (clip.type === 'anim' ? MachinimaDirector.animSeconds(clip, track as ActorTrack) : undefined);
  }

  /** `pc` (or `player`) is the character under control, `@name` a named actor; anything else is a tag. */
  static findObject(tag: string): any {
    if (isActorRef(tag)) {
      const actor = findActor(MachinimaDirector.sequence, tag);
      // An actor's own tag is never another `@name` (the validator says so), so this goes one step.
      return actor && !isActorRef(actor.tag) ? MachinimaDirector.actorObject(actor) : undefined;
    }
    const key = (tag ?? '').trim().toLowerCase();
    if (key === 'pc' || key === 'player' || key === '') return GameState.PartyManager?.getCurrentPlayer();
    // "party1", "party2": the companions in the party, whoever they are in this
    // save, so a shot can move them out of frame.
    const member = /^party(\d)$/.exec(key);
    if (member) {
      const pc = GameState.PartyManager?.getCurrentPlayer();
      const others = (GameState.PartyManager?.party ?? []).filter((c: any) => c && c !== pc);
      return others[Number(member[1]) - 1];
    }
    // "tag#n" picks the nth object (from 0) that shares a tag, e.g. the second
    // of a pair of patrolling guards.
    const ordinal = /^(.+)#(\d+)$/.exec(tag.trim());
    if (ordinal) return GameState.GameObjectManager?.GetObjectByTag?.(ordinal[1], Number(ordinal[2]));
    return GameState.GameObjectManager?.GetObjectByTag?.(tag);
  }

  private static readonly tagPoint = new Vector3();
  static resolveTag = (tag: string): Vector3 | undefined => {
    const object = MachinimaDirector.findObject(tag);
    const position = object?.position;
    if (!position) return undefined;
    return MachinimaDirector.tagPoint.set(position.x, position.y, position.z + TAG_AIM_HEIGHT);
  };

  private static screenAspect(): number {
    const output = GpuAreaView.outputSize;
    if (output) return output.width / output.height;
    const width = GameState.ResolutionManager?.getViewportWidth?.() || 16;
    const height = GameState.ResolutionManager?.getViewportHeight?.() || 9;
    return width / height;
  }

  private static requireSequence(): MachinimaSequence {
    const sequence = MachinimaDirector.sequence;
    if (!sequence) throw new Error('Machinima: load or create a sequence first');
    const { sequence: valid, errors } = validateSequence(sequence);
    if (!valid) throw new Error(`Machinima sequence is not valid:\n- ${errors.join('\n- ')}`);
    MachinimaDirector.sequence = valid;
    return valid;
  }

  /** A short countdown beep; the last one (go) is higher and longer. */
  private static beep(go: boolean): void {
    try {
      const Ctx = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx: AudioContext = MachinimaDirector.beepCtx ??= new Ctx();
      void ctx.resume?.();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = go ? 1320 : 880;
      const length = go ? 0.45 : 0.15;
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.3, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + length + 0.02);
    } catch { /* no audio: the countdown still shows */ }
  }

  private static notify(): void {
    const status = MachinimaDirector.status();
    for (const listener of MachinimaDirector.listeners) {
      try { listener(status); } catch (error) { console.warn('Machinima listener failed', error); }
    }
  }
}

/** Two key times closer than this are the same time (times are kept to the millisecond). */
const KEY_TIME_EPSILON = 0.0005;

/** What a camera sees, as a key. */
function viewOf(camera: PerspectiveCamera): New<CameraKey> {
  camera.updateMatrixWorld();
  const pos = new Vector3();
  const quat = new Quaternion();
  camera.matrixWorld.decompose(pos, quat, new Vector3());
  return {
    t: 0,
    pos: [round(pos.x), round(pos.y), round(pos.z)],
    look: { quat: [round(quat.x, 5), round(quat.y, 5), round(quat.z, 5), round(quat.w, 5)] },
    fov: round(camera.fov ?? DEFAULT_FOV, 2),
  };
}

function takeView(key: CameraKey, view: New<CameraKey>): void {
  key.pos = view.pos;
  key.look = view.look;
  key.fov = view.fov;
}

function round(n: number, digits = 3): number {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
}

/** Load what a sequence shows and plays, or null when it is all there. */
function loadMedia(sequence: MachinimaSequence): Promise<void> | null {
  const waiting = [loadOverlays(sequence), loadSounds(sequence), loadLuts(sequence)].filter((loading) => !!loading);
  return waiting.length ? Promise.all(waiting).then((): void => { /* loaded */ }) : null;
}

function slug(name: string): string {
  return (name || 'take').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'take';
}

/** Where an object stands and which way it faces (rotation.z). */
function spotOfObject(object: any): { pos: Vec3Tuple; facing: number } | null {
  if (!object?.position) return null;
  return {
    pos: [round(object.position.x), round(object.position.y), round(object.position.z)],
    facing: round(object.rotation?.z ?? 0, 5),
  };
}

/** An object's display name, or '' when it has none (a name can be a localized string object). */
function objectName(object: any): string {
  try {
    const name = object?.getName?.();
    const text = typeof name === 'string' ? name : name?.getValue?.() ?? name?.toString?.();
    return typeof text === 'string' && text !== '[object Object]' ? text.trim() : '';
  } catch {
    return '';
  }
}

/** Put an object back to standing if it is still in an animation a clip started. */
function stopClipAnim(object: any, anim: number): void {
  if (!object) return;
  if (object.overlayAnimationState?.animationIndex === anim) object.stopOverlayAnimation?.();
  if (object.animationState?.index === anim && typeof object.setAnimationState === 'function') {
    object.setAnimationState(object.combatData?.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE);
  }
}

/** Resolve true once `ready()` holds, or false after `seconds`. */
function waitFor(ready: () => boolean, seconds: number): Promise<boolean> {
  return new Promise((resolve) => {
    const until = performance.now() + seconds * 1000;
    const check = (): void => {
      if (ready()) resolve(true);
      else if (performance.now() >= until) resolve(false);
      else setTimeout(check, 100);
    };
    check();
  });
}
