// A drawing laid over the finished frame, one texel to a pixel unless it
// moves: machinima titles and images. Its colours are premultiplied.

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
  @location(2) @interpolate(flat) wipe: vec4<f32>,
};

@group(0) @binding(0) var sprite: texture_2d<f32>;
@group(0) @binding(1) var spriteSampler: sampler;

// rect: left, bottom, right, top in NDC. part: left, top, right, bottom of
// the drawing (0 to 1). wipe: how far it is uncovered and covered again, which
// of these come from the right (1 and 2), and how soft their edge is.
@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4<f32>, @location(1) color: vec4<f32>, @location(2) part: vec4<f32>, @location(3) wipe: vec4<f32>) -> VertexOut {
  let corner = vec2<f32>(f32(vertex & 1u), f32(vertex >> 1u));
  var out: VertexOut;
  out.position = vec4<f32>(mix(rect.xy, rect.zw, corner), 0.0, 1.0);
  out.uv = mix(part.xy, part.zw, vec2<f32>(corner.x, 1.0 - corner.y));
  out.color = color;
  out.wipe = wipe;
  return out;
}

// One drawn finer than the picture has all of its texels under a pixel
// counted, so that it does not shimmer as it moves between pixels.
fn drawing(uv: vec2<f32>) -> vec4<f32> {
  let right = dpdx(uv) * 0.25;
  let down = dpdy(uv) * 0.25;
  if (abs(right.x) * f32(textureDimensions(sprite).x) < 0.375) {
    return textureSampleLevel(sprite, spriteSampler, uv, 0.0);
  }
  return (textureSampleLevel(sprite, spriteSampler, uv - right - down, 0.0)
    + textureSampleLevel(sprite, spriteSampler, uv + right - down, 0.0)
    + textureSampleLevel(sprite, spriteSampler, uv - right + down, 0.0)
    + textureSampleLevel(sprite, spriteSampler, uv + right + down, 0.0)) * 0.25;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let sides = u32(in.wipe.z);
  let along = vec2<f32>(select(in.uv.x, 1.0 - in.uv.x, (sides & 1u) != 0u), select(in.uv.x, 1.0 - in.uv.x, (sides & 2u) != 0u));
  let cover = clamp((in.wipe.xy - along) / in.wipe.w, vec2<f32>(0.0), vec2<f32>(1.0));
  return drawing(in.uv) * (in.color.a * cover.x * (1.0 - cover.y));
}
