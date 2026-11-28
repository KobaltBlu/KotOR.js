import * as THREE from "three";
import { Vector2 } from "@math";
import { BIKObject } from "@engine/video/BIKObject";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { YUVFrame, computeBinkFrameLayout, binkChromaVisibleWidth } from "@engine/video/binkvideo";
import { MainMovies } from "@engine/games/kotor/menu/MainMovies";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import type { MovieFrame } from "@engine/video/MovieFrame";

/**
 * VideoManager class.
 *
 * Manages BIK video playback in the game engine.
 * Owns Three.js video planes, YUV textures, and shader material; adds them to
 * scene_movie for the GUI render pass (same approach as FadeOverlayManager).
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

  // Three.js: video and background planes (owned here, added to scene_movie when playing)
  private static videoPlane: THREE.Mesh | null = null;
  private static backPlane: THREE.Mesh | null = null;
  private static geometry: THREE.PlaneGeometry | null = null;
  private static material: THREE.ShaderMaterial | null = null;
  private static backPlaneMaterial: THREE.MeshBasicMaterial | null = null;
  private static yTex: THREE.DataTexture | null = null;
  private static uTex: THREE.DataTexture | null = null;
  private static vTex: THREE.DataTexture | null = null;
  /** Video dimensions from BIK header (for aspect-ratio resize) */
  private static videoWidth: number = 640;
  private static videoHeight: number = 480;

  private static onQueueComplete?: Function;

  /** Renderer-neutral: the frame being shown (planes shared with the textures above). */
  static readonly movieFrame: MovieFrame = {
    visible: false, width: 0, height: 0,
    y: new Uint8Array(0), u: new Uint8Array(0), v: new Uint8Array(0),
    yWidth: 0, yHeight: 0, cWidth: 0, cHeight: 0, yScale: 1, uvScale: 1, revision: 0,
  };

  /**
   * Create or reuse Three.js planes and material. Call before adding to scene.
   */
  private static ensureVideoPlanes(): void {
    if (VideoManager.videoPlane) return;

    VideoManager.geometry = new THREE.PlaneGeometry(1, 1, 1, 1);
    // ShaderMaterial (not Raw) so Three remaps GLSL1→3 under WebGL2.
    VideoManager.material = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec2 v_texCoord;
        void main() {
          v_texCoord = vec2(uv.x, 1.0 - uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }
      `,
      fragmentShader: `
        varying vec2 v_texCoord;
        uniform sampler2D yTex;
        uniform sampler2D uTex;
        uniform sampler2D vTex;
        uniform vec2 uYTexSize;
        uniform vec2 uYScale;
        uniform vec2 uUVScale;
        uniform float uSharpness;
        void main() {
          vec2 yCoord = vec2(v_texCoord.x * uYScale.x, v_texCoord.y);
          vec2 uvCoord = vec2(v_texCoord.x * uUVScale.x, v_texCoord.y);
          vec2 texel = 1.0 / uYTexSize;
          float yC = texture2D(yTex, yCoord).r;
          float y = yC;
          if (uSharpness > 0.0) {
            float yL = texture2D(yTex, yCoord - vec2(texel.x, 0.0)).r;
            float yR = texture2D(yTex, yCoord + vec2(texel.x, 0.0)).r;
            float yT = texture2D(yTex, yCoord + vec2(0.0, texel.y)).r;
            float yB = texture2D(yTex, yCoord - vec2(0.0, texel.y)).r;
            y = yC + uSharpness * (4.0 * yC - yL - yR - yT - yB);
            y = clamp(y, 0.0, 1.0);
          }
          float u = texture2D(uTex, uvCoord).r;
          float v = texture2D(vTex, uvCoord).r;
          vec3 R_cf = vec3(1.164383,  0.000000,  1.596027);
          vec3 G_cf = vec3(1.164383, -0.391762, -0.812968);
          vec3 B_cf = vec3(1.164383,  2.017232,  0.000000);
          vec3 offset = vec3(-0.0625, -0.5, -0.5);
          vec3 yuv = vec3(y, u, v) + offset;
          vec4 fragcolor = vec4(0.0, 0.0, 0.0, 1.0);
          fragcolor.r = dot(yuv, R_cf);
          fragcolor.g = dot(yuv, G_cf);
          fragcolor.b = dot(yuv, B_cf);
          gl_FragColor = clamp(fragcolor, 0.0, 1.0);
        }
      `,
      uniforms: {
        yTex: { value: null as THREE.DataTexture | null },
        uTex: { value: null as THREE.DataTexture | null },
        vTex: { value: null as THREE.DataTexture | null },
        uYTexSize: { value: new Vector2(1, 1) },
        uYScale: { value: new Vector2(1, 1) },
        uUVScale: { value: new Vector2(1, 1) },
        uSharpness: { value: 0.35 },
      },
    });

    VideoManager.videoPlane = new THREE.Mesh(VideoManager.geometry, VideoManager.material);
    VideoManager.videoPlane.position.z = 498;
    VideoManager.videoPlane.visible = false;
    commitGuiTransform(VideoManager.videoPlane);

    VideoManager.backPlaneMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
    VideoManager.backPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 1, 1),
      VideoManager.backPlaneMaterial,
    );
    VideoManager.backPlane.position.z = 497;
    VideoManager.backPlane.visible = false;
    commitGuiTransform(VideoManager.backPlane);
  }

  /**
   * Initialize YUV textures for the current video dimensions (called when BIK header is ready).
   */
  static initVideoTextures(width: number, height: number): void {
    VideoManager.ensureVideoPlanes();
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
      yScale: width / yStride, uvScale: binkChromaVisibleWidth(width) / cStride,
    });
    VideoManager.movieFrame.revision++;

    if (VideoManager.yTex) VideoManager.yTex.dispose();
    if (VideoManager.uTex) VideoManager.uTex.dispose();
    if (VideoManager.vTex) VideoManager.vTex.dispose();

    // RedFormat (R8) on WebGL2; LuminanceFormat on WebGL1 fallback.
    const planeFormat = GameState.renderer?.capabilities?.isWebGL2
      ? THREE.RedFormat
      : THREE.LuminanceFormat;
    VideoManager.yTex = new THREE.DataTexture(yBuffer, yStride, yBh, planeFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter);
    VideoManager.uTex = new THREE.DataTexture(uBuffer, cStride, cBh, planeFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter);
    VideoManager.vTex = new THREE.DataTexture(vBuffer, cStride, cBh, planeFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter);

    if (VideoManager.material?.uniforms) {
      VideoManager.material.uniforms.yTex.value = VideoManager.yTex;
      VideoManager.material.uniforms.uTex.value = VideoManager.uTex;
      VideoManager.material.uniforms.vTex.value = VideoManager.vTex;
      VideoManager.material.uniforms.uYTexSize.value.set(yStride, yBh);
      // Sample only visible pixels; exclude horizontal stride padding (floor-half chroma).
      VideoManager.material.uniforms.uYScale.value.set(width / yStride, 1);
      VideoManager.material.uniforms.uUVScale.value.set(binkChromaVisibleWidth(width) / cStride, 1);
      VideoManager.yTex.needsUpdate = true;
      VideoManager.uTex.needsUpdate = true;
      VideoManager.vTex.needsUpdate = true;
      VideoManager.material.uniformsNeedUpdate = true;
    }
  }

  /**
   * Upload a decoded YUV frame to the textures.
   */
  static updateVideoTextures(yuv: YUVFrame): void {
    if (!VideoManager.yTex || !VideoManager.uTex || !VideoManager.vTex || !VideoManager.material) return;
    const yBh = ((VideoManager.videoHeight + 7) >> 3) << 3;
    VideoManager.yTex.image.data.set(yuv.y);
    VideoManager.uTex.image.data.set(yuv.u);
    VideoManager.vTex.image.data.set(yuv.v);
    const frame = VideoManager.movieFrame;
    frame.yScale = yuv.width / yuv.linesizeY;
    frame.uvScale = binkChromaVisibleWidth(yuv.width) / yuv.linesizeU;
    frame.revision++;
    VideoManager.yTex.needsUpdate = true;
    VideoManager.uTex.needsUpdate = true;
    VideoManager.vTex.needsUpdate = true;
    if (VideoManager.material.uniforms?.uYTexSize) {
      VideoManager.material.uniforms.uYTexSize.value.set(yuv.linesizeY, yBh);
      VideoManager.material.uniforms.uYScale.value.set(yuv.width / yuv.linesizeY, 1);
      VideoManager.material.uniforms.uUVScale.value.set(binkChromaVisibleWidth(yuv.width) / yuv.linesizeU, 1);
      VideoManager.material.uniformsNeedUpdate = true;
    }
  }

  /**
   * Resize video and back planes to fit viewport (contain aspect ratio).
   * Uses current video dimensions (set by initVideoTextures).
   */
  static resizeVideo(viewportWidth: number, viewportHeight: number): void {
    if (!VideoManager.videoPlane || !VideoManager.backPlane) return;
    const videoAspect = VideoManager.videoWidth / VideoManager.videoHeight;
    const windowAspect = viewportWidth / viewportHeight;
    if (videoAspect >= windowAspect) {
      VideoManager.videoPlane.scale.x = viewportWidth;
      VideoManager.videoPlane.scale.y = viewportWidth / videoAspect;
    } else {
      VideoManager.videoPlane.scale.y = viewportHeight;
      VideoManager.videoPlane.scale.x = viewportHeight * videoAspect;
    }
    VideoManager.backPlane.scale.x = viewportWidth;
    VideoManager.backPlane.scale.y = viewportHeight;
    commitGuiTransform(VideoManager.videoPlane);
    commitGuiTransform(VideoManager.backPlane);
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
      VideoManager.ensureVideoPlanes();
      GameState.scene_movie.add(VideoManager.backPlane!);
      GameState.scene_movie.add(VideoManager.videoPlane!);

      this.bikObject = new BIKObject();

      const onReady = (width: number, height: number) => {
        VideoManager.initVideoTextures(width, height);
        const w = GameState.ResolutionManager?.getViewportWidth?.() ?? window.innerWidth;
        const h = GameState.ResolutionManager?.getViewportHeight?.() ?? window.innerHeight;
        VideoManager.resizeVideo(w, h);
      };

      if (GameState.Mode != EngineMode.MOVIE) {
        this.lastEngineMode = GameState.Mode;
        EngineModeController.SetEngineMode(EngineMode.MOVIE);
      }


      this.currentMovie = { name: movieName, skippable: skipable };
      this.isPlaying = true;
      // ExecuteCommandPlayMovie: SetSoundMode(3) when not skippable
      AudioEngine.SetSoundMode(SoundMode.PAUSE_LOAD, 0);
      // AddMovieToExoArrayList → SetMovieShown
      MainMovies.setMovieShown(movieName, true);
      await this.bikObject.play(movieName, () => {
        this.isPlaying = false;
        this.onMovieComplete();
        if (typeof onComplete === 'function') {
          onComplete();
        }
      }, onReady);

      VideoManager.videoPlane!.visible = true;
      VideoManager.backPlane!.visible = true;
      VideoManager.movieFrame.visible = true;

    } catch (error) {
      console.error('VideoManager.playMovie: Failed to play movie:', error);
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

  /**
   * Call when window/viewport is resized (e.g. from ViewportController.EventOnResize).
   * Resizes video planes if a movie is playing.
   */
  static resize(viewportWidth: number, viewportHeight: number): void {
    if (this.bikObject && this.isPlaying) {
      VideoManager.resizeVideo(viewportWidth, viewportHeight);
    }
  }

  private static onMovieComplete(): void {
    this.cleanup();
  }

  private static cleanup(): void {
    if (VideoManager.videoPlane?.parent) {
      VideoManager.videoPlane.parent.remove(VideoManager.videoPlane);
    }
    if (VideoManager.backPlane?.parent) {
      VideoManager.backPlane.parent.remove(VideoManager.backPlane);
    }
    if (VideoManager.videoPlane) VideoManager.videoPlane.visible = false;
    if (VideoManager.backPlane) VideoManager.backPlane.visible = false;
    VideoManager.movieFrame.visible = false;

    if (this.bikObject) {
      this.bikObject.dispose();
      this.bikObject = null;
    }

    this.currentMovie = null;
    this.isPlaying = false;
    // after PlayMovie: SetSoundMode(0) → ResumeAllSounds
    AudioEngine.SetSoundMode(SoundMode.POP, 0);

    if (GameState.Mode === EngineMode.MOVIE) {
      EngineModeController.RestoreEnginePlayMode();
    }
  }

}
