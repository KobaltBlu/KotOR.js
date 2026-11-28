// Overbrighten (frame buffer modification 0x01): a full-screen replace of
// the scene colour through the same curve on each channel,
// f >= 0.5 ? sqrt((f - 0.5) * 0.5) + 0.5 : 2 f^2. Off in shipping; the
// debug toggle VideoEffectManager.debugVisualizeOverbrighten turns it on.

@group(0) @binding(0) var sceneTexture: texture_2d<f32>;

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn overbrighten(x: f32) -> f32 {
  let f = clamp(x, 0.0, 1.0);
  return select(2.0 * f * f, sqrt((f - 0.5) * 0.5) + 0.5, f >= 0.5);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let c = textureLoad(sceneTexture, vec2<i32>(position.xy), 0);
  return vec4<f32>(overbrighten(c.r), overbrighten(c.g), overbrighten(c.b), c.a);
}
