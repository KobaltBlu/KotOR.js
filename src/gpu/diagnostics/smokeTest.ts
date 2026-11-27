import { Matrix4 } from '@math';
import { Buffer } from '../core/Buffer';
import { BufferUsage, DEPTH_FORMAT, ShaderStage, TextureUsage } from '../core/constants';
import type { GPUContext } from '../core/GPUContext';
import { Shader } from '../core/Shader';
import { Texture } from '../core/Texture';
import { GPUCamera } from '../render/GPUCamera';
import { createFrameUniformsLayout, createObjectUniformsLayout } from '../render/StandardLayouts';
import { resolveVertexLayout, type VertexAttributeSource } from '../render/VertexLayout';
import { createShaderComposer, shaderSources } from '../shaders';

export interface GPUSmokeTestResult {
  ok: boolean;
  /** RGBA of the centre pixel. */
  pixel: [number, number, number, number];
  message: string;
}

const SIZE = 4;

/**
 * Draw two overlapping triangles into an offscreen target and read back the
 * centre pixel. Exercises shader composition, vertex layout reflection with an
 * absent attribute (uv), WGSL uniform packing, override constants and
 * reversed-Z depth testing. The near (red) triangle is drawn first; the far
 * (green) one must fail the depth test.
 */
export async function runGPUSmokeTest(gpu: GPUContext): Promise<GPUSmokeTestResult> {
  const device = gpu.device;
  const composer = createShaderComposer();
  const source = composer.compose(shaderSources.unlit, { USE_COLOR: true });
  const shader = new Shader(device, source, 'smoke-unlit');
  if (!(await shader.check(gpu.logger))) {
    return { ok: false, pixel: [0, 0, 0, 0], message: 'unlit shader failed to compile' };
  }

  // Interleaved position (xyz) + color (rgba) per vertex; no uv stream.
  const near = -1, far = -5;
  const tri = (z: number, r: number, g: number, b: number) => {
    const s = -z * 2; // big enough to cover the view at this depth
    return [-s, -s, z, r, g, b, 1, s, -s, z, r, g, b, 1, 0, s, z, r, g, b, 1];
  };
  const vertices = new Float32Array([...tri(near, 1, 0, 0), ...tri(far, 0, 1, 0)]);
  const stride = 7 * 4;
  const attributes = new Map<string, VertexAttributeSource>([
    ['position', { itemSize: 3, stride, offset: 0 }],
    ['color', { itemSize: 4, stride, offset: 12 }],
  ]);
  const layout = resolveVertexLayout(shader.vertexInputs(), attributes);
  const vertexBuffer = Buffer.fromTypedArray(device, vertices, BufferUsage.VERTEX, 'smoke-vertices');

  const camera = new GPUCamera(90, 1, 0.1, 100, true);
  camera.setWorldMatrix(new Matrix4());

  const frameLayout = createFrameUniformsLayout();
  const frameData = frameLayout.createArrayBuffer();
  frameLayout.write(frameData, 'viewProjection', camera.viewProjectionMatrix.elements);
  frameLayout.write(frameData, 'view', camera.viewMatrix.elements);
  frameLayout.write(frameData, 'projection', camera.projectionMatrix.elements);
  const frameBuffer = Buffer.fromTypedArray(device, new Uint8Array(frameData), BufferUsage.UNIFORM, 'smoke-frame');

  const objectLayout = createObjectUniformsLayout();
  const objectData = objectLayout.createArrayBuffer();
  const identity = new Matrix4().elements;
  objectLayout.write(objectData, 'model', identity);
  objectLayout.write(objectData, 'normal', identity);
  const objectBuffer = Buffer.fromTypedArray(device, new Uint8Array(objectData), BufferUsage.UNIFORM, 'smoke-object');

  const uniformEntry: GPUBindGroupLayoutEntry = { binding: 0, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'uniform' } };
  const frameGroupLayout = device.createBindGroupLayout({ label: 'smoke-frame', entries: [uniformEntry] });
  const objectGroupLayout = device.createBindGroupLayout({ label: 'smoke-object', entries: [uniformEntry] });

  const color = new Texture(device, { label: 'smoke-color', size: [SIZE, SIZE], format: 'rgba8unorm', usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.COPY_SRC });
  const depth = new Texture(device, { label: 'smoke-depth', size: [SIZE, SIZE], format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT });

  const pipeline = await device.createRenderPipelineAsync({
    label: 'smoke-pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [frameGroupLayout, objectGroupLayout] }),
    vertex: { module: shader.module, entryPoint: 'vs_main', buffers: layout.buffers, constants: { USE_VERTEX_COLOR: 1 } },
    fragment: { module: shader.module, entryPoint: 'fs_main', targets: [{ format: 'rgba8unorm' }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: camera.depthCompare },
  });

  const readback = new Buffer(device, { label: 'smoke-readback', size: 256 * SIZE, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
  const encoder = device.createCommandEncoder({ label: 'smoke' });
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: color.createView(), clearValue: { r: 0, g: 0, b: 1, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
    depthStencilAttachment: { view: depth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, device.createBindGroup({ layout: frameGroupLayout, entries: [{ binding: 0, resource: { buffer: frameBuffer.handle } }] }));
  pass.setBindGroup(1, device.createBindGroup({ layout: objectGroupLayout, entries: [{ binding: 0, resource: { buffer: objectBuffer.handle } }] }));
  layout.slots.forEach((_name, slot) => pass.setVertexBuffer(slot, vertexBuffer.handle));
  pass.draw(6);
  pass.end();
  encoder.copyTextureToBuffer({ texture: color.handle }, { buffer: readback.handle, bytesPerRow: 256 }, [SIZE, SIZE]);
  device.queue.submit([encoder.finish()]);

  const bytes = new Uint8Array(await readback.read());
  const row = SIZE / 2, col = SIZE / 2;
  const i = row * 256 + col * 4;
  const pixel: [number, number, number, number] = [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]];

  for (const resource of [vertexBuffer, frameBuffer, objectBuffer, readback, color, depth]) resource.dispose();

  const ok = pixel[0] > 200 && pixel[1] < 50 && pixel[2] < 50;
  const message = ok
    ? 'near triangle won the reversed-Z depth test'
    : pixel[1] > 200 ? 'far triangle drew over the near one (depth test wrong)'
    : pixel[2] > 200 ? 'nothing drew (clear colour visible)'
    : 'unexpected pixel';
  return { ok, pixel, message };
}
