// A drawing laid over the finished frame, one texel to a pixel: machinima
// titles and images. Its colours are premultiplied.

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
};

@group(0) @binding(0) var sprite: texture_2d<f32>;
@group(0) @binding(1) var spriteSampler: sampler;

// rect: left, bottom, right, top in NDC
@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4<f32>, @location(1) color: vec4<f32>) -> VertexOut {
  let corner = vec2<f32>(f32(vertex & 1u), f32(vertex >> 1u));
  var out: VertexOut;
  out.position = vec4<f32>(mix(rect.xy, rect.zw, corner), 0.0, 1.0);
  out.uv = vec2<f32>(corner.x, 1.0 - corner.y);
  out.color = color;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  return textureSampleLevel(sprite, spriteSampler, in.uv, 0.0) * in.color.a;
}
