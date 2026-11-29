import { GPUContext } from "@gpu";
import { GpuGui3DView, type Gui3DViewSource } from "@engine/render/gpu/GpuGui3DView";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

type RGB = { r: number; g: number; b: number };

/** A scene to photograph: its models, camera and preview lighting. */
export interface ThumbnailSource {
  scene: Gui3DViewSource['scene'];
  currentCamera: Gui3DViewSource['currentCamera'];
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

  private constructor(private readonly view: GpuGui3DView) {}

  /** The shared thumbnailer, or null without WebGPU. */
  static shared(): Promise<GpuSceneThumbnailer | null> {
    if (!GpuSceneThumbnailer.instance) {
      GpuSceneThumbnailer.instance = GPUContext.isSupported()
        ? GPUContext.create(null, {
          // A lost device leaves the next capture to start a new one.
          onDeviceLost: () => { GpuSceneThumbnailer.instance = null; },
        }).then((gpu): GpuSceneThumbnailer => new GpuSceneThumbnailer(new GpuGui3DView(gpu, new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC))))
          .catch((error): null => { console.warn('GpuSceneThumbnailer: no WebGPU device', error); return null; })
        : Promise.resolve(null);
    }
    return GpuSceneThumbnailer.instance;
  }

  /** Top-down RGBA pixels of `source` at width × height, once its models and textures are in. */
  capture(source: ThumbnailSource, width: number, height: number): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    const run = this.queue.then(() => this.captureNow(source, width, height));
    this.queue = run.catch((): void => undefined);
    return run;
  }

  private async captureNow(source: ThumbnailSource, width: number, height: number): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    const env = this.view.renderer.environment;
    const { clearColor: c, ambient: a, sun: s } = source;
    env.clearColor.setRGB(c.r, c.g, c.b);
    env.ambientColor.setRGB(a.r, a.g, a.b);
    env.sun.enabled = true;
    env.sun.color.setRGB(s.r, s.g, s.b);
    try {
      return await this.view.capture({ width, height, visible: true, scene: source.scene, currentCamera: source.currentCamera });
    } finally {
      // Let the models go: the next capture is a different scene.
      this.view.models.clear();
    }
  }
}
