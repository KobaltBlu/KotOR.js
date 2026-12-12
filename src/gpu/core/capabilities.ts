/** What the acquired device can do, read once at device creation. */
export interface GPUCapabilities {
  readonly features: ReadonlySet<string>;
  readonly limits: Readonly<Record<string, number>>;
  /** GPU timestamp queries (RenderPerfStats). */
  readonly timestampQuery: boolean;
  /** Native BC1/2/3 upload for TPC DXT textures. */
  readonly textureCompressionBC: boolean;
  /** depth32float-stencil8 attachments. */
  readonly depth32Stencil8: boolean;
  /** firstInstance in indirect draws (per-object storage indexing). */
  readonly indirectFirstInstance: boolean;
  /**
   * drawIndirect / drawIndexedIndirect can be used. False on adapters whose
   * driver hangs on them (see indirectDrawsHang); the renderer then culls on
   * the CPU and turns GPU-counted instance draws into direct draws.
   */
  readonly indirectDraws: boolean;
  /**
   * Intel integrated graphics: memory shared with the CPU, where 4x MSAA
   * render targets cost far more than on a discrete card (see integratedGpu).
   */
  readonly integrated: boolean;
  readonly maxTextureDimension2D: number;
  readonly maxTextureArrayLayers: number;
  readonly maxBindGroups: number;
  readonly maxStorageBufferBindingSize: number;
}

/** Optional features the renderer asks for when the adapter offers them. */
export const OPTIONAL_FEATURES: readonly GPUFeatureName[] = [
  'texture-compression-bc',
  'timestamp-query',
  'depth32float-stencil8',
  'indirect-first-instance',
];

interface FeatureAndLimitSource {
  features?: Iterable<string>;
  limits?: object;
  info?: { vendor?: string; architecture?: string };
}

/**
 * True for adapters whose driver hangs the GPU (DXGI_ERROR_DEVICE_HUNG) on
 * indirect draws: Intel Gen12 integrated graphics (Iris Xe, UHD 700) through
 * Chrome's D3D12 backend, where Dawn turns them into ExecuteIndirect. Seen
 * with valid commands and no validation errors, still with driver
 * 32.0.101.7095; WebGPU exposes no driver version to narrow it further.
 */
/**
 * True for Intel integrated graphics (Gen9-Gen12, Xe-LPG, Xe2-LPG). Intel's
 * discrete cards report an 'hpg' architecture (Arc Alchemist, Battlemage) or
 * gen-12hp. WebGPU says nothing about other vendors' memory, so they count as
 * discrete.
 */
export function integratedGpu(info: { vendor?: string; architecture?: string } | undefined): boolean {
  if (info?.vendor !== 'intel') return false;
  const architecture = info.architecture ?? '';
  return !architecture.includes('hpg') && architecture !== 'gen-12hp';
}

export function indirectDrawsHang(info: { vendor?: string; architecture?: string } | undefined): boolean {
  return info?.vendor === 'intel' && info.architecture === 'gen-12lp';
}

export function detectCapabilities(device: FeatureAndLimitSource, adapter?: FeatureAndLimitSource): GPUCapabilities {
  const features = new Set<string>(device.features ?? adapter?.features ?? []);
  const source = (device.limits ?? adapter?.limits ?? {}) as Record<string, unknown>;
  const limits: Record<string, number> = {};
  // GPUSupportedLimits exposes its values as prototype getters, so collect
  // property names along the prototype chain rather than Object.keys.
  for (let proto: object | null = source; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (key === 'constructor' || key in limits) continue;
      const value = source[key];
      if (typeof value === 'number') limits[key] = value;
    }
  }
  return {
    features,
    limits,
    timestampQuery: features.has('timestamp-query'),
    textureCompressionBC: features.has('texture-compression-bc'),
    depth32Stencil8: features.has('depth32float-stencil8'),
    indirectFirstInstance: features.has('indirect-first-instance'),
    indirectDraws: !indirectDrawsHang(adapter?.info),
    integrated: integratedGpu(adapter?.info),
    maxTextureDimension2D: limits.maxTextureDimension2D ?? 8192,
    maxTextureArrayLayers: limits.maxTextureArrayLayers ?? 256,
    maxBindGroups: limits.maxBindGroups ?? 4,
    maxStorageBufferBindingSize: limits.maxStorageBufferBindingSize ?? 128 * 1024 * 1024,
  };
}
