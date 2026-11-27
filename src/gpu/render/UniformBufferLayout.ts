/**
 * Packs a WGSL struct for the uniform or storage address space using WGSL's
 * alignment rules, so TypeScript writes land at the offsets the shader reads.
 */
export type UniformFieldType =
  | 'f32' | 'i32' | 'u32'
  | 'vec2f' | 'vec3f' | 'vec4f'
  | 'vec2i' | 'vec3i' | 'vec4i'
  | 'vec2u' | 'vec3u' | 'vec4u'
  | 'mat3x3f' | 'mat4x4f';

type Scalar = 'f32' | 'i32' | 'u32';

interface TypeInfo { size: number; align: number; scalar: Scalar; /** mat3x3f columns are padded to vec4. */ columns?: number }

const TYPES: Record<UniformFieldType, TypeInfo> = {
  f32: { size: 4, align: 4, scalar: 'f32' },
  i32: { size: 4, align: 4, scalar: 'i32' },
  u32: { size: 4, align: 4, scalar: 'u32' },
  vec2f: { size: 8, align: 8, scalar: 'f32' },
  vec3f: { size: 12, align: 16, scalar: 'f32' },
  vec4f: { size: 16, align: 16, scalar: 'f32' },
  vec2i: { size: 8, align: 8, scalar: 'i32' },
  vec3i: { size: 12, align: 16, scalar: 'i32' },
  vec4i: { size: 16, align: 16, scalar: 'i32' },
  vec2u: { size: 8, align: 8, scalar: 'u32' },
  vec3u: { size: 12, align: 16, scalar: 'u32' },
  vec4u: { size: 16, align: 16, scalar: 'u32' },
  mat3x3f: { size: 48, align: 16, scalar: 'f32', columns: 3 },
  mat4x4f: { size: 64, align: 16, scalar: 'f32' },
};

const roundUp = (n: number, a: number) => Math.ceil(n / a) * a;

export interface UniformField {
  readonly name: string;
  readonly type: UniformFieldType;
  readonly offset: number;
  /** Array length; 0 for a plain field. */
  readonly count: number;
  /** Byte distance between array elements. */
  readonly stride: number;
}

export type AddressSpace = 'uniform' | 'storage';

export class UniformBufferLayout {
  private readonly fields = new Map<string, UniformField>();
  private end = 0;
  private maxAlign = 4;

  constructor(readonly addressSpace: AddressSpace = 'uniform') {}

  /** Append a field, or a fixed-size array when count > 0. */
  add(name: string, type: UniformFieldType, count = 0): this {
    if (this.fields.has(name)) throw new Error(`Duplicate uniform field: ${name}`);
    const info = TYPES[type];
    // Uniform arrays need a 16-byte element stride.
    const elementAlign = count && this.addressSpace === 'uniform' ? Math.max(16, info.align) : info.align;
    const stride = roundUp(info.size, elementAlign);
    const offset = roundUp(this.end, elementAlign);
    this.fields.set(name, { name, type, offset, count, stride });
    this.end = offset + (count ? stride * count : info.size);
    this.maxAlign = Math.max(this.maxAlign, elementAlign);
    return this;
  }

  /** Struct size: the end rounded up to the largest member alignment. */
  get size(): number {
    return roundUp(this.end, this.maxAlign);
  }

  /** Size to allocate for a binding (16-byte multiple). */
  get bufferSize(): number {
    return roundUp(Math.max(this.size, 16), 16);
  }

  get(name: string): UniformField {
    const field = this.fields.get(name);
    if (!field) throw new Error(`Unknown uniform field: ${name}`);
    return field;
  }

  has(name: string): boolean {
    return this.fields.has(name);
  }

  createArrayBuffer(): ArrayBuffer {
    return new ArrayBuffer(this.bufferSize);
  }

  /**
   * Write a field (or array element `index`). Matrices take column-major
   * element arrays (Matrix3/Matrix4 `elements`); mat3x3f is repacked with
   * padded columns.
   */
  write(buffer: ArrayBuffer, name: string, value: number | ArrayLike<number>, index = 0, baseOffset = 0): void {
    const field = this.get(name);
    if (field.count && (index < 0 || index >= field.count)) throw new RangeError(`${name}[${index}] out of range`);
    const info = TYPES[field.type];
    const offset = baseOffset + field.offset + (field.count ? index * field.stride : 0);
    const view = scalarView(buffer, info.scalar, offset, info.size / 4);
    if (typeof value === 'number') {
      view[0] = value;
      return;
    }
    if (info.columns === 3) {
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) view[c * 4 + r] = value[c * 3 + r] ?? 0;
      return;
    }
    const n = Math.min(value.length, info.size / 4);
    for (let i = 0; i < n; i++) view[i] = value[i];
  }
}

function scalarView(buffer: ArrayBuffer, scalar: Scalar, offset: number, length: number): Float32Array | Int32Array | Uint32Array {
  if (scalar === 'i32') return new Int32Array(buffer, offset, length);
  if (scalar === 'u32') return new Uint32Array(buffer, offset, length);
  return new Float32Array(buffer, offset, length);
}
