/**
 * First-fit allocator over [0, capacity) with coalescing frees. Units are
 * whatever the caller uses (vertices, indices). `alignment` rounds every
 * allocation's start and size.
 */
export class RangeAllocator {
  /** Free ranges sorted by start. */
  private readonly ranges: { start: number; size: number }[];

  constructor(public capacity: number, readonly alignment = 1) {
    this.ranges = capacity > 0 ? [{ start: 0, size: capacity }] : [];
  }

  /** Start of a block of `size` units, or -1 when nothing fits. */
  allocate(size: number): number {
    size = this.align(Math.max(1, size));
    for (let i = 0; i < this.ranges.length; i++) {
      const range = this.ranges[i];
      if (range.size < size) continue;
      const start = range.start;
      range.start += size;
      range.size -= size;
      if (range.size === 0) this.ranges.splice(i, 1);
      return start;
    }
    return -1;
  }

  free(start: number, size: number): void {
    size = this.align(Math.max(1, size));
    let i = 0;
    while (i < this.ranges.length && this.ranges[i].start < start) i++;
    this.ranges.splice(i, 0, { start, size });
    // Merge with the next, then the previous range.
    const next = this.ranges[i + 1];
    if (next && start + size === next.start) {
      this.ranges[i].size += next.size;
      this.ranges.splice(i + 1, 1);
    }
    const prev = this.ranges[i - 1];
    if (prev && prev.start + prev.size === start) {
      prev.size += this.ranges[i].size;
      this.ranges.splice(i, 1);
    }
  }

  /** Extend the space (after growing the backing buffer). */
  grow(capacity: number): void {
    if (capacity <= this.capacity) return;
    this.free(this.capacity, capacity - this.capacity);
    this.capacity = capacity;
  }

  /** Units currently free. */
  get freeUnits(): number {
    return this.ranges.reduce((n, r) => n + r.size, 0);
  }

  private align(n: number): number {
    return Math.ceil(n / this.alignment) * this.alignment;
  }
}
