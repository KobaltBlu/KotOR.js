import { BIKObject } from "@engine/video/BIKObject";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { YUVFrame, computeBinkFrameLayout, binkChromaVisibleWidth } from "@engine/video/BinkVideoDecoder";
import { MainMovies } from "@engine/games/kotor/menu/MainMovies";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import type { MovieFrame } from "@engine/video/MovieFrame";
import { sharedMovies } from "@engine/multiplayer/multiplayerRole";
import { BootTimeline } from "@core/utility/BootTimeline";

/**
 * VideoManager class.
 *
 * Manages BIK video playback in the game engine. The decoded frame is kept
 * in {@link VideoManager.movieFrame}, which the renderer draws over the screen.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file VideoManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class VideoManager {

  static bikObject: BIKObject | null = null;

  static movieQueue: { name: string; skippable: boolean }[] = [];
  static currentMovie: { name: string; skippable: boolean } | null = null;
  static isPlaying: boolean = false;
  static lastEngineMode: EngineMode = EngineMode.GUI;

  /** Video dimensions from the BIK header. */
  private static videoWidth: number = 640;
  private static videoHeight: number = 480;

  private static onQueueComplete?: Function;

  /** The frame being shown: YUV planes the renderer uploads, fitted to the screen at the video's aspect. */
  static readonly movieFrame: MovieFrame = {
    visible: false, width: 0, height: 0,
    y: new Uint8Array(0), u: new Uint8Array(0), v: new Uint8Array(0),
    yWidth: 0, yHeight: 0, cWidth: 0, cHeight: 0, yScale: 1, uvScale: 1, revision: 0,
  };

  /**
   * Size the YUV planes for the video (called when the BIK header is ready).
   */
  static initVideoTextures(width: number, height: number): void {
    VideoManager.videoWidth = width;
    VideoManager.videoHeight = height;

    const { yStride, cStride, yBh, cBh } = computeBinkFrameLayout(width, height);

    const yBuffer = new Uint8Array(yStride * yBh);
    const uBuffer = new Uint8Array(cStride * cBh);
    const vBuffer = new Uint8Array(cStride * cBh);
    uBuffer.fill(128);
    vBuffer.fill(128);
    Object.assign(VideoManager.movieFrame, {
      width, height, y: yBuffer, u: uBuffer, v: vBuffer,
      yWidth: yStride, yHeight: yBh, cWidth: cStride, cHeight: cBh,
      // Sample only visible pixels; exclude horizontal stride padding (floor-half chroma).
      yScale: width / yStride, uvScale: binkChromaVisibleWidth(width) / cStride,
    });
    VideoManager.movieFrame.revision++;
  }

  /**
   * Copy a decoded YUV frame into the planes.
   */
  static updateVideoTextures(yuv: YUVFrame): void {
    const frame = VideoManager.movieFrame;
    if (!frame.y.length) return;
    frame.y.set(yuv.y.subarray(0, frame.y.length));
    frame.u.set(yuv.u.subarray(0, frame.u.length));
    frame.v.set(yuv.v.subarray(0, frame.v.length));
    frame.yScale = yuv.width / yuv.linesizeY;
    frame.uvScale = binkChromaVisibleWidth(yuv.width) / yuv.linesizeU;
    frame.revision++;
  }

  /**
   * Play a BIK video
   * @param movieName - The name of the BIK file to play (without extension)
   * @param onComplete - Optional callback when video completes
   * @returns Promise that resolves when video starts playing
   */
  static async playMovie(movieName: string, skipable: boolean = false, onComplete?: Function): Promise<void> {
    console.log('VideoManager.playMovie: Playing movie:', movieName);
    if (this.isPlaying) {
      console.warn('VideoManager.playMovie: A video is already playing');
      return;
    }

    try {
      this.bikObject = new BIKObject();

      const onReady = (width: number, height: number) => {
        VideoManager.initVideoTextures(width, height);
      };

      if (GameState.Mode != EngineMode.MOVIE) {
        this.lastEngineMode = GameState.Mode;
        EngineModeController.SetEngineMode(EngineMode.MOVIE);
      }


      this.currentMovie = { name: movieName, skippable: skipable };
      this.isPlaying = true;
      // PlayMovie: SetSoundMode(3) when not skippable
      AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 0);
      // AddMovieToExoArrayList → SetMovieShown
      MainMovies.setMovieShown(movieName, true);
      sharedMovies()?.started(movieName, skipable);
      const finish = () => {
        this.isPlaying = false;
        this.onMovieComplete();
        if (typeof onComplete === 'function') {
          onComplete();
        }
      };
      await this.bikObject.play(movieName, () => {
        // The last picture stays up while other players are still watching.
        const others = sharedMovies()?.ended();
        if(others) void others.then(finish);
        else finish();
      }, onReady);

      // Nothing is left to show when it could not be played.
      VideoManager.movieFrame.visible = !!this.bikObject;
      if(!BootTimeline.has('first movie')) BootTimeline.mark('first movie');

    } catch (error) {
      console.error('VideoManager.playMovie: Failed to play movie:', error);
      void sharedMovies()?.ended();
      this.cleanup();
      throw error;
    }
  }

  /**
   * Stop the currently playing video
   */
  static stopMovie(): void {
    if (this.bikObject) {
      this.bikObject.stop();
    }
    this.cleanup();
  }

  /**
   * Skip the currently playing video (if skippable)
   */
  static skipMovie(): void {
    if (!this.currentMovie?.skippable) {
      return;
    }
    if (sharedMovies()?.skip()) return;
    this.endMovie();
  }

  /** Break off this movie and go on to the next */
  static endMovie(): void {
    this.stopMovie();
    this.playNextMovie();
  }

  /**
   * Queue a movie to be played
   */
  static queueMovie(movieName: string, skippable: boolean = false): void {
    if (!movieName) return;
    this.movieQueue.push({ name: movieName, skippable });
  }

  static async playNextMovie(): Promise<boolean> {
    if (this.movieQueue.length === 0){
      this.isPlaying = false;
      if(typeof this.onQueueComplete === 'function'){
        console.log('VideoManager.playNextMovie: Queue complete');
        const onComplete = this.onQueueComplete;
        this.onQueueComplete = undefined;
        onComplete();
      }
      return false;
    };
    const movie = this.movieQueue.shift()!;
    console.log('VideoManager.playNextMovie: Playing movie:', movie);
    try {
      await this.playMovie(movie.name, movie.skippable, () => {
        console.log('VideoManager.playNextMovie: Movie completed:', movie);
        this.playNextMovie();
      });
    } catch (error) {
      console.error('VideoManager.playNextMovie: Failed to play movie:', error);
      return await this.playNextMovie();
    }
    return true;
  }

  static async playMovieQueue( onComplete?: Function ): Promise<void> {
    this.onQueueComplete = onComplete;
    if (this.movieQueue.length === 0){
      if(typeof this.onQueueComplete === 'function'){
        console.log('VideoManager.playNextMovie: Queue complete');
        this.onQueueComplete();
        this.onQueueComplete = undefined;
      }
      return;
    }
    await this.playNextMovie();
  }

  static isMoviePlaying(): boolean {
    return this.isPlaying;
  }

  /**
   * Update the video manager (called from game loop)
   * @param delta - Time delta in seconds (unused; BIK uses wall clock / audio clock)
   */
  static update(delta: number): void {
    if (!this.bikObject || !this.isPlaying) return;
    const bik = this.bikObject;
    bik.update(delta);
    if (!this.isPlaying) return;
    const frame = bik.getCurrentFrame();
    if (frame) {
      VideoManager.updateVideoTextures(frame);
    }
  }

  /** Viewport resize: the renderer fits the frame each draw, so nothing to do. */
  static resize(_viewportWidth: number, _viewportHeight: number): void {}

  private static onMovieComplete(): void {
    this.cleanup();
  }

  private static cleanup(): void {
    VideoManager.movieFrame.visible = false;

    if (this.bikObject) {
      this.bikObject.dispose();
      this.bikObject = null;
    }

    this.currentMovie = null;
    this.isPlaying = false;
    // after PlayMovie: SetSoundMode(0) → ResumeAllSounds
    AudioEngine.SetSoundMode(SoundMode.POP, 0);

    // Between queued movies stay in movie mode: the gap while the next one
    // loads is black, not a GUI frame with the cursor on it. Likewise when the
    // intro ends (or is skipped) before the menus and cursor have loaded.
    if (GameState.Mode === EngineMode.MOVIE && !this.movieQueue.length && !GameState.loadingBehindIntro) {
      EngineModeController.RestoreEnginePlayMode();
    }
  }

}
