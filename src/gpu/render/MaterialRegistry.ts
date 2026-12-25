import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';
import { Material } from '../scene/Material';
import { createMaterialDataLayout } from './standardLayouts';

const LAYOUT = createMaterialDataLayout();
export const MATERIAL_DATA_STRIDE = LAYOUT.size;
const STRIDE_F32 = MATERIAL_DATA_STRIDE / 4;

/** Unchanged slots between two staged ones that go up along with them, rather than in another upload. */
const UPLOAD_GAP = 16;

/** A material's place in one registry. */
export interface MaterialSlot { readonly registry: MaterialRegistry; index: number; version: number }

/**
 * Stable storage slots for materials (bind group 0, binding 2). A material
 * keeps its slot until released, so static ObjectData written once stays
 * valid. Data is re-uploaded only when `material.version` changes.
 */
export class MaterialRegistry {
  buffer: Buffer;
  capacity: number;
  generation = 0;
  private f32: Float32Array;
  private readonly slots = new Map<Material, MaterialSlot>();
  private readonly free: number[] = [];
  private next = 0;
  /** Slots staged since the last upload (one may be named twice). */
  private readonly dirty: number[] = [];
  /** The buffer was replaced: every slot goes up. */
  private replaced = false;

  constructor(readonly device: GPUDevice, initialCapacity = 256) {
    this.capacity = Math.max(1, initialCapacity);
    this.buffer = this.createBuffer(this.capacity);
    this.f32 = new Float32Array(this.capacity * STRIDE_F32);
  }

  get size(): number {
    return this.slots.size;
  }

  /** Slot index for a material, allocating and staging its data as needed. */
  acquire(material: Material): number {
    let slot = material.slot;
    if (slot === null || slot.registry !== this) {
      const known = this.slots.get(material);
      if (known) slot = known;
      else {
        const index = this.free.pop() ?? this.next++;
        if (index >= this.capacity) this.grow(index + 1);
        slot = { registry: this, index, version: -1 };
        this.slots.set(material, slot);
      }
      material.slot = slot;
    }
    if (slot.version !== material.version) {
      this.stage(slot.index, material);
      slot.version = material.version;
    }
    return slot.index;
  }

  has(material: Material): boolean {
    return this.slots.has(material);
  }

  release(material: Material): void {
    const slot = this.slots.get(material);
    if (!slot) return;
    this.slots.delete(material);
    if (material.slot === slot) material.slot = null;
    if (material.bundled) Material.bundledChanges++;
    this.free.push(slot.index);
  }

  /** Upload staged changes. */
  flush(): void {
    const dirty = this.dirty;
    if (this.replaced) {
      this.replaced = false;
      if (this.next > 0) this.uploadSlots(0, this.next - 1);
    } else if (dirty.length) {
      // A few materials change each frame (grass, animated ones), wherever their slots are.
      if (dirty.length > 1) dirty.sort(ascending);
      let first = dirty[0], last = first;
      for (let i = 1; i < dirty.length; i++) {
        const slot = dirty[i];
        if (slot - last > UPLOAD_GAP) { this.uploadSlots(first, last); first = slot; }
        last = slot;
      }
      this.uploadSlots(first, last);
    }
    dirty.length = 0;
  }

  private uploadSlots(first: number, last: number): void {
    const start = first * MATERIAL_DATA_STRIDE;
    this.device.queue.writeBuffer(this.buffer.handle, start, this.f32.buffer, start, (last - first + 1) * MATERIAL_DATA_STRIDE);
  }

  dispose(): void {
    this.buffer.dispose();
  }

  private stage(index: number, material: Material): void {
    const f = this.f32;
    const base = index * STRIDE_F32;
    f[base] = material.color.r;
    f[base + 1] = material.color.g;
    f[base + 2] = material.color.b;
    f[base + 3] = material.opacity;
    f[base + 4] = material.alphaTest;
    f.set(material.params.subarray(0, 3), base + 5);
    f.set(material.params.subarray(3, 31), base + 8);
    this.dirty.push(index);
  }

  private grow(count: number): void {
    let capacity = this.capacity;
    while (capacity < count) capacity *= 2;
    const f32 = new Float32Array(capacity * STRIDE_F32);
    f32.set(this.f32);
    this.f32 = f32;
    this.buffer.dispose();
    this.buffer = this.createBuffer(capacity);
    this.capacity = capacity;
    this.generation++;
    // The new buffer is empty: re-upload every slot.
    this.replaced = true;
  }

  private createBuffer(capacity: number): Buffer {
    return new Buffer(this.device, { label: 'material-data', size: capacity * MATERIAL_DATA_STRIDE, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }
}

function ascending(a: number, b: number): number {
  return a - b;
}
