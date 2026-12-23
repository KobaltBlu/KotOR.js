import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Quaternion, Vector3 } from "@math";
import { PerspectiveCamera } from "@gpu/scene/Camera";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { ClientCameraMode } from "@engine/enums/engine/ClientCameraMode";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { flySpeedAfterWheel } from "@engine/render/FlyCamera";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { resolveScriptAnimationConstant } from "@engine/module/animation/resolveScriptAnimationConstant";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import {
  DEFAULT_FOV, newTrack, trackDuration, trackOptions, validateTrack,
  type AnimCue, type CameraKey, type MachinimaCue, type MachinimaCueType, type MachinimaTrack, type MarkEquipment, type Vec3Tuple,
} from "@engine/machinima/MachinimaTrack";
import { defaultCue } from "@engine/machinima/cueEdit";
import { actorKey } from "@engine/machinima/cueLanes";
import { cueLength, setCueLength } from "@engine/machinima/cueLength";
import { focusAt } from "@engine/machinima/focus";
import { filterAt, filterEffects, isPlainLook } from "@engine/machinima/filters";
import { findGameEffect, gameEffectRow, gameEffects, OVERBRIGHTEN_EFFECT, SPEED_BLUR_EFFECT, type GameEffect } from "@engine/machinima/gameEffects";
import type { DepthOfFieldState } from "@engine/render/gpu/GpuDepthOfField";
import type { PictureFilterState } from "@engine/render/gpu/GpuPictureFilter";
import { findActor, isActorRef, isCueMuted } from "@engine/machinima/trackActors";
import { resolveBeginConversationDialog } from "@engine/actions/dialogStart";
import { evaluateCamera, type CameraPose, type LookOverride } from "@engine/machinima/trackEval";
import { addShot, fitShots, isKeyShown, keyViewTime, shotAt, shotRanges } from "@engine/machinima/trackShots";
import { trackRange } from "@engine/machinima/trackRange";
import { floorTriangles, headingOf, horizontalFov, type PlanView } from "@engine/machinima/pathPlan";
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
 * Machinima: scripted camera tracks played over the live game, with a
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
  /** Seconds of countdown; default from the track (5). */
  countdown?: number;
  /** Put the controlled character on the track's mark first. Default true when the track has one. */
  placeOnMark?: boolean;
  /** Record game audio too. Default true. A frame-by-frame take renders it in step with the frames, as a WAV beside the video. */
  audio?: boolean;
  /** Graphics for this take instead of the track's, e.g. ORIGINAL_GRAPHICS for a before/after A pass. */
  graphics?: GraphicsOverrides;
  /** Record frame by frame (see MachinimaOptions.frameStep) instead of the track's setting. */
  frameStep?: boolean;
  /** Output size for this take instead of the track's; null for the window's own. */
  resolution?: [number, number] | null;
}

export interface PreviewOptions {
  /** Start from this time (default: the track's in point, else its start). It stops at the out point when that is still ahead. */
  from?: number;
  /** Run the cues (creature moves, fades, slow motion...). Default true. */
  cues?: boolean;
  hideHud?: boolean;
  /** Graphics for this preview instead of the track's. */
  graphics?: GraphicsOverrides;
}

/**
 * Who drives the camera while editing: the game's own chase camera, the fly
 * camera, or the track (held at a time, previewing or recording).
 */
export type DirectorCameraMode = 'player' | 'fly' | 'track';

export interface DirectorStatus {
  state: DirectorState;
  cameraMode: DirectorCameraMode;
  /** Track edits that undo() / redo() can step through. */
  canUndo: boolean;
  canRedo: boolean;
  trackName: string | null;
  t: number;
  duration: number;
  countdown: number;
  recording: boolean;
  mode: CaptureMode | null;
  takes: number;
  /** Goes up each time the saved-track store changes. */
  storeRevision: number;
  lastError: string | null;
}

const STORE_KEY = 'machinima_tracks';
/** Tags aim this far above an object's origin (about chest height); key and cue offsets add to it. */
export const TAG_AIM_HEIGHT = 1.5;

type Listener = (status: DirectorStatus) => void;

/** Edits kept for undo; older ones drop off. */
const UNDO_LIMIT = 100;
/** Edits in the same group this close together (a drag, a slider) undo as one. */
const UNDO_MERGE_MS = 600;

interface Ramp { from: number; to: number; time: number; length: number }

export class MachinimaDirector {
  static readonly camera = (() => {
    const camera = new PerspectiveCamera(DEFAULT_FOV, 16 / 9, 0.05, 15000);
    camera.up = new Vector3(0, 0, 1);
    return camera;
  })();

  static track: MachinimaTrack | null = null;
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
  private static readonly listeners = new Set<Listener>();
  private static hooked = false;
  private static readonly pose: CameraPose = { position: new Vector3(), quaternion: new Quaternion(), fov: DEFAULT_FOV, segment: 0 };
  private static lookOverride: { tag: string; offset: Vector3; weight: Ramp } | null = null;
  private static readonly override: LookOverride = { point: new Vector3(), weight: 0 };
  private static timeScaleRamp: Ramp | null = null;
  private static letterboxRamp: (Ramp & { clearAtEnd: boolean }) | null = null;
  private static saved: { timeScale: number; hideHud: boolean; letterbox: number | null; suppressSpeedBlur: boolean; hideCursor: boolean } | null = null;
  /** The output size, and the screen resolution the GUI was laid out for, before a take changed them. */
  private static outputSaved: { size: { width: number; height: number } | null; resolution: IScreenResolution } | null = null;
  /** The area placed the camera (and culled for it) this tick. */
  private static placedThisTick = false;
  private static fadedOut = false;
  private static graphicsSnapshot: GraphicsSnapshot | null = null;
  private static graphicsApplied: GraphicsOverrides | null = null;
  private static beepCtx: AudioContext | null = null;
  private static notifyTimer = 0;
  /** Track snapshots (JSON) before each edit, and the ones undone since. */
  private static readonly undoStack: string[] = [];
  private static readonly redoStack: string[] = [];
  private static lastEdit: { group: string; at: number } | null = null;
  private static savedAs: string | null = null;
  /** Animations started by cues, until their action ends (see updateCueAnims). */
  private static readonly cueAnims: Array<{ object: any; action: any; anim: number }> = [];

  // --- tracks ---------------------------------------------------------------

  /** Load a track to play (validated; throws with every problem listed). */
  static load(track: MachinimaTrack | string): MachinimaTrack {
    const input = typeof track === 'string' ? JSON.parse(track) : track;
    const { track: valid, errors } = validateTrack(input);
    if (!valid) throw new Error(`Machinima track is not valid:\n- ${errors.join('\n- ')}`);
    MachinimaDirector.stop();
    MachinimaDirector.track = valid;
    MachinimaDirector.savedAs = null;
    MachinimaDirector.t = 0;
    MachinimaDirector.clearHistory();
    MachinimaDirector.notify();
    return valid;
  }

  /** Start a new, empty track (add shots with addShotFromView). */
  static create(name = 'Untitled'): MachinimaTrack {
    MachinimaDirector.stop();
    const track = newTrack(name);
    track.module = GameState.module?.filename;
    MachinimaDirector.track = track;
    MachinimaDirector.savedAs = null;
    MachinimaDirector.t = 0;
    MachinimaDirector.clearHistory();
    MachinimaDirector.notify();
    return track;
  }

  /**
   * Change the loaded track in place (for the panel's editors); it is
   * validated when played or saved. Edits sharing a `group` within a moment
   * of each other (typing, a slider) undo as one step, and those of one
   * `gesture` (a drag, with a group of its own) however long it takes.
   */
  static edit(mutate: (track: MachinimaTrack) => void, group?: string, gesture = false): void {
    if (!MachinimaDirector.track) MachinimaDirector.create();
    MachinimaDirector.checkpoint(group, gesture);
    mutate(MachinimaDirector.track!);
    fitShots(MachinimaDirector.track!);
    MachinimaDirector.keepHoldOnTrack();
    MachinimaDirector.notify();
  }

  /** A key with what the screen shows now (the chase, fly or scripted camera), not on the track yet. */
  private static viewKey(t = 0): CameraKey {
    const camera = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!camera) throw new Error('Machinima: no camera yet');
    camera.updateMatrixWorld();
    const pos = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const quat = new Quaternion();
    camera.matrixWorld.decompose(new Vector3(), quat, new Vector3());
    return {
      t: round(t),
      pos: [round(pos.x), round(pos.y), round(pos.z)],
      look: { quat: [round(quat.x, 5), round(quat.y, 5), round(quat.z, 5), round(quat.w, 5)] },
      fov: round(camera.fov ?? DEFAULT_FOV, 2),
    };
  }

  /** The loaded track, about to be edited (a new one when there is none). */
  private static trackToEdit(): MachinimaTrack {
    if (!MachinimaDirector.track) MachinimaDirector.create();
    MachinimaDirector.checkpoint();
    return MachinimaDirector.track!;
  }

  /**
   * Add a key from the view at time `t` (default: after the last key + 2 s),
   * in the shot there. The last shot grows to reach a key past its end.
   */
  static keyFromView(t?: number, ease?: CameraKey['ease']): CameraKey {
    const key = MachinimaDirector.viewKey(t);
    if (ease) key.ease = ease;
    const track = MachinimaDirector.trackToEdit();
    const keys = track.cameraKeys;
    if (t === undefined && !keys.length) addShot(track, key);
    else {
      if (t === undefined) key.t = round(keys[keys.length - 1].t + 2);
      keys.push(key);
      fitShots(track);
    }
    MachinimaDirector.notify();
    return key;
  }

  /**
   * Add a shot that holds the view, after shot `after` (default the last),
   * and move the playhead to its start. Returns its index.
   */
  static addShotFromView(after?: number, length?: number): number {
    const key = MachinimaDirector.viewKey();
    const index = addShot(MachinimaDirector.trackToEdit(), key, after, length);
    MachinimaDirector.t = key.t;
    MachinimaDirector.notify();
    return index;
  }

  /**
   * Add a key from the view at the playhead (or `time`), and move the
   * playhead to it. A track with no shots gets its first one. On the last key
   * of a shot the new key goes at the shot's end, so two keys in a row make a
   * move that fills it; on any other key it replaces that key's view, keeping
   * its easing and roll.
   */
  static addKeyAtPlayhead(time: number = MachinimaDirector.t): { key: CameraKey; replaced: boolean } {
    const fresh = MachinimaDirector.viewKey(Math.max(0, time));
    const track = MachinimaDirector.trackToEdit();
    const keys = track.cameraKeys;
    let key = fresh;
    let replaced = false;
    // By the exact time: held just before a cut, the playhead is still in the shot before it.
    const shot = shotAt(shotRanges(track), time);
    if (!shot) addShot(track, fresh);
    else {
      const shown = keys.slice(shot.first, shot.last + 1).filter((k) => isKeyShown(shot, k));
      const on = shown.find((k) => Math.abs(k.t - fresh.t) < KEY_TIME_EPSILON);
      if (on && (on !== shown[shown.length - 1] || shot.end - on.t < KEY_TIME_EPSILON)) {
        takeView(on, fresh);
        key = on;
        replaced = true;
      } else {
        if (on) fresh.t = shot.end;
        if (fresh.t <= shot.end) fresh.shot = shot.index;
        keys.push(fresh);
        fitShots(track);
      }
    }
    MachinimaDirector.t = keyViewTime(track, keys.indexOf(key));
    MachinimaDirector.notify();
    return { key, replaced };
  }

  /** Give key `index` the position, aim and lens of the view; its time, easing and roll stay. */
  static updateKeyFromView(index: number): CameraKey {
    const fresh = MachinimaDirector.viewKey();
    const key = MachinimaDirector.trackToEdit().cameraKeys[index];
    if (!key) throw new Error('Machinima: no such key');
    takeView(key, fresh);
    MachinimaDirector.notify();
    return key;
  }

  /** Remember where the controlled character stands (and the chase camera looks) as the start mark. */
  static setMarkFromPlayer(): void {
    const pc = GameState.PartyManager?.getCurrentPlayer();
    if (!pc) throw new Error('Machinima: no player character');
    if (!MachinimaDirector.track) MachinimaDirector.create();
    MachinimaDirector.checkpoint();
    MachinimaDirector.track!.mark = {
      pos: [round(pc.position.x), round(pc.position.y), round(pc.position.z)],
      facing: round(pc.rotation.z, 5),
      cameraFacing: round(FollowerCamera.facing, 5),
    };
    MachinimaDirector.notify();
  }

  /**
   * Add a cue of a type at `t` (default: the playhead), set up for the object
   * `tag` (default: the controlled character) where it stands. Returns its
   * index in the sorted cues.
   */
  static addCue(type: MachinimaCueType, t: number = MachinimaDirector.t, tag = 'pc'): number {
    if (!MachinimaDirector.track) MachinimaDirector.create();
    MachinimaDirector.checkpoint();
    const cue = defaultCue(type, t, MachinimaDirector.spotOf(tag) ?? {});
    if ('tag' in cue) cue.tag = tag;
    const cues = (MachinimaDirector.track!.cues ??= []);
    // After any cue at the same time, so cues added in a row run in that order.
    let index = cues.findIndex((c) => c.t > cue.t);
    if (index < 0) index = cues.length;
    cues.splice(index, 0, cue);
    MachinimaDirector.notify();
    return index;
  }

  /** Where the controlled character stands and which way it faces (rotation.z), or null with no character. */
  static playerSpot(): { pos: Vec3Tuple; facing: number } | null {
    return spotOfObject(GameState.PartyManager?.getCurrentPlayer?.());
  }

  /** Where the object a cue would name with `tag` stands, or null when it is not here. */
  static spotOf(tag: string): { pos: Vec3Tuple; facing: number } | null {
    return actorKey(tag) === 'pc' ? MachinimaDirector.playerSpot() : spotOfObject(MachinimaDirector.findObject(tag));
  }

  /**
   * Tags a cue can name in this area: the controlled character and party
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
    const mark = MachinimaDirector.track?.mark;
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
   * Bring the party to full health for a take (unless the track asks for
   * `health: 'asIs'`), so no one plays the injured stance or limp on camera.
   */
  static healParty(track: MachinimaTrack | null = MachinimaDirector.track): void {
    if (!track || track.health === 'asIs') return;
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
        await creature.equipItem(slot, item);
      } catch (error) {
        console.warn(`Machinima: could not put "${resref}" in the ${hand}`, error);
      }
    }
  }

  // --- presets and locations ------------------------------------------------

  /** The built-in tracks (camera moves made to show off the renderer), for the current game. */
  static presets(): MachinimaTrack[] {
    return MachinimaDirector.presetCatalog().map((p) => p.track);
  }

  /** The current game's presets with their library details (location, feature tags). */
  static presetCatalog(): MachinimaPreset[] {
    const game = String(GameState.GameKey ?? '').toLowerCase() || 'kotor';
    return MACHINIMA_PRESETS.filter((p) => p.game === game);
  }

  /** Load a built-in track by name. With `travel`, also go to its module and put the character on its mark. */
  static async loadPreset(name: string, options: { travel?: boolean } = {}): Promise<MachinimaTrack> {
    const preset = MachinimaDirector.presets().find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!preset) throw new Error(`Machinima: no preset "${name}"`);
    const track = MachinimaDirector.load(preset);
    if (options.travel) await MachinimaDirector.travel(track);
    return track;
  }

  /** The module loaded now (lower case), or null. */
  static currentModule(): string | null {
    const name = GameState.module?.filename;
    return name ? String(name).toLowerCase() : null;
  }

  /**
   * Go to the track's module if another is loaded (the player and party come
   * along, as through a door), then put the character on the mark.
   */
  static async travel(track: MachinimaTrack = MachinimaDirector.requireTrack()): Promise<void> {
    const module = track.module?.toLowerCase();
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
    if (track.mark) MachinimaDirector.placeOnMark();
  }

  // --- saved tracks ---------------------------------------------------------

  static async list(): Promise<string[]> {
    return Object.keys(await MachinimaDirector.store()).sort();
  }

  static async save(track: MachinimaTrack | null = MachinimaDirector.track): Promise<void> {
    if (!track) throw new Error('Machinima: no track to save');
    const { track: valid, errors } = validateTrack(track);
    if (!valid) throw new Error(`Machinima track is not valid:\n- ${errors.join('\n- ')}`);
    const store = await MachinimaDirector.store();
    store[valid.name] = valid;
    await idbSet(STORE_KEY, store);
    if (track === MachinimaDirector.track) MachinimaDirector.savedAs = valid.name;
    MachinimaDirector.storeRevision++;
    MachinimaDirector.notify();
  }

  /** Is there a saved track with this name. */
  static async isSaved(name: string): Promise<boolean> {
    return name in await MachinimaDirector.store();
  }

  /**
   * The name the loaded track was last opened or saved under, or null when
   * it has not been saved (a new track, a preset, an import).
   */
  static get savedName(): string | null {
    return MachinimaDirector.savedAs;
  }

  /**
   * Rename a saved track. The loaded track follows when it is that one.
   * Throws when the new name is empty or already taken.
   */
  static async rename(from: string, to: string): Promise<void> {
    const name = to.trim();
    if (!name) throw new Error('Machinima: a track needs a name');
    if (name === from) return;
    const store = await MachinimaDirector.store();
    if (!store[from]) throw new Error(`Machinima: no saved track "${from}"`);
    if (store[name]) throw new Error(`A saved track is already called "${name}"`);
    store[name] = { ...store[from], name };
    delete store[from];
    await idbSet(STORE_KEY, store);
    if (MachinimaDirector.track && MachinimaDirector.savedAs === from) {
      MachinimaDirector.track.name = name;
      MachinimaDirector.savedAs = name;
    }
    MachinimaDirector.storeRevision++;
    MachinimaDirector.notify();
  }

  /**
   * Name the loaded track. One that is saved is renamed in the library too,
   * so it never leaves a copy under the old name.
   */
  static async renameTrack(to: string): Promise<void> {
    const name = to.trim();
    if (!name) throw new Error('Machinima: a track needs a name');
    const track = MachinimaDirector.track;
    if (!track || track.name === name) return;
    const from = MachinimaDirector.savedAs;
    if (from && await MachinimaDirector.isSaved(from)) { await MachinimaDirector.rename(from, name); return; }
    MachinimaDirector.edit((t) => { t.name = name; }, 'name');
  }

  static async open(name: string): Promise<MachinimaTrack> {
    const track = (await MachinimaDirector.store())[name];
    if (!track) throw new Error(`Machinima: no saved track "${name}"`);
    const loaded = MachinimaDirector.load(track);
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

  static exportJson(track: MachinimaTrack | null = MachinimaDirector.track): string {
    return JSON.stringify(track, null, 2);
  }

  static importJson(json: string): MachinimaTrack {
    return MachinimaDirector.load(json);
  }

  private static async store(): Promise<Record<string, MachinimaTrack>> {
    return ((await idbGet(STORE_KEY)) as Record<string, MachinimaTrack> | undefined) ?? {};
  }

  // --- playback -------------------------------------------------------------

  /**
   * Count down, then play the loaded track and (in builtin mode) record it,
   * from its in point to its out point when it has them.
   * Resolves with the take when recording, else null, once the take ends.
   */
  static play(options: PlayOptions = {}): Promise<MachinimaTake | null> {
    const track = MachinimaDirector.requireTrack();
    MachinimaDirector.stop();
    const opts = trackOptions(track);
    const mode: CaptureMode = options.mode ?? 'builtin';
    const record = mode === 'builtin' && options.record !== false;
    let frameStep = record && (options.frameStep ?? opts.frameStep);
    if (frameStep && !MachinimaFrameRecorder.canRecord()) throw new Error('Machinima: this browser cannot encode video frame by frame');
    if (record && !frameStep && !MachinimaRecorder.canRecord()) throw new Error('Machinima: this browser cannot record the canvas');
    if (options.placeOnMark !== false && track.mark) MachinimaDirector.placeOnMark();
    MachinimaDirector.healParty(track);
    // The track's graphics go on before the countdown, so exposure and TAA have settled by "go".
    MachinimaDirector.enterGraphics(track, options.graphics);
    MachinimaDirector.enterOutput(options.resolution !== undefined ? options.resolution : opts.resolution);
    const range = trackRange(track);
    MachinimaDirector.t = range?.start ?? 0;
    MachinimaDirector.cleanTake = opts.recordClean;
    MachinimaDirector.readyFilter();
    MachinimaDirector.mode = mode;
    MachinimaDirector.lastError = null;
    const frames = MachinimaDirector.frameRecorder;

    return new Promise((resolve) => {
      const session: MachinimaSession = new MachinimaSession(track, {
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
          MachinimaDirector.catchUp(track, session.t);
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
        onFrame: (t) => { MachinimaDirector.t = t; },
        onCue: (cue) => MachinimaDirector.playCue(cue),
        onEnd: async (aborted) => {
          const name = slug(track.name) + (aborted ? '-aborted' : '');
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
      if (!frameStep) { session.start(); return; }
      // Pick the codec for the output size before the countdown, so recording starts on "go" exactly.
      // Room for the whole take's sound, with a margin for the tail and the last frames.
      const audioSeconds = options.audio !== false ? session.duration - (range?.start ?? 0) + opts.tail + 2 : null;
      frames.prepare(opts.fps, audioSeconds).catch((error) => {
        MachinimaDirector.lastError = `${String((error as Error)?.message ?? error)}; recording in real time instead`;
        console.error(error);
        frameStep = false;
      }).then(() => {
        if (MachinimaDirector.session === session) session.start();
      });
    });
  }

  /** Play the track now with no countdown or recording (cues on by default). */
  static preview(options: PreviewOptions = {}): Promise<void> {
    const track = MachinimaDirector.requireTrack();
    MachinimaDirector.stop();
    const opts = trackOptions(track);
    MachinimaDirector.healParty(track);
    MachinimaDirector.enterGraphics(track, options.graphics);
    MachinimaDirector.enterOutput(opts.resolution);
    MachinimaDirector.readyFilter();
    const range = trackRange(track);
    const from = options.from ?? range?.start;
    return new Promise((resolve) => {
      const session: MachinimaSession = new MachinimaSession(track, {
        onGo: () => {
          MachinimaDirector.state = 'preview';
          MachinimaDirector.beginTake(options.hideHud ?? opts.hideHud, opts.speedBlur, opts.cursor);
          if (options.cues !== false) MachinimaDirector.catchUp(track, session.t);
          MachinimaDirector.notify();
        },
        onFrame: (t) => { MachinimaDirector.t = t; },
        onCue: (cue) => MachinimaDirector.playCue(cue),
        onEnd: () => {
          MachinimaDirector.endTake();
          if (MachinimaDirector.session === session) {
            MachinimaDirector.session = null;
            MachinimaDirector.state = 'idle';
          }
          MachinimaDirector.notify();
          resolve();
        },
      }, { cues: options.cues !== false, startAt: from, endAt: range && (from ?? 0) < range.end ? range.end : undefined, tail: 0 });
      MachinimaDirector.session = session;
      MachinimaDirector.hook();
      session.start();
    });
  }

  /** Hold the camera at a time on the track (no cues); `release()` hands the camera back. */
  static scrub(t: number, graphics?: GraphicsOverrides): void {
    const track = MachinimaDirector.requireTrack();
    if (MachinimaDirector.session) MachinimaDirector.stop();
    MachinimaDirector.hook();
    MachinimaDirector.enterGraphics(track, graphics);
    MachinimaDirector.enterOutput(trackOptions(track).resolution);
    MachinimaDirector.readyFilter();
    MachinimaDirector.state = 'scrub';
    MachinimaDirector.t = Math.max(0, Math.min(t, trackDuration(track)));
    MachinimaDirector.notify();
  }

  /**
   * Move the playhead. A track that places the camera holds it there, as
   * `scrub` does. One filmed by the game's own camera, or with no keys yet,
   * has nothing to hold, so only the time changes.
   */
  static seek(t: number): void {
    const track = MachinimaDirector.track;
    if (!track) return;
    if (track.camera !== 'game' && track.cameraKeys.length) { MachinimaDirector.scrub(t); return; }
    MachinimaDirector.stop();
    // Until a track has a length, cues may go anywhere on it.
    const end = track.camera === 'game' || track.duration ? trackDuration(track) : Infinity;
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

  /** Remember the track as it is now, before an edit (merged with the last edit in the same group; for a `gesture`, however long ago). */
  static checkpoint(group?: string, gesture = false): void {
    const track = MachinimaDirector.track;
    if (!track) return;
    const now = Date.now();
    const last = MachinimaDirector.lastEdit;
    const merge = !!group && !!last && last.group === group && (gesture || now - last.at < UNDO_MERGE_MS);
    MachinimaDirector.lastEdit = group ? { group, at: now } : null;
    if (merge) return;
    MachinimaDirector.undoStack.push(JSON.stringify(track));
    if (MachinimaDirector.undoStack.length > UNDO_LIMIT) MachinimaDirector.undoStack.shift();
    MachinimaDirector.redoStack.length = 0;
  }

  /** Step the track back one edit. Nothing changes while a take or preview runs. */
  static undo(): boolean {
    return MachinimaDirector.stepHistory(MachinimaDirector.undoStack, MachinimaDirector.redoStack);
  }

  /** Put back the last edit undone. */
  static redo(): boolean {
    return MachinimaDirector.stepHistory(MachinimaDirector.redoStack, MachinimaDirector.undoStack);
  }

  private static stepHistory(from: string[], to: string[]): boolean {
    const state = MachinimaDirector.state;
    if (!MachinimaDirector.track || !from.length || (state !== 'idle' && state !== 'scrub')) return false;
    to.push(JSON.stringify(MachinimaDirector.track));
    MachinimaDirector.track = JSON.parse(from.pop()!) as MachinimaTrack;
    MachinimaDirector.lastEdit = null;
    MachinimaDirector.keepHoldOnTrack();
    MachinimaDirector.notify();
    return true;
  }

  /** After a track change while the camera is held: stay inside the track, or let go when no key is left. */
  private static keepHoldOnTrack(): void {
    const track = MachinimaDirector.track;
    if (MachinimaDirector.state !== 'scrub' || !track) return;
    if (track.cameraKeys.length) MachinimaDirector.t = Math.min(MachinimaDirector.t, trackDuration(track));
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

  private static readonly planPose: CameraPose = { position: new Vector3(), quaternion: new Quaternion(), fov: DEFAULT_FOV, segment: 0 };

  /** Horizontal view angle (radians) on the output screen for a key's vertical field of view. */
  static planFov(verticalDeg: number = DEFAULT_FOV): number {
    return horizontalFov(verticalDeg, MachinimaDirector.screenAspect());
  }

  /** Where the track puts the camera at time `t`, from above. */
  static planPlayhead(t: number = MachinimaDirector.t): PlanView | null {
    const track = MachinimaDirector.track;
    if (!track?.cameraKeys.length) return null;
    const pose = evaluateCamera(track, t, MachinimaDirector.resolveTag, undefined, MachinimaDirector.planPose);
    return {
      x: pose.position.x, y: pose.position.y,
      heading: headingOf(pose.quaternion),
      fov: horizontalFov(pose.fov, MachinimaDirector.screenAspect()),
    };
  }

  /** The camera the screen shows now (chase, fly or track), from above. */
  static planView(): PlanView | null {
    const camera = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!GameState.module?.area || !camera?.matrixWorld) return null;
    camera.updateMatrixWorld();
    const position = new Vector3();
    const quaternion = new Quaternion();
    camera.matrixWorld.decompose(position, quaternion, new Vector3());
    return {
      x: position.x, y: position.y,
      heading: headingOf(quaternion),
      fov: horizontalFov(camera.fov ?? DEFAULT_FOV, MachinimaDirector.screenAspect()),
    };
  }

  /** Where the party stands, the controlled character first. */
  static planParty(): Array<{ x: number; y: number; heading: number; leader: boolean }> {
    if (!GameState.module?.area) return [];
    const leader = GameState.PartyManager?.getCurrentPlayer?.();
    const party = (GameState.PartyManager as any)?.party as any[] | undefined;
    const members = [leader, ...(party ?? []).filter((m) => m && m !== leader)].filter(Boolean);
    return members.map((m: any) => ({
      x: m.position.x, y: m.position.y,
      // Creatures face along +y at rotation 0.
      heading: (m.rotation?.z ?? 0) + Math.PI / 2,
      leader: m === leader,
    }));
  }

  /** Who drives the camera now (see DirectorCameraMode). */
  static get cameraMode(): DirectorCameraMode {
    if (MachinimaDirector.state !== 'idle') return 'track';
    return (GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE ? 'fly' : 'player';
  }

  /**
   * Hand the camera to the player, the fly camera or the track.
   * Fly from a held track starts where the track camera was, so a key can be
   * nudged from its own view. Nothing changes while a take or preview runs.
   */
  static setCameraMode(mode: DirectorCameraMode, t: number = MachinimaDirector.t): boolean {
    const state = MachinimaDirector.state;
    if (state !== 'idle' && state !== 'scrub') return false;
    if (mode === 'track') {
      if (!MachinimaDirector.track?.cameraKeys.length) return false;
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
    const track = MachinimaDirector.track;
    return {
      state: MachinimaDirector.state,
      cameraMode: MachinimaDirector.cameraMode,
      canUndo: MachinimaDirector.undoStack.length > 0,
      canRedo: MachinimaDirector.redoStack.length > 0,
      trackName: track?.name ?? null,
      t: MachinimaDirector.t,
      duration: track && (track.cameraKeys.length || track.cues?.length || track.camera === 'game') ? trackDuration(track) : 0,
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
    MachinimaDirector.updateRamps(real);
    MachinimaDirector.updateCueAnims();
    if (MachinimaDirector.drivesCamera()) {
      if (MachinimaDirector.placedThisTick) {
        // The area culled against this camera already; keep it for the draw.
        GameState.currentCamera = MachinimaDirector.camera;
      } else {
        MachinimaDirector.applyCamera();
      }
    }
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
    if (GameState.Mode === EngineMode.DIALOG && MachinimaDirector.track && trackOptions(MachinimaDirector.track).skipConversations) {
      GameState.CutsceneManager?.endConversation?.(true);
    }
    if (GameState.State !== EngineState.PAUSED) return;
    GameState.AutoPauseManager?.Unpause?.();
    if (GameState.State === EngineState.PAUSED) GameState.State = EngineState.RUNNING;
  }

  private static drivesCamera(): boolean {
    const state = MachinimaDirector.state;
    if (MachinimaDirector.track?.camera === 'game') return false;
    return state === 'playing' || state === 'preview' || state === 'scrub';
  }

  /**
   * Called by the area at the start of its frame, after the chase camera
   * moved and before room VIS, the room frustum cull and the object cull, so
   * doors and placeables are tested against the shot camera, not the hidden
   * chase camera behind the player.
   */
  private static readonly beforeAreaCull = (area: Area): void => {
    if (!MachinimaDirector.drivesCamera()) {
      if (area.showAllRooms) area.showAllRooms = false;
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
    area.showAllRooms = true;
    area.updateRoomVisibility(0);
    area.applyRoomRenderFrustumCull();
    area.syncObjectModelVisibility?.();
  }

  /** Put the director's camera at the track's pose for `t` and make it the current camera. */
  private static placeCamera(): boolean {
    const track = MachinimaDirector.track;
    const area = GameState.module?.area;
    if (!track || !track.cameraKeys.length || !area) return false;
    if (GameState.Mode !== EngineMode.INGAME && GameState.Mode !== EngineMode.FREELOOK) return false;

    const lo = MachinimaDirector.lookOverride;
    let override: LookOverride | undefined;
    if (lo) {
      const point = MachinimaDirector.resolveTag(lo.tag);
      const weight = rampValue(lo.weight);
      if (point && weight > 0) {
        override = MachinimaDirector.override;
        override.point.copy(point).add(lo.offset);
        override.weight = weight;
      }
    }
    const pose = evaluateCamera(track, MachinimaDirector.t, MachinimaDirector.resolveTag, override, MachinimaDirector.pose);

    const camera = MachinimaDirector.camera;
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    camera.fov = pose.fov;
    camera.near = track.near ?? 0.05;
    camera.far = track.far ?? 15000;
    const width = GameState.ResolutionManager?.getViewportWidth?.() || 16;
    const height = GameState.ResolutionManager?.getViewportHeight?.() || 9;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    GameState.currentCamera = camera;
    GameState.frustumMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    GameState.viewportFrustum.setFromProjectionMatrix(GameState.frustumMat4);
    GameState.currentCameraPosition.copy(camera.position);
    GameState.module?.area?.weather?.poseAroundCurrentCamera?.();
    return true;
  }

  private static restoreCamera(): void {
    GameState.currentCamera = GameState.camera;
    MachinimaDirector.placedThisTick = false;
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
    if (on) MachinimaDirector.readyFilter();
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
    const track = MachinimaDirector.track;
    if (!track || (MachinimaDirector.state === 'idle' && !MachinimaDirector.liveFocusOn)) return null;
    const e = view.elements;
    const look = focusAt(track, MachinimaDirector.t, (tag) => {
      const p = MachinimaDirector.resolveTag(tag);
      // Along the view (a camera looks down its own -Z), as the depth is.
      return p && -((p.x - e[12]) * e[8] + (p.y - e[13]) * e[9] + (p.z - e[14]) * e[10]);
    });
    return look.amount > 0 ? look : null;
  };

  /** The game's own screen effects, as a filter's `effect` can name them here. */
  static gameEffects(): GameEffect[] {
    return gameEffects(GameState.VideoEffectManager?.videoEffects ?? []);
  }

  /** Hand the renderer the filter from now on, with the textures its effects draw with on their way. */
  private static readyFilter(): void {
    GpuAreaView.pictureFilter = MachinimaDirector.pictureNow;
    GpuAreaView.depthOfField = MachinimaDirector.focusNow;
    const track = MachinimaDirector.track;
    if (!track) return;
    const names: string[] = [];
    for (const id of filterEffects(track)) {
      const row = gameEffectRow(GameState.VideoEffectManager?.videoEffects ?? [], id);
      if (row?.enableScanNoise) names.push('filmnoisetex');
      if (row?.enableFury) names.push(`fx_fury0${row.furyLevel}`);
      if (!row && !findGameEffect(MachinimaDirector.gameEffects(), id)) console.warn(`Machinima: this game has no "${id}" screen effect`);
    }
    if (names.length) void GpuAreaView.instance?.preloadScreenTextures(names);
  }

  /** The filter the frame about to be drawn shows, or null for none. */
  static readonly pictureNow = (): PictureFilterState | null => {
    const track = MachinimaDirector.track;
    if (!track || MachinimaDirector.cleanTake) return null;
    if (MachinimaDirector.state === 'idle' && !MachinimaDirector.liveFilterOn) return null;
    const look = filterAt(track, MachinimaDirector.t);
    if (isPlainLook(look)) return null;
    return {
      values: look.values,
      color: look.color,
      time: MachinimaDirector.t,
      videoEffect: look.effect ? gameEffectRow(GameState.VideoEffectManager?.videoEffects ?? [], look.effect) ?? null : null,
      speedBlur: look.effect === SPEED_BLUR_EFFECT,
      overbrighten: look.effect === OVERBRIGHTEN_EFFECT,
      effectAmount: look.effectAmount,
    };
  };

  /** Who plays each cast member in the take running now (by actorKey). */
  private static readonly bound = new Map<string, any>();

  /**
   * Look the cast up once, as the take starts. `tag#1` is found by counting,
   * so looked up later it could be someone else once an object has gone. A
   * part with no object yet (one a script brings in) is looked up when used.
   */
  private static bindActors(): void {
    MachinimaDirector.bound.clear();
    for (const actor of MachinimaDirector.track?.actors ?? []) {
      const object = MachinimaDirector.findObject(actor.tag);
      if (object) MachinimaDirector.bound.set(actorKey(`@${actor.name}`), object);
      else console.warn(`Machinima: nobody here to play "${actor.name}" (${actor.tag})`);
    }
  }

  /** A cue that has come up in a take or preview. */
  private static playCue(cue: MachinimaCue): void {
    if (!isCueMuted(MachinimaDirector.track, cue)) MachinimaDirector.runCue(cue);
  }

  /**
   * Starting part-way in: put on the bars, fade, speed and aim that cues
   * before `t` would have left. What actors would have done by then is not made up.
   */
  private static catchUp(track: MachinimaTrack, t: number): void {
    for (const type of ['letterbox', 'fade', 'timeScale', 'lookAtTag'] as const) {
      // One right on the start plays by itself.
      const before = (track.cues ?? []).filter((cue) => cue.type === type && cue.t < t - KEY_TIME_EPSILON && !isCueMuted(track, cue));
      const last = before[before.length - 1];
      if (!last) continue;
      const cue = { ...last };
      setCueLength(cue, Math.max(0, last.t + (cueLength(last) ?? 0) - t));
      MachinimaDirector.runCue(cue);
    }
  }

  private static beginTake(hideHud: boolean, speedBlur = false, cursor = false): void {
    MachinimaDirector.bindActors();
    MachinimaDirector.saved = {
      timeScale: GameState.timeScale,
      hideHud: GpuAreaView.hideHud,
      letterbox: GpuAreaView.letterboxAspect,
      suppressSpeedBlur: GpuAreaView.suppressSpeedBlur,
      hideCursor: GpuAreaView.hideCursor,
    };
    GpuAreaView.hideHud = hideHud;
    GpuAreaView.suppressSpeedBlur = !speedBlur;
    GpuAreaView.hideCursor = !cursor;
    MachinimaDirector.fadedOut = false;
  }

  private static endTake(): void {
    const saved = MachinimaDirector.saved;
    if (saved) {
      GameState.timeScale = saved.timeScale;
      GpuAreaView.hideHud = saved.hideHud;
      GpuAreaView.letterboxAspect = saved.letterbox;
      GpuAreaView.suppressSpeedBlur = saved.suppressSpeedBlur;
      GpuAreaView.hideCursor = saved.hideCursor;
    }
    MachinimaDirector.saved = null;
    MachinimaDirector.cleanTake = false;
    MachinimaDirector.bound.clear();
    MachinimaDirector.endCueAnims();
    MachinimaDirector.timeScaleRamp = null;
    MachinimaDirector.letterboxRamp = null;
    MachinimaDirector.lookOverride = null;
    if (MachinimaDirector.fadedOut) GameState.FadeOverlayManager?.FadeIn?.(0.5, 0, 0, 0);
    MachinimaDirector.fadedOut = false;
    MachinimaDirector.restoreCamera();
    MachinimaDirector.leaveGraphics();
    MachinimaDirector.leaveOutput();
  }

  /**
   * Render at the track's output size until `leaveOutput` (null leaves the window's size).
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
   * the track's. `leaveGraphics` puts the player's back.
   */
  private static enterGraphics(track: MachinimaTrack, override?: GraphicsOverrides): void {
    const ini = GameState.iniConfig;
    const graphics = override ?? track.graphics;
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
   * An animation a cue started ends with its action: one cycle, or the cue's
   * hold. A looping one would otherwise go on playing, so put the object back
   * to standing (or its combat stance) once the action is gone.
   */
  private static updateCueAnims(): void {
    const list = MachinimaDirector.cueAnims;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.object?.actionQueue?.includes?.(entry.action)) continue;
      list.splice(i, 1);
      stopCueAnim(entry.object, entry.anim);
    }
  }

  /** Stop animations that cues started (on one object, or all of them), now. */
  static endCueAnims(object?: any): void {
    const list = MachinimaDirector.cueAnims;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (object && entry.object !== object) continue;
      list.splice(i, 1);
      if (entry.object?.actionQueue?.includes?.(entry.action)) entry.object.actionQueue.clearAction?.(entry.action);
      stopCueAnim(entry.object, entry.anim);
    }
  }

  private static updateRamps(dt: number): void {
    const ts = MachinimaDirector.timeScaleRamp;
    if (ts) {
      ts.time += dt;
      GameState.timeScale = rampValue(ts);
      if (ts.time >= ts.length) MachinimaDirector.timeScaleRamp = null;
    }
    const lb = MachinimaDirector.letterboxRamp;
    if (lb) {
      lb.time += dt;
      GpuAreaView.letterboxAspect = rampValue(lb);
      if (lb.time >= lb.length) {
        MachinimaDirector.letterboxRamp = null;
        if (lb.clearAtEnd) GpuAreaView.letterboxAspect = null;
      }
    }
    const lo = MachinimaDirector.lookOverride;
    if (lo) {
      lo.weight.time += dt;
      if (lo.weight.time >= lo.weight.length && lo.weight.to <= 0) MachinimaDirector.lookOverride = null;
    }
  }

  // --- cues -----------------------------------------------------------------

  static runCue(cue: MachinimaCue): void {
    try {
      switch (cue.type) {
        case 'walkTo': {
          const creature = MachinimaDirector.findObject(cue.tag);
          if (!creature || typeof creature.actionQueue?.add !== 'function') return warnMissing(cue);
          const action = new GameState.ActionFactory.ActionMoveToPoint();
          action.setParameter(0, ActionParameterType.FLOAT, cue.pos[0]);
          action.setParameter(1, ActionParameterType.FLOAT, cue.pos[1]);
          action.setParameter(2, ActionParameterType.FLOAT, cue.pos[2]);
          action.setParameter(3, ActionParameterType.DWORD, GameState.module.area.id);
          action.setParameter(4, ActionParameterType.DWORD, 0);
          action.setParameter(5, ActionParameterType.INT, cue.run ? 1 : 0);
          action.setParameter(6, ActionParameterType.FLOAT, 0.25);
          action.setParameter(7, ActionParameterType.INT, 0);
          action.setParameter(8, ActionParameterType.FLOAT, 30.0);
          creature.actionQueue.add(action);
          return;
        }
        case 'move': {
          const object = MachinimaDirector.findObject(cue.tag);
          if (!object) return warnMissing(cue);
          object.clearAllActions?.(true);
          object.setPosition(cue.pos[0], cue.pos[1], cue.pos[2]);
          if (cue.facing !== undefined) object.setFacing(cue.facing, true);
          return;
        }
        case 'anim': {
          const object = MachinimaDirector.findObject(cue.tag);
          if (!object || typeof object.actionQueue?.addFront !== 'function') return warnMissing(cue);
          const anim = resolveScriptAnimationConstant(cue.anim);
          // A new animation on the same object takes over from one a cue left running.
          MachinimaDirector.endCueAnims(object);
          const action = new GameState.ActionFactory.ActionPlayAnimation();
          action.setParameter(0, ActionParameterType.INT, anim);
          action.setParameter(1, ActionParameterType.FLOAT, cue.speed ?? 1);
          action.setParameter(2, ActionParameterType.FLOAT, cue.duration ?? 0);
          object.actionQueue.addFront(action);
          // A looping animation keeps playing after its action ends; watch it so it can stop.
          MachinimaDirector.cueAnims.push({ object, action, anim });
          MachinimaDirector.hook();
          return;
        }
        case 'flourish': {
          const creature = MachinimaDirector.findObject(cue.tag);
          if (!creature || typeof creature.playDrawAnimation !== 'function') return warnMissing(cue);
          creature.playDrawAnimation();
          // The draw starts the combat stance timer; holding it keeps the blade lit.
          if (cue.hold !== undefined) creature.combatStateTimer = Math.max(creature.combatStateTimer ?? 0, cue.hold * 1000);
          return;
        }
        case 'face': {
          const object = MachinimaDirector.findObject(cue.tag);
          if (!object) return warnMissing(cue);
          let facing = cue.facing;
          if (cue.toward !== undefined) {
            const target = typeof cue.toward === 'string' ? MachinimaDirector.findObject(cue.toward)?.position : new Vector3(...cue.toward);
            if (target) facing = Math.atan2(object.position.y - target.y, object.position.x - target.x) + Math.PI / 2;
          }
          if (facing !== undefined) object.setFacing(facing, !!cue.instant);
          return;
        }
        case 'timeScale': {
          const from = GameState.timeScale > 0 ? GameState.timeScale : 1;
          if (!cue.ramp) { GameState.timeScale = cue.value; MachinimaDirector.timeScaleRamp = null; return; }
          MachinimaDirector.timeScaleRamp = { from, to: cue.value, time: 0, length: cue.ramp };
          return;
        }
        case 'fade': {
          const [r, g, b] = cue.color ?? [0, 0, 0];
          const fade = GameState.FadeOverlayManager;
          if (cue.dir === 'out') { fade?.FadeOut?.(cueLength(cue), r, g, b); MachinimaDirector.fadedOut = true; }
          else { fade?.FadeIn?.(cueLength(cue), r, g, b); MachinimaDirector.fadedOut = false; }
          return;
        }
        case 'letterbox': {
          const screen = MachinimaDirector.screenAspect();
          const current = GpuAreaView.letterboxAspect ?? screen;
          const target = cue.aspect ?? screen;
          const length = cueLength(cue)!;
          if (length <= 0) { GpuAreaView.letterboxAspect = cue.aspect; MachinimaDirector.letterboxRamp = null; return; }
          GpuAreaView.letterboxAspect = current;
          MachinimaDirector.letterboxRamp = { from: current, to: target, time: 0, length, clearAtEnd: cue.aspect === null };
          return;
        }
        case 'filter':
          // The renderer asks for the filter by time (pictureNow). With nothing playing, go to where this one is in full.
          if (!MachinimaDirector.session) MachinimaDirector.seek(cue.t + cueLength(cue)!);
          return;
        case 'focus':
          // The same, for the focus.
          if (!MachinimaDirector.session) MachinimaDirector.seek(cue.t + cueLength(cue)!);
          return;
        case 'script': {
          const object = MachinimaDirector.findObject(cue.tag);
          if (!object) return warnMissing(cue);
          const instance = GameState.NWScript?.Load?.(cue.script);
          if (!instance) { console.warn('Machinima: no script', cue.script); return; }
          instance.run(object, 0);
          return;
        }
        case 'cast': {
          const caster = MachinimaDirector.findObject(cue.tag);
          if (!caster || typeof caster.actionQueue?.add !== 'function') return warnMissing(cue);
          const target = typeof cue.target === 'string' ? MachinimaDirector.findObject(cue.target) : undefined;
          if (typeof cue.target === 'string' && !target) return warnMissing(cue);
          const point = target?.position ?? new Vector3(...(cue.target as Vec3Tuple));
          const action = new GameState.ActionFactory.ActionCastSpell();
          action.setParameter(0, ActionParameterType.INT, cue.spell);
          // Class index -1 with the cheat flag: any creature can use any power, for free.
          action.setParameter(1, ActionParameterType.INT, -1);
          action.setParameter(2, ActionParameterType.INT, 0);
          action.setParameter(3, ActionParameterType.INT, 0);
          action.setParameter(4, ActionParameterType.INT, 1);
          action.setParameter(5, ActionParameterType.DWORD, target ? target.id : GameObjectConstant.OBJECT_INVALID);
          action.setParameter(6, ActionParameterType.FLOAT, point.x);
          action.setParameter(7, ActionParameterType.FLOAT, point.y);
          action.setParameter(8, ActionParameterType.FLOAT, point.z);
          action.setParameter(9, ActionParameterType.INT, cue.instant ? 0x40000000 : 0);
          action.setParameter(10, ActionParameterType.INT, -1);
          action.setParameter(11, ActionParameterType.INT, -1);
          action.setParameter(12, ActionParameterType.INT, 0);
          caster.clearAllActions?.(true);
          caster.actionQueue.add(action);
          return;
        }
        case 'attack': {
          const attacker = MachinimaDirector.findObject(cue.tag);
          const target = MachinimaDirector.findObject(cue.target);
          if (!attacker || !target || typeof attacker.attackCreature !== 'function') return warnMissing(cue);
          attacker.clearAllActions?.(true);
          attacker.attackCreature(target);
          return;
        }
        case 'use': {
          const user = MachinimaDirector.findObject(cue.tag);
          const target = MachinimaDirector.findObject(cue.target);
          if (!user || !target || typeof user.actionQueue?.add !== 'function') return warnMissing(cue);
          const door = typeof target.openDoor === 'function';
          const action = door ? new GameState.ActionFactory.ActionOpenDoor() : new GameState.ActionFactory.ActionUseObject();
          action.setParameter(0, ActionParameterType.DWORD, target.id);
          if (door) action.setParameter(1, ActionParameterType.INT, 0);
          user.actionQueue.add(action);
          return;
        }
        case 'conversation': {
          const owner = MachinimaDirector.findObject(cue.tag);
          if (!owner) return warnMissing(cue);
          const listener = cue.listener ? MachinimaDirector.findObject(cue.listener) : GameState.PartyManager?.getCurrentPlayer?.();
          const dialog = resolveBeginConversationDialog(cue.dialog ?? '', undefined, owner);
          if (!dialog) { console.warn('Machinima: no conversation', cue.dialog ?? `on ${cue.tag}`); return; }
          GameState.CutsceneManager.startConversation(dialog, owner, listener);
          return;
        }
        case 'lookAtTag': {
          const length = cueLength(cue)!;
          const prev = MachinimaDirector.lookOverride;
          const current = prev ? rampValue(prev.weight) : 0;
          if (cue.tag === null) {
            if (prev) prev.weight = { from: current, to: 0, time: 0, length };
            return;
          }
          const offset = new Vector3(...(cue.offset ?? [0, 0, 0] as Vec3Tuple));
          MachinimaDirector.lookOverride = { tag: cue.tag, offset, weight: { from: prev?.tag === cue.tag ? current : 0, to: 1, time: 0, length } };
          return;
        }
      }
    } catch (error) {
      console.warn('Machinima: cue failed', cue, error);
    }
  }

  // --- helpers --------------------------------------------------------------

  /**
   * How many seconds an animation cue plays for: its hold, or one pass of the
   * animation on whoever performs it. Undefined when they are not in this area
   * or have no such animation.
   */
  static animCueSeconds(cue: Pick<AnimCue, 'tag' | 'anim' | 'speed' | 'duration'>): number | undefined {
    if (cue.duration !== undefined && cue.duration > 0) return cue.duration;
    const length = MachinimaDirector.findObject(cue.tag)?.getAnimationLength?.(resolveScriptAnimationConstant(cue.anim));
    return length > 0 ? length / (Math.abs(cue.speed ?? 1) || 1) : undefined;
  }

  /** How many seconds any cue lasts, or undefined for one with no set length (see cueLength). */
  static cueSeconds(cue: MachinimaCue): number | undefined {
    return cue.type === 'anim' ? MachinimaDirector.animCueSeconds(cue) : cueLength(cue);
  }

  /** `pc` (or `player`) is the character under control, `@name` a cast member; anything else is a tag. */
  static findObject(tag: string): any {
    if (isActorRef(tag)) {
      const actor = findActor(MachinimaDirector.track, tag);
      // An actor's own tag is never another `@name` (the validator says so), so this goes one step.
      return actor && !isActorRef(actor.tag) ? MachinimaDirector.bound.get(actorKey(tag)) ?? MachinimaDirector.findObject(actor.tag) : undefined;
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

  private static requireTrack(): MachinimaTrack {
    const track = MachinimaDirector.track;
    if (!track) throw new Error('Machinima: load or create a track first');
    const { track: valid, errors } = validateTrack(track);
    if (!valid) throw new Error(`Machinima track is not valid:\n- ${errors.join('\n- ')}`);
    MachinimaDirector.track = valid;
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

function rampValue(r: Ramp): number {
  if (r.length <= 0) return r.to;
  const u = Math.min(1, r.time / r.length);
  const e = u * u * (3 - 2 * u);
  return r.from + (r.to - r.from) * e;
}

/** Two key times closer than this are the same time (times are kept to the millisecond). */
const KEY_TIME_EPSILON = 0.0005;

function takeView(key: CameraKey, view: CameraKey): void {
  key.pos = view.pos;
  key.look = view.look;
  key.fov = view.fov;
}

function round(n: number, digits = 3): number {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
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

/** Put an object back to standing if it is still in an animation a cue started. */
function stopCueAnim(object: any, anim: number): void {
  if (!object) return;
  if (object.overlayAnimationState?.animationIndex === anim) object.stopOverlayAnimation?.();
  if (object.animationState?.index === anim && typeof object.setAnimationState === 'function') {
    object.setAnimationState(object.combatData?.combatState ? ModuleCreatureAnimState.READY : ModuleCreatureAnimState.PAUSE);
  }
}

function warnMissing(cue: MachinimaCue): void {
  console.warn(`Machinima: ${cue.type} cue at ${cue.t}s found no object "${(cue as { tag?: string }).tag}"`);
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
