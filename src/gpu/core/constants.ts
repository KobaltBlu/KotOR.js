/**
 * WebGPU flag constants. The browser exposes them as GPUBufferUsage etc.;
 * the fallbacks are the spec values so tests and workers without WebGPU
 * globals see the same numbers.
 */
const flag = (group: string, name: string, fallback: number): number =>
  ((globalThis as Record<string, any>)[group]?.[name] as number | undefined) ?? fallback;

export const BufferUsage = {
  MAP_READ: flag('GPUBufferUsage', 'MAP_READ', 0x0001),
  MAP_WRITE: flag('GPUBufferUsage', 'MAP_WRITE', 0x0002),
  COPY_SRC: flag('GPUBufferUsage', 'COPY_SRC', 0x0004),
  COPY_DST: flag('GPUBufferUsage', 'COPY_DST', 0x0008),
  INDEX: flag('GPUBufferUsage', 'INDEX', 0x0010),
  VERTEX: flag('GPUBufferUsage', 'VERTEX', 0x0020),
  UNIFORM: flag('GPUBufferUsage', 'UNIFORM', 0x0040),
  STORAGE: flag('GPUBufferUsage', 'STORAGE', 0x0080),
  INDIRECT: flag('GPUBufferUsage', 'INDIRECT', 0x0100),
  QUERY_RESOLVE: flag('GPUBufferUsage', 'QUERY_RESOLVE', 0x0200),
} as const;

export const TextureUsage = {
  COPY_SRC: flag('GPUTextureUsage', 'COPY_SRC', 0x01),
  COPY_DST: flag('GPUTextureUsage', 'COPY_DST', 0x02),
  TEXTURE_BINDING: flag('GPUTextureUsage', 'TEXTURE_BINDING', 0x04),
  STORAGE_BINDING: flag('GPUTextureUsage', 'STORAGE_BINDING', 0x08),
  RENDER_ATTACHMENT: flag('GPUTextureUsage', 'RENDER_ATTACHMENT', 0x10),
} as const;

export const ShaderStage = {
  VERTEX: flag('GPUShaderStage', 'VERTEX', 0x1),
  FRAGMENT: flag('GPUShaderStage', 'FRAGMENT', 0x2),
  COMPUTE: flag('GPUShaderStage', 'COMPUTE', 0x4),
} as const;

export const MapMode = {
  READ: flag('GPUMapMode', 'READ', 0x1),
  WRITE: flag('GPUMapMode', 'WRITE', 0x2),
} as const;

/** Depth format used by the renderer: 32-bit float for reversed-Z precision. */
export const DEPTH_FORMAT: GPUTextureFormat = 'depth32float';
/** Depth/stencil format for passes that need stencil (force distortion). */
export const DEPTH_STENCIL_FORMAT: GPUTextureFormat = 'depth32float-stencil8';
