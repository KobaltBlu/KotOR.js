// Per-frame data, bind group 0 binding 0. Mirrors createFrameUniformsLayout().
struct FrameUniforms {
  viewProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  projection: mat4x4<f32>,
  // xyz camera position, w unused.
  cameraPosition: vec4<f32>,
  // x elapsed seconds, y delta seconds, z frame index, w unused.
  time: vec4<f32>,
  // xyz direction towards the sun (world space), w = 1 when the sun is on.
  sunDirection: vec4<f32>,
  sunColor: vec4<f32>,
  ambientColor: vec4<f32>,
  // rgb fog colour, w = 1 when fog is on.
  fogColor: vec4<f32>,
  // x near, y far, z desaturation factor (0 = off), w glow pulse.
  fogParams: vec4<f32>,
  // x width, y height, z 1/width, w 1/height (pixels).
  viewport: vec4<f32>,
  // Scene light sets as LightBuffer light lists (word offset, count), like
  // ObjectData lights0/lights1: xy global (lit static surfaces), zw lightmap
  // (added over lightmapped surfaces).
  sceneLights: vec4<u32>,
  // xy bump (height-bumped surfaces), zw unused.
  bumpLights: vec4<u32>,
  // Frustum planes (xyz normal, w constant); inside when dot(n, p) + w >= 0.
  frustumPlanes: array<vec4<f32>, 6>,
  // Volumetric fog: x = 1 when on, y grid near distance, z slice count,
  // w log(far / near) (slices are spaced exponentially in view distance).
  volumetric: vec4<f32>,
};

// Per-draw data used by the Phase 0 unlit shader.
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

// Linear fog factor (0 = no fog, 1 = full fog) for a view distance.
fn fog_factor(frame: FrameUniforms, distance: f32) -> f32 {
  if (frame.fogColor.w < 0.5) { return 0.0; }
  let range = max(frame.fogParams.y - frame.fogParams.x, 1e-4);
  return clamp((distance - frame.fogParams.x) / range, 0.0, 1.0);
}
