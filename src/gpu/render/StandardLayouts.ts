import { UniformBufferLayout } from './UniformBufferLayout';

/** Matches `FrameUniforms` in shaders/chunks/common.wgsl. */
export function createFrameUniformsLayout(): UniformBufferLayout {
  return new UniformBufferLayout('uniform')
    .add('viewProjection', 'mat4x4f')
    .add('view', 'mat4x4f')
    .add('projection', 'mat4x4f')
    .add('cameraPosition', 'vec4f')
    .add('time', 'vec4f');
}

/** Matches `ObjectUniforms` in shaders/chunks/common.wgsl. */
export function createObjectUniformsLayout(): UniformBufferLayout {
  return new UniformBufferLayout('uniform')
    .add('model', 'mat4x4f')
    .add('normal', 'mat4x4f');
}
