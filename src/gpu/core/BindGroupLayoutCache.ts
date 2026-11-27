/** Shares bind group and pipeline layouts by name. */
export class BindGroupLayoutCache {
  private readonly groups = new Map<string, GPUBindGroupLayout>();
  private readonly pipelines = new Map<string, GPUPipelineLayout>();

  constructor(readonly device: GPUDevice) {}

  get(key: string, entries: Iterable<GPUBindGroupLayoutEntry>): GPUBindGroupLayout {
    let layout = this.groups.get(key);
    if (!layout) {
      layout = this.device.createBindGroupLayout({ label: key, entries: [...entries] });
      this.groups.set(key, layout);
    }
    return layout;
  }

  /** A pipeline layout over named group layouts, in group order. */
  pipeline(keys: readonly string[]): GPUPipelineLayout {
    const key = keys.join('|');
    let layout = this.pipelines.get(key);
    if (!layout) {
      const bindGroupLayouts = keys.map((k) => {
        const group = this.groups.get(k);
        if (!group) throw new Error(`Unknown bind group layout: ${k}`);
        return group;
      });
      layout = this.device.createPipelineLayout({ label: key, bindGroupLayouts });
      this.pipelines.set(key, layout);
    }
    return layout;
  }

  clear(): void {
    this.groups.clear();
    this.pipelines.clear();
  }
}
