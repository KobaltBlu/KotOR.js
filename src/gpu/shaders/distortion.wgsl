// Screen-space distortion: where the mask is set, resample a copy of the
// scene colour at an offset read from a tiling distortion texture laid over
// the whole screen (offset = 2 * (rg - 0.5) * SCALE in UV units).
@group(0) @binding(0) var sceneCopy: texture_2d<f32>;
@group(0) @binding(1) var mask: texture_2d<f32>;
@group(0) @binding(2) var distortionMap: texture_2d<f32>;
@group(0) @binding(3) var repeatSampler: sampler;
@group(0) @binding(4) var clampSampler: sampler;
// Depth of the overlay pass (camera HUD): pixels it covers stay unwarped and
// are never pulled into the warp.
@group(0) @binding(5) var overlayDepth: texture_depth_2d;

override SCALE: f32 = 0.1;
// The overlay depth's clear value (nothing drawn there).
override OVERLAY_CLEAR: f32 = 0.0;

fn isOverlay(coord: vec2<i32>) -> bool {
  return textureLoad(overlayDepth, coord, 0) != OVERLAY_CLEAR;
}

struct VertexOutput { @builtin(position) position: vec4<f32> };

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let coord = vec2<i32>(input.position.xy);
  if (textureLoad(mask, coord, 0).r < 0.5 || isOverlay(coord)) { discard; }
  let dims = vec2<i32>(textureDimensions(sceneCopy));
  let size = vec2<f32>(dims);
  let uv = input.position.xy / size;
  let offset = (textureSampleLevel(distortionMap, repeatSampler, uv, 0.0).rg - 0.5) * 2.0 * SCALE;
  let warped = uv + offset;
  if (isOverlay(clamp(vec2<i32>(warped * size), vec2<i32>(0), dims - 1))) { discard; }
  return textureSampleLevel(sceneCopy, clampSampler, warped, 0.0);
}
