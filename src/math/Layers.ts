/**
 * 32-bit layer mask used for visibility and raycast filtering.
 * API-compatible with three.js `Layers`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
export class Layers {
  mask: number;

  constructor() {
    this.mask = 1 | 0;
  }

  set(layer: number): void {
    this.mask = ((1 << layer) | 0) >>> 0;
  }

  enable(layer: number): void {
    this.mask |= (1 << layer) | 0;
  }

  enableAll(): void {
    this.mask = 0xffffffff | 0;
  }

  toggle(layer: number): void {
    this.mask ^= (1 << layer) | 0;
  }

  disable(layer: number): void {
    this.mask &= ~((1 << layer) | 0);
  }

  disableAll(): void {
    this.mask = 0;
  }

  test(layers: { mask: number }): boolean {
    return (this.mask & layers.mask) !== 0;
  }

  isEnabled(layer: number): boolean {
    return (this.mask & ((1 << layer) | 0)) !== 0;
  }
}
