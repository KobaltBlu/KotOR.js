// Per-frame data, bind group 0 binding 0.
struct FrameUniforms {
  viewProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  projection: mat4x4<f32>,
  // xyz camera position, w unused.
  cameraPosition: vec4<f32>,
  // x elapsed seconds, y delta seconds, z frame index, w unused.
  time: vec4<f32>,
};

// Per-draw data (Phase 3 moves this into a storage buffer indexed by instance).
struct ObjectUniforms {
  model: mat4x4<f32>,
  normal: mat4x4<f32>,
};

fn linear_to_srgb(v: vec3<f32>) -> vec3<f32> {
  let low = v * 12.92;
  let high = 1.055 * pow(max(v, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(high, low, v <= vec3<f32>(0.0031308));
}

fn srgb_to_linear(v: vec3<f32>) -> vec3<f32> {
  let low = v / 12.92;
  let high = pow((max(v, vec3<f32>(0.0)) + 0.055) / 1.055, vec3<f32>(2.4));
  return select(high, low, v <= vec3<f32>(0.04045));
}
