import { describe, expect, it } from '@jest/globals';
import { GpuBloom, bloomShaderSource } from "@engine/render/gpu/GpuBloom";
import { ODYSSEY_BLOOM_KERNEL_5X5 } from "@engine/render/shaders/pass/FrameBufferEffectGates";

describe('GpuBloom', () => {
  it('writes the 5x5 bloom kernel into the shader', () => {
    const source = bloomShaderSource();
    expect(source).not.toContain('BLOOM_KERNEL');
    const match = source.match(/array<f32, 25>\(([^)]*)\)/);
    expect(match).not.toBeNull();
    expect(match![1].split(',').map(Number)).toEqual([...ODYSSEY_BLOOM_KERNEL_5X5]);
  });

  it('spreads a 64 pixel copy of the bright parts, shrunk in halves', () => {
    const steps: string[] = [];
    const layout = {};
    const device = {
      limits: {},
      createTexture: (d: { size: number[] }) => ({ width: d.size[0], height: d.size[1], createView: () => ({ size: d.size[0] }), destroy: (): void => undefined }),
      createSampler: () => ({}), createBindGroupLayout: () => layout, createPipelineLayout: () => ({}), createShaderModule: () => ({}),
      createBuffer: () => ({ destroy: (): void => undefined }),
      createBindGroup: (d: { layout: unknown; entries: { resource: { size?: number } }[] }) => {
        if (d.layout === layout) steps.push(`${d.entries[0].resource.size}>${d.entries[2].resource.size}`);
        return {};
      },
      createComputePipeline: () => ({}),
    } as unknown as GPUDevice;
    new GpuBloom(device);
    expect(steps).toEqual(['512>256', '256>128', '128>64', '64>256']);
    expect(bloomShaderSource()).toContain('1.0 / vec2<f32>(textureDimensions(src))');
  });

  it('rejects a kernel of the wrong size', () => {
    expect(() => bloomShaderSource([1, 2, 3])).toThrow();
  });
});
