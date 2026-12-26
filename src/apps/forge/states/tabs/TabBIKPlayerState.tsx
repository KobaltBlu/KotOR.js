import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { TabBIKPlayer } from "@apps/forge/components/tabs/tab-bik-player/TabBIKPlayer";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";

export type MovieStatus = "loading" | "playing" | "paused" | "seeking" | "ended" | "stopped" | "error";

/**
 * Tab state for the BIK video player. Loads the opened EditorFile into a BIKObject
 * and plays from buffer via playFromBuffer. The tab content view renders the
 * video to a canvas and provides the playback controls.
 */
export class TabBIKPlayerState extends TabState {
  tabName: string = "BIK Video Player";
  bikObject: KotOR.BIKObject;
  /** Why the movie can't be shown. */
  error: string = "";
  duration: number = 0;
  volume: number = 1;
  muted: boolean = false;
  private loading = false;
  private ended = false;

  constructor(options: BaseTabStateOptions = {}) {
    super(options);
    this.isClosable = true;
    this.bikObject = new KotOR.BIKObject();
    this.bikObject.onError = (message) => { this.error = message; };
    this.setContentView(<TabBIKPlayer tab={this}></TabBIKPlayer>);
    // Tabs brought back when Forge starts wait: nobody pressed anything yet.
    const asked = typeof navigator === "undefined" || navigator.userActivation?.hasBeenActive !== false;
    this.openFile(undefined, { paused: !asked });
    if (this.file instanceof EditorFile) {
      this.tabName = this.file.getFilename();
    }
    // Out of sight nothing draws the picture, so the sound shouldn't run on alone.
    this.addEventListener("onTabHide", () => this.bikObject.pause());
  }

  get status(): MovieStatus {
    if (this.error) return "error";
    if (this.loading) return "loading";
    if (this.bikObject.seeking) return "seeking";
    if (this.bikObject.isPlaying) return this.bikObject.paused ? "paused" : "playing";
    return this.ended ? "ended" : "stopped";
  }

  /** Read the current (or given) EditorFile and play it from the start, or from `at` seconds. */
  openFile(file?: EditorFile, options: { at?: number; paused?: boolean } = {}) {
    return new Promise<void>((resolve, reject) => {
      const target = file ?? this.file;
      if (!(target instanceof EditorFile)) {
        resolve();
        return;
      }
      if (this.file !== target) this.file = target;
      this.error = "";
      this.ended = false;
      this.loading = true;
      this.loadEditorFile(target, "bik", (response) => {
        const buffer = response?.buffer;
        if (!buffer?.length) {
          throw new Error("The file is empty.");
        }
        this.applyVolume();
        this.bikObject.playFromBuffer(
          // A copy: the decoder takes the buffer away with it.
          buffer.slice().buffer as ArrayBuffer,
          () => {
            this.loading = false;
            this.ended = !this.error;
            if (this.error) this.bikObject.stop();
            this.processEventListener("onEditorFileLoad");
          },
          () => {
            const { frameCount } = this.bikObject.header!;
            this.duration = this.bikObject.fps > 0 ? frameCount / this.bikObject.fps : 0;
            this.processEventListener("onEditorFileLoad");
          }
        ).then(() => {
          this.loading = false;
          if (options.paused || !this.visible) this.bikObject.pause();
          if (options.at) this.bikObject.seek(options.at);
        });
        resolve();
      }).catch(reject);
    });
  }

  /** Pause, play on, or play again from the start once it has ended. */
  togglePlay() {
    // The browser holds sound back until something is pressed.
    const ctx = KotOR.AudioEngine.GetAudioEngine()?.audioCtx as AudioContext | undefined;
    if (ctx?.state === "suspended") void ctx.resume?.();
    if (!this.bikObject.isPlaying) {
      if (!this.loading) void this.openFile();
    } else if (this.bikObject.paused) {
      this.bikObject.resume();
    } else {
      this.bikObject.pause();
    }
  }

  seek(seconds: number) {
    if (this.bikObject.isPlaying) this.bikObject.seek(seconds);
    else if (!this.loading) void this.openFile(undefined, { at: seconds, paused: true });
  }

  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = false;
    this.applyVolume();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.applyVolume();
  }

  private applyVolume() {
    this.bikObject.setVolume(this.muted ? 0 : this.volume);
  }

  stop() {
    this.bikObject?.stop();
    this.bikObject.playbackPosition = 0;
    this.ended = false;
  }

  destroy() {
    this.bikObject?.dispose();
    super.destroy();
  }
}
