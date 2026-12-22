import { describe, expect, it } from '@jest/globals';
import { bloomShaderSource } from "@engine/render/gpu/GpuBloom";
import { ODYSSEY_BLOOM_KERNEL_5X5 } from "@engine/render/shaders/pass/FrameBufferEffectGates";

describe('GpuBloom', () => {
  it('writes the 5x5 bloom kernel into the shader', () => {
    const source = bloomShaderSource();
    expect(source).not.toContain('BLOOM_KERNEL');
    const match = source.match(/array<f32, 25>\(([^)]*)\)/);
    expect(match).not.toBeNull();
    expect(match![1].split(',').map(Number)).toEqual([...ODYSSEY_BLOOM_KERNEL_5X5]);
  });

  it('rejects a kernel of the wrong size', () => {
    expect(() => bloomShaderSource([1, 2, 3])).toThrow();
  });
});
