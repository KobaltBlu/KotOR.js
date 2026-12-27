import { detectCapabilities, OPTIONAL_FEATURES, type GPUCapabilities } from './capabilities';
import { consoleGPULogger, type GPULogger } from './logger';

export interface GPUContextOptions {
  powerPreference?: GPUPowerPreference;
  /** Extra optional features; only those the adapter supports are requested. */
  optionalFeatures?: readonly GPUFeatureName[];
  /** On top of the buffer sizes, which always follow the adapter. */
  requiredLimits?: Record<string, number>;
  /** Canvas format; defaults to navigator.gpu.getPreferredCanvasFormat(). */
  format?: GPUTextureFormat;
  alphaMode?: GPUCanvasAlphaMode;
  /** Log validation errors the device raises outside error scopes. */
  logUncapturedErrors?: boolean;
  logger?: GPULogger;
  /** Called once if the device is lost (not when destroyed by dispose()). */
  onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

/** Owns the adapter/device pair and, optionally, a configured canvas. */
export class GPUContext {
  readonly capabilities: GPUCapabilities;
  private disposed = false;

  private constructor(
    readonly adapter: GPUAdapter,
    readonly device: GPUDevice,
    readonly canvas: HTMLCanvasElement | OffscreenCanvas | null,
    readonly canvasContext: GPUCanvasContext | null,
    readonly format: GPUTextureFormat,
    readonly logger: GPULogger,
    options: GPUContextOptions,
  ) {
    this.capabilities = detectCapabilities(device, adapter);
    device.lost.then((info) => {
      if (this.disposed) return;
      logger.error(`device lost (${info.reason}): ${info.message}`);
      options.onDeviceLost?.(info);
    });
    if (options.logUncapturedErrors ?? true) {
      device.addEventListener('uncapturederror', (event) => {
        logger.error(`uncaptured ${(event as GPUUncapturedErrorEvent).error.constructor.name}: ${(event as GPUUncapturedErrorEvent).error.message}`);
      });
    }
  }

  /** True when this environment exposes navigator.gpu. */
  static isSupported(): boolean {
    return !!(globalThis.navigator as Navigator | undefined)?.gpu;
  }

  /**
   * Acquire a device. Pass a canvas to render to it, or null for a headless
   * device (compute, offscreen targets).
   */
  static async create(
    canvas: HTMLCanvasElement | OffscreenCanvas | null = null,
    options: GPUContextOptions = {},
  ): Promise<GPUContext> {
    const gpu = (globalThis.navigator as Navigator | undefined)?.gpu;
    if (!gpu) throw new Error('WebGPU is not available in this environment');
    const adapter = await gpu.requestAdapter({ powerPreference: options.powerPreference ?? 'high-performance' });
    if (!adapter) throw new Error('Unable to acquire a WebGPU adapter');

    const wanted = new Set<GPUFeatureName>([...OPTIONAL_FEATURES, ...(options.optionalFeatures ?? [])]);
    const requiredFeatures = [...wanted].filter((feature) => adapter.features.has(feature));
    // The default limits (128 MB bound, 256 MB in all) are smaller than the shared
    // geometry buffers can get, and a buffer past them stops every frame.
    const requiredLimits: Record<string, number> = {
      maxBufferSize: adapter.limits.maxBufferSize,
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      ...options.requiredLimits,
    };
    const device = await adapter.requestDevice({ requiredFeatures, requiredLimits });

    const format = options.format ?? gpu.getPreferredCanvasFormat();
    let context: GPUCanvasContext | null = null;
    if (canvas) {
      context = canvas.getContext('webgpu') as GPUCanvasContext | null;
      if (!context) throw new Error('Canvas does not support a WebGPU context');
      context.configure({ device, format, alphaMode: options.alphaMode ?? 'opaque' });
    }
    return new GPUContext(adapter, device, canvas, context, format, options.logger ?? consoleGPULogger, options);
  }

  /** Match the canvas backing size to its CSS size. Returns true if it changed. */
  resizeToDisplaySize(pixelRatio: number = globalThis.devicePixelRatio ?? 1): boolean {
    const canvas = this.canvas as (HTMLCanvasElement & OffscreenCanvas) | null;
    if (!canvas) return false;
    const cssWidth = canvas.clientWidth ?? canvas.width;
    const cssHeight = canvas.clientHeight ?? canvas.height;
    const width = Math.max(1, Math.floor(cssWidth * pixelRatio));
    const height = Math.max(1, Math.floor(cssHeight * pixelRatio));
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  }

  getCurrentTexture(): GPUTexture {
    if (!this.canvasContext) throw new Error('GPUContext is headless');
    return this.canvasContext.getCurrentTexture();
  }

  submit(...commandBuffers: GPUCommandBuffer[]): void {
    this.device.queue.submit(commandBuffers);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvasContext?.unconfigure();
    this.device.destroy();
  }
}
