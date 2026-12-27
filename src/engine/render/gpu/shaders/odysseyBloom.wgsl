// Odyssey convolution bloom (FrameBufferModifications bit 0x02):
// bright-extract the scene into 512², shrink it to 256², 128² and 64², spread
// that over 256² with the 5×5 bloom kernel in steps of a 64th of the screen,
// then add it back over the scene at ×0.35.
//
// The bright-extract table zeroes a channel below its cutoff and ramps above
// it (red from 234, green and blue from 216, so near-white greys bloom cyan),
// sampled with linear filtering like the 256-entry table it replaces.

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var srcSampler: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba8unorm, write>;

fn extract_entry(i: f32, cutoff: f32, scale: f32) -> f32 {
  if (i < cutoff) { return 0.0; }
  return clamp(trunc((i - cutoff) * scale * 178.5), 0.0, 255.0) / 255.0;
}

fn extract_channel(c: f32, cutoff: f32, scale: f32) -> f32 {
  let x = clamp(clamp(c, 0.0, 1.0) * 256.0 - 0.5, 0.0, 255.0);
  let i0 = floor(x);
  return mix(extract_entry(i0, cutoff, scale), extract_entry(min(i0 + 1.0, 255.0), cutoff, scale), x - i0);
}

fn dst_uv(id: vec2<u32>) -> vec2<f32> {
  return (vec2<f32>(id) + 0.5) / vec2<f32>(textureDimensions(dst));
}

@compute @workgroup_size(8, 8)
fn extract(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let c = textureSampleLevel(src, srcSampler, dst_uv(id.xy), 0.0);
  let g = extract_channel(c.g, 216.0, 0.025641026);
  let b = extract_channel(c.b, 216.0, 0.025641026);
  textureStore(dst, id.xy, vec4<f32>(extract_channel(c.r, 234.0, 0.04761905), g, b, 1.0));
}

@compute @workgroup_size(8, 8)
fn downsample(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  textureStore(dst, id.xy, textureSampleLevel(src, srcSampler, dst_uv(id.xy), 0.0));
}

const KERNEL = array<f32, 25>(BLOOM_KERNEL);

@compute @workgroup_size(8, 8)
fn spread(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let uv = dst_uv(id.xy);
  let texel = 1.0 / vec2<f32>(textureDimensions(src));
  var sum = vec3<f32>(0.0);
  for (var y = 0; y < 5; y++) {
    for (var x = 0; x < 5; x++) {
      let offset = vec2<f32>(vec2<i32>(x - 2, y - 2)) * texel;
      sum += textureSampleLevel(src, srcSampler, uv + offset, 0.0).rgb * KERNEL[y * 5 + x];
    }
  }
  textureStore(dst, id.xy, vec4<f32>(sum, 1.0));
}
