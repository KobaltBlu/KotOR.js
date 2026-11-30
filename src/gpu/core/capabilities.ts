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
    maxTextureDimension2D: limits.maxTextureDimension2D ?? 8192,
    maxTextureArrayLayers: limits.maxTextureArrayLayers ?? 256,
    maxBindGroups: limits.maxBindGroups ?? 4,
    maxStorageBufferBindingSize: limits.maxStorageBufferBindingSize ?? 128 * 1024 * 1024,
  };
}
