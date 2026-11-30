import type { ShaderVertexInput } from '../core/Shader';

/** A vertex stream as the geometry provides it. */
export interface VertexAttributeSource {
  /** Components per vertex (1-4). */
  itemSize: number;
  /** Explicit vertex format; inferred as float32xN from itemSize otherwise. */
  format?: GPUVertexFormat;
  /** Byte stride for interleaved data; tightly packed otherwise. */
  stride?: number;
  /** Byte offset within an interleaved stride. */
  offset?: number;
}

export interface ResolvedVertexLayout {
  /** Pipeline vertex buffer layouts, in slot order. */
  readonly buffers: GPUVertexBufferLayout[];
  /** Attribute name bound at each slot: setVertexBuffer(slot, attribute(slots[slot])). */
  readonly slots: readonly string[];
  /** Pipeline-cache key fragment for this layout. */
  readonly key: string;
}

function inferFormat(itemSize: number): GPUVertexFormat {
  switch (itemSize) {
    case 1: return 'float32';
    case 2: return 'float32x2';
    case 3: return 'float32x3';
    case 4: return 'float32x4';
  }
  throw new Error(`Unsupported vertex attribute itemSize: ${itemSize}`);
}

const FORMAT_BYTES: Partial<Record<GPUVertexFormat, number>> = {
  float32: 4, float32x2: 8, float32x3: 12, float32x4: 16,
  uint32: 4, uint32x2: 8, uint32x3: 12, uint32x4: 16,
  sint32: 4, sint32x2: 8, sint32x3: 12, sint32x4: 16,
  unorm8x4: 4, uint8x4: 4, uint16x2: 4, uint16x4: 8, float16x2: 4, float16x4: 8,
};

/**
 * Build the pipeline's vertex buffers from what the shader declares, using
 * each input's own `@location` and packing buffers into consecutive slots.
 * The same `slots` list drives setVertexBuffer, so slot numbers can never
 * disagree with the pipeline when some attributes are absent.
 *
 * `aliases` maps a shader input name to the geometry attribute that feeds it
 * (e.g. { uv: 'uv0' }). Throws if the geometry lacks an input the shader needs.
 */
export function resolveVertexLayout(
  inputs: readonly ShaderVertexInput[],
  attributes: ReadonlyMap<string, VertexAttributeSource>,
  aliases: Readonly<Record<string, string>> = {},
): ResolvedVertexLayout {
  const buffers: GPUVertexBufferLayout[] = [];
  const slots: string[] = [];
  const keyParts: string[] = [];
  for (const input of inputs) {
    const name = aliases[input.name] ?? input.name;
    const attribute = attributes.get(name);
    if (!attribute) throw new Error(`Geometry has no '${name}' attribute for shader input @location(${input.location}) ${input.name}`);
    const format = attribute.format ?? inferFormat(attribute.itemSize);
    const arrayStride = attribute.stride ?? FORMAT_BYTES[format] ?? attribute.itemSize * 4;
    const offset = attribute.offset ?? 0;
    buffers.push({ arrayStride, stepMode: 'vertex', attributes: [{ shaderLocation: input.location, offset, format }] });
    slots.push(name);
    keyParts.push(`${input.location}:${format}:${arrayStride}:${offset}`);
  }
  return { buffers, slots, key: keyParts.join('|') };
}
