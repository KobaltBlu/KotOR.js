import { UniformBufferLayout } from './UniformBufferLayout';

/** Matches `FrameUniforms` in shaders/chunks/common.wgsl. */
export function createFrameUniformsLayout(): UniformBufferLayout {
  return new UniformBufferLayout('uniform')
    .add('viewProjection', 'mat4x4f')
    .add('view', 'mat4x4f')
    .add('projection', 'mat4x4f')
    .add('cameraPosition', 'vec4f')
    .add('time', 'vec4f')
    .add('sunDirection', 'vec4f')
    .add('sunColor', 'vec4f')
    .add('ambientColor', 'vec4f')
    .add('fogColor', 'vec4f')
    .add('fogParams', 'vec4f')
    .add('viewport', 'vec4f')
    .add('sceneLights', 'vec4u')
    .add('bumpLights', 'vec4u')
    .add('frustumPlanes', 'vec4f', 6)
    .add('volumetric', 'vec4f');
}

/** Matches `ObjectUniforms` in shaders/chunks/common.wgsl (Phase 0 unlit shader). */
export function createObjectUniformsLayout(): UniformBufferLayout {
  return new UniformBufferLayout('uniform')
    .add('model', 'mat4x4f')
    .add('normal', 'mat4x4f');
}

/** Matches `ObjectData` in shaders/chunks/objects.wgsl (one element of the storage array). */
export function createObjectDataLayout(): UniformBufferLayout {
  return new UniformBufferLayout('storage')
    .add('model', 'mat4x4f')
    .add('normal', 'mat4x4f')
    .add('bounds', 'vec4f')
    .add('materialIndex', 'u32')
    .add('flags', 'u32')
    .add('lights0', 'u32')
    .add('lights1', 'u32');
}

/** Matches `MaterialData` in shaders/chunks/objects.wgsl. */
export function createMaterialDataLayout(): UniformBufferLayout {
  return new UniformBufferLayout('storage')
    .add('color', 'vec4f')
    .add('params0', 'vec4f')
    .add('params1', 'vec4f')
    .add('params2', 'vec4f')
    .add('params3', 'vec4f')
    .add('params4', 'vec4f')
    .add('params5', 'vec4f')
    .add('params6', 'vec4f')
    .add('params7', 'vec4f')
    .add('params8', 'vec4f')
    .add('params9', 'vec4f')
    .add('params10', 'vec4f')
    .add('params11', 'vec4f');
}
