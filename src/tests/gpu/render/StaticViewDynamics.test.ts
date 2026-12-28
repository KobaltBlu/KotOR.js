/**
 * Reflections draw the last frame's moving objects. One hidden since then may
 * have had its buffers freed with it, so it must be left out.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Renderer } from '@gpu/render/Renderer';

const view = { createView: () => ({}) };

function draw(items: any[]) {
  const camera: any = { frustum: { intersectsSphere: () => true }, depthClearValue: 0 };
  const drawn: string[] = [];
  const pass = { setBindGroup() {}, executeBundles() {}, end() {} };
  const renderer: any = Object.assign(Object.create(Renderer.prototype), {
    frameBindGroup: {}, camera: {}, _sampleCount: 1, bundleNormals: false, bundleMotion: false, sceneNormals: false, elapsed: 0,
    environment: { clearColor: { r: 0, g: 0, b: 0 } }, targets: { width: 1, height: 1 },
    staticScratch: (): any => ({ color: null, normals: view, motion: view, depth: view }),
    writeFrameUniforms() {},
    device: { createCommandEncoder: () => ({ beginRenderPass: () => pass, finish: () => ({}) }), queue: { submit() {} } },
    bundles: { visible: (): any[] => [] },
    opaque: items,
    worldSphere: () => ({}),
    drawItem: (_pass: unknown, item: any) => { drawn.push(item.mesh.name); },
  });
  renderer.renderStatic(camera, { width: 1, height: 1, ...view } as any, new Set(), true, false);
  return drawn;
}

const item = (name: string, visible: boolean) => ({ mesh: { name, visible, instances: null as any, material: { textureVersion: 1 } }, textureVersion: 1 });

describe('Renderer.renderStatic with moving objects', () => {
  it('leaves out what was hidden since the last frame', () => {
    expect(draw([item('hero', true), item('old grass', false), item('door', true)])).toEqual(['hero', 'door']);
  });
});
