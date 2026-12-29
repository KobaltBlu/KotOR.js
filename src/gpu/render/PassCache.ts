/**
 * A pass's description, kept for as long as it draws into the same views.
 * Passes that run every frame ask here instead of describing themselves anew.
 *
 * Views are looked up by the first one: where they take turns (a history read
 * one frame and written the next), that one goes first.
 */
export class PassCache {
  private readonly held = new WeakMap<GPUTextureView, { second: GPUTextureView | undefined; descriptor: GPURenderPassDescriptor }>();

  constructor(private readonly describe: (first: GPUTextureView, second?: GPUTextureView) => GPURenderPassDescriptor) {}

  into(first: GPUTextureView, second?: GPUTextureView): GPURenderPassDescriptor {
    const held = this.held.get(first);
    if (held !== undefined && held.second === second) return held.descriptor;
    const descriptor = this.describe(first, second);
    this.held.set(first, { second, descriptor });
    return descriptor;
  }
}

/**
 * A pass whose draw covers its whole targets. It clears them to nothing in
 * particular ('clear', no clearValue), which spares loading what is there.
 */
export function coveringPass(label: string): PassCache {
  return new PassCache((first, second) => ({
    label,
    colorAttachments: second ? [{ view: first, loadOp: 'clear', storeOp: 'store' }, { view: second, loadOp: 'clear', storeOp: 'store' }] : [{ view: first, loadOp: 'clear', storeOp: 'store' }],
  }));
}

/** A pass that draws over what its target holds. */
export function overlayingPass(label: string): PassCache {
  return new PassCache((view) => ({ label, colorAttachments: [{ view, loadOp: 'load', storeOp: 'store' }] }));
}
