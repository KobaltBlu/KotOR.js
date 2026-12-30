import { BIKObject } from "@engine/video/BIKObject";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { YUVFrame, computeBinkFrameLayout, binkChromaVisibleWidth } from "@engine/video/BinkVideoDecoder";
import { MainMovies } from "@engine/games/kotor/menu/MainMovies";
import { noteQueuedMovie } from "@engine/games/tsl/titleScreen";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import type { MovieFrame } from "@engine/video/MovieFrame";
import { sharedMovies } from "@engine/multiplayer/multiplayerRole";
import { BootTimeline } from "@core/utility/BootTimeline";
import { isEvilEndingMusicWanted } from "@engine/audio/coverMusic";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";

interface QueuedMovie {
  name: string;
  skippable: boolean;
}

interface MovieBatch {
  movies: QueuedMovie[];
  /** Music picked to play through movies carries on. */
  keepMusic?: boolean;
  /** Skipping goes on to the next movie, rather than past all of them. */
  separateSkips: boolean;
  onComplete?: Function;
  onStart?: () => void;
}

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

  static movieQueue: QueuedMovie[] = [];
  static currentMovie: QueuedMovie | null = null;
  static isPlaying: boolean = false;
  static lastEngineMode: EngineMode = EngineMode.GUI;
  /** The movie stands still because the window is not the active one. */
  private static held: boolean = false;
  /** What to do when the current movie ends. */
  private static currentOnComplete?: Function;

  /** Video dimensions from the BIK header. */
  private static videoWidth: number = 640;
  private static videoHeight: number = 480;

  /** Movies started together, by one script command or one module change. */
  private static batches: MovieBatch[] = [];
  private static batch?: MovieBatch;
  private static idleWaiters: (() => void)[] = [];
  /** The batches wait for players who are still on their way here. */
  private static isGathering: boolean = false;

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

  /** The INI's Disable Movies: none are played, queued or marked as seen. */
  private static moviesDisabled(): boolean {
    return !!parseInt(GameState.iniConfig?.getProperty('Game Options.Disable Movies'));
  }

  /**
   * Play a BIK video
   * @param movieName - The name of the BIK file to play (without extension)
   * @param onComplete - Optional callback when video completes
   * @returns Promise that resolves when video starts playing
   */
  static async playMovie(movieName: string, skipable: boolean = false, onComplete?: Function): Promise<void> {
    if (this.moviesDisabled()) {
      onComplete?.();
      return;
    }
    console.log('VideoManager.playMovie: Playing movie:', movieName);
    if (this.isPlaying) {
      console.warn('VideoManager.playMovie: A video is already playing');
      return;
    }

    try {
      this.bikObject = new BIKObject();
      this.bikObject.silent = isEvilEndingMusicWanted();

      const onReady = (width: number, height: number) => {
        VideoManager.initVideoTextures(width, height);
      };

      if (GameState.Mode != EngineMode.MOVIE) {
        this.lastEngineMode = GameState.Mode;
        EngineModeController.SetEngineMode(EngineMode.MOVIE);
      }


      this.currentMovie = { name: movieName, skippable: skipable };
      this.currentOnComplete = onComplete;
      this.isPlaying = true;
      // PlayMovie: SetSoundMode(3) when not skippable
      AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, this.batch?.keepMusic ? 1 : 0);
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
   * The window stopped being the active one, or became it again. The movie
   * stops meanwhile; afterwards TSL goes on from the same frame, and K1 plays
   * the interrupted movie again from its beginning.
   */
  static holdForFocus(hold: boolean): void {
    if (hold) {
      if (this.held || !this.isPlaying) return;
      this.held = true;
      AudioEngine.HoldAllSounds(true);
      return;
    }
    if (!this.held) return;
    this.releaseHold();
    if (GameState.GameKey !== GameEngineType.TSL && this.bikObject?.isPlaying) this.restartMovie();
  }

  private static releaseHold(): void {
    if (!this.held) return;
    this.held = false;
    AudioEngine.HoldAllSounds(false);
  }

  private static restartMovie(): void {
    const movie = this.currentMovie;
    const onComplete = this.currentOnComplete;
    if (!movie || !this.bikObject) return;
    this.bikObject.stop();
    this.bikObject.dispose();
    this.bikObject = null;
    this.isPlaying = false;
    this.movieFrame.visible = false;
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    void this.playMovie(movie.name, movie.skippable, onComplete).catch(() => onComplete?.());
  }

  /**
   * Skip the currently playing video (if skippable)
   */
  static skipMovie(): void {
    if (!this.currentMovie?.skippable) {
      return;
    }
    if (sharedMovies()?.skip()) return;
    this.passMovie();
  }

  /** What a skip leads to: the next movie, or the end of all that play together. */
  static passMovie(): void {
    if (this.batch && !this.batch.separateSkips) this.batch.movies = [];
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
    if (!movieName || this.moviesDisabled()) return;
    noteQueuedMovie(movieName);
    this.movieQueue.push({ name: movieName, skippable });
  }

  static async playNextMovie(): Promise<boolean> {
    for (;;) {
      if (!this.batch) {
        this.batch = this.batches.shift();
        this.batch?.onStart?.();
      }
      const batch = this.batch;
      if (!batch) {
        this.isPlaying = false;
        this.settleIdle();
        return false;
      }
      const movie = batch.movies.shift();
      if (!movie) {
        this.batch = undefined;
        batch.onComplete?.();
        continue;
      }
      console.log('VideoManager.playNextMovie: Playing movie:', movie);
      try {
        await this.playMovie(movie.name, movie.skippable, () => {
          console.log('VideoManager.playNextMovie: Movie completed:', movie);
          this.playNextMovie();
        });
        return true;
      } catch (error) {
        console.error('VideoManager.playNextMovie: Failed to play movie:', error);
      }
    }
  }

  /** Play the queued movies, after any that are already under way. */
  static async playMovieQueue( onComplete?: Function, separateSkips: boolean = true ): Promise<void> {
    await this.startBatch({ movies: this.movieQueue.splice(0), separateSkips, onComplete });
  }

  /** A script's PlayMovieQueue. `music` starts along with the movies. */
  static async playScriptQueue(separateSkips: boolean, music?: () => void): Promise<void> {
    const batch: MovieBatch = { movies: this.movieQueue.splice(0), separateSkips };
    if (this.holdsBatch(batch, music)) return;
    music?.();
    await this.startBatch(batch);
  }

  /**
   * A script's PlayMovie. The games hold the script until the movie ends, so
   * several in a row play one after the other.
   */
  static async playScriptMovie(movieName: string, keepMusic: boolean = false): Promise<void> {
    if (!movieName || this.moviesDisabled()) return;
    const batch: MovieBatch = { movies: [{ name: movieName, skippable: true }], separateSkips: true, keepMusic };
    if (!this.holdsBatch(batch)) await this.startBatch(batch);
  }

  /** In multiplayer nobody misses the movies that greet them in a new area. */
  private static holdsBatch(batch: MovieBatch, onStart?: () => void): boolean {
    if (!batch.movies.length || !sharedMovies()?.holds?.()) return false;
    this.isGathering = true;
    this.batches.push({ ...batch, onStart });
    return true;
  }

  /** Everyone is here. Returns whether a movie begins now. */
  static playHeld(): boolean {
    if (!this.isGathering) return false;
    this.isGathering = false;
    void this.playNextMovie();
    return this.isPlaying;
  }

  /** The area they belong to is gone. */
  static dropHeld(): void {
    if (!this.isGathering) return;
    this.isGathering = false;
    this.batches = [];
    this.settleIdle();
  }

  private static async startBatch(batch: MovieBatch): Promise<void> {
    this.batches.push(batch);
    if (!this.batch && !this.isPlaying) await this.playNextMovie();
  }

  private static hasMoviesLeft(): boolean {
    return !!this.batch?.movies.length || this.batches.some((batch) => batch.movies.length > 0);
  }

  /** Is a movie playing or about to. */
  static isBusy(): boolean {
    return this.isPlaying || !!this.batch || this.batches.length > 0;
  }

  /** Resolves once no movie is playing or about to. */
  static whenIdle(): Promise<void> {
    if (!this.isBusy()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private static settleIdle(): void {
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }

  static isMoviePlaying(): boolean {
    return this.isPlaying;
  }

  /**
   * Update the video manager (called from game loop)
   * @param delta - Time delta in seconds (unused; BIK uses wall clock / audio clock)
   */
  static update(delta: number): void {
    if (!this.bikObject || !this.isPlaying || this.held) return;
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
    this.releaseHold();

    if (this.bikObject) {
      this.bikObject.dispose();
      this.bikObject = null;
    }

    this.currentMovie = null;
    this.currentOnComplete = undefined;
    this.isPlaying = false;
    // after PlayMovie: SetSoundMode(0) → ResumeAllSounds
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    if (isEvilEndingMusicWanted()) AudioEngine.Unmute(AudioEngineChannel.MOVIE);

    // Between queued movies stay in movie mode: the gap while the next one
    // loads is black, not a GUI frame with the cursor on it. Likewise when the
    // intro ends (or is skipped) before the menus and cursor have loaded.
    if (GameState.Mode === EngineMode.MOVIE && !this.hasMoviesLeft() && !GameState.loadingBehindIntro) {
      // A module change goes on loading behind its movies.
      if (GameState.loadingModule) EngineModeController.SetEngineMode(EngineMode.LOADING);
      else EngineModeController.RestoreEnginePlayMode();
    }
    if (!this.batch && !this.batches.length) this.settleIdle();
  }

}
