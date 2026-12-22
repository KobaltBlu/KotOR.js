import { describe, expect, it } from '@jest/globals';
import { GpuGui2DView, type Gui2DViewSource } from '@engine/render/gpu/GpuGui2DView';
import type { GuiSceneNode } from '@engine/render/gpu/GpuGuiDrawList';

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };
(globalThis as any).GPUBufferUsage ??= { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };
(globalThis as any).GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };

/** Any GPU object: every method returns another stub, so construction and encoding run. */
function stub(): any {
  const target = function () { /* callable */ };
  return new Proxy(target, {
    get: (_t, key) => {
      if (key === 'width' || key === 'height') return 64;
      if (key === 'size') return 1 << 20;
      if (key === 'then') return undefined;
      return stub();
    },
    apply: () => stub(),
  });
}

function fakeDevice() {
  const submits: unknown[] = [];
  const device = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'queue') return { submit: (list: unknown[]) => submits.push(list), writeBuffer: () => {}, writeTexture: () => {} };
      return () => stub();
    },
  }) as unknown as GPUDevice;
  return { device, submits };
}

const identity = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };

function mapSource(texture = 'lbl_map'): { source: Gui2DViewSource; sprite: any } {
  const sprite = { texture, minX: -10, maxX: 10, minY: -10, maxY: 10, color: { r: 1, g: 1, b: 1 }, opacity: 1 };
  const scene: GuiSceneNode = { children: [{ matrixWorld: identity, userData: { guiSprite: sprite } }] };
  return {
    sprite,
    source: { width: 64, height: 64, visible: true, scene, currentCamera: { left: -32, right: 32, top: 32, bottom: -32, position: { x: 0, y: 0 } } },
  };
}

describe('GpuGui2DView redraw', () => {
  const loaded = stub();

  it('skips the redraw while the list, its textures and the version stay the same', () => {
    const { device, submits } = fakeDevice();
    const view = new GpuGui2DView(device);
    view.gui.textureFor = () => loaded;
    const { source } = mapSource();
    view.prepare(source);
    const before = submits.length;
    expect(view.draw(1)).toBe(true);
    expect(submits.length).toBe(before + 1);
    view.prepare(source);
    expect(view.draw(1)).toBe(false);
    expect(submits.length).toBe(before + 1);
  });

  it('is not made stale by its own draw being counted', () => {
    const { device } = fakeDevice();
    const view = new GpuGui2DView(device);
    view.gui.textureFor = () => loaded;
    const { source } = mapSource();
    let version = 1;
    view.prepare(source);
    if (view.draw(version)) view.drewAt(++version);
    view.prepare(source);
    expect(view.draw(version)).toBe(false);
  });

  it('redraws when something moves', () => {
    const { device } = fakeDevice();
    const view = new GpuGui2DView(device);
    view.gui.textureFor = () => loaded;
    const { source } = mapSource();
    view.prepare(source);
    view.draw(1);
    source.currentCamera!.position.x = 3;
    view.prepare(source);
    expect(view.draw(1)).toBe(true);
  });

  it('redraws when the version changes (a mask or view it samples was updated)', () => {
    const { device } = fakeDevice();
    const view = new GpuGui2DView(device);
    view.gui.textureFor = () => loaded;
    const { source } = mapSource();
    view.prepare(source);
    view.draw(1);
    view.prepare(source);
    expect(view.draw(2)).toBe(true);
  });

  it('keeps redrawing while a texture is still loading, and once it arrives', () => {
    const { device } = fakeDevice();
    const view = new GpuGui2DView(device);
    let texture: any = null;
    view.gui.textureFor = () => texture;
    const { source } = mapSource();
    view.prepare(source);
    expect(view.draw(1)).toBe(true);
    view.prepare(source);
    expect(view.draw(1)).toBe(true);
    texture = loaded;
    view.prepare(source);
    expect(view.draw(1)).toBe(true);
    view.prepare(source);
    expect(view.draw(1)).toBe(false);
  });

  it('redraws when a texture name resolves to a different texture', () => {
    const { device } = fakeDevice();
    const view = new GpuGui2DView(device);
    let texture: any = loaded;
    view.gui.textureFor = () => texture;
    const { source } = mapSource();
    view.prepare(source);
    view.draw(1);
    texture = stub();
    view.prepare(source);
    expect(view.draw(1)).toBe(true);
  });
});
