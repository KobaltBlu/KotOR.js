// Motion vector pass data, bind group 3 (see Renderer.motionVectors).
// Mirrors Renderer's motion uniforms.

struct MotionUniforms {
  // This frame's and the last frame's view-projection, without the TAA offset.
  currentViewProjection: mat4x4<f32>,
  previousViewProjection: mat4x4<f32>,
  // x elapsed seconds now, y elapsed seconds last frame.
  time: vec4<f32>,
};

@group(3) @binding(0) var<uniform> motion: MotionUniforms;
// Each object's model matrix last frame, by ObjectData index.
@group(3) @binding(1) var<storage, read> previousModels: array<mat4x4<f32>>;

// The motion target's value (MOTION_FORMAT) from the two clip positions:
// rg uv(now) - uv(last frame), b 1 = written. Where the point was behind
// the camera last frame it stays unwritten (0), and the TAA pass falls back
// to the camera reprojection.
fn motion_output(current: vec4<f32>, previous: vec4<f32>) -> vec4<f32> {
  if (previous.w <= 1e-5 || current.w <= 1e-5) { return vec4<f32>(0.0); }
  let c = current.xy / current.w;
  let p = previous.xy / previous.w;
  // NDC to uv: x * 0.5, y * -0.5 (uv grows downwards).
  return vec4<f32>((c.x - p.x) * 0.5, (p.y - c.y) * 0.5, 1.0, 0.0);
}
