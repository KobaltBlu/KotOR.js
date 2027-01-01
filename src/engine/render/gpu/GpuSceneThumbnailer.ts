import { GPUContext } from "@gpu";
import { GpuGUI3DView, type GUI3DViewSource } from "@engine/render/gpu/GpuGUI3DView";
import { RingDistortionTexture } from "@engine/render/gpu/GpuDistortionTexture";
import { TXI } from "@core/resource/TXI";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { MDLLoader } from "@engine/loaders";
import type { GameModelOptions } from "@engine/render/gpu/GameModels";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";

type RGB = { r: number; g: number; b: number };

/** A scene to photograph: its models, camera and preview lighting. */
export interface ThumbnailSource {
  scene: GUI3DViewSource['scene'];
  currentCamera: GUI3DViewSource['currentCamera'];
  clearColor: RGB;
  ambient: RGB;
  sun: RGB;
}

/**
 * Stills of editor scenes (blueprint thumbnails) drawn offscreen with
 * WebGPU on one headless device, one capture at a time.
 */
export class GpuSceneThumbnailer {
  private static instance: Promise<GpuSceneThumbnailer | null> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly view: GpuGUI3DView, private readonly textures: GpuTextureCache) {}

  /** The shared thumbnailer, or null without WebGPU. */
  static shared(): Promise<GpuSceneThumbnailer | null> {
    if (!GpuSceneThumbnailer.instance) {
      GpuSceneThumbnailer.instance = GPUContext.isSupported()
        ? GPUContext.create(null, {
          // A lost device leaves the next capture to start a new one.
          onDeviceLost: () => { GpuSceneThumbnailer.instance = null; },
        }).then((gpu): GpuSceneThumbnailer => {
          const textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
          const view = new GpuGUI3DView(gpu, textures);
          // What warps the picture does so as in the game, with its rings standing still.
          view.renderer.environment.distortion.texture = new RingDistortionTexture(gpu.device).texture;
          view.particleSystem.chunkLoader = async (resref): Promise<GpuOdysseyModel | null> => {
            const mdl = await MDLLoader.loader.load(resref);
            if (!mdl) return null;
            const model = await GpuOdysseyModel.create(mdl, textures, { particles: view.particleSystem, lighting: true });
            model.animatedByOwner = true;
            return model;
          };
          return new GpuSceneThumbnailer(view, textures);
        })
          .catch((error): null => { console.warn('GpuSceneThumbnailer: no WebGPU device', error); return null; })
        : Promise.resolve(null);
    }
    return GpuSceneThumbnailer.instance;
  }

  /**
   * A model to photograph, built on this thumbnailer's device and textures
   * (a model built for another view can't be drawn here).
   */
  async createModel(mdl: OdysseyModel, options: GameModelOptions = {}): Promise<GpuOdysseyModel> {
    const { context, animatedByOwner, ...build } = options;
    const model = await GpuOdysseyModel.create(mdl, this.textures, { particles: this.view.particleSystem, ...build });
    model.context = context;
    model.animatedByOwner = !!animatedByOwner;
    model.options = { ...options };
    return model;
  }

  /** Top-down RGBA pixels of `source` at width × height, once its models and textures are in. */
  capture(source: ThumbnailSource, width: number, height: number): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    const run = this.queue.then(() => this.captureNow(source, width, height));
    this.queue = run.catch((): void => undefined);
    return run;
  }

  /** The same scene at several moments, in seconds and in order, once its models are in. `update` moves them on. */
  film(source: ThumbnailSource, size: number, moments: readonly number[], update: (delta: number) => void): Promise<Uint8ClampedArray<ArrayBuffer>[]> {
    const run = this.queue.then(() => this.inLight(source, () =>
      this.view.film({ width: size, height: size, visible: true, scene: source.scene, currentCamera: source.currentCamera }, moments, update)));
    this.queue = run.catch((): void => undefined);
    return run;
  }

  /** Put a picture under a name, for models that are photographed from then on. */
  async definePicture(name: string, pixels: Uint8Array, width: number, height: number, txi: string): Promise<void> {
    await this.textures.define(name, pixels, width, height, new TXI(txi));
  }

  /** Read a picture's file again for the next model that has it. */
  forgetPicture(name: string): void {
    this.textures.forget(name);
  }

  private captureNow(source: ThumbnailSource, width: number, height: number): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    return this.inLight(source, () => this.view.capture({ width, height, visible: true, scene: source.scene, currentCamera: source.currentCamera }));
  }

  private async inLight<T>(source: ThumbnailSource, take: () => Promise<T>): Promise<T> {
    const env = this.view.renderer.environment;
    const { clearColor: c, ambient: a, sun: s } = source;
    env.clearColor.setRGB(c.r, c.g, c.b);
    env.ambientColor.setRGB(a.r, a.g, a.b);
    env.sun.enabled = true;
    env.sun.color.setRGB(s.r, s.g, s.b);
    try {
      return await take();
    } finally {
      // Let the models go: the next capture is a different scene.
      this.view.models.clear();
    }
  }
}
