import { headViewDistance } from "@apps/forge/helpers/headViewDistance";
import React from "react";
import { TabState, TabStateEventListenerTypes, TabStateEventListeners } from "@apps/forge/states/tabs/TabState";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabLIPEditor } from "@apps/forge/components/tabs/tab-lip-editor/TabLIPEditor";
import { EditorFile } from "@apps/forge/EditorFile";
import { EditorTabManager } from "@apps/forge/managers/EditorTabManager";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import type { ILIPKeyFrame } from "@core/interface/resource/ILIPKeyFrame";
import { TabLIPEditorOptionsState } from "@apps/forge/states/tabs/tab-lip-editor/TabLIPEditorOptionsState";
import { SceneGraphNode } from "@apps/forge/SceneGraphNode";
import { LIPShapeLabels } from "@apps/forge/data/LIPShapeLabels";
import { ForgeFileSystem, ForgeFileSystemResponse } from "@apps/forge/ForgeFileSystem";
import { FileLocationType } from "@apps/forge/enum/FileLocationType";
import { RhubarbPhonemeService, PhonemeGenerationProgress } from "@apps/forge/states/tabs/tab-lip-editor/AudioPhonemeService";
import { convertTimedPhonemesToKeyframes, mapPhonemeToShape, PHN_INVALID, TimedPhonemeResult } from "@apps/forge/states/tabs/tab-lip-editor/PhonemeToLIPShape";
import * as KotOR from "@apps/forge/KotOR";
import { Box3, Vector3 } from "@math";
import { utxShouldShow3DPreview } from "@apps/forge/helpers/utxPreview3D";
import { forgeLipSettings, resolvePersistedLipHead, ForgeLIPSettings } from "@apps/forge/settings/forgeEditorsSettings";

/** Default LIP preview head resref; persisted under Forge.editors.lip. */
export const LIP_EDITOR_DEFAULT_HEAD = 'p_bastilah';
const DEFAULT_HEAD = LIP_EDITOR_DEFAULT_HEAD;

export type TabLIPEditorStateEventListenerTypes =
TabStateEventListenerTypes |
  ''|'onLIPLoaded'|'onPlay'|'onPause'|'onStop'|'onAudioLoad'|'onHeadChange'|
  'onHeadLoad'|'onKeyFrameSelect'|'onKeyFrameTrackZoomIn'|'onKeyFrameTrackZoomOut'|
  'onAnimate'|'onKeyFramesChange'|'onDurationChange'|'onPhonemesGenerated'|
  'onPhonemeGenerationStart'|'onPhonemeGenerationError'|'onPhonemeGenerationProgress';

export interface TabLIPEditorStateEventListeners extends TabStateEventListeners {
  onLIPLoaded: Function[],
  onPlay: Function[],
  onPause: Function[],
  onStop: Function[],
  onAudioLoad: Function[],
  onHeadChange: Function[],
  onHeadLoad: Function[],
  onKeyFrameSelect: Function[],
  onKeyFrameTrackZoomIn: Function[],
  onKeyFrameTrackZoomOut: Function[],
  onAnimate: Function[],
  onKeyFramesChange: Function[],
  onDurationChange: Function[],
  onPhonemesGenerated: Function[],
  onPhonemeGenerationStart: Function[],
  onPhonemeGenerationError: Function[],
  onPhonemeGenerationProgress: Function[],
}

export interface LIPUndoSnapshot {
  keyframes: { time: number; shape: number; uuid: string }[];
  duration: number;
  selected_frame_uuid: string | undefined;
}

export class TabLIPEditorState extends TabState {

  tabName: string = `LIP Editor`;

  //Lip
  lip: KotOR.LIPObject = new KotOR.LIPObject(new Uint8Array(0));

  //Audio
  gainNode: GainNode;
  source: AudioBufferSourceNode;
  preview_gain: number = 0.5;
  audio_buffer: AudioBuffer|undefined;
  playbackRate: number = 1;

  utilitiesTabManager: EditorTabManager = new EditorTabManager();
  lipOptionsTab: TabLIPEditorOptionsState;

  animLoop: boolean;
  playing: boolean = false;
  seeking: boolean;
  scrubbing: boolean = false;
  preScrubbingPlayState: boolean = false;
  scrubbingTimeout: NodeJS.Timeout|number;
  current_head: string = DEFAULT_HEAD;
  audio_name: string;
  timed_phonemes: TimedPhonemeResult|undefined;
  phoneme_dialog_text: string = '';
  phoneme_generation_error: string|undefined;
  phoneme_generation_busy: boolean = false;
  phoneme_generation_progress: PhonemeGenerationProgress = {
    percent: 0,
    phase: "load",
    message: "",
  };
  rhubarb_extended_shapes: string = forgeLipSettings.get().extendedShapes;
  rhubarb_include_rest_keys: boolean = forgeLipSettings.get().includeRestKeys;
  rhubarb_min_cue_duration_ms: number = forgeLipSettings.get().minCueDurationMs;
  rhubarb_worker_count: number = forgeLipSettings.get().workerCount;
  rhubarb_expand_from_dialog: boolean = forgeLipSettings.get().expandFromDialog;
  rhubarb_split_consonants: boolean = forgeLipSettings.get().splitConsonants;
  rhubarb_phrase_onset_keys: boolean = forgeLipSettings.get().phraseOnsetKeys;
  rhubarb_time_offset_ms: number = forgeLipSettings.get().timeOffsetMs;
  rhubarb_rekey_after_gap_ms: number = forgeLipSettings.get().rekeyAfterGapMs;
  selected_frame: ILIPKeyFrame|undefined;
  dragging_frame: ILIPKeyFrame|undefined;
  dragging_frame_snapshot: ILIPKeyFrame|undefined;
  poseFrame: boolean;
  max_timeline_zoom: number = 1000;
  min_timeline_zoom: number = 50;
  timeline_zoom: number = 250;

  scrubDuration: number|undefined;

  head: KotOR.GpuOdysseyModel;
  head_hook: KotOR.Gpu.Node = new KotOR.Gpu.Node();

  ui3DRenderer: UI3DRenderer;
  box3: Box3 = new Box3();
  phonemeService = new RhubarbPhonemeService();

  keyframesSceneGraphNode: SceneGraphNode = new SceneGraphNode({
    name: 'Key Frames',
    open: true,
  });

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.isClosable = true;

    if(this.file){
      this.tabName = this.file.getFilename();
    }

    //Audio
    this.gainNode = KotOR.AudioEngine.GetAudioEngine().audioCtx.createGain();
    this.gainNode.gain.value = this.preview_gain;
    this.source = KotOR.AudioEngine.GetAudioEngine().audioCtx.createBufferSource();

    let localHead: string | undefined;
    try {
      localHead = typeof localStorage !== "undefined" ? localStorage.getItem("lip_head") ?? undefined : undefined;
    } catch {
      localHead = undefined;
    }
    this.current_head = this.resolvePreviewHead(
      resolvePersistedLipHead(forgeLipSettings.get().head, localHead, DEFAULT_HEAD),
    );
    forgeLipSettings.set({ head: this.current_head });

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.scene.add(this.head_hook);
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    this.ui3DRenderer.addEventListener('onResize', this.refitHead);

    this.ui3DRenderer.sceneGraphManager.parentNodes.push(this.keyframesSceneGraphNode);
    this.ui3DRenderer.sceneGraphManager.rebuild();

    this.lipOptionsTab = new TabLIPEditorOptionsState({
      parentTab: this
    });

    this.utilitiesTabManager.addTab(this.lipOptionsTab);

    this.setContentView(<TabLIPEditor tab={this}></TabLIPEditor>);

    this.saveTypes = [
      {
        description: 'Odyssey Lipsync File',
        accept: {
          'application/octet-stream': ['.lip']
        }
      }
    ];
  }

  show(): void {
    super.show();
    this.ui3DRenderer.enabled = true;

    // Ensure persisted preview head is present when tab is shown,
    // even if openFile has not completed yet.
    if(!(this.head instanceof KotOR.GpuOdysseyModel)){
      this.loadHead(this.current_head);
    }

    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }

  // ── Undo / Redo ─────────────────────────────────────────────────────────

  protected captureUndoState(): LIPUndoSnapshot {
    return {
      keyframes: this.lip.keyframes.map(kf => ({ time: kf.time, shape: kf.shape, uuid: kf.uuid })),
      duration: this.lip.duration,
      selected_frame_uuid: this.selected_frame?.uuid,
    };
  }

  protected applyUndoState(snapshot: LIPUndoSnapshot): void {
    // Rebuild the keyframes array from the snapshot, preserving uuid identity
    // so the UI can re-select by uuid without object reference tricks.
    this.lip.keyframes = snapshot.keyframes.map(s => ({
      time: s.time, shape: s.shape, uuid: s.uuid,
    } as ILIPKeyFrame));
    this.lip.duration = snapshot.duration;
    this.selected_frame = this.lip.keyframes.find(kf => kf.uuid === snapshot.selected_frame_uuid);
    if (this.file) this.file.unsaved_changes = true;
    this.setDuration(snapshot.duration);
    this.reloadKeyFrames();
    if (this.selected_frame) {
      this.processEventListener<TabLIPEditorStateEventListenerTypes>('onKeyFrameSelect', [this.selected_frame]);
    }
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  /** Lowercase resref that exists in heads.2da when available, else first row or the normalized preference. */
  private resolvePreviewHead(name: string): string {
    const normalized = (name || DEFAULT_HEAD).trim().toLowerCase() || DEFAULT_HEAD;
    try {
      const rows = KotOR.TwoDAManager.datatables.get('heads')?.rows;
      if (!rows) return normalized;
      const valid = Object.values(rows)
        .map((r: any) => String(r?.head ?? '').trim().toLowerCase())
        .filter(Boolean);
      if (!valid.length) return normalized;
      if (valid.includes(normalized)) return normalized;
      return valid[0];
    } catch {
      return normalized;
    }
  }

  openFile(file?: EditorFile){
    return new Promise<KotOR.LIPObject>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }
      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;
        this.loadEditorFile(file, 'lip', (response) => {
          const bytes = response.buffer;
          // 16 byte header, then a time and a shape for each key.
          if(bytes?.length && (bytes.length < 16 || 16 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true) * 5 > bytes.length)){
            throw new Error('It is damaged: its key frames run past the end.');
          }
          new KotOR.LIPObject(response.buffer, (lip: any) => {
            this.lip = lip;
            this.clearUndoHistory();

            if(typeof this.lip.file != 'string')
              this.lip.file = this.file.resref + '.' + KotOR.ResourceTypes.getKeyByValue(this.file.reskey);

            this.setDuration(this.lip.duration);

            if(this.lip.keyframes.length){
              this.selectKeyFrame(this.lip.keyframes[0]);
            }
            this.reloadKeyFrames();
            this.processEventListener<TabLIPEditorStateEventListenerTypes>('onLIPLoaded', [this.lip]);

            this.loadSound(this.file.resref).then( () => {
              return this.loadHead(this.current_head);
            }).then(() => resolve(this.lip), reject);
          });
        }).catch(reject);
      } else {
        reject(new Error('TabLIPEditorState.openFile requires an EditorFile'));
      }
    });
  }

  newFile(): Promise<void> {
    // Create a placeholder EditorFile if one isn't already attached.
    if (!(this.file instanceof EditorFile)) {
      this.file = new EditorFile({
        resref: 'untitled',
        reskey: KotOR.ResourceTypes.lip,
        location: FileLocationType.OTHER,
      });
    }
    this.tabName = this.file.getFilename();

    // Reset to a clean blank LIP (no keyframes, 1 s default duration).
    this.lip = new KotOR.LIPObject(new Uint8Array(0), () => {
      // LIPObject seeds one keyframe when given an empty buffer; clear it so
      // the editor opens genuinely blank.
      this.lip.keyframes = [];
      this.lip.duration = 1;
    });
    this.lip.file = `${this.file.resref}.lip`;

    this.selected_frame = undefined;
    this.file.unsaved_changes = true;

    this.setDuration(this.lip.duration);
    this.reloadKeyFrames();
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onLIPLoaded', [this.lip]);

    return this.loadHead(this.current_head);
  }

  loadHead(model_name = DEFAULT_HEAD){
    return new Promise<void>( (resolve, reject) => {
      const resolved = this.resolvePreviewHead(model_name || DEFAULT_HEAD);
      if(this.current_head === resolved && this.head instanceof KotOR.GpuOdysseyModel){
        forgeLipSettings.set({ head: this.current_head });
        this.processEventListener<TabLIPEditorStateEventListenerTypes>('onHeadChange', []);
        resolve();
        return;
      }
      if(!utxShouldShow3DPreview()){
        this.current_head = resolved;
        forgeLipSettings.set({ head: this.current_head });
        this.processEventListener<TabLIPEditorStateEventListenerTypes>('onHeadChange', []);
        resolve();
        return;
      }
      KotOR.MDLLoader.loader.load(resolved)
      .then((mdl: KotOR.OdysseyModel) => {
        this.current_head = resolved;
        forgeLipSettings.set({ head: this.current_head });
        // The tab advances the head itself (playback rate, scrubbing).
        this.ui3DRenderer.createModel(mdl, {
          castShadow: true,
          receiveShadow: false,
          animatedByOwner: true,
        }).then((model: KotOR.GpuOdysseyModel) => {

          if(this.head instanceof KotOR.GpuOdysseyModel){
            this.head.parent?.remove(this.head);
            this.head.dispose();
          }

          this.head = model;
          this.head_hook.add(this.head);
          this.box3.setFromObject(this.head);
          this.frameHead();

          this.head.playAnimation('tlknorm', true);

          this.head.userData.gameObject = {
            lipObject: this.lip
          };

          this.processEventListener<TabLIPEditorStateEventListenerTypes>('onHeadLoad', [model]);
          this.processEventListener<TabLIPEditorStateEventListenerTypes>('onHeadChange', []);
          resolve();
        }).catch(resolve)
      }).catch(resolve)
    });
  }

  loadSound(sound = 'nm35aabast06217_'){
    return new Promise<void>( (resolve) => {
      const finishLoad = (buffer?: AudioBuffer, error?: any) => {
        this.audio_buffer = buffer;
        this.processEventListener<TabLIPEditorStateEventListenerTypes>('onAudioLoad', [this, buffer, error]);
        resolve();
      };

      KotOR.AudioLoader.LoadStreamWave(sound).then((data: Uint8Array) => {
        this.audio_name = sound;
        try{
          // decodeAudioData requires an ArrayBuffer, not a Uint8Array.
          // Handle non-zero byteOffset views to avoid a detached-buffer error.
          const ab = (
            data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
              ? data.buffer
              : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
          ) as ArrayBuffer;
          KotOR.AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(
            ab,
            (buffer: AudioBuffer) => finishLoad(buffer),
            (error: any) => finishLoad(undefined, error)
          );
        }catch(error){
          finishLoad(undefined, error);
        }
      }, (error: any) => {
        finishLoad(undefined, error);
      });
    });
  }

  loadSoundFromFile(): Promise<void> {
    return new Promise<void>((resolve) => {
      ForgeFileSystem.OpenFileBuffer({ ext: ['wav', 'mp3'] }).then((data: Uint8Array) => {
        if (!data || data.byteLength === 0) { resolve(); return; }
        const finishLoad = (buffer?: AudioBuffer, error?: any) => {
          this.audio_buffer = buffer;
          if (buffer instanceof AudioBuffer && buffer.duration > this.lip.duration) {
            this.captureUndoSnapshot();
            this.setDuration(buffer.duration);
            if (this.file) this.file.unsaved_changes = true;
          }
          this.processEventListener<TabLIPEditorStateEventListenerTypes>('onAudioLoad', [this, buffer, error]);
          resolve();
        };
        try {
          const af = new KotOR.AudioFile(data);
          af.getPlayableByteStream().then((pcm: Uint8Array) => {
            try {
              const ab = (
                pcm.byteOffset === 0 && pcm.byteLength === pcm.buffer.byteLength
                  ? pcm.buffer
                  : pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)
              ) as ArrayBuffer;
              KotOR.AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(
                ab,
                (buffer: AudioBuffer) => {
                  this.audio_name = '(custom)';
                  finishLoad(buffer);
                },
                (error: any) => finishLoad(undefined, error)
              );
            } catch(error) {
              finishLoad(undefined, error);
            }
          }).catch((error: any) => finishLoad(undefined, error));
        } catch(error) {
          finishLoad(undefined, error);
        }
      }).catch(() => resolve());
    });
  }

  async generatePhonemesFromLoadedAudio(): Promise<TimedPhonemeResult> {
    if (!(this.audio_buffer instanceof AudioBuffer)) {
      const error = "No audio loaded.";
      this.phoneme_generation_error = error;
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationError", [this, error]);
      throw new Error(error);
    }
    this.phoneme_generation_busy = true;
    this.phoneme_generation_error = undefined;
    this.phoneme_generation_progress = { percent: 0, phase: "load", message: "Starting…" };
    this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationStart", [this]);
    this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationProgress", [
      this,
      this.phoneme_generation_progress,
    ]);
    try {
      const dialogText = this.phoneme_dialog_text.trim();
      const result = await this.phonemeService.extractTimedPhonemes(this.audio_buffer, {
        dialogText: dialogText || undefined,
        workerCount: this.rhubarb_worker_count,
        onProgress: (progress) => {
          this.phoneme_generation_progress = progress;
          this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationProgress", [
            this,
            progress,
          ]);
        },
      });
      this.timed_phonemes = result;
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemesGenerated", [this, result]);
      return result;
    } catch (e: any) {
      const message = e?.message || "Unable to generate phonemes.";
      this.phoneme_generation_error = message;
      this.phoneme_generation_busy = false;
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationError", [this, message]);
      throw e;
    }
  }

  setPhonemeDialogText(value: string): void {
    this.phoneme_dialog_text = String(value ?? "");
  }

  setRhubarbConfig(partial: Partial<ForgeLIPSettings>): void {
    if (partial.extendedShapes !== undefined) {
      const raw = String(partial.extendedShapes).toUpperCase();
      this.rhubarb_extended_shapes = ["G", "H", "X"].filter((c) => raw.includes(c)).join("");
    }
    if (partial.includeRestKeys !== undefined) {
      this.rhubarb_include_rest_keys = !!partial.includeRestKeys;
    }
    if (partial.minCueDurationMs !== undefined) {
      this.rhubarb_min_cue_duration_ms = Math.max(0, Math.min(500, Number(partial.minCueDurationMs) || 0));
    }
    if (partial.workerCount !== undefined) {
      const cores =
        typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency)
          ? Math.max(1, navigator.hardwareConcurrency)
          : 8;
      this.rhubarb_worker_count = Math.max(1, Math.min(cores, Math.floor(Number(partial.workerCount) || 1)));
    }
    if (partial.expandFromDialog !== undefined) this.rhubarb_expand_from_dialog = !!partial.expandFromDialog;
    if (partial.splitConsonants !== undefined) this.rhubarb_split_consonants = !!partial.splitConsonants;
    if (partial.phraseOnsetKeys !== undefined) this.rhubarb_phrase_onset_keys = !!partial.phraseOnsetKeys;
    if (partial.timeOffsetMs !== undefined) {
      this.rhubarb_time_offset_ms = Math.max(-200, Math.min(200, Number(partial.timeOffsetMs) || 0));
    }
    if (partial.rekeyAfterGapMs !== undefined) {
      this.rhubarb_rekey_after_gap_ms = Math.max(0, Math.min(500, Number(partial.rekeyAfterGapMs) || 0));
    }
    forgeLipSettings.set({
      extendedShapes: this.rhubarb_extended_shapes,
      includeRestKeys: this.rhubarb_include_rest_keys,
      minCueDurationMs: this.rhubarb_min_cue_duration_ms,
      workerCount: this.rhubarb_worker_count,
      expandFromDialog: this.rhubarb_expand_from_dialog,
      splitConsonants: this.rhubarb_split_consonants,
      phraseOnsetKeys: this.rhubarb_phrase_onset_keys,
      timeOffsetMs: this.rhubarb_time_offset_ms,
      rekeyAfterGapMs: this.rhubarb_rekey_after_gap_ms,
    });
  }

  /** Make keyframes from the sound. What goes wrong is told in the panel, and the keyframes stay as they were. */
  async generateLIPKeyframesFromAudio(): Promise<void> {
    let result: TimedPhonemeResult;
    try {
      result = await this.generatePhonemesFromLoadedAudio();
    } catch (e) {
      console.error("TabLIPEditorState: phonemes", e);
      return;
    }
    const before = [...this.lip.keyframes];
    const duration = this.lip.duration;
    try {
      this.phoneme_generation_progress = { percent: 96, phase: "apply", message: "Applying keyframes…" };
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationProgress", [
        this,
        this.phoneme_generation_progress,
      ]);
      this.applyTimedPhonemesToKeyframes(result);
      this.phoneme_generation_progress = { percent: 100, phase: "done", message: "Done" };
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationProgress", [
        this,
        this.phoneme_generation_progress,
      ]);
    } catch (e: any) {
      console.error("TabLIPEditorState: keyframes", e);
      this.lip.keyframes = before;
      this.lip.duration = duration;
      this.reloadKeyFrames();
      this.phoneme_generation_error = `The keyframes could not be made. ${e?.message || e}`;
      this.phoneme_generation_busy = false;
      this.processEventListener<TabLIPEditorStateEventListenerTypes>("onPhonemeGenerationError", [this, this.phoneme_generation_error]);
    } finally {
      this.phoneme_generation_busy = false;
    }
  }

  applyTimedPhonemesToKeyframes(result: TimedPhonemeResult = this.timed_phonemes as TimedPhonemeResult): void {
    if (!result || !Array.isArray(result.items)) return;
    this.captureUndoSnapshot();
    this.lip.keyframes = [];

    const converted = convertTimedPhonemesToKeyframes(result.items, {
      includeRestKeys: this.rhubarb_include_rest_keys,
      extendedShapes: this.rhubarb_extended_shapes,
      minCueDurationSec: Math.max(0, this.rhubarb_min_cue_duration_ms) / 1000,
      dialogText: this.phoneme_dialog_text,
      expandFromDialog: this.rhubarb_expand_from_dialog,
      splitConsonants: this.rhubarb_split_consonants,
      phraseOnsetKeys: this.rhubarb_phrase_onset_keys,
      timeOffsetSec: this.rhubarb_time_offset_ms / 1000,
      rekeyAfterGapSec: Math.max(0, this.rhubarb_rekey_after_gap_ms) / 1000,
      audio: this.audio_buffer,
      durationSec: this.audio_buffer?.duration || this.lip.duration,
    });
    for (const frame of converted) {
      this.lip.addKeyFrame(frame.time, frame.shape);
    }

    this.lip.reIndexKeyframes();
    this.lip.elapsed = 0;
    const duration = Math.max(this.audio_buffer?.duration || 0, this.lip.keyframes.at(-1)?.time || 0);
    this.lip.duration = Math.max(0.1, duration);

    if (this.lip.keyframes.length) {
      this.selectKeyFrame(this.lip.keyframes[0]);
    } else {
      this.selected_frame = undefined;
    }
    this.setDuration(this.lip.duration);
    this.reloadKeyFrames();
    if (this.file) this.file.unsaved_changes = true;
  }

  /** Put the head in the middle of the view and move back until it fits, with a little room around it. */
  private frameHead = (): void => {
    if(!this.head || this.box3.isEmpty()) return;
    const { camera, orbitControls } = this.ui3DRenderer;
    const center = this.box3.getCenter(new Vector3());
    const size = this.box3.getSize(new Vector3());
    this.head.position.set(-center.x, -center.y, -center.z);
    camera.position.set(0, headViewDistance(size, camera.fov, camera.aspect), 0);
    camera.lookAt(0, 0, 0);
    orbitControls?.target.set(0, 0, 0);
    this.framedFrom.copy(camera.position);
  };

  private framedFrom = new Vector3();

  /** Fit the head again when the view changes shape, unless it was turned or zoomed by hand. */
  private refitHead = (): void => {
    if(this.ui3DRenderer.camera.position.distanceTo(this.framedFrom) < 1e-4) this.frameHead();
  };

  animate(delta: number = 0){
    delta *= this.playbackRate;
    if(this.head){
      this.head.update(delta);
    }

    if(this.lip instanceof KotOR.LIPObject && this.head instanceof KotOR.GpuOdysseyModel){
      const last_time = this.lip.elapsed;

      this.updateLip(0);

      if(this.playing || this.poseFrame){
        this.updateLip(delta);
        if(typeof this.scrubDuration === 'number'){
          this.scrubDuration -= delta;
          if(this.scrubDuration <= 0){
            this.scrubDuration = undefined;
            this.pause();
          }
        }
      }

      if(this.poseFrame){
        this.poseFrame = false;
        this.lip.elapsed = last_time;
      }

      if(this.lip.elapsed > this.lip.duration){
        this.lip.elapsed = this.lip.duration;
        this.stop();
      }
    }

    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onAnimate', [delta]);
  }

  updateLip(delta = 0){
    if(this.lip instanceof KotOR.LIPObject && this.head instanceof KotOR.GpuOdysseyModel){
      // The head poses the mouth on each update (and re-skins); this advances the LIP.
      this.head.lip = this.lip;
      KotOR.LipSyncPlayer.update(this.lip, delta, this.head);
    }
  }

  private resetAudio(){
    try{
      this.source.disconnect();
      this.source.stop(0);
    }catch(e){ }
  }

  play(duration: number|undefined = undefined){

    this.resetAudio();
    this.source = KotOR.AudioEngine.GetAudioEngine().audioCtx.createBufferSource();

    try{
      this.source.buffer = this.audio_buffer;
      this.source.connect(this.gainNode);
      this.gainNode.connect(KotOR.AudioEngine.GetAudioEngine().audioCtx.destination);
      this.source.loop = false;
      this.source.playbackRate.value = this.playbackRate;

      if(this.lip instanceof KotOR.LIPObject){
        this.source.start(0, this.lip.elapsed, duration);
      }else{
        this.source.start(0, 0, duration);
      }
    }catch(e){}

    this.poseFrame = true;
    this.playing = true;
    this.scrubDuration = duration;
    if(this.lip instanceof KotOR.LIPObject){
      if(this.lip.elapsed >= this.lip.duration){
        this.lip.elapsed = 0;
      }
    }

    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onPlay');
  }

  pause(){
    this.resetAudio();
    this.playing = false;
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onPause');
  }

  stop(){
    this.pause();
    if(this.lip instanceof KotOR.LIPObject){
      this.lip.elapsed = 0;
    }
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onStop');
  }

  seek(time: number = 0){

    let was_playing = this.playing;
    this.pause();

    if(this.lip instanceof KotOR.LIPObject){
      if(time > this.lip.duration) time = this.lip.duration;
      if(time < 0) time = 0;
      this.lip.elapsed = time;
      this.poseFrame = true;
    }

    if(was_playing) this.play();
  }

  seekAudio(time: number){
    if(this.source){
      try{
        this.source.start(0, time);
      }catch(e){
        console.error(e);
      }
    }
  }

  keyframeTrackZoomIn(){
    this.timeline_zoom += 25;

    if(this.timeline_zoom > this.max_timeline_zoom){
      this.timeline_zoom = this.max_timeline_zoom;
    }
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onKeyFrameTrackZoomIn', [this]);
  }

  keyframeTrackZoomOut(){
    this.timeline_zoom -= 25;

    if(this.timeline_zoom < this.min_timeline_zoom){
      this.timeline_zoom = this.min_timeline_zoom;
    }
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onKeyFrameTrackZoomOut', [this]);
  }

  selectKeyFrame(keyframe: ILIPKeyFrame){
    if(this.lip.keyframes.indexOf(keyframe) == -1) return;
    this.selected_frame = keyframe;
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onKeyFrameSelect', [keyframe]);
  }

  removeKeyFrame(keyframe: ILIPKeyFrame|undefined){
    if(!keyframe) return;
    this.captureUndoSnapshot();
    if(!this.lip.removeKeyFrame(keyframe)) return;
    if(this.file) this.file.unsaved_changes = true;
    if(this.selected_frame === keyframe){
      if(this.lip.keyframes.length){
        this.selectKeyFrame(this.lip.keyframes[0]);
      }else{
        this.selected_frame = undefined;
      }
    }
    this.reloadKeyFrames();
  }

  setDuration(value: number = 0){
    this.lip.duration = value;
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onDurationChange', [value]);
  }

  selectNextKeyFrame(){
    if(!this.lip.keyframes.length) return;
    let index = this.lip.keyframes.indexOf(this.selected_frame as ILIPKeyFrame);
    if(index == -1){
      this.selectKeyFrame(this.lip.keyframes[0]);
    }else{
      index++;
      if(index < 0) index = 0;
      if(index >= this.lip.keyframes.length){
        index = this.lip.keyframes.length-1;
      }
      this.selectKeyFrame(this.lip.keyframes[index]);
    }
  }

  selectPreviousKeyFrame(){
    if(!this.lip.keyframes.length) return;
    let index = this.lip.keyframes.indexOf(this.selected_frame as ILIPKeyFrame);
    if(index == -1){
      this.selectKeyFrame(this.lip.keyframes[0]);
    }else{
      index--;
      if(index < 0) index = 0;
      if(index >= this.lip.keyframes.length){
        index = this.lip.keyframes.length-1;
      }
      this.selectKeyFrame(this.lip.keyframes[index]);
    }
  }

  addKeyFrame(time: number = 0, shape: number = 0){
    this.captureUndoSnapshot();
    const newFrame = this.lip.addKeyFrame(time, shape);
    this.reloadKeyFrames();
    if(this.file) this.file.unsaved_changes = true;
    return newFrame;
  }

  reloadKeyFrames(){
    this.keyframesSceneGraphNode.setNodes(this.getKeyframesAsSceneGraphNodes());
    this.ui3DRenderer.sceneGraphManager.rebuild();
    this.processEventListener<TabLIPEditorStateEventListenerTypes>('onKeyFramesChange');
  }

  finalizeKeyframeDrag(){
    if(!this.dragging_frame || !this.dragging_frame_snapshot) return;
    if(this.dragging_frame.time !== this.dragging_frame_snapshot.time){
      this.lip.reIndexKeyframes();
      if(this.file) this.file.unsaved_changes = true;
      this.reloadKeyFrames();
    }
  }

  getKeyframesAsSceneGraphNodes(){
    return this.lip.keyframes.map( (frame: ILIPKeyFrame, index: number) => {
      return new SceneGraphNode({
        name: `${index} - ${LIPShapeLabels[frame.shape]}`,
        data: frame,
        onClick: (node: SceneGraphNode) => {
          this.selectKeyFrame(node.data);
        }
      })
    });
  }

  fitDurationToKeyFrames(){
    if(!this.lip.keyframes.length) return;
    const duration = this.lip.keyframes.reduce((a: number, b: ILIPKeyFrame) => Math.max(a, b.time), 0);
    if(duration === this.lip.duration) return;
    this.captureUndoSnapshot();
    this.setDuration(duration);
    if(this.file) this.file.unsaved_changes = true;
  }

  importPHN(): void {
    ForgeFileSystem.OpenFileBuffer({ext: ['phn']}).then( (buffer: Uint8Array ) => {
      const textDecoder = new TextDecoder();
      let data = textDecoder.decode(buffer);
      let eoh = data.indexOf('END OF HEADER');
      if(eoh > -1){
        data = data.slice(eoh + 14);
        let keyframes = data.trim().split('\r\n');

        this.captureUndoSnapshot();
        this.lip.keyframes = [];
        let last_shape = PHN_INVALID;

        for(let i = 0; i < keyframes.length; i++){
          let keyframe_data = keyframes[i].trim().split(' ');
          if(keyframe_data.length < 3){
            continue;
          }

          const keyframeTime = parseFloat(keyframe_data[0]) * .001;
          const keyframeEndTime = parseFloat(keyframe_data[1]) * .001;
          const shape = mapPhonemeToShape(keyframe_data[2], last_shape);

          if(shape == last_shape || shape == PHN_INVALID){
            continue;
          }

          this.lip.addKeyFrame(keyframeTime, shape);
          this.lip.duration = keyframeEndTime;

          last_shape = shape;
        }

        this.lip.reIndexKeyframes();
        if(this.lip.keyframes.length){
          this.selectKeyFrame(this.lip.keyframes[0]);
        }else{
          this.selected_frame = undefined;
        }
        this.lip.elapsed = 0;
        this.setDuration(this.lip.duration);
        this.reloadKeyFrames();
        if(this.file) this.file.unsaved_changes = true;
      }
    });
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(this.lip){
      return this.lip.toExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  destroy(): void {
    super.destroy();
    this.ui3DRenderer.removeEventListener('onBeforeRender', this.animate);
    this.ui3DRenderer.removeEventListener('onResize', this.refitHead);
    this.ui3DRenderer.destroy();
  }

}
