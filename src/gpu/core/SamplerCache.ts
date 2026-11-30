/** Shares one GPUSampler per distinct descriptor. */
export class SamplerCache {
  private readonly samplers = new Map<string, GPUSampler>();

  constructor(readonly device: GPUDevice) {}

  get(descriptor: GPUSamplerDescriptor = {}): GPUSampler {
    const key = Object.entries(descriptor)
      .filter(([k, v]) => v !== undefined && k !== 'label')
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join(';');
    let sampler = this.samplers.get(key);
    if (!sampler) {
      sampler = this.device.createSampler(descriptor);
      this.samplers.set(key, sampler);
    }
    return sampler;
  }

  clear(): void {
    this.samplers.clear();
  }
}
