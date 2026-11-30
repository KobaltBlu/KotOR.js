// Soft particles: emitters flagged for scene depth fade out over `softness`
// world units as they near the opaque geometry behind them, instead of
// cutting a hard line through it. The renderer copies the opaque pass's
// depth into frame binding 7 before transparents draw. Needs `frame`.

@group(0) @binding(7) var sceneDepth: texture_depth_2d;

// Distance in front of the camera for a depth-buffer value (any projection).
fn soft_view_distance(depth: f32) -> f32 {
  let p = frame.projection;
  let denom = depth * p[2][3] - p[2][2];
  if (abs(denom) < 1e-12) { return 1e9; }
  return -(p[3][2] - depth * p[3][3]) / denom;
}

// 0 at the geometry behind the fragment, 1 at `softness` or more in front.
fn soft_particle_fade(fragCoord: vec4<f32>, softness: f32) -> f32 {
  if (softness <= 0.0) { return 1.0; }
  let scene = textureLoad(sceneDepth, vec2<i32>(fragCoord.xy), 0);
  let gap = soft_view_distance(scene) - soft_view_distance(fragCoord.z);
  return clamp(gap / softness, 0.0, 1.0);
}
