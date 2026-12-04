// Copies a captured probe face into its cube layer, mirrored left to right
// (the capture camera is a standard one, and the cube lookup sees each face
// mirrored against it) and softened by a small tent blur. Clamped to 1, as
// the 8-bit envmaps the probe stands in for are: an over-bright capture (sky,
// lights) never adds more than a white envmap texel would.
@group(0) @binding(0) var faceTexture: texture_2d<f32>;
@group(0) @binding(1) var faceSampler: sampler;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  let xy = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  var out: VertexOutput;
  out.position = vec4<f32>(xy * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2<f32>(1.0 - xy.x, 1.0 - xy.y);
  return out;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let texel = 1.0 / vec2<f32>(textureDimensions(faceTexture));
  var sum = vec3<f32>(0.0);
  var weight = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let w = f32((2 - abs(x)) * (2 - abs(y)));
      let uv = clamp(input.uv + vec2<f32>(f32(x), f32(y)) * texel * 1.5, vec2<f32>(0.0), vec2<f32>(1.0));
      sum += textureSampleLevel(faceTexture, faceSampler, uv, 0.0).rgb * w;
      weight += w;
    }
  }
  return vec4<f32>(min(sum / weight, vec3<f32>(1.0)), 1.0);
}
