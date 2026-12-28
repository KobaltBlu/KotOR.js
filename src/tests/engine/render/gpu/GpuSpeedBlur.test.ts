import { describe, expect, it } from '@jest/globals';
import { GpuSpeedBlur, SPEED_BLUR_HISTORY_SIZE } from '@engine/render/gpu/GpuSpeedBlur';

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };
(globalThis as any).GPUBufferUsage ??= { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };
(globalThis as any).GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };

function stubDevice() {
  const texture = (desc: any) => ({ ...desc, format: desc.format, width: desc.size[0], height: desc.size[1], createView: () => ({}), destroy() {} });
  return {
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createSampler: () => ({}),
    createBuffer: () => ({ destroy() {} }),
    createTexture: texture,
    createBindGroup: () => ({}),
    createRenderPipeline: () => ({}),
    queue: { writeBuffer() {}, writeTexture() {} },
  } as any;
}

function recorder() {
  const log: string[] = [];
  const into: unknown[] = [];
  const encoder = {
    copyTextureToTexture: () => log.push('copy'),
    beginRenderPass: (desc: any) => ({
      setPipeline() {}, setBindGroup() {}, draw() {}, end() {},
      label: into.push(desc.colorAttachments[0].view) && log.push(desc.label),
    }),
  } as any;
  return { log, into, encoder };
}

const target = () => {
  const texture = (name: string) => { const view = { name }; return { width: 640, height: 480, handle: { format: 'rgba16float' }, createView: () => view } as any; };
  const scenes = [texture('scene'), texture('next')];
  let at = 0;
  return { get color() { return scenes[at]; }, replace: () => { const from = scenes[at]; at = 1 - at; return from; }, format: 'rgba16float' as GPUTextureFormat, generation: 1 };
};

describe('GpuSpeedBlur', () => {
  it('seeds the history on the first frame, then mixes', () => {
    const blur = new GpuSpeedBlur(stubDevice());
    blur.enabled = true;
    const t = target();
    const first = recorder();
    blur.encode(first.encoder, t);
    expect(first.log).toEqual(['speed-blur-copy_frame']);
    const second = recorder();
    const scene = t.color;
    blur.encode(second.encoder, t);
    // The mixed frame is where the scene is from then on; nothing is copied.
    expect(t.color).not.toBe(scene);
    expect(second.into[0]).toBe(t.color.createView());
    expect(second.log).toEqual(['speed-blur-mix_frames', 'speed-blur-copy_frame']);
  });

  it('forgets the history when disabled', () => {
    const blur = new GpuSpeedBlur(stubDevice());
    blur.enabled = true;
    const t = target();
    blur.encode(recorder().encoder, t);
    blur.enabled = false;
    blur.enabled = true;
    const after = recorder();
    blur.encode(after.encoder, t);
    expect(after.log).toEqual(['speed-blur-copy_frame']);
  });

  it('keeps a 128² history', () => {
    expect(SPEED_BLUR_HISTORY_SIZE).toBe(128);
  });
});
