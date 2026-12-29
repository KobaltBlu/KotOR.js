/** A GPUTexture with cached views keyed by their descriptor. */
export class Texture {
  readonly handle: GPUTexture;
  private readonly views = new Map<string, GPUTextureView>();

  constructor(readonly device: GPUDevice, readonly descriptor: GPUTextureDescriptor) {
    this.handle = device.createTexture(descriptor);
  }

  get width(): number { return this.handle.width; }
  get height(): number { return this.handle.height; }
  get format(): GPUTextureFormat { return this.handle.format; }

  createView(descriptor?: GPUTextureViewDescriptor): GPUTextureView {
    // The whole texture, which is what passes ask for every frame.
    if (!descriptor) {
      let whole = this.views.get('');
      if (!whole) this.views.set('', whole = this.handle.createView({}));
      return whole;
    }
    const key = viewKey(descriptor);
    let view = this.views.get(key);
    if (!view) {
      view = this.handle.createView(descriptor);
      this.views.set(key, view);
    }
    return view;
  }

  dispose(): void {
    this.views.clear();
    this.handle.destroy();
  }
}

function viewKey(descriptor: GPUTextureViewDescriptor): string {
  const d = descriptor as GPUTextureViewDescriptor & { swizzle?: string };
  return `${d.dimension}|${d.baseMipLevel}|${d.mipLevelCount}|${d.baseArrayLayer}|${d.arrayLayerCount}|${d.format}|${d.aspect}|${d.usage}|${d.swizzle}|${d.label}`;
}
